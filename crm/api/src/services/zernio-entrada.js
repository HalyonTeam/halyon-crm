// Lo que llega de Zernio por webhook (docs.zernio.com/webhooks/inbox): cada
// evento se traduce al formato de mensajes del CRM y entra por el mismo camino
// que Kapso (charla, contacto, bot, avisos). Idempotente: el mismo evento dos
// veces no duplica nada (Zernio reintenta hasta 7 veces en unas 51 horas).
//
// WhatsApp, y mensajes directos y comentarios de Instagram y Facebook.
import { avisarComentarioNuevo } from './avisos-push.js';
import { encolarComentario } from './comentarios-agente.js';
import { admite, canalDe, canalesDeChat } from '../canales/catalogo.js';
import { supabase } from '../db.js';
import { traerSeguro } from '../lib/red-segura.js';
import { bajarMedia } from '../lib/zernio.js';
import { sinComodines } from '../lib/validar.js';
import { dentroDelLimite } from '../lib/limite.js';
import { actualizarEstado } from './entrada-comun.js';
import { guardarMedio } from './medios.js';
import { contactoConTelefono } from './telefono.js';
import { avisarCambio } from './tiempo-real.js';

/** La cuenta de Zernio (accountId) conectada en alguna empresa. */
export async function cuentaZernio(accountId) {
  if (!accountId) return null;
  const { data, error } = await supabase
    .from('cuentas_canal')
    .select('id, workspace_id, clave, estado, workspace:workspaces(suspendida_at)')
    .eq('proveedor', 'zernio')
    .eq('proveedor_cuenta_id', accountId)
    .neq('estado', 'desconectada')
    .maybeSingle();
  // AU-23: si la base falla, no es "cuenta desconocida": se corta con error para
  // que el webhook conteste 500 y Zernio lo reintente (antes el mensaje se perdía)
  if (error) throw new Error(`No se pudo leer la cuenta de Zernio: ${error.message}`);
  if (!data || data.workspace?.suspendida_at) return null;
  return data;
}

const idCuenta = (ev) => ev.account?.accountId || ev.account?.id || null;
/** Canales de charla por Zernio (catálogo). Instagram y Facebook se identifican con ig:{id} y fb:{id}. */
const CHAT = new Set(canalesDeChat());
const PREFIJO = Object.fromEntries(canalesDeChat().filter((c) => canalDe(c)?.prefijo).map((c) => [c, canalDe(c).prefijo]));
const conMas = (t) => {
  const d = String(t ?? '').replace(/\D/g, '');
  return d ? `+${d}` : null;
};

/**
 * Con quién es la charla. Entrante: quien escribe. Saliente: la otra punta de
 * la conversación (el remitente de un saliente es la empresa). Desde 2026
 * Meta puede no mandar el teléfono (usuarios con nombre de usuario): ahí se usa
 * su id de WhatsApp para esta empresa (BSUID).
 */
function contactoDe(ev, entrante) {
  const m = ev.message ?? {};
  if (m.platform !== 'whatsapp') {
    const id = entrante ? m.sender?.id : ev.conversation?.participantId;
    return id ? `${PREFIJO[m.platform]}${id}` : null;
  }
  if (entrante) {
    return m.sender?.phoneNumber ? conMas(m.sender.phoneNumber) : /^\d{6,}$/.test(m.sender?.id ?? '') ? conMas(m.sender.id) : m.sender?.businessScopedUserId ? `bsuid:${m.sender.businessScopedUserId}` : null;
  }
  const p = ev.conversation?.participantId;
  return /^\+?\d{6,}$/.test(p ?? '') ? conMas(p) : p ? `bsuid:${p}` : null;
}

const TIPOS = { image: 'image', video: 'video', audio: 'audio', file: 'document', sticker: 'sticker' };

function tipoYTexto(ev) {
  const m = ev.message ?? {};
  const md = ev.metadata ?? {};
  if (md.location) return { tipo: 'location', texto: [md.location.name, md.location.address].filter(Boolean).join(', ') || 'Ubicación' };
  if (Array.isArray(md.contacts) && md.contacts.length) return { tipo: 'contacts', texto: m.text || 'Contacto compartido' };
  const adjunto = (m.attachments ?? [])[0];
  if (adjunto) return { tipo: TIPOS[adjunto.type] ?? 'document', texto: m.text || '' };
  return { tipo: 'text', texto: m.text || '' };
}

/**
 * Guarda un message.received o message.sent. Devuelve lo mismo que
 * guardarMensajeKapso ({ workspaceId, mensaje, conversacionId, … }) o null.
 */
export async function guardarMensajeZernio(ev, { archivoDespues = false } = {}) {
  const m = ev.message ?? {};
  if (!CHAT.has(m.platform) || !m.platformMessageId) return null;
  const cuenta = await cuentaZernio(idCuenta(ev));
  if (!cuenta) return null;
  const red = m.platform !== 'whatsapp' ? m.platform : null;

  const entrante = ev.event === 'message.received' || m.direction === 'incoming';
  const direccion = entrante ? 'inbound' : 'outbound';
  const contactoRef = contactoDe(ev, entrante);
  if (!contactoRef) return null;
  const perfil = entrante ? m.sender?.name || m.sender?.whatsappUsername || m.sender?.username || null : ev.conversation?.participantName || null;
  const usuario = entrante ? m.sender?.username || null : ev.conversation?.participantUsername || null;
  // Meta Business Agent ya está contestando esta charla: el agente no se mete
  const standby = !!ev.metadata?.standby;

  // Ya guardado (reintento del webhook o eco de un envío propio)
  const { data: existente, error: errExistente } = await supabase
    .from('mensajes')
    .select('id, conversacion_id')
    .eq('workspace_id', cuenta.workspace_id)
    .eq('external_id', m.platformMessageId)
    .maybeSingle();
  if (errExistente) throw new Error(`No se pudo revisar si el mensaje ya estaba: ${errExistente.message}`);
  if (existente) {
    await recordarConversacion(existente.conversacion_id, m.conversationId);
    return { repetido: true, workspaceId: cuenta.workspace_id, historial: false, standby, conversacionId: existente.conversacion_id, mensaje: { id: existente.id, direction: direccion }, perfil, usuario };
  }

  // El contacto: por teléfono (WhatsApp) o por su id en la red (Instagram, Facebook)
  // WhatsApp (AU-35): el mismo teléfono aunque en el CRM esté escrito distinto
  const contacto = red
    ? (await supabase.from('contacts').select('id').eq('workspace_id', cuenta.workspace_id).is('deleted_at', null).eq(`custom_fields->>${red}_psid`, contactoRef.slice(3)).limit(1).maybeSingle()).data
    : await contactoConTelefono(cuenta.workspace_id, contactoRef).catch(() => null);

  const { tipo, texto } = tipoYTexto(ev);
  const fila = {
    workspace_id: cuenta.workspace_id,
    channel: m.platform,
    direction: direccion,
    waba_phone: cuenta.clave,
    contact_phone: contactoRef,
    contact_id: contacto?.id ?? null,
    external_id: m.platformMessageId,
    type: tipo,
    body: texto || null,
    responde_a: ev.metadata?.quotedMessageId || ev.metadata?.replyTo?.platformMessageId || null,
    raw: ev,
    status: entrante ? 'received' : 'sent',
    // 'app' = desde la app del celular (coexistencia); 'whatsapp' = eco de un envío por la API
    sent_by: entrante ? null : m.source === 'whatsapp_business_app' ? 'app' : 'whatsapp',
    sent_at: m.sentAt || new Date().toISOString(),
  };
  const { data: guardado, error } = await supabase.from('mensajes').insert(fila).select('id, conversacion_id, body, type, transcripcion, direction').single();
  if (error) {
    if (error.code === '23505') return null;
    // Sin guardar no se responde "recibido": así Zernio lo vuelve a mandar
    throw Object.assign(new Error(`No se pudo guardar el mensaje: ${error.message}`), { detalle: error });
  }
  await recordarConversacion(guardado.conversacion_id, m.conversationId);
  avisarCambio(cuenta.workspace_id, 'charlas');

  const bajarArchivo = () => bajarArchivoZernio({ id: guardado.id, workspace_id: cuenta.workspace_id, conversacion_id: guardado.conversacion_id, type: tipo, raw: ev });
  if (!archivoDespues) await bajarArchivo().catch(() => {});

  return {
    bajarArchivo: archivoDespues ? bajarArchivo : null,
    workspaceId: cuenta.workspace_id,
    historial: false,
    standby,
    conversacionId: guardado.conversacion_id,
    mensaje: guardado,
    contactId: contacto?.id ?? null,
    contactoRef,
    cuenta: cuenta.clave,
    perfil,
    usuario,
  };
}

/** El id de la conversación en Zernio queda en la charla (para contestar). */
async function recordarConversacion(conversacionId, externa) {
  if (!conversacionId || !externa) return;
  await supabase.from('conversaciones').update({ externa_id: externa }).eq('id', conversacionId).is('externa_id', null);
}

/**
 * Baja el archivo de un mensaje de Zernio y lo deja en el bucket privado. La
 * URL de WhatsApp pide la clave y Meta la borra después: se baja enseguida.
 */
/** Cuántos audios de una misma charla se transcriben solos por hora (cuidan el cupo de IA de la empresa). */
export const AUDIOS_SOLOS_POR_HORA = 10;

export async function bajarArchivoZernio(m) {
  const adjunto = (m.raw?.message?.attachments ?? [])[0];
  if (!adjunto?.url || m.media_path || m.raw?.message?.direction === 'outgoing') return;
  try {
    // WhatsApp: por Zernio con la clave. Instagram y Facebook: el link de Meta, sin clave (y vence).
    const { buffer, mime } = m.raw?.message?.platform === 'whatsapp' ? await bajarMedia(adjunto.url) : await bajarDeMeta(adjunto.url);
    const tipoReal = adjunto.mimeType || mime;
    const ruta = await guardarMedio({ workspaceId: m.workspace_id, conversacionId: m.conversacion_id, buffer, mime: tipoReal });
    await supabase
      .from('mensajes')
      .update({ media_path: ruta, media_mime_type: tipoReal, media_nombre: adjunto.payload?.filename || adjunto.payload?.name || null, media_tamano: buffer.length })
      .eq('id', m.id);
  } catch (err) {
    console.warn('[zernio] no se pudo bajar el archivo:', err.message);
    throw err;
  }
  // Nota de voz: se transcribe una sola vez (PR-3), así el agente y el equipo saben qué dijo. Si falla, no frena nada.
  // Auditoría 08/12/2026: hasta AUDIOS_SOLOS_POR_HORA por charla; los demás se transcriben desde la charla, con el botón.
  if (String(m.type) === 'audio' && !m.transcripcion && m.raw?.message?.direction !== 'outgoing' && dentroDelLimite(`audio-solo:${m.conversacion_id}`, AUDIOS_SOLOS_POR_HORA, 60 * 60_000)) {
    const { transcribirAudio } = await import('./ia-todos.js');
    await transcribirAudio(m.id).catch((err) => console.warn('[audio] no se pudo transcribir:', err.message));
  }
}

/** message.delivered / .read / .failed: el estado del mensaje que mandamos. */
export async function estadoDesdeZernio(ev) {
  const id = ev.message?.platformMessageId;
  const cuenta = await cuentaZernio(idCuenta(ev));
  if (!id || !cuenta) return;
  const estado = ev.event.split('.').pop();
  const errores = ev.error ? [{ errors: [{ code: ev.error.code, title: ev.error.title || ev.error.message }] }] : null;
  await actualizarEstado(cuenta.workspace_id, id, estado, errores);
}

/** reaction.received: se suma (o se saca) en el mensaje reaccionado. */
export async function reaccionDesdeZernio(ev) {
  const r = ev.reaction ?? {};
  const cuenta = await cuentaZernio(idCuenta(ev));
  if (!r.platformMessageId || !cuenta) return;
  const { data: m } = await supabase.from('mensajes').select('id, reacciones').eq('workspace_id', cuenta.workspace_id).eq('external_id', r.platformMessageId).maybeSingle();
  if (!m) return;
  // Si reacciona la empresa, el remitente es su propia cuenta
  const de = r.sender?.id && r.sender.id === idCuenta(ev) ? 'outbound' : 'inbound';
  const otras = (m.reacciones || []).filter((x) => x.de !== de);
  const reacciones = r.action === 'added' && r.emoji ? [...otras, { de, emoji: r.emoji }] : otras;
  await supabase.from('mensajes').update({ reacciones }).eq('id', m.id);
}

/** Archivo de Instagram o Facebook: link público de Meta, que vence (por eso se baja al recibirlo). */
async function bajarDeMeta(url) {
  const r = await traerSeguro(url, { binario: true, maxBytes: 25 * 1024 * 1024, timeoutMs: 20000 });
  if (r.status >= 400 || r.cortado) throw new Error(`No se pudo bajar el archivo (${r.status}${r.cortado ? ', muy grande' : ''})`);
  return { buffer: r.cuerpo, mime: (r.tipo || 'application/octet-stream').split(';')[0] };
}

// ─── Comentarios (Instagram y Facebook) ──────────────────────────────────────

/**
 * comment.received: se guarda (una sola vez) en comentarios. Si es una
 * respuesta nuestra (la cuenta es la autora), el comentario al que responde
 * queda "respondido".
 */
export async function guardarComentarioZernio(ev) {
  const c = ev.comment ?? {};
  const post = ev.post ?? {};
  if (!admite(c.platform, 'comentarios') || !c.id) return null;
  const cuenta = await cuentaZernio(idCuenta(ev));
  if (!cuenta) return null;
  const propio = !!c.author?.isOwnAccount;
  // Si quien comenta ya es contacto (por su usuario de Instagram), queda vinculado
  let contactId = null;
  if (!propio && c.platform === 'instagram' && c.author?.username) {
    const { data } = await supabase.from('contacts').select('id').eq('workspace_id', cuenta.workspace_id).ilike('instagram', sinComodines(c.author.username)).is('deleted_at', null).limit(1).maybeSingle();
    contactId = data?.id ?? null;
  }
  const fila = {
    workspace_id: cuenta.workspace_id,
    cuenta_id: cuenta.id,
    plataforma: c.platform,
    externo_id: c.id,
    post_externo_id: c.platformPostId || post.platformPostId || 'desconocido',
    post_texto: post.content ?? null,
    post_imagen: post.imageUrl ?? null,
    post_link: post.permalink ?? null,
    padre_externo_id: c.parentCommentId ?? null,
    autor_id: c.author?.id ?? null,
    autor_usuario: c.author?.username ?? null,
    autor_nombre: c.author?.name ?? null,
    autor_foto: c.author?.picture ?? null,
    propio,
    texto: c.text ?? null,
    estado: propio ? 'respondido' : 'nuevo',
    anuncio: c.ad ? { id: c.ad.id ?? null, titulo: c.ad.title ?? null, estado: c.ad.promotionStatus ?? null } : null,
    contact_id: contactId,
    raw: ev,
    escrito_at: c.createdAt || new Date().toISOString(),
  };
  const { data, error } = await supabase
    .from('comentarios')
    .upsert(fila, { onConflict: 'workspace_id,plataforma,externo_id', ignoreDuplicates: true })
    .select('id')
    .maybeSingle();
  if (error) throw Object.assign(new Error(`No se pudo guardar el comentario: ${error.message}`), { detalle: error });
  if (propio && c.parentCommentId) {
    await supabase.from('comentarios').update({ estado: 'respondido' }).eq('workspace_id', cuenta.workspace_id).eq('plataforma', c.platform).eq('externo_id', c.parentCommentId).neq('estado', 'oculto');
  }
  if (data && !propio) {
    avisarComentarioNuevo({ id: data.id, workspaceId: cuenta.workspace_id, plataforma: c.platform, autor: c.author?.name || c.author?.username, texto: c.text });
    // Tanda 16: si la cuenta tiene "Respuestas a comentarios" prendido, el agente lo atiende (en la cola de trabajos)
    await encolarComentario({ comentarioId: data.id, workspaceId: cuenta.workspace_id, cuentaId: cuenta.id });
  }
  // Que Chats → Comentarios lo muestre al instante, como un mensaje (Maxi, 05/10)
  if (data || (propio && c.parentCommentId)) avisarCambio(cuenta.workspace_id, 'charlas');
  return data ? { id: data.id, workspaceId: cuenta.workspace_id } : null;
}
