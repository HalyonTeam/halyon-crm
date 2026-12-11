/**
 * Email Sync — puente entre email.js (IMAP/SMTP) y la tabla mensajes.
 *
 * Soporta config desde DB (integrations provider='email-imap') con fallback
 * a env vars para backward compat single-tenant.
 */

import { WORKSPACE_ID } from '../config.js';
import { pollNewEmails, getImapClient, cerrarImap, emailConfigStatus, normalizeEmailConfig } from './email.js';
import { sinComodines } from './validar.js';
import { avisarCambio } from '../services/tiempo-real.js';
import { enTandas } from './consultas.js';
import { cifrar, cifradoListo, descifrar, estaCifrado } from './cifrado.js';
import { revisarPapelera } from './email-papelera.js';

/**
 * La casilla de las variables (INFO_EMAIL_*) es la de Halyon: solo la lee y
 * la usa para responder la empresa de Halyon. Las demás usan la suya o nada
 * (los avisos del sistema, como invitaciones, sí salen de esa casilla).
 */
/**
 * La empresa de la instalación lee y responde con la casilla de las variables
 * INFO_EMAIL_* si no conectó otra. INFO_EMAIL_LEER=off (o sin INFO_EMAIL_IMAP_HOST)
 * la deja solo para mandar los mails del sistema (invitaciones, avisos): no
 * entra nada de esa casilla al CRM.
 */
export function usaCasillaDeHalyon(workspaceId) {
  const lee = process.env.INFO_EMAIL_LEER !== 'off' && !!process.env.INFO_EMAIL_IMAP_HOST;
  return workspaceId === WORKSPACE_ID && emailConfigStatus().configured && lee;
}

// ─── Cargar config desde DB ──────────────────────────────────────────────────

/**
 * Lee la casilla de mail de la empresa (tabla integrations). Una empresa
 * tiene una sola: si hay de más de un módulo, gana la del módulo pedido.
 * Devuelve null si no hay config guardada.
 */
export async function loadEmailConfig(supabase, workspaceId, moduleKey = null) {
  const { data: filas, error } = await supabase
    .from('integrations')
    .select('id, api_key, config, module_key, updated_at')
    .eq('workspace_id', workspaceId)
    .eq('provider', 'email-imap');
  if (error) throw new Error('No se pudo leer la configuración de correo');
  const data = (filas ?? []).find((f) => f.module_key === moduleKey) ?? (filas ?? [])[0];

  if (!data?.config) return null;

  // Riesgo 1 (auditoría 05/10): la contraseña se guarda cifrada (lib/cifrado.js).
  // Una vieja, en texto, se cifra la primera vez que se usa si hay CLAVE_CIFRADO.
  let password;
  try {
    password = descifrar(data.api_key);
  } catch (err) {
    console.error(`[casilla] ${workspaceId}: ${err.message}`);
    throw new Error('No se pudo leer la contraseña guardada de la casilla (revisá CLAVE_CIFRADO en el servidor)');
  }
  let updatedAt = data.updated_at;
  if (cifradoListo() && data.api_key && !estaCifrado(data.api_key)) {
    const { data: hecho, error: e2 } = await supabase
      .from('integrations')
      .update({ api_key: cifrar(data.api_key) })
      .eq('id', data.id)
      .eq('api_key', data.api_key)
      .select('updated_at')
      .maybeSingle();
    if (e2) console.warn('[casilla] no se pudo cifrar la contraseña guardada:', e2.message);
    else if (hecho?.updated_at) updatedAt = hecho.updated_at;
  }

  const cfg = normalizeEmailConfig({
    user:      data.config.user,
    remitente: data.config.remitente ?? null,
    desde:     data.config.desde ?? null,
    sincronizacion: data.config.sincronizacion,
    password,                         // se guarda en api_key (cifrada)
    imap_host: data.config.imap_host,
    imap_port: data.config.imap_port,
    smtp_host: data.config.smtp_host,
    smtp_port: data.config.smtp_port,
  });
  return { ...cfg, integracion: { id: data.id, config: data.config, updatedAt } };
}

// ─── Lookup ──────────────────────────────────────────────────────────────────

async function linkContactByEmail(supabase, workspaceId, address) {
  if (!address) return null;
  const clean = String(address).trim().toLowerCase();
  const { data } = await supabase
    .from('contacts')
    .select('id, name, email, phone')
    .eq('workspace_id', workspaceId)
    .ilike('email', sinComodines(clean))
    .is('deleted_at', null)
    // Auditoría 14/10: un mail que el cliente solo dijo en un chat no une mails entrantes
    .eq('email_dicho', false)
    .limit(1)
    .maybeSingle();
  return data ?? null;
}

async function emailAlreadySaved(supabase, workspaceId, messageId) {
  if (!messageId) return false;
  const { data } = await supabase
    .from('mensajes')
    .select('id')
    .eq('workspace_id', workspaceId)
    .eq('external_id', messageId)
    .eq('channel', 'email')
    .limit(1)
    .maybeSingle();
  return Boolean(data);
}

// ─── Insert ──────────────────────────────────────────────────────────────────

async function saveInboundEmail(supabase, workspaceId, email, workspaceEmail) {
  const messageId = email.messageId;
  if (messageId && await emailAlreadySaved(supabase, workspaceId, messageId)) {
    return { inserted: false, skipped: 'duplicate' };
  }

  const fromAddress = email.from?.address?.toLowerCase() ?? 'unknown';
  const toAddress   = workspaceEmail || (email.to?.[0]?.address?.toLowerCase() ?? 'unknown');
  const contact     = await linkContactByEmail(supabase, workspaceId, fromAddress);

  const bodyPreview = (email.text || stripHtml(email.html || ''))
    .replace(/\s+/g, ' ').trim().slice(0, 5000);

  const { data, error } = await supabase.from('mensajes').insert({
    workspace_id:  workspaceId,
    channel:       'email',
    direction:     'inbound',
    waba_phone:    toAddress,
    contact_phone: fromAddress,
    contact_id:    contact?.id ?? null,
    external_id:     messageId ?? null,
    type:          'email',
    body:          bodyPreview,
    raw:           {
      subject: email.subject, from: email.from, to: email.to, cc: email.cc ?? [],
      html: email.html, text: email.text,
      inReplyTo: email.inReplyTo, references: email.references, uid: email.uid,
    },
    status:        'received',
    sent_at:       email.date?.toISOString?.() ?? new Date().toISOString(),
  }).select('id').single();

  // Otra vuelta ya lo guardó (mismo Message-ID): es repetido, no un error
  if (error?.code === '23505') return { inserted: false, skipped: 'duplicate' };
  if (error) return { inserted: false, skipped: `db_error: ${error.message}` };
  avisarCambio(workspaceId, 'charlas');
  return { inserted: true, id: data.id };
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/\s+/g, ' ');
}

// ─── Orquestador ─────────────────────────────────────────────────────────────

/**
 * Sincroniza emails entrantes para el workspace con SU casilla. Solo la
 * empresa de Halyon puede caer en la casilla de las variables.
 */
const sincronizaciones = new Map();
const cursoresDeVariables = new Map();

export function syncIncomingEmails(supabase, workspaceId, opts = {}) {
  // El botón manual y el sondeo comparten la misma vuelta por empresa.
  if (sincronizaciones.has(workspaceId)) return sincronizaciones.get(workspaceId);
  const p = sincronizarCasilla(supabase, workspaceId, opts).finally(() => sincronizaciones.delete(workspaceId));
  sincronizaciones.set(workspaceId, p);
  return p;
}

async function sincronizarCasilla(supabase, workspaceId, opts) {
  const { limit = 50, moduleKey = null } = opts;

  let dbCfg;
  try { dbCfg = await loadEmailConfig(supabase, workspaceId, moduleKey); }
  catch { return { ok: false, error: 'email_config_failed' }; }
  const cfg   = dbCfg || null; // null → pollNewEmails usa la casilla de Halyon

  if (!cfg && !usaCasillaDeHalyon(workspaceId)) {
    return { ok: false, error: 'email_not_configured' };
  }

  let emails, uidValidity;
  try {
    ({ emails, uidValidity } = await pollNewEmails({ cfg, limit, markRead: false, conCursor: true, cursor: cfg?.sincronizacion ?? (!cfg ? cursoresDeVariables.get(workspaceId) : null) }));
  } catch (err) {
    return { ok: false, error: `imap_fetch_failed: ${err.message}` };
  }

  const workspaceEmail = cfg?.user || process.env.INFO_EMAIL_USER || null;
  let inserted = 0, skipped = 0;
  const insertedUids = [];
  let fallo = null;

  for (const email of emails) {
    try {
      const r = await saveInboundEmail(supabase, workspaceId, email, workspaceEmail);
      if (r.inserted) { inserted++; insertedUids.push(email.uid); }
      else {
        skipped++;
        // 05/10: el repetido también se marca leído; si no, se volvía a bajar
        // entero cada 2 minutos, para siempre
        if (r.skipped === 'duplicate') insertedUids.push(email.uid);
        else { fallo = r.skipped; break; }
      }
    } catch (err) {
      skipped++;
      console.error('[email-sync] error guardando email:', err.message);
      fallo = 'email_save_failed';
      break;
    }
  }

  // Avanza solo hasta el último guardado/repetido, nunca más allá de un error.
  // La posición vive en la configuración existente: no necesita migración.
  if (insertedUids.length) {
    const sincronizacion = { uidValidity, ultimoUid: insertedUids.at(-1) };
    if (cfg?.integracion) {
      const i = cfg.integracion;
      const { data, error } = await supabase.from('integrations')
        .update({ config: { ...i.config, desde: i.config.desde || new Date().toISOString(), sincronizacion } })
        .eq('id', i.id).eq('workspace_id', workspaceId).eq('updated_at', i.updatedAt)
        .select('id').maybeSingle();
      if (error || !data) fallo ||= 'email_cursor_not_saved';
    } else {
      // Compatibilidad con la casilla de Halyon por variables. Tras reiniciar
      // se repasa el día; Message-ID evita volver a insertar los mismos mails.
      cursoresDeVariables.set(workspaceId, sincronizacion);
    }
  }

  // Marcar leídos los que se guardaron (y los que ya estaban guardados)
  if (insertedUids.length > 0) {
    try {
      const client = await getImapClient(cfg);
      const lock   = await client.getMailboxLock('INBOX');
      try {
        await client.messageFlagsAdd(insertedUids, ['\\Seen'], { uid: true });
      } finally {
        lock.release();
        await cerrarImap(client);
      }
    } catch (err) {
      console.warn('[email-sync] no se pudieron marcar leídos:', err.message);
    }
  }

  // CV-123: lo que se borró en la casilla (está en su papelera) también se va de Halyon
  let borrados = 0;
  try {
    borrados = (await revisarPapelera(supabase, workspaceId, cfg)).sacados;
  } catch (err) {
    console.warn('[email-sync] no se pudo revisar la papelera:', err.message);
  }

  return { ok: !fallo, ...(fallo ? { error: fallo } : {}), fetched: emails.length, inserted, skipped, borrados };
}

// ─── Polling automático ──────────────────────────────────────────────────────
// S04: el poller ahora itera dinámicamente todas las integraciones email-imap
// activas y dispara la sincronización de cada workspace. Si no hay integraciones
// en DB pero hay env vars (single-tenant compat), pollea con el workspaceId
// recibido como fallback.

let _pollingTimer = null;

async function listEmailImapWorkspaces(supabase) {
  const { data, error } = await supabase
    .from('integrations')
    .select('workspace_id, module_key')
    .eq('provider', 'email-imap');
  if (error) {
    console.warn('[email-sync] no se pudo listar integrations email-imap:', error.message);
    return [];
  }
  return (data ?? []).map(r => ({ workspaceId: r.workspace_id, moduleKey: r.module_key }));
}

export function startEmailPolling(supabase, fallbackWorkspaceId, intervalMs = 120000) {
  if (_pollingTimer) return () => clearInterval(_pollingTimer);

  console.log(`[email-sync] polling cada ${Math.round(intervalMs / 1000)}s (multi-tenant)`);

  // Una vuelta por vez: una casilla lenta no hace que dos vueltas se pisen
  let enCurso = false;
  const tick = async () => {
    if (enCurso) return;
    enCurso = true;
    try {
      const workspaces = await listEmailImapWorkspaces(supabase);

      // Una vez por empresa con casilla propia, más la de Halyon (variables
      // INFO_EMAIL_*) si su empresa no cargó otra.
      const targets = [];
      for (const w of workspaces) {
        if (!targets.some((t) => t.workspaceId === w.workspaceId)) targets.push({ ...w, source: 'db' });
      }
      if (fallbackWorkspaceId && usaCasillaDeHalyon(fallbackWorkspaceId) && !targets.some((t) => t.workspaceId === fallbackWorkspaceId)) {
        targets.push({ workspaceId: fallbackWorkspaceId, moduleKey: 'sales', source: 'env' });
      }

      if (targets.length === 0) return;

      // De a 10 casillas a la vez (05/10): con muchas empresas, todas juntas abrían cientos de
      // conexiones IMAP de golpe. Cada workspace tiene su propia config de IMAP.
      const results = await enTandas(targets, 10, (t) =>
        syncIncomingEmails(supabase, t.workspaceId, { moduleKey: t.moduleKey }).then(
          (value) => ({ status: 'fulfilled', value }),
          (reason) => ({ status: 'rejected', reason }),
        ),
      );

      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        const t = targets[i];
        if (r.status === 'rejected') {
          console.warn(`[email-sync] crash en ws=${t.workspaceId}:`, r.reason?.message ?? r.reason);
          continue;
        }
        const v = r.value;
        if (v.ok && v.inserted > 0) {
          console.log(`[email-sync] ws=${t.workspaceId} (${t.source}) +${v.inserted}/${v.fetched}`);
        } else if (!v.ok && v.error !== 'email_not_configured') {
          console.warn(`[email-sync] ws=${t.workspaceId} error:`, v.error);
        }
      }
    } catch (err) {
      console.error('[email-sync] tick crash:', err.message);
    } finally {
      enCurso = false;
    }
  };

  tick();
  _pollingTimer = setInterval(tick, intervalMs);
  return () => { clearInterval(_pollingTimer); _pollingTimer = null; };
}
