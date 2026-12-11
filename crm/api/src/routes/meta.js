import { MARCA, urlDeVuelta } from '../config.js';
import { instagramActivo, parseWebhookPayload as metaParseWebhook, perfilDe as igPerfilDe, verifyWebhookSignature as metaVerifySignature } from '../lib/instagram.js';
import { buildAuthUrl as metaBuildAuthUrl, disconnect as metaDisconnect, exchangeCodeForUserToken as metaExchangeCode, getInstagramAccount as metaGetIgAccount, getIntegration as metaGetIntegration, listPages as metaListPages, metaConfigStatus, saveIntegration as metaSaveIntegration, subscribePageToApp as metaSubscribePage } from '../lib/meta-oauth.js';
import { requireRole, wsId, wsModule } from '../auth.js';
import { supabase } from '../db.js';
import { randomBytes } from 'node:crypto';
import { json, readBody, readRawBody } from '../lib/http.js';
import { signOAuthState, verifyOAuthState } from '../lib/oauth-state.js';
import { avisarCambio } from '../services/tiempo-real.js';


// ─── Meta (Facebook Login → Instagram) ──────────────────────────────────────

/**
 * Auditoría del 08/12 (pista 4): al volver de Meta la conexión no se guarda sola, igual que
 * la de Google desde el 06/10 (routes/google.js). Queda pendiente 10 minutos, de un solo uso
 * y atada a quien la pidió y a su empresa; se guarda recién cuando esa persona, con su sesión,
 * la confirma. Si el link de Meta lo aprueba otra persona, su página y su Instagram no quedan
 * conectados en la empresa de quien armó el link. Vive en la memoria del proceso: si la API
 * se reinicia en esos minutos, hay que volver a empezar.
 */
const PENDIENTE_MS = 10 * 60_000;
const pendientes = new Map(); // id → { uid, workspaceId, conexion, vence }
function guardarPendiente(datos) {
  const ahora = Date.now();
  for (const [k, v] of pendientes) if (v.vence < ahora) pendientes.delete(k);
  const id = randomBytes(18).toString('base64url');
  pendientes.set(id, { ...datos, vence: ahora + PENDIENTE_MS });
  return id;
}

/**
 * GET /api/integrations/meta/auth-url — devuelve la URL del FB Login dialog.
 */
export const handleMetaAuthUrl = async (_req, res, _params, url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  if (!instagramActivo()) {
    return json(res, 409, { ok: false, error: `Instagram se habilita cuando Meta apruebe la app de ${MARCA.nombreCorto}. Te avisamos.` });
  }
  if (!metaConfigStatus().configured) {
    return json(res, 400, { ok: false, error: 'Meta OAuth no configurado en el server' });
  }
  const clientOrigin = url.searchParams.get('origin') || '';
  const state = signOAuthState({ workspaceId: wsId(user), moduleKey: wsModule(user), origin: clientOrigin, uid: user.uid, proposito: 'meta' });
  const metaUrl = metaBuildAuthUrl(state);
  json(res, 200, { ok: true, url: metaUrl });
};


/**
 * GET /api/integrations/meta/callback?code=...&state=... — sin Firebase auth.
 *
 * Después de la autorización, Meta redirige acá. Intercambiamos code → tokens y
 * elegimos la primera page con IG vinculada (single-tenant simple). No se guarda
 * ni se suscribe nada todavía: queda pendiente hasta que quien pidió conectar la
 * confirme con su sesión (handleMetaConfirmar).
 *
 * Si el usuario tiene varias pages con IG, hoy elegimos la primera. Cuando vayamos
 * multi-page habrá que mostrar un picker.
 */
export const handleMetaCallback = async (_req, res, _params, url) => {
  const code     = url.searchParams.get('code');
  const state    = url.searchParams.get('state');
  
  // Auditoría 14/10: solo un permiso firmado para Meta (antes servía el de Google) y solo con
  // Instagram por Meta habilitado (antes el regreso andaba aunque estuviera apagado)
  const verified = verifyOAuthState(state, { proposito: 'meta' });
  const adminUrl = urlDeVuelta(verified?.origin);
  const redirectBase = `${adminUrl}/crm/ajustes?seccion=conexiones`;

  if (!instagramActivo()) {
    res.writeHead(302, { Location: `${redirectBase}&meta=error&message=${encodeURIComponent('Instagram todavía no está habilitado')}` });
    return res.end();
  }
  // Sin quién lo pidió (un link viejo) tampoco se conecta: se vuelve a empezar
  if (!verified?.uid) {
    res.writeHead(302, { Location: `${redirectBase}&meta=invalid_state` });
    return res.end();
  }
  if (!code) {
    res.writeHead(302, { Location: `${redirectBase}&meta=missing_code` });
    return res.end();
  }

  try {
    const { accessToken, expiresIn } = await metaExchangeCode(code);
    const pages = await metaListPages(accessToken);
    if (pages.length === 0) {
      res.writeHead(302, { Location: `${redirectBase}&meta=error&message=${encodeURIComponent('No tenés Facebook Pages')}` });
      return res.end();
    }

    // Buscar la primera page que tenga IG business account vinculada
    let chosenPage = null;
    let igAccount = null;
    for (const page of pages) {
      const ig = await metaGetIgAccount(page.id, page.access_token);
      if (ig) { chosenPage = page; igAccount = ig; break; }
    }

    if (!chosenPage) {
      res.writeHead(302, { Location: `${redirectBase}&meta=error&message=${encodeURIComponent('Ninguna page tiene Instagram Business vinculada')}` });
      return res.end();
    }

    // Los tokens quedan en el servidor: al navegador vuelve solo el número del pendiente
    const pendiente = guardarPendiente({
      uid:         verified.uid,
      workspaceId: verified.workspaceId,
      conexion: {
        moduleKey:         verified.moduleKey,
        userAccessToken:   accessToken,
        expiresAtMs:       Date.now() + expiresIn * 1000,
        pageId:            chosenPage.id,
        pageName:          chosenPage.name,
        pageAccessToken:   chosenPage.access_token,
        igUserId:          igAccount.id,
        igUsername:        igAccount.username,
        profilePictureUrl: igAccount.profile_picture_url,
      },
    });

    res.writeHead(302, { Location: `${redirectBase}&meta=confirmar&pendiente=${encodeURIComponent(pendiente)}&username=${encodeURIComponent(igAccount.username || '')}` });
    res.end();
  } catch (err) {
    console.error('[meta callback error]', err.message);
    res.writeHead(302, { Location: `${redirectBase}&meta=error&message=${encodeURIComponent(err.message)}` });
    res.end();
  }
};

/**
 * POST /api/integrations/meta/confirmar { pendiente } — "Sí, conectar": la misma persona que
 * pidió conectar Instagram, en la misma empresa, la confirma. Solo el dueño o un administrador.
 * Recién acá se suscribe la página a los avisos de la app y se guarda la conexión.
 */
export const handleMetaConfirmar = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  if (!instagramActivo()) return json(res, 409, { ok: false, error: 'Instagram todavía no está habilitado' });
  const body = await readBody(req);
  const id = typeof body?.pendiente === 'string' ? body.pendiente : '';
  const p = id ? pendientes.get(id) : null;
  // De un solo uso: se saca aunque no sea de esta persona (un link reenviado no sirve dos veces)
  if (p) pendientes.delete(id);
  if (!p || p.vence < Date.now()) return json(res, 410, { ok: false, code: 'meta_vencida', error: 'La conexión con Instagram venció. Volvé a empezar.' });
  if (p.uid !== user.uid || p.workspaceId !== wsId(user)) {
    console.warn('[meta] confirmación de otra persona o empresa: no se conecta');
    return json(res, 403, { ok: false, code: 'meta_ajena', error: 'Esta conexión con Instagram no la empezaste vos. Volvé a empezar.' });
  }
  // A propósito: si la suscripción falla, la conexión se guarda igual (se puede volver a suscribir)
  try {
    await metaSubscribePage(p.conexion.pageId, p.conexion.pageAccessToken);
  } catch (err) {
    console.warn('[meta] subscribePageToApp falló:', err.message);
  }
  await metaSaveIntegration(supabase, p.workspaceId, p.conexion);
  json(res, 200, { ok: true, ig_username: p.conexion.igUsername ?? null });
};


export const handleMetaStatus = async (_req, res, _params, _url, user) => {
  const r = await metaGetIntegration(supabase, wsId(user), wsModule(user));
  if (!r.ok) return json(res, 200, { ok: true, connected: false, habilitado: instagramActivo() });
  json(res, 200, {
    ok:              true,
    connected:       true,
    habilitado:      instagramActivo(),
    ig_username:     r.config.ig_username,
    page_name:       r.config.page_name,
    profile_picture_url: r.config.profile_picture_url,
    connected_at_ms: r.config.connected_at_ms,
    expires_at_ms:   r.config.expires_at_ms,
  });
};


export const handleMetaDisconnect = async (_req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  await metaDisconnect(supabase, wsId(user), wsModule(user));
  json(res, 200, { ok: true });
};


// ─── Webhook de Meta (Instagram DMs) ────────────────────────────────────────

/**
 * POST /webhooks/meta — payload de Meta con mensajes IG.
 * GET  /webhooks/meta?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...
 *   verificación inicial cuando Meta valida el webhook URL.
 *
 * Auth: ninguna (Meta no manda Bearer). Validación por HMAC X-Hub-Signature-256.
 */
export const handleMetaWebhookVerify = (_req, res, _params, url) => {
  const mode      = url.searchParams.get('hub.mode');
  const token     = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');
  const expected  = process.env.META_WEBHOOK_VERIFY_TOKEN || '';

  if (mode === 'subscribe' && expected && token === expected) {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(challenge || '');
    return;
  }
  res.writeHead(403);
  res.end();
};


// Cache de lookup ig_user_id → {workspace_id, module_key, config}. TTL 5 min.
export const _metaWsCache = new Map();

export const META_WS_CACHE_TTL = 5 * 60 * 1000;

export async function findWorkspaceByIgUserId(igUserId) {
  if (!igUserId) return null;
  const cached = _metaWsCache.get(igUserId);
  if (cached && Date.now() - cached.ts < META_WS_CACHE_TTL) return cached.data;
  const { data } = await supabase
    .from('integrations')
    .select('workspace_id, module_key, config')
    .eq('provider', 'instagram')
    .filter('config->>ig_user_id', 'eq', igUserId)
    .limit(1)
    .maybeSingle();
  const result = data ? { workspaceId: data.workspace_id, moduleKey: data.module_key, config: data.config } : null;
  _metaWsCache.set(igUserId, { ts: Date.now(), data: result });
  return result;
}


export const handleMetaWebhook = async (req, res) => {
  const raw = await readRawBody(req);
  const signature = req.headers['x-hub-signature-256'];

  if (!metaVerifySignature(raw, signature)) {
    console.warn('[meta webhook] signature inválida');
    return json(res, 401, { ok: false, error: 'invalid_signature' });
  }

  let payload;
  try { payload = JSON.parse(raw); }
  catch { return json(res, 400, { ok: false, error: 'invalid_json' }); }

  // Apagado: se contesta bien (para que Meta no reintente) y no se guarda nada
  if (!instagramActivo()) return json(res, 200, { ok: true, ignorado: true });

  const messages = metaParseWebhook(payload);

  for (const m of messages) {
    if (m.isEcho) continue;
    if (!m.text) continue;

    // S03: resolver workspace por el ig_user_id destino. Si no hay match,
    // descartar el evento (no contaminar el workspace de prod con DMs de IG
    // que no nos corresponden).
    const ws = await findWorkspaceByIgUserId(m.to_id);
    if (!ws) {
      console.warn(`[meta webhook] sin workspace asociado a ig_user_id="${m.to_id}" — mensaje descartado`);
      continue;
    }
    const workspaceId = ws.workspaceId;
    const igUsername = ws.config?.ig_username ?? null;

    // Dedup por mid (dentro del workspace correcto)
    if (m.mid) {
      const { data: existing } = await supabase
        .from('mensajes')
        .select('id')
        .eq('workspace_id', workspaceId)
        .eq('external_id', m.mid)
        .eq('channel', 'instagram')
        .limit(1)
        .maybeSingle();
      if (existing) continue;
    }

    // Linkear contacto por PSID
    let contactId = null;
    const { data: contact } = await supabase
      .from('contacts')
      .select('id')
      .eq('workspace_id', workspaceId)
      .eq('custom_fields->>instagram_psid', m.from_id)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle();
    contactId = contact?.id ?? null;
    // Primera vez que escribe: se crea el contacto con su usuario de Instagram
    if (!contactId) {
      const perfil = await igPerfilDe(m.from_id, ws.config?.page_access_token);
      const { data: nuevo } = await supabase
        .from('contacts')
        .insert({
          workspace_id: workspaceId,
          name: perfil.name || (perfil.username ? `@${perfil.username}` : 'Cliente de Instagram'),
          instagram: perfil.username ?? null,
          source: 'instagram',
          custom_fields: { instagram_psid: m.from_id },
        })
        .select('id')
        .single();
      contactId = nuevo?.id ?? null;
    }

    await supabase.from('mensajes').insert({
      workspace_id:  workspaceId,
      channel:       'instagram',
      direction:     'inbound',
      waba_phone:    igUsername ? `ig:${igUsername}` : `ig:${m.to_id}`,
      contact_phone: `ig:${m.from_id}`,
      contact_id:    contactId,
      external_id:     m.mid,
      type:          'text',
      body:          m.text,
      raw:           m.raw,
      status:        'received',
      sent_at:       new Date(m.timestamp || Date.now()).toISOString(),
    });
    avisarCambio(workspaceId, 'charlas');
  }

  json(res, 200, { ok: true, processed: messages.length });
};


export const rutas = [
  ['GET', '/api/integrations/meta/auth-url', handleMetaAuthUrl],
  ['POST', '/api/integrations/meta/confirmar', handleMetaConfirmar],
  ['GET', '/api/integrations/meta/status', handleMetaStatus],
  ['DELETE', '/api/integrations/meta', handleMetaDisconnect],
];
