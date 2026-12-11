// Pedidos a URLs que manda un usuario (ej. vista previa de links) sin
// abrir la puerta a la red interna (SSRF): solo http(s) en puertos 80/443,
// la IP se revisa en el momento de conectar (así no sirve cambiar el DNS
// entre el chequeo y la conexión), cada redirección se vuelve a revisar, y
// hay tiempo y tamaño máximos.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

function ipv4AEntero(ip) {
  return ip.split('.').reduce((n, p) => n * 256 + Number(p), 0);
}

const RANGOS_V4 = [
  ['0.0.0.0', 8], // "esta red"
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // NAT de operadoras
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local y metadatos de las nubes
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reservadas y broadcast
].map(([base, bits]) => [ipv4AEntero(base), bits]);

/** true si la IP no es una dirección pública de internet. */
export function ipNoPublica(ip) {
  if (net.isIPv4(ip)) {
    const n = ipv4AEntero(ip);
    return RANGOS_V4.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits)));
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === '::' || v === '::1') return true;
    const mapeada = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/) || v.match(/^64:ff9b::(\d+\.\d+\.\d+\.\d+)$/);
    if (mapeada) return ipNoPublica(mapeada[1]);
    const hex = v.match(/^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const [, a, b] = hex;
      const n = parseInt(a, 16) * 65536 + parseInt(b, 16);
      return ipNoPublica([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'));
    }
    const primero = parseInt(v.split(':')[0] || '0', 16);
    if ((primero & 0xfe00) === 0xfc00) return true; // fc00::/7 privadas
    if ((primero & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((primero & 0xff00) === 0xff00) return true; // multicast
    return false;
  }
  return true;
}

/** lookup para http(s).request que no deja conectar a IPs no públicas. */
export function lookupSeguro(host, opciones, cb) {
  dns.lookup(host, { ...opciones, all: true }, (err, direcciones) => {
    if (err) return cb(err);
    const lista = Array.isArray(direcciones) ? direcciones : [{ address: direcciones, family: opciones.family }];
    const mala = lista.find((d) => ipNoPublica(d.address));
    if (mala || !lista.length) {
      const e = new Error('Esa dirección no está permitida');
      e.code = 'DIRECCION_NO_PERMITIDA';
      return cb(e);
    }
    if (opciones.all) return cb(null, lista);
    cb(null, lista[0].address, lista[0].family);
  });
}

export class UrlNoPermitida extends Error {
  constructor(msg = 'Esa dirección no está permitida') {
    super(msg);
    this.code = 'DIRECCION_NO_PERMITIDA';
  }
}

function revisarUrl(texto) {
  let u;
  try {
    u = new URL(texto);
  } catch {
    throw new UrlNoPermitida('La dirección no es válida');
  }
  if (!['http:', 'https:'].includes(u.protocol)) throw new UrlNoPermitida('Solo se aceptan links http o https');
  if (u.username || u.password) throw new UrlNoPermitida();
  if (u.port && !['80', '443'].includes(u.port)) throw new UrlNoPermitida();
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && ipNoPublica(host)) throw new UrlNoPermitida();
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i.test(host)) throw new UrlNoPermitida();
  return u;
}

/**
 * Un pedido GET (sin seguir redirecciones). `vence` es el momento límite de
 * todo el pedido: un sitio que manda de a un byte no lo estira (el timeout de
 * Node solo mide la inactividad). Exportada para las pruebas.
 */
export function _pedirUnaVez(url, { maxBytes, timeoutMs, vence, encabezados, lookup = lookupSeguro, binario = false }) {
  return new Promise((resolver, rechazar) => {
    let listo = false;
    let reloj = null;
    const terminar = (fn, v) => {
      if (listo) return;
      listo = true;
      clearTimeout(reloj);
      fn(v);
    };
    const tarde = () => Object.assign(new Error('Tardó demasiado'), { code: 'TIMEOUT' });
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(url, { method: 'GET', headers: encabezados, lookup, timeout: timeoutMs }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        // Auditoría 05/10 (medio 6): se corta el cuerpo de la redirección (con resume() se seguía bajando sin tope)
        res.destroy();
        req.destroy();
        return terminar(resolver, { redirige: res.headers.location, status: res.statusCode });
      }
      const partes = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total > maxBytes) {
          partes.push(c.subarray(0, Math.max(0, maxBytes - (total - c.length))));
          res.destroy();
          return;
        }
        partes.push(c);
      });
      const fin = () => {
        const todo = Buffer.concat(partes);
        terminar(resolver, { status: res.statusCode, tipo: res.headers['content-type'] || '', cuerpo: binario ? todo : todo.toString('utf8'), cortado: total > maxBytes });
      };
      res.on('end', fin);
      res.on('close', fin);
      res.on('error', (e) => terminar(rechazar, e));
    });
    reloj = setTimeout(() => {
      const e = tarde();
      terminar(rechazar, e);
      req.destroy(e);
    }, Math.max(1, vence - Date.now()));
    req.on('timeout', () => {
      const e = tarde();
      terminar(rechazar, e);
      req.destroy(e);
    });
    req.on('error', (e) => terminar(rechazar, e.code === 'DIRECCION_NO_PERMITIDA' ? new UrlNoPermitida() : e));
    req.end();
  });
}

/**
 * GET a una URL de afuera. Devuelve { status, url, tipo, cuerpo, cortado }
 * (cuerpo cortado en maxBytes; con binario: true, un Buffer). Tira UrlNoPermitida si apunta a la red interna.
 * timeoutMs es el tiempo total, redirecciones incluidas.
 */
export async function traerSeguro(texto, { maxBytes = 300_000, timeoutMs = 8000, redirecciones = 3, encabezados = {}, binario = false } = {}) {
  let url = revisarUrl(texto);
  const vence = Date.now() + timeoutMs;
  for (let salto = 0; salto <= redirecciones; salto++) {
    const r = await _pedirUnaVez(url, { maxBytes, timeoutMs, vence, encabezados, binario });
    if (!r.redirige) return { ...r, url: url.toString() };
    url = revisarUrl(new URL(r.redirige, url).toString());
  }
  throw new UrlNoPermitida('Demasiadas redirecciones');
}

/** true si el nombre resuelve solo a IPs públicas (para servidores de mail que carga el usuario). */
export async function hostPublico(host) {
  const limpio = String(host || '').trim().replace(/^\[|\]$/g, '');
  if (!limpio || /^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i.test(limpio)) return false;
  if (net.isIP(limpio)) return !ipNoPublica(limpio);
  try {
    const direcciones = await dns.promises.lookup(limpio, { all: true });
    return direcciones.length > 0 && direcciones.every((d) => !ipNoPublica(d.address));
  } catch {
    return false;
  }
}

/** Puertos de mail que se permiten (IMAP y SMTP). */
export const PUERTOS_MAIL = new Set([993, 143, 465, 587, 25, 2525]);

// ─── Servidores de mail al conectar (Medio 4 de la auditoría del 05/10) ───────
// El servidor de la casilla se revisa al guardarla (hostPublico), pero IMAP y
// SMTP volvían a buscar la dirección al conectar: alguien con un dominio
// propio podía cambiar el DNS después y usar la conexión para tocar la red
// interna (127.0.0.1, 10.x, 192.168.x, 169.254.x, el propio servidor). Ahora,
// en cada conexión, se busca la dirección, se revisa que TODAS las que da el
// DNS sean públicas y se conecta a esa IP (con el nombre para el certificado).

/** Nombres que nunca son un servidor de mail de afuera. */
const NOMBRE_INTERNO = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|.*\.home\.arpa)$/i;
const esLoopback = (ip) => (net.isIPv4(ip) ? ip.startsWith('127.') : ['::1', '0:0:0:0:0:0:0:1'].includes(String(ip).toLowerCase()));

/**
 * A dónde conectarse para un servidor de mail: { ip, servername }. Tira
 * UrlNoPermitida si el nombre (o alguna de sus direcciones) es de la red
 * interna. Fuera de producción se acepta la misma máquina (los servidores de
 * mail de las pruebas escuchan en 127.0.0.1); el resto de la red interna, nunca.
 * `buscar` reemplaza al DNS en las pruebas.
 */
export async function destinoDeMail(host, { produccion = process.env.NODE_ENV === 'production', buscar = (h) => dns.promises.lookup(h, { all: true }) } = {}) {
  const limpio = String(host ?? '').trim().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!limpio) throw new UrlNoPermitida('Falta el servidor de mail');
  const localPermitido = !produccion;
  if (net.isIP(limpio)) {
    if (ipNoPublica(limpio) && !(localPermitido && esLoopback(limpio))) throw new UrlNoPermitida();
    return { ip: limpio, servername: null };
  }
  if (NOMBRE_INTERNO.test(limpio)) {
    if (localPermitido && /^localhost$/i.test(limpio)) return { ip: '127.0.0.1', servername: null };
    throw new UrlNoPermitida();
  }
  const direcciones = await buscar(limpio);
  const lista = (Array.isArray(direcciones) ? direcciones : [direcciones]).map((d) => (typeof d === 'string' ? d : d?.address)).filter(Boolean);
  if (!lista.length) throw new UrlNoPermitida();
  if (lista.some((ip) => ipNoPublica(ip) && !(localPermitido && esLoopback(ip)))) throw new UrlNoPermitida();
  // IPv4 primero: conectando a una IP fija no hay "probar las dos" de Node, y el servidor
  // puede no tener salida por IPv6 (pasaría con Gmail o iCloud, que dan las dos)
  return { ip: lista.find((ip) => net.isIPv4(ip)) ?? lista[0], servername: limpio };
}
