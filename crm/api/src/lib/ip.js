// IP de quien llama, para los límites de pedidos de las rutas públicas.
// Detrás de Traefik, el proxy agrega la IP real al final de X-Forwarded-For;
// lo de antes lo puede escribir cualquiera. TRUST_PROXY_HOPS = cuántos
// proxies propios hay adelante (1 en la VPS, 0 si la API se expone directo).
//
// 09/10: si la API además pasa por Cloudflare, así que lo que agrega
// Traefik es la IP de Cloudflare (la misma para muchísima gente) y los límites
// por IP se compartían entre todos. Si esa IP es de Cloudflare, se usa la que
// Cloudflare informa (CF-Connecting-IP); si el pedido no viene de Cloudflare,
// ese encabezado no se cree (cualquiera lo podría inventar).
import net from 'node:net';

const SALTOS = Math.max(0, Number(process.env.TRUST_PROXY_HOPS ?? 1));

// Rangos publicados por Cloudflare (https://www.cloudflare.com/ips/)
const CLOUDFLARE_V4 = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
  '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
].map((r) => {
  const [base, bits] = r.split('/');
  return [aEntero(base), Number(bits)];
});
const CLOUDFLARE_V6 = ['2400:cb00:', '2606:4700:', '2803:f800:', '2405:b500:', '2405:8100:', '2c0f:f248:'];

function aEntero(ip) {
  return ip.split('.').reduce((n, p) => n * 256 + Number(p), 0);
}

/** ¿Es una IP de Cloudflare? (exportada para las pruebas) */
export function esDeCloudflare(ip) {
  const v = String(ip ?? '').toLowerCase().replace(/^::ffff:/, '');
  if (net.isIPv4(v)) {
    const n = aEntero(v);
    return CLOUDFLARE_V4.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits)));
  }
  if (net.isIPv6(v)) {
    if (CLOUDFLARE_V6.some((p) => v.startsWith(p))) return true;
    // 2a06:98c0::/29 (2a06:98c0 a 2a06:98c7)
    const [a, b] = v.split(':');
    return a === '2a06' && parseInt(b || '0', 16) >= 0x98c0 && parseInt(b || '0', 16) <= 0x98c7;
  }
  return false;
}

/**
 * Auditoría 14/10: para los límites, una dirección IPv6 cuenta por su bloque
 * /64 (una casa o un celular tiene millones de direcciones: cambiando de una a
 * otra se salteaban los límites por IP). Las IPv4 quedan igual.
 */
export function prefijoParaLimite(ip) {
  const s = String(ip ?? '').split('%')[0];
  if (!net.isIPv6(s)) return s;
  const v4 = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4) return v4[1];
  if (s.includes('.')) return s;
  let partes;
  if (s.includes('::')) {
    const [cab, cola] = s.split('::');
    const a = cab ? cab.split(':') : [];
    const b = cola ? cola.split(':') : [];
    partes = [...a, ...Array(8 - a.length - b.length).fill('0'), ...b];
  } else partes = s.split(':');
  return `${partes.slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(':')}::/64`;
}

/** La IP de quien pide, como se cuenta en los límites (IPv6 por su /64). */
export const ipParaLimite = (req) => prefijoParaLimite(ipDe(req));

export function ipDe(req) {
  const lista = String(req.headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const proxy = SALTOS > 0 && lista.length >= SALTOS ? lista[lista.length - SALTOS] : req.socket?.remoteAddress || 'desconocida';
  const real = String(req.headers['cf-connecting-ip'] ?? '').trim();
  if (real && net.isIP(real) && esDeCloudflare(proxy)) return real;
  return proxy;
}
