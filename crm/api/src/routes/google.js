import { urlDeVuelta } from '../config.js';
import { listEvents as gcalListEvents } from '../lib/google-calendar.js';
import { buildAuthUrl as googleBuildAuthUrl, clasificarErrorGoogle, disconnect as googleDisconnect, exchangeCodeForTokens as googleExchangeCode, getGoogleIntegration, googleConfigStatus, saveGoogleIntegration } from '../lib/google-oauth.js';
import { requireRole, wsId, wsModule } from '../auth.js';
import { supabase } from '../db.js';
import { randomBytes } from 'node:crypto';
import { json, readBody } from '../lib/http.js';
import { signOAuthState, verifyOAuthState } from '../lib/oauth-state.js';
import { noIncluido } from '../services/planes.js';


// ─── Google OAuth + Calendar ─────────────────────────────────────────────────

/**
 * Auditoría 05/10 (alto 6), decisión de Maxi del 06/10: al volver de Google la
 * conexión no se guarda sola. Queda pendiente 10 minutos, de un solo uso y
 * atada a quien la pidió y a su empresa; se guarda recién cuando esa persona,
 * con su sesión, toca "Sí, conectar" en la app. Si el link de Google lo abre
 * otra persona, no puede conectar su cuenta en la empresa de quien lo pidió.
 */
const PENDIENTE_MS = 10 * 60_000;
const pendientes = new Map(); // id → { uid, workspaceId, moduleKey, tokens, email, vence }
function guardarPendiente(datos) {
  const ahora = Date.now();
  for (const [k, v] of pendientes) if (v.vence < ahora) pendientes.delete(k);
  const id = randomBytes(18).toString('base64url');
  pendientes.set(id, { ...datos, vence: ahora + PENDIENTE_MS });
  return id;
}
export const _pendientesGoogle = pendientes;

/**
 * GET /api/integrations/google/auth-url
 *
 * Devuelve la URL del consent screen para que el frontend la abra en una
 * pestaña/popup. Después del consent, Google redirige al CALLBACK con `code`
 * y `state` en query params.
 */
export const handleGoogleAuthUrl = async (_req, res, _params, url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  // CV-49: el plan Gratis no incluye Google Calendar
  if (await noIncluido(res, json, wsId(user), 'google_calendar')) return;
  if (!googleConfigStatus().configured) {
    return json(res, 400, { ok: false, error: 'Google OAuth no configurado en el server' });
  }
  const clientOrigin = url.searchParams.get('origin') || '';
  const state = signOAuthState({ workspaceId: wsId(user), moduleKey: wsModule(user), origin: clientOrigin, uid: user.uid, proposito: 'google' });
  const googleUrl = googleBuildAuthUrl(state);
  json(res, 200, { ok: true, url: googleUrl });
};


/**
 * GET /api/integrations/google/callback?code=...&state=...
 *
 * Google redirige acá después del consent. SIN Firebase auth (es una
 * redirección del navegador del usuario, no una API call autenticada).
 * Validamos `state` para asegurar que el flujo se inició desde este server.
 *
 * Al finalizar, redirige al admin con ?google=connected o ?google=error.
 */
/**
 * POST /api/integrations/google/confirmar { pendiente } — "Sí, conectar": la
 * misma persona que pidió conectar Google, en la misma empresa, la confirma.
 */
export const handleGoogleConfirmar = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const body = await readBody(req);
  const id = typeof body?.pendiente === 'string' ? body.pendiente : '';
  const p = id ? pendientes.get(id) : null;
  // De un solo uso: se saca aunque no sea de esta persona (un link reenviado no sirve dos veces)
  if (p) pendientes.delete(id);
  if (!p || p.vence < Date.now()) return json(res, 410, { ok: false, code: 'google_vencida', error: 'La conexión con Google venció. Volvé a tocar "Conectar Google Calendar".' });
  if (p.uid !== user.uid || p.workspaceId !== wsId(user)) {
    console.warn('[google] confirmación de otra persona o empresa: no se conecta');
    return json(res, 403, { ok: false, code: 'google_ajena', error: 'Esta conexión con Google no la empezaste vos. Volvé a tocar "Conectar Google Calendar".' });
  }
  await saveGoogleIntegration(supabase, p.workspaceId, { tokens: p.tokens, email: p.email, moduleKey: p.moduleKey });
  json(res, 200, { ok: true, email: p.email });
};

export const handleGoogleCallback = async (_req, res, _params, url) => {
  const code  = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  
  const verified = verifyOAuthState(state, { proposito: 'google' });
  const adminUrl = urlDeVuelta(verified?.origin);

  if (!verified) {
    res.writeHead(302, { Location: `${adminUrl}/crm/ajustes?seccion=conexiones&google=invalid_state` });
    return res.end();
  }
  // Google volvió con un error (la app no verificada, la cuenta no autorizada o se canceló)
  const errorGoogle = url.searchParams.get('error');
  if (errorGoogle) {
    const tipo = clasificarErrorGoogle(errorGoogle);
    res.writeHead(302, { Location: `${adminUrl}/crm/ajustes?seccion=conexiones&google=${tipo === 'otro' ? 'error' : tipo}` });
    return res.end();
  }
  if (!code) {
    res.writeHead(302, { Location: `${adminUrl}/crm/ajustes?seccion=conexiones&google=missing_code` });
    return res.end();
  }

  try {
    // Sin quién lo pidió (un link viejo, de antes de este cambio) no se conecta: se vuelve a empezar
    if (!verified.uid) {
      res.writeHead(302, { Location: `${adminUrl}/crm/ajustes?seccion=conexiones&google=invalid_state` });
      return res.end();
    }
    const { tokens, email } = await googleExchangeCode(code);
    const pendiente = guardarPendiente({ uid: verified.uid, workspaceId: verified.workspaceId, moduleKey: verified.moduleKey, tokens, email });
    res.writeHead(302, { Location: `${adminUrl}/crm/ajustes?seccion=conexiones&google=confirmar&pendiente=${encodeURIComponent(pendiente)}&email=${encodeURIComponent(email)}` });
    res.end();
  } catch (err) {
    console.error('[google callback error]', err.message);
    const tipo = clasificarErrorGoogle(err);
    res.writeHead(302, { Location: `${adminUrl}/crm/ajustes?seccion=conexiones&google=${tipo === 'no_autorizada' ? 'no_autorizada' : 'error'}` });
    res.end();
  }
};


/**
 * GET /api/integrations/google/status
 *
 * Devuelve si la integración está conectada y con qué email.
 * No exponemos tokens al frontend.
 */
export const handleGoogleStatus = async (_req, res, _params, _url, user) => {
  const r = await getGoogleIntegration(supabase, wsId(user), wsModule(user));
  // vencida: estaba conectada y Google cortó la conexión (hay que volver a conectar)
  if (!r.ok) return json(res, 200, { ok: true, connected: false, ...(r.error === 'vencida' ? { vencida: true, vencida_at: r.vencida_at } : {}) });
  json(res, 200, {
    ok: true,
    connected:       true,
    email:           r.config.email,
    scope:           r.config.scope,
    connected_at_ms: r.config.connected_at_ms,
  });
};


/**
 * DELETE /api/integrations/google
 */
export const handleGoogleDisconnect = async (_req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  await googleDisconnect(supabase, wsId(user), wsModule(user));
  json(res, 200, { ok: true });
};


// ─── Calendar API (proxy a Google) ─────────────────────────────────────────

/**
 * GET /api/calendar/events?start=ISO&end=ISO&q=texto
 *
 * Lee eventos directo de Google Calendar (en vivo, sin caché en Supabase).
 * Si el access_token expiró, google-oauth refresca automáticamente.
 */
/** Errores de Google Calendar → respuestas claras para la app. */
function errorGoogle(res, err) {
  const msg = String(err?.message || '');
  if (msg.startsWith('Google no conectado: vencida')) {
    return json(res, 409, { ok: false, code: 'google_vencido', error: 'Google Calendar se desconectó (Google corta la conexión cada tanto). Volvé a conectarlo en Configuración → Conexiones.' });
  }
  if (msg.startsWith('Google no conectado')) {
    return json(res, 409, { ok: false, code: 'google_not_connected', error: 'Conectá Google Calendar en Configuración para usar la agenda.' });
  }
  if (/Invalid time value|Invalid Date/i.test(msg)) {
    return json(res, 400, { ok: false, error: 'Fecha u hora inválida.' });
  }
  console.error('[google calendar]', msg);
  return json(res, 502, { ok: false, error: 'Google Calendar no respondió. Probá de nuevo en un rato.' });
}

export const handleListCalendarEvents = async (_req, res, _params, url, user) => {
  const start = url.searchParams.get('start');
  const end   = url.searchParams.get('end');
  const q     = url.searchParams.get('q');

  if (!start || !end) {
    return json(res, 400, { ok: false, error: 'Faltan query params "start" y "end" (ISO 8601)' });
  }

  try {
    const events = await gcalListEvents(supabase, wsId(user), { timeMin: start, timeMax: end, q }, wsModule(user));
    json(res, 200, { ok: true, events });
  } catch (err) {
    errorGoogle(res, err);
  }
};





export const rutas = [
  ['GET', '/api/integrations/google/auth-url', handleGoogleAuthUrl],
  ['GET', '/api/integrations/google/status', handleGoogleStatus],
  ['POST', '/api/integrations/google/confirmar', handleGoogleConfirmar],
  ['DELETE', '/api/integrations/google', handleGoogleDisconnect],
  ['GET', '/api/calendar/events', handleListCalendarEvents],
];
