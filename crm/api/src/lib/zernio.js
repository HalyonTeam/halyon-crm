/**
 * Zernio: cliente del backend para los canales (WhatsApp y después Instagram
 * y Facebook). Documentación: https://docs.zernio.com (guía "Migrate from
 * Kapso", inbox, conexión y webhooks). Ver docs/crm-plan-zernio.md.
 *
 * Una sola API REST: https://zernio.com/api/v1, con `Authorization: Bearer`.
 * Cada empresa del CRM tiene UN "perfil" en Zernio, con su nombre, y adentro
 * todas sus cuentas conectadas ("account", accountId): sus WhatsApp, su
 * Instagram y su Facebook (un perfil acepta varias del mismo canal). Se manda por
 * conversación: la primera vez con plantilla (POST /inbox/conversations) y
 * dentro de las 24 h en esa conversación (POST /inbox/conversations/{id}/messages).
 *
 * Webhooks: un solo endpoint para todo el equipo. Firma `X-Zernio-Signature`
 * = HMAC-SHA256 hex del cuerpo crudo con el secreto del endpoint.
 *
 * Variables:
 *   ZERNIO_API_KEY         — clave de la API (sk_…)
 *   ZERNIO_WEBHOOK_SECRET  — secreto del endpoint de webhooks
 *   ZERNIO_API_URL         — opcional, default https://zernio.com/api/v1
 *   ZERNIO_MODE=simulado   — no llama a Zernio: respuestas falsas (local y
 *                            pruebas). Prohibido en producción.
 */
import crypto from 'node:crypto';

const ZERNIO_API_KEY = process.env.ZERNIO_API_KEY || '';
const ZERNIO_WEBHOOK_SECRET = process.env.ZERNIO_WEBHOOK_SECRET || '';
const ZERNIO_API_URL = (process.env.ZERNIO_API_URL || 'https://zernio.com/api/v1').replace(/\/$/, '');
const SIMULADO = process.env.ZERNIO_MODE === 'simulado';
if (SIMULADO && process.env.NODE_ENV === 'production') {
  console.error('[zernio] ZERNIO_MODE=simulado no se puede usar en producción');
  process.exit(1);
}

export const zernioConfig = {
  hasApiKey: !!ZERNIO_API_KEY || SIMULADO,
  simulado: SIMULADO,
  hasWebhookSecret: !!ZERNIO_WEBHOOK_SECRET,
  apiUrl: ZERNIO_API_URL,
};

export class ZernioError extends Error {
  constructor(status, body, message) {
    super(message || `Zernio ${status}`);
    this.status = status;
    this.body = body;
    this.code = body?.code ?? null;
  }
}

// ─── Modo simulado ────────────────────────────────────────────────────────────

/** Plantillas que "ya estaban aprobadas" en la cuenta simulada (para probar en local). */
const PLANTILLAS_SIM = () => [
  { id: 'simtpl1', name: 'seguimiento', language: 'es_AR', status: 'APPROVED', category: 'UTILITY', components: [{ type: 'BODY', text: 'Hola {{1}}, ¿cómo estás? Te escribo por lo que hablamos. ¿Seguimos?' }] },
  { id: 'simtpl2', name: 'recordatorio_turno', language: 'es_AR', status: 'APPROVED', category: 'UTILITY', components: [{ type: 'BODY', text: 'Hola {{1}}, te recordamos tu turno de {{2}} el {{3}} en {{4}}. Si no podés venir, cancelalo desde este link: {{5}} ¡Te esperamos!' }] },
];
const _sim = { enviados: [], fallarEnvios: 0, perderRespuestas: 0, cuentas: [], perfiles: [], conversaciones: new Map(), webhooks: [], plantillas: PLANTILLAS_SIM(), porClave: new Map() };
const idSim = () => crypto.randomBytes(12).toString('hex');

/** Solo pruebas: lo que se "mandó" por el Zernio simulado. */
export const _enviadosSimulados = () => _sim.enviados;
/** Solo pruebas: los próximos n envíos fallan (como un 500 de Zernio). */
export function _fallarEnviosZernio(n) {
  _sim.fallarEnvios = n;
}
/**
 * Solo pruebas (AU-22): los próximos n envíos llegan a Zernio y salen, pero la
 * respuesta se pierde en el camino (como un corte de red): quien mandó ve un
 * error aunque el mensaje salió.
 */
export function _perderRespuestasZernio(n) {
  _sim.perderRespuestas = n;
}
/** Solo pruebas y local: cuentas conectadas del Zernio simulado. */
export function _simularZernio({ cuentas = [], webhooks = [], perfiles = [] } = {}) {
  _sim.cuentas = cuentas;
  _sim.perfiles = perfiles;
  _sim.webhooks = webhooks;
  _sim.enviados = [];
  _sim.conversaciones = new Map();
  _sim.plantillas = PLANTILLAS_SIM();
  _sim.porClave = new Map();
}
/** Solo pruebas: las plantillas del Zernio simulado (para cambiarles el estado). */
export const _plantillasSimuladas = () => _sim.plantillas;
/** Solo pruebas: los perfiles del Zernio simulado. */
export const _perfilesSimulados = () => _sim.perfiles;
/** Solo pruebas: las cuentas del Zernio simulado. */
export const _cuentasSimuladas = () => _sim.cuentas;
/** Solo pruebas: los webhooks registrados en el Zernio simulado. */
export const _webhooksSimulados = () => _sim.webhooks;

/**
 * Local (Zernio simulado): la "ventana de Meta" es una página de la API
 * (/dev/zernio/conectar) que conecta una cuenta de mentira al perfil y vuelve
 * al CRM. Nunca existe en producción (ZERNIO_MODE=simulado está prohibido).
 */
export function _conectarSimulada({ plataforma, perfilId }) {
  const n = String(_sim.cuentas.length + 1).padStart(2, '0');
  const cuenta = {
    _id: `sim${idSim()}`,
    platform: plataforma,
    profileId: { _id: perfilId },
    username: plataforma === 'whatsapp' ? `+54 9 11 5555-00${n}` : `negocio.prueba${n}`,
    displayName: plataforma === 'whatsapp' ? `WhatsApp de prueba ${n}` : `Cuenta de prueba ${n}`,
    isActive: true,
  };
  _sim.cuentas.push(cuenta);
  return cuenta;
}
const perfilDe = (c) => (typeof c.profileId === 'object' ? c.profileId?._id : c.profileId) ?? null;

function simular(path, method, body, idempotencia = null) {
  console.log(`[zernio simulado] ${method} ${path}`);
  // Como Zernio (AU-22): la misma clave de idempotencia devuelve lo mismo sin volver a mandar
  if (idempotencia && _sim.porClave.has(idempotencia)) return _sim.porClave.get(idempotencia);
  const r = simularUna(path, method, body);
  if (idempotencia && method === 'POST') _sim.porClave.set(idempotencia, r);
  if (_sim.perderRespuestas > 0 && method === 'POST' && path.startsWith('/inbox/conversations') && r?.data?.messageId) {
    _sim.perderRespuestas--;
    throw new ZernioError(504, null, 'Zernio 504: se cortó la respuesta (simulado)');
  }
  return r;
}

function simularUna(path, method, body) {
  const ruta = path.split('?')[0];
  if (ruta === '/profiles' && method === 'POST') {
    // Como Zernio: dos perfiles no pueden llamarse igual
    const ya = _sim.perfiles.find((x) => x.name === body?.name);
    if (ya) throw new ZernioError(409, { error: 'A profile with this name already exists', code: 'profile_name_conflict', details: { existingProfileId: ya._id } }, 'A profile with this name already exists');
    const perfil = { _id: `simpf${idSim()}`, name: body?.name };
    _sim.perfiles.push(perfil);
    return { profile: perfil };
  }
  if (ruta.startsWith('/profiles/')) {
    const perfil = _sim.perfiles.find((x) => x._id === ruta.split('/')[2]);
    if (!perfil) throw new ZernioError(404, { error: 'Profile not found' }, 'Zernio 404 (simulado)');
    if (method === 'GET') return { profile: perfil };
    if (method === 'PUT') {
      const ya = _sim.perfiles.find((x) => x.name === body?.name && x !== perfil);
      if (ya) throw new ZernioError(409, { error: 'A profile with this name already exists', code: 'profile_name_conflict' }, 'A profile with this name already exists');
      if (body?.name) perfil.name = body.name;
      return { profile: perfil };
    }
  }
  if (ruta.startsWith('/accounts/') && method === 'PATCH') {
    const cuenta = _sim.cuentas.find((x) => x._id === ruta.split('/')[2]);
    if (!cuenta) throw new ZernioError(404, { error: 'Account not found' }, 'Zernio 404 (simulado)');
    if (body?.profileId) cuenta.profileId = { _id: body.profileId };
    return { account: cuenta };
  }
  if (ruta.startsWith('/connect/') && method === 'GET') {
    const q = new URLSearchParams(path.split('?')[1] ?? '');
    q.set('plataforma', ruta.split('/')[2]);
    const base = (process.env.API_PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
    return { authUrl: `${base}/dev/zernio/conectar?${q}`, state: idSim() };
  }
  if (ruta === '/accounts' && method === 'GET') {
    // Como Zernio: filtra por red y por perfil si se piden
    const q = new URLSearchParams(path.split('?')[1] ?? '');
    const red = q.get('platform');
    const perfil = q.get('profileId');
    return { accounts: _sim.cuentas.filter((c) => (!red || c.platform === red) && (!perfil || !perfilDe(c) || perfilDe(c) === perfil)) };
  }
  if (ruta.startsWith('/accounts/') && method === 'DELETE') return { success: true };
  if (ruta === '/webhooks/settings') {
    if (method === 'GET') return { webhooks: _sim.webhooks };
    if (method === 'POST') {
      const w = { _id: `simwh${idSim()}`, name: body?.name, url: body?.url, events: body?.events ?? [], isActive: true };
      _sim.webhooks.push(w);
      return { success: true, webhook: w };
    }
    if (method === 'PUT') {
      const w = _sim.webhooks.find((x) => x._id === body?.webhookId);
      if (!w) throw new ZernioError(404, { error: 'Webhook not found' }, 'Zernio 404 (simulado)');
      Object.assign(w, Object.fromEntries(Object.entries({ url: body.url, events: body.events, isActive: body.isActive, name: body.name }).filter(([, v]) => v !== undefined)));
      return { success: true, webhook: w };
    }
  }
  if (ruta === '/whatsapp/templates' && method === 'GET') return { templates: _sim.plantillas };
  if (ruta === '/whatsapp/templates' && method === 'POST') {
    // Igual que Zernio de verdad: el tipo de cada parte va en minúsculas (CV-92)
    const tipos = ['header', 'body', 'footer', 'buttons', 'limited_time_offer', 'carousel'];
    const mal = (body?.components ?? []).findIndex((c) => !tipos.includes(c?.type));
    if (mal >= 0) throw new ZernioError(400, { error: "Invalid discriminator value. Expected 'header' | 'body' | 'footer' | 'buttons' | 'limited_time_offer' | 'carousel'", code: 'invalid_field_value', param: `components.${mal}.type` }, 'Zernio 400 (simulado)');
    const p = { id: `simtpl${idSim()}`, name: body?.name, language: body?.language, status: 'PENDING', category: body?.category, components: body?.components ?? [] };
    _sim.plantillas.push(p);
    return { template: p };
  }
  if (ruta.startsWith('/inbox/comments/')) {
    const partes = ruta.split('/'); // ['', 'inbox', 'comments', post, comment?, 'private-reply'|'hide']
    _sim.enviados.push({ comentario: true, ruta, ...body });
    if (partes[5] === 'private-reply') return { status: 'success', messageId: `mid.SIM${idSim()}`, commentId: partes[4] };
    if (partes[5] === 'hide') return { status: 'success', commentId: partes[4], hidden: method === 'POST' };
    if (partes[5] === 'like') return { status: 'success', commentId: partes[4], liked: method === 'POST' };
    return { status: 'success', commentId: `simcom${idSim()}` };
  }
  // CV-184: reacciones (poner con POST, sacar con DELETE)
  if (ruta.startsWith('/inbox/conversations') && ruta.endsWith('/reactions')) {
    const partes = ruta.split('/'); // ['', 'inbox', 'conversations', conv, 'messages', msg, 'reactions']
    _sim.enviados.push({ reaccion: true, conversationId: partes[3], messageId: decodeURIComponent(partes[5]), emoji: method === 'DELETE' ? null : body?.emoji ?? null, accountId: body?.accountId ?? null });
    return { success: true, messageId: partes[5], platformMessageId: partes[5] };
  }
  if (ruta.startsWith('/inbox/conversations') && method === 'POST') {
    if (_sim.fallarEnvios > 0) {
      _sim.fallarEnvios--;
      throw new ZernioError(500, { error: 'falla simulada' }, 'Zernio 500 (simulado)');
    }
    const partes = ruta.split('/'); // ['', 'inbox', 'conversations', id?, 'messages'|'read']
    if (partes[4] === 'read') return { success: true };
    let conversationId = partes[3] ?? null;
    if (!conversationId) {
      const clave = `${body?.accountId}:${body?.participantId}`;
      conversationId = _sim.conversaciones.get(clave) ?? `simconv${idSim()}`;
      _sim.conversaciones.set(clave, conversationId);
    }
    const messageId = `wamid.SIMZERNIO${idSim()}`;
    _sim.enviados.push({ conversationId, ...body });
    return { success: true, simulado: true, data: { messageId, conversationId, participantId: body?.participantId } };
  }
  return {};
}

// ─── HTTP ─────────────────────────────────────────────────────────────────────

// AU-37: un pedido a Zernio nunca queda colgado (si no contesta, falla y se reintenta con su clave)
const ESPERA_MS = Number(process.env.ZERNIO_ESPERA_MS) || 20_000;
const ESPERA_ARCHIVO_MS = 60_000;

/** fetch con tiempo máximo: si se pasa, un ZernioError 504 (como cualquier falla del proveedor). */
async function conTiempo(url, opciones, ms) {
  try {
    return await fetch(url, { ...opciones, signal: AbortSignal.timeout(ms) });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') throw new ZernioError(504, null, `Zernio no contestó en ${Math.round(ms / 1000)} segundos`);
    throw err;
  }
}

async function zernioFetch(path, { method = 'GET', body, query, form, idempotencia } = {}) {
  const qs = query && Object.keys(query).length ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v != null))}` : '';
  if (SIMULADO) return simular(`${path}${qs}`, method, form ? Object.fromEntries(form.entries()) : body, idempotencia);
  if (!ZERNIO_API_KEY) throw new ZernioError(503, null, 'ZERNIO_API_KEY no configurada');
  const r = await conTiempo(`${ZERNIO_API_URL}${path}${qs}`, {
    method,
    headers: {
      Authorization: `Bearer ${ZERNIO_API_KEY}`,
      Accept: 'application/json',
      ...(form ? {} : { 'Content-Type': 'application/json' }),
      ...(idempotencia ? { 'Idempotency-Key': idempotencia } : {}),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  }, ESPERA_MS);
  const text = await r.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!r.ok) {
    console.error(`[zernio] ${method} ${path} → ${r.status}`, text.slice(0, 300));
    throw new ZernioError(r.status, data, data?.error || `Zernio ${r.status}`);
  }
  return data;
}

// ─── Perfiles y conexión ──────────────────────────────────────────────────────

/** Perfil nuevo (uno por empresa). Devuelve su id. Si el nombre ya existe, ZernioError 409 profile_name_conflict. */
export async function crearPerfil({ nombre }) {
  const r = await zernioFetch('/profiles', { method: 'POST', body: { name: String(nombre).slice(0, 100) } });
  return r?.profile?._id ?? null;
}

/** El perfil, o null si ya no existe (se borró desde el panel de Zernio). */
export async function obtenerPerfil(perfilId) {
  try {
    const r = await zernioFetch(`/profiles/${encodeURIComponent(perfilId)}`);
    return r?.profile ?? null;
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

/** Cambia el nombre del perfil (cuando la empresa cambia el suyo). */
export async function renombrarPerfil(perfilId, nombre) {
  await zernioFetch(`/profiles/${encodeURIComponent(perfilId)}`, { method: 'PUT', body: { name: String(nombre).slice(0, 100) } });
}

/** Pasa una cuenta conectada a otro perfil: sigue conectada y con el mismo id. */
export async function moverCuentaAPerfil(accountId, perfilId) {
  await zernioFetch(`/accounts/${encodeURIComponent(accountId)}`, { method: 'PATCH', body: { profileId: perfilId } });
}

/**
 * Link a la ventana oficial para conectar una cuenta (whatsapp, instagram,
 * facebook) al perfil. Instagram entra con "Instagram Login" y queda directo;
 * Facebook pasa por la elección de la página (la muestra Zernio).
 */
export async function linkDeConexionPara({ plataforma, perfilId, redirectUrl, soloApi = false, coexistencia = false }) {
  if (plataforma === 'whatsapp') return linkDeConexion({ perfilId, redirectUrl, soloApi, coexistencia });
  const r = await zernioFetch(`/connect/${encodeURIComponent(plataforma)}`, { query: { profileId: perfilId, redirect_url: redirectUrl } });
  return r?.authUrl ?? null;
}

/** Saca una cuenta de Zernio (deja de recibir y mandar por ahí). */
export async function desconectarCuenta(accountId) {
  await zernioFetch(`/accounts/${encodeURIComponent(accountId)}`, { method: 'DELETE' });
}

// ─── Comentarios (Instagram y Facebook) ──────────────────────────────────────

/** Respuesta pública a un comentario (queda debajo, en la publicación). */
export async function responderComentario({ postId, commentId, accountId, texto }) {
  return zernioFetch(`/inbox/comments/${encodeURIComponent(postId)}`, { method: 'POST', body: { accountId, message: texto, commentId } });
}

/** Mensaje privado a quien comentó (Meta deja uno solo por comentario). */
export async function respuestaPrivada({ postId, commentId, accountId, texto }) {
  return zernioFetch(`/inbox/comments/${encodeURIComponent(postId)}/${encodeURIComponent(commentId)}/private-reply`, { method: 'POST', body: { accountId, message: texto } });
}

/** CV-184: "Me gusta" a un comentario (o lo saca). En Instagram, Meta todavía lo limita. */
export async function meGustaComentario({ postId, commentId, accountId, gusta = true }) {
  const ruta = `/inbox/comments/${encodeURIComponent(postId)}/${encodeURIComponent(commentId)}/like`;
  return gusta ? zernioFetch(ruta, { method: 'POST', body: { accountId } }) : zernioFetch(ruta, { method: 'DELETE', query: { accountId } });
}

/** Oculta (o vuelve a mostrar) un comentario: solo lo ven quien lo escribió y la cuenta. */
export async function ocultarComentario({ postId, commentId, accountId, ocultar = true }) {
  const ruta = `/inbox/comments/${encodeURIComponent(postId)}/${encodeURIComponent(commentId)}/hide`;
  return ocultar ? zernioFetch(ruta, { method: 'POST', body: { accountId } }) : zernioFetch(ruta, { method: 'DELETE', query: { accountId } });
}

/**
 * Link a la ventana oficial de Meta para conectar un WhatsApp al perfil.
 * Al terminar, Meta vuelve a redirectUrl con ?connected=whatsapp&accountId=…
 * (o con ?error=…). Si la cuenta de Meta tiene varios números, Zernio muestra
 * su selector (con su logo). Para evitarlo está headless=true, pero entonces
 * el CRM tiene que mostrar el suyo (step=select_phone_number): pantalla Canales.
 */
export async function linkDeConexion({ perfilId, redirectUrl, soloApi = false, coexistencia = false }) {
  // 06/10: el modo elegido en Canales va explícito ('api' = solo por el CRM; 'business_app' = sigue en la
  // app del celular, con el código para escanear). Sin modo, Meta deja elegir en su ventana.
  const onboarding = soloApi ? 'api' : coexistencia ? 'business_app' : null;
  const r = await zernioFetch('/connect/whatsapp', {
    query: { profileId: perfilId, redirect_url: redirectUrl, ...(onboarding ? { onboarding } : {}) },
  });
  return r?.authUrl ?? null;
}

/** Cuentas conectadas (de un perfil, si se pide). */
export async function listarCuentas({ perfilId = null, plataforma = 'whatsapp' } = {}) {
  const r = await zernioFetch('/accounts', { query: { platform: plataforma, profileId: perfilId } });
  return r?.accounts ?? [];
}

/** Todas las cuentas conectadas en Zernio, de todos los perfiles y redes. */
export async function listarTodasLasCuentas() {
  const r = await zernioFetch('/accounts');
  // Una respuesta con otra forma no es "no hay cuentas": quien la usa podría desconectar todo
  if (!Array.isArray(r?.accounts)) throw new ZernioError(502, r, 'Zernio devolvió la lista de cuentas con otra forma');
  return r.accounts;
}

// ─── Webhooks ─────────────────────────────────────────────────────────────────

export async function listarWebhooks() {
  const r = await zernioFetch('/webhooks/settings');
  return r?.webhooks ?? [];
}

export async function crearWebhook({ nombre, url, eventos, secreto }) {
  const r = await zernioFetch('/webhooks/settings', { method: 'POST', body: { name: nombre, url, events: eventos, secret: secreto } });
  return r?.webhook ?? null;
}

export async function actualizarWebhook(webhookId, { url, eventos, secreto }) {
  const r = await zernioFetch('/webhooks/settings', { method: 'PUT', body: { webhookId, url, events: eventos, secret: secreto, isActive: true } });
  return r?.webhook ?? null;
}

// ─── Mensajes ─────────────────────────────────────────────────────────────────

/** Plantilla aprobada: abre (o reusa) la conversación. Devuelve { messageId, conversationId }. */
export async function mandarPlantilla({ accountId, telefono, nombre, idioma, parametros = [], idempotencia = null }) {
  const r = await zernioFetch('/inbox/conversations', {
    method: 'POST',
    body: { accountId, participantId: soloDigitos(telefono), templateName: nombre, templateLanguage: idioma, templateParams: parametros },
    idempotencia,
  });
  return { ...(r?.data ?? {}), simulado: !!r?.simulado };
}

// ─── Plantillas de WhatsApp ───────────────────────────────────────────────────

/** Plantillas de la cuenta de WhatsApp Business de esa cuenta (todas: también las que no están aprobadas). */
export async function listarPlantillasWhatsapp({ accountId, todas = false }) {
  const r = await zernioFetch('/whatsapp/templates', { query: { accountId } });
  const lista = r?.templates ?? r?.data ?? [];
  return todas ? lista : lista.filter((p) => p.status === 'APPROVED');
}

/** Pide una plantilla nueva: queda en revisión de Meta. */
export async function crearPlantillaWhatsapp({ accountId, nombre, categoria, idioma = 'es_AR', texto, ejemplos = [] }) {
  // CV-92: Zernio pide el tipo en minúsculas ('body'); con 'BODY' rechazaba todas con 400 "Invalid discriminator value"
  const cuerpo = { type: 'body', text: texto, ...(ejemplos.length ? { example: { body_text: [ejemplos] } } : {}) };
  return zernioFetch('/whatsapp/templates', { method: 'POST', body: { accountId, name: nombre, category: categoria, language: idioma, components: [cuerpo] } });
}

/** Mensaje dentro de una conversación (texto, archivo por URL, botones…). */
export async function mandarEnConversacion(conversationId, cuerpo, { idempotencia = null } = {}) {
  const r = await zernioFetch(`/inbox/conversations/${encodeURIComponent(conversationId)}/messages`, { method: 'POST', body: cuerpo, idempotencia });
  return { ...(r?.data ?? {}), simulado: !!r?.simulado };
}

/** Archivo subido directo (multipart, hasta 25 MB). tipo: image | video | audio | file. */
export async function mandarArchivo(conversationId, { accountId, buffer, mime, nombre, tipo, pie = null, voz = false, idempotencia = null }) {
  const form = new FormData();
  form.append('accountId', accountId);
  form.append('attachment', new Blob([buffer], { type: mime }), nombre);
  form.append('attachmentType', tipo);
  if (pie) form.append('message', pie);
  if (tipo === 'file' && nombre) form.append('attachmentName', nombre);
  if (voz) form.append('voiceNote', 'true');
  const r = await zernioFetch(`/inbox/conversations/${encodeURIComponent(conversationId)}/messages`, { method: 'POST', form, idempotencia });
  return { ...(r?.data ?? {}), simulado: !!r?.simulado };
}

/** Tildes azules (en coexistencia no hacen nada: los maneja el celular). */
export async function marcarLeida(conversationId, { accountId }) {
  await zernioFetch(`/inbox/conversations/${encodeURIComponent(conversationId)}/read`, { method: 'POST', body: { accountId } });
}

/**
 * CV-184: reacciona a un mensaje (emoji) o saca la reacción (emoji null).
 * `messageId` puede ser el id de la plataforma (wamid, mid) o el de Zernio.
 */
export async function reaccionarMensaje(conversationId, messageId, { accountId, emoji }) {
  const ruta = `/inbox/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reactions`;
  if (emoji) return zernioFetch(ruta, { method: 'POST', body: { accountId, emoji } });
  return zernioFetch(ruta, { method: 'DELETE', query: { accountId } });
}

/** Busca la conversación de un teléfono en una cuenta (cuando no la tenemos guardada). */
export async function buscarConversacion({ accountId, telefono }) {
  const buscado = soloDigitos(telefono);
  let cursor = null;
  for (let pagina = 0; pagina < 10; pagina++) {
    const r = await zernioFetch('/inbox/conversations', { query: { accountId, limit: '100', cursor } });
    const hallada = (r?.data ?? []).find((c) => soloDigitos(c.participantId) === buscado);
    if (hallada) return hallada.id ?? hallada._id ?? null;
    cursor = r?.pagination?.nextCursor ?? null;
    if (!cursor) break;
  }
  return null;
}

/**
 * Baja un archivo que entró por WhatsApp. La URL es de Zernio y pide la clave;
 * hay que bajarlo apenas llega el webhook (Meta lo borra después).
 */
export async function bajarMedia(url) {
  const u = new URL(url, ZERNIO_API_URL);
  const base = new URL(ZERNIO_API_URL);
  if (u.protocol !== 'https:' || u.host !== base.host) throw new ZernioError(400, null, 'URL de archivo que no es de Zernio');
  if (SIMULADO) return { buffer: Buffer.from('simulado'), mime: 'application/octet-stream' };
  const r = await conTiempo(u, { headers: { Authorization: `Bearer ${ZERNIO_API_KEY}` } }, ESPERA_ARCHIVO_MS);
  if (!r.ok) throw new ZernioError(r.status, null, `No se pudo bajar el archivo (${r.status})`);
  return { buffer: Buffer.from(await r.arrayBuffer()), mime: r.headers.get('content-type') || 'application/octet-stream' };
}

// ─── Webhooks ─────────────────────────────────────────────────────────────────

/** Firma del webhook: HMAC-SHA256 hex del cuerpo crudo. */
export function verificarFirma(firma, cuerpoCrudo, secreto = ZERNIO_WEBHOOK_SECRET) {
  if (!secreto) return { valid: false, reason: 'sin secreto' };
  if (!firma) return { valid: false, reason: 'sin firma' };
  const esperada = crypto.createHmac('sha256', secreto).update(cuerpoCrudo).digest('hex');
  const a = Buffer.from(esperada);
  const b = Buffer.from(String(firma).trim().toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? { valid: true } : { valid: false, reason: 'no coincide' };
}

const soloDigitos = (t) => String(t ?? '').replace(/\D/g, '');
