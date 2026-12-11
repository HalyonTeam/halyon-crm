import { loadEmailConfig, usaCasillaDeHalyon } from '../lib/email-sync.js';
import { emailConfigStatus, normalizeEmailConfig, remitenteValido, resetSmtpCache, verifyImap, verifySmtp } from '../lib/email.js';
import { requireRole, wsId, wsModule } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { dentroDelLimite } from '../lib/limite.js';
import { cifrar } from '../lib/cifrado.js';
import { hostPublico, PUERTOS_MAIL } from '../lib/red-segura.js';
import { noIncluido } from '../services/planes.js';
import { guardarConfig } from '../services/config-empresa.js';
import { validar, z } from '../lib/validar.js';


// Solo las casillas personales: no cambia el login ni otros proveedores de correo.
const outlookPersonal = (mail) => /^(outlook|hotmail|live|msn)\.[a-z]{2,}(?:\.[a-z]{2,})?$/.test(String(mail ?? '').trim().toLowerCase().split('@')[1] ?? '');
const OUTLOOK_NO_DISPONIBLE = { ok: false, code: 'casilla_no_disponible', error: 'Por ahora no se pueden conectar casillas Outlook, Hotmail o Live. Podés usar ese mail para entrar al CRM y recibir códigos y avisos.' };

// ─── Email IMAP/SMTP — configuración por workspace ──────────────────────────

/** 14/10 (Maxi): opciones del mail de la empresa (por ahora, si cuenta en Hoy; apagado por defecto). */
async function opcionesCorreo(ws) {
  const { data } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
  return { en_hoy: data?.config?.correo?.en_hoy === true };
}

export const handleOpcionesCorreo = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, z.object({ en_hoy: z.boolean() }).strict(), await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const { data: w, error: e1 } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
  if (e1) return supaErr(res, e1);
  const antes = w?.config ?? {};
  const { error } = await guardarConfig(ws, antes, { ...antes, correo: { ...(antes.correo ?? {}), en_hoy: datos.en_hoy } });
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, opciones: { en_hoy: datos.en_hoy } });
};

export const handleGetEmailImap = async (_req, res, _params, _url, user) => {
  const ws = wsId(user);
  const [cfg, opciones] = await Promise.all([loadEmailConfig(supabase, ws, wsModule(user)).catch(() => null), opcionesCorreo(ws)]);
  if (cfg) {
    return json(res, 200, {
      ok: true, configured: true, opciones,
      user:      cfg.user,
      remitente: cfg.remitente ?? null,
      imap_host: cfg.imap.host,
      imap_port: cfg.imap.port,
      smtp_host: cfg.smtp.host,
      smtp_port: cfg.smtp.port,
      source:    'db',
    });
  }
  // La casilla de las variables es la de Halyon: las demás empresas no la ven como suya.
  if (!usaCasillaDeHalyon(ws)) return json(res, 200, { ok: true, configured: false, source: null, opciones });
  const env = emailConfigStatus();
  json(res, 200, { ok: true, configured: env.configured, ...env, opciones });
};


/** Los servidores de mail tienen que ser públicos y en puertos de mail (nada de la red interna). */
async function revisarServidores({ imap_host, imap_port = 993, smtp_host, smtp_port = 465 }) {
  for (const p of [imap_port, smtp_port]) {
    if (!PUERTOS_MAIL.has(Number(p))) return `El puerto ${p} no es de mail. Usá 993 (IMAP) y 465 o 587 (SMTP).`;
  }
  for (const h of [imap_host, smtp_host]) {
    if (!(await hostPublico(h))) return `No pudimos usar el servidor "${String(h).slice(0, 80)}". Revisá que esté bien escrito.`;
  }
  return null;
}

export const handleTestEmailImap = async (req, res, _params, _url, _user) => {
  if (!requireRole(_user, res, ['owner', 'admin'])) return;
  const body = await readBody(req);
  const { user, password, imap_host, imap_port, smtp_host, smtp_port } = body;
  if (outlookPersonal(user)) return json(res, 400, OUTLOOK_NO_DISPONIBLE);
  if (!user || !password || !imap_host || !smtp_host) {
    return json(res, 400, { ok: false, error: 'Faltan campos: user, password, imap_host, smtp_host' });
  }
  const problema = await revisarServidores({ imap_host, imap_port, smtp_host, smtp_port });
  if (problema) return json(res, 400, { ok: false, error: problema });
  if (!dentroDelLimite(`probar-mail:${_user.uid}`, 10, 10 * 60_000)) return json(res, 429, { ok: false, error: 'Probaste muchas veces seguidas. Esperá unos minutos.' });
  const cfg = normalizeEmailConfig({ user, password, imap_host, imap_port, smtp_host, smtp_port });
  const [imapResult, smtpResult] = await Promise.all([
    verifyImap(cfg),
    verifySmtp(cfg),
  ]);
  json(res, 200, {
    ok:   imapResult.ok && smtpResult.ok,
    imap: imapResult,
    smtp: smtpResult,
  });
};


export const handleSaveEmailImap = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  // CV-49: el plan Gratis no incluye la casilla de mail
  if (await noIncluido(res, json, wsId(user), 'casilla_mail')) return;
  const body = await readBody(req);
  const { user: emailUser, password, imap_host, imap_port = 993, smtp_host, smtp_port = 465, remitente = null } = body;
  if (outlookPersonal(emailUser)) return json(res, 400, OUTLOOK_NO_DISPONIBLE);
  if (remitente && !remitenteValido(remitente)) return json(res, 400, { ok: false, error: 'La dirección que ven tus clientes no es un mail válido.' });
  if (!emailUser || !password || !imap_host || !smtp_host) {
    return json(res, 400, { ok: false, error: 'Faltan campos: user, password, imap_host, smtp_host' });
  }
  const problema = await revisarServidores({ imap_host, imap_port, smtp_host, smtp_port });
  if (problema) return json(res, 400, { ok: false, error: problema });
  // Igual que en la prueba: sin espacios de más en el mail, los servidores ni la clave
  const limpio = normalizeEmailConfig({ user: emailUser, password, imap_host, imap_port, smtp_host, smtp_port, remitente });
  // 06/10: los mails se traen desde hoy; si es la misma casilla (por ejemplo, cambió la clave), desde cuando se conectó
  const { data: antes } = await supabase.from('integrations').select('config').eq('workspace_id', wsId(user)).eq('provider', 'email-imap').limit(1).maybeSingle();
  const desde = antes?.config?.user && antes.config.user.toLowerCase() === limpio.user.toLowerCase() && antes.config.desde ? antes.config.desde : new Date().toISOString();
  // Una sola casilla por empresa: si había otra guardada con otro módulo, se reemplaza.
  await supabase.from('integrations').delete().eq('workspace_id', wsId(user)).eq('provider', 'email-imap').neq('module_key', wsModule(user));
  const { error } = await supabase
    .from('integrations')
    .upsert({
      workspace_id: wsId(user),
      module_key:   wsModule(user),
      provider:     'email-imap',
      api_key:      cifrar(limpio.password), // cifrada con CLAVE_CIFRADO (lib/cifrado.js)
      config:       { user: limpio.user, ...(limpio.remitente && limpio.remitente !== limpio.user.toLowerCase() ? { remitente: limpio.remitente } : {}), imap_host: limpio.imap.host, imap_port: limpio.imap.port, smtp_host: limpio.smtp.host, smtp_port: limpio.smtp.port, desde },
    }, { onConflict: 'workspace_id,module_key,provider' });
  if (error) return supaErr(res, error);
  resetSmtpCache(wsId(user));
  json(res, 200, { ok: true });
};


export const handleDeleteEmailImap = async (_req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const { error } = await supabase
    .from('integrations')
    .delete()
    .eq('workspace_id', wsId(user))
    .eq('provider', 'email-imap');
  if (error) return supaErr(res, error);
  resetSmtpCache(wsId(user));
  json(res, 200, { ok: true });
};


export const rutas = [
  ['GET', '/api/integrations/email-imap', handleGetEmailImap],
  ['PATCH', '/api/integrations/email-imap/opciones', handleOpcionesCorreo],
  ['POST', '/api/integrations/email-imap/test', handleTestEmailImap],
  ['PUT', '/api/integrations/email-imap', handleSaveEmailImap],
  ['DELETE', '/api/integrations/email-imap', handleDeleteEmailImap],
];
