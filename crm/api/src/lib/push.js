// Avisos push (A5.2): el mensaje que el navegador muestra aunque la app esté
// cerrada. Usa el estándar Web Push con claves VAPID (VAPID_PUBLIC_KEY,
// VAPID_PRIVATE_KEY y VAPID_CONTACTO en .env; se generan con
// `npx web-push generate-vapid-keys`).
//
// Modos (PUSH_MODE):
//  - real: manda a los servicios de push de los navegadores.
//  - simulado: no sale nada a internet; lo "mandado" queda en memoria para las
//    pruebas y el recorrido local (que lo entrega al navegador de prueba).
//  - apagado: sin claves no se manda nada (la campana de la app sigue andando).
// Por defecto: real si hay claves, apagado si no.
import { MARCA } from '../config.js';
import webpush from 'web-push';

let claves = null;
const MODO = (() => {
  const pedido = process.env.PUSH_MODE;
  const hay = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY;
  // El modo simulado nunca en producción
  if (pedido === 'simulado' && process.env.NODE_ENV !== 'production') return 'simulado';
  if (pedido === 'apagado') return 'apagado';
  return hay ? 'real' : 'apagado';
})();

function asegurarClaves() {
  if (claves) return claves;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    claves = { publica: process.env.VAPID_PUBLIC_KEY, privada: process.env.VAPID_PRIVATE_KEY };
  } else if (MODO === 'simulado') {
    // En local sin claves: unas de un solo uso (los navegadores de prueba se suscriben igual)
    const k = webpush.generateVAPIDKeys();
    claves = { publica: k.publicKey, privada: k.privateKey };
  } else return null;
  webpush.setVapidDetails(`mailto:${process.env.VAPID_CONTACTO || MARCA.soporte}`, claves.publica, claves.privada);
  return claves;
}

export const modoPush = () => MODO;
export const pushDisponible = () => MODO !== 'apagado' && !!asegurarClaves();
export const clavePublicaPush = () => (pushDisponible() ? claves.publica : null);

/** Lo mandado en modo simulado (para pruebas y el recorrido local). */
export const _enviadosPush = [];

/**
 * GET /dev/push/enviados?desde=N — solo en modo simulado (local): lo que se
 * "mandó", para que el recorrido se lo entregue al navegador de prueba.
 */
export function handleEnviadosSimulados(_req, res, url) {
  if (MODO !== 'simulado') {
    res.writeHead(404);
    return res.end();
  }
  const desde = Math.max(0, Number(url.searchParams.get('desde')) || 0);
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ total: _enviadosPush.length, enviados: _enviadosPush.slice(desde) }));
}

/** Los servicios de avisos de los navegadores (Chrome y Android, Firefox, Edge, Safari). */
const SERVICIOS_DE_AVISOS = ['.googleapis.com', '.google.com', '.push.services.mozilla.com', '.notify.windows.com', '.push.apple.com'];

/**
 * ¿Esa dirección es de un servicio de avisos de verdad? Tiene que ser https,
 * sin puerto raro, sin usuario y de un servicio conocido: así la API nunca le
 * manda pedidos a una dirección interna o a un tercero porque alguien la anotó
 * como "dispositivo". En modo simulado (local) se acepta cualquiera.
 */
export const endpointValido = (direccion) => MODO === 'simulado' || esServicioDeAvisos(direccion);

/** La regla sola, sin mirar el modo (así se prueba). */
export function esServicioDeAvisos(direccion) {
  let u;
  try {
    u = new URL(String(direccion));
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return SERVICIOS_DE_AVISOS.some((s) => host.endsWith(s));
}

/**
 * Lo que se ve en la pantalla bloqueada: sin links (un Meet, un link de pago).
 * En el título, además, sin teléfonos enteros: si el contacto no tiene nombre
 * quedan los últimos 4 números. Los montos y las fechas no se tocan.
 */
export function paraLaPantallaBloqueada(texto, { telefonos = false } = {}) {
  let t = String(texto ?? '').replace(/\b(?:https?:\/\/|www\.)\S+/gi, '');
  if (telefonos) {
    t = t.replace(/\+?\d[\d\s-]{8,}\d/g, (n) => {
      const solo = n.replace(/\D/g, '');
      return solo.length >= 10 ? `un número terminado en ${solo.slice(-4)}` : n;
    });
  }
  return t
    .replace(/[\s.,;]*\b(?:Meet|Link)\s*:\s*(?=$|[.,;])/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;])/g, '$1')
    .trim();
}

/** Como mucho, tantos navegadores o celulares con avisos por persona. */
export const MAX_DISPOSITIVOS = 10;

/**
 * Manda un aviso a un dispositivo. Devuelve { ok, vencido } (vencido: el
 * navegador ya no existe o sacó el permiso; hay que borrar el dispositivo).
 */
export async function mandarPush(dispositivo, datos, { urgente = false } = {}) {
  if (!pushDisponible()) return { ok: false, motivo: 'apagado' };
  if (MODO === 'simulado') {
    if (/\/vencido/.test(dispositivo.endpoint)) return { ok: false, vencido: true };
    _enviadosPush.push({ dispositivo: dispositivo.id, member_id: dispositivo.member_id, endpoint: dispositivo.endpoint, datos, cuando: new Date().toISOString() });
    if (_enviadosPush.length > 500) _enviadosPush.splice(0, _enviadosPush.length - 500);
    return { ok: true };
  }
  // Un dispositivo anotado antes de esta regla, con una dirección que no es de un servicio de avisos: no se le manda y se borra
  if (!endpointValido(dispositivo.endpoint)) return { ok: false, vencido: true, motivo: 'dirección inválida' };
  try {
    await webpush.sendNotification({ endpoint: dispositivo.endpoint, keys: { p256dh: dispositivo.p256dh, auth: dispositivo.auth } }, JSON.stringify(datos), {
      TTL: 24 * 3600,
      // Un servicio que no contesta no deja colgado el envío de los demás
      timeout: 10_000,
      urgency: urgente ? 'high' : 'normal',
      topic: datos.etiqueta ? String(datos.etiqueta).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) : undefined,
    });
    return { ok: true };
  } catch (e) {
    const vencido = e?.statusCode === 404 || e?.statusCode === 410;
    return { ok: false, vencido, motivo: e?.statusCode ? `push ${e.statusCode}` : e?.message };
  }
}
