import { origenDePagina, origenPermitido, PRODUCCION } from '../config.js';
import { sinProveedor } from './sin-proveedor.js';
import { zonaActual } from './pais.js';


// CORS: solo los orígenes de CORS_ORIGIN (y localhost en desarrollo).
export const corsHeadersFor = (req) => {
  const origin = req.headers.origin;
  const base = {
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization,x-nombre,x-halyon-soporte,x-halyon-soporte-confirmado,x-halyon-empresa,x-halyon-dispositivo',
    'access-control-max-age': '86400',
    // 14/10: la zona horaria del negocio (las páginas públicas muestran las horas en la del negocio)
    'access-control-expose-headers': 'x-halyon-zona',
    vary: 'Origin',
  };
  // Las páginas de turnos con dirección propia (negocio.tudominio.com) solo usan lo público
  const publica = String(req.url || '').startsWith('/api/public/') && origenDePagina(origin);
  if (origenPermitido(origin) || publica) base['access-control-allow-origin'] = origin;
  return base;
};

// CORS sin que cada handler tenga que recordar pasarse `req`.
export const applyCors = (req, res) => {
  const headers = corsHeadersFor(req);
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  for (const [k, v] of Object.entries(cabecerasDeSeguridad())) res.setHeader(k, v);
};

// Encabezados de seguridad de todas las respuestas. Es una API de datos: nada
// se guarda en caché (hay datos de clientes) salvo que la ruta diga otra cosa
// en su writeHead (el calendario .ics, la portada pública), y nada se muestra
// dentro de otra página.
const SEGURIDAD = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
};

/**
 * HSTS (OBS-02 de la revisión externa): en producción la API le dice al
 * navegador que la use siempre por HTTPS (dos años, con sus subdominios).
 * Va en todas las respuestas, también en los errores (la pone applyCors antes
 * de cualquier handler). En local no: localhost es HTTP.
 */
export const HSTS = 'max-age=63072000; includeSubDomains';

/** Las cabeceras de seguridad de cada respuesta (con HSTS solo en producción). */
export function cabecerasDeSeguridad(produccion = PRODUCCION) {
  return produccion ? { ...SEGURIDAD, 'strict-transport-security': HSTS } : SEGURIDAD;
}


// ─── Helpers HTTP ─────────────────────────────────────────────────────────────

/**
 * Lo que sale hacia la app de un cliente: el motivo de un error nunca nombra
 * al proveedor de canales. En Super Admin sale tal cual.
 */
export function paraElCliente(ruta, payload) {
  if (!payload || typeof payload !== 'object' || String(ruta || '').startsWith('/api/super')) return payload;
  let out = payload;
  if (typeof payload.error === 'string') out = { ...out, error: sinProveedor(payload.error) };
  if (Array.isArray(payload.errores)) out = { ...out, errores: payload.errores.map((e) => (e && typeof e.error === 'string' ? { ...e, error: sinProveedor(e.error) } : e)) };
  return out;
}

/**
 * Auditoría 05/10 (alto 3): el token de un turno, una reserva o una clase fija
 * es el link con el que el cliente lo cancela. A quien no puede cambiar Turnos
 * (solo mirar, o un rol con Turnos en "ver") no se le manda: con él podía
 * cancelar por la página pública. Se reconoce la fila por sus campos.
 */
const LINK_DE_GESTION = /(\/(?:fijo|turno|reserva)\/)[A-Za-z0-9_-]{12,64}/g;
// Auditoría 14/10: el mismo link también va escrito en el texto de los mensajes
// (recordatorios, confirmaciones, avisos y respuestas del agente) y en la vista
// previa de la charla. Ahí se tapa el token y queda el link sin él.
export function sinLinksDeGestion(x) {
  if (Array.isArray(x)) return x.map(sinLinksDeGestion);
  if (typeof x === 'string') return x.replace(LINK_DE_GESTION, '$1…');
  if (!x || typeof x !== 'object') return x;
  const esCita = 'token' in x && ('start_at' in x || 'horarios' in x || 'plan' in x);
  const out = {};
  for (const [k, v] of Object.entries(x)) {
    if (esCita && k === 'token') continue;
    if (k === 'link' && typeof v === 'string' && /\/(fijo|turno|reserva)\//.test(v)) continue;
    if (k === 'link_para_cancelar') continue;
    out[k] = sinLinksDeGestion(v);
  }
  return out;
}

export const json = (res, status, payload) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'x-halyon-zona': zonaActual() });
  const cuerpo = paraElCliente(res.req?.url, payload);
  res.end(JSON.stringify(res.sinLinksDeGestion ? sinLinksDeGestion(cuerpo) : cuerpo));
};


/** Límite por defecto del cuerpo de un pedido (1 MB). */
export const LIMITE_BODY = 1_000_000;

/** Lee el cuerpo crudo cortando si pasa el límite (413). */
export async function leerCrudo(req, limite) {
  const declarado = Number(req.headers['content-length'] || 0);
  if (declarado > limite) {
    const e = new Error('El pedido es demasiado grande');
    e.status = 413;
    throw e;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limite) {
      const e = new Error('El pedido es demasiado grande');
      e.status = 413;
      throw e;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export const readBody = async (req, { limite = LIMITE_BODY } = {}) => {
  const buf = await leerCrudo(req, limite);
  if (!buf.length) return {};
  const raw = buf.toString('utf8');
  if (!raw.trim()) return {};
  try { return JSON.parse(raw); }
  catch { const e = new Error('JSON inválido'); e.status = 400; throw e; }
};

// Devuelve el body como string crudo — necesario para verificar firmas HMAC
// (los webhooks firman los bytes exactos del body, no un JSON re-serializado).
export const readRawBody = async (req, { limite = 5_000_000 } = {}) => {
  const buf = await leerCrudo(req, limite);
  return buf.toString('utf8');
};


// Extrae params de una ruta con :param — matchPath('/api/leads/:id', '/api/leads/123') → { id: '123' }
// Cada patrón se arma una sola vez (antes, en cada pedido y por cada ruta que se probaba).
const patrones = new Map();
function compilar(pattern) {
  let p = patrones.get(pattern);
  if (!p) {
    p = { re: new RegExp('^' + pattern.replace(/:([^/]+)/g, '([^/]+)') + '$'), keys: [...pattern.matchAll(/:([^/]+)/g)].map((k) => k[1]) };
    patrones.set(pattern, p);
  }
  return p;
}
export const matchPath = (pattern, pathname) => {
  const { re, keys } = compilar(pattern);
  const m = pathname.match(re);
  if (!m) return null;
  return Object.fromEntries(keys.map((k, i) => [k, m[i + 1]]));
};


// Error de Supabase → HTTP
// Error de la base → respuesta clara, sin detalles internos.
export const supaErr = (res, error) => {
  console.error('[supabase]', error?.code, error?.message, error?.details ?? '');
  if (res.headersSent) return;
  if (error?.code === '23505') return json(res, 409, { ok: false, error: 'Ya existe un registro con esos datos' });
  if (error?.code === '23503') return json(res, 400, { ok: false, error: 'Hace referencia a algo que no existe' });
  if (error?.code === '22P02' || error?.code === '22007' || error?.code === '22008') {
    return json(res, 400, { ok: false, error: 'Algún dato tiene un formato inválido' });
  }
  if (error?.code === '23514' || error?.code === '23502') return json(res, 400, { ok: false, error: 'Faltan datos o alguno no es válido' });
  json(res, 500, { ok: false, error: 'No se pudo completar. Probá de nuevo en un momento.' });
};
