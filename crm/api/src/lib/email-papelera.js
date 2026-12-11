// CV-123 (10/10, Maxi): borrar mails sincronizado con la casilla.
//  - Borrar en Halyon: el mail va a la papelera de la casilla (Gmail, iCloud…), donde se puede
//    recuperar, y se saca de Halyon. Si no se llega a la casilla, no se borra nada.
//  - Borrar en la casilla: cuando el mail aparece en su papelera, también se saca de Halyon.
//    Archivarlo en Gmail no lo borra (solo sale de la entrada, no va a la papelera).
// Se busca cada mail por su Message-ID (no por UID: el UID cambia si la casilla se reordena).
import { cerrarImap, getImapClient } from './email.js';
import { enTandas } from './consultas.js';
import { avisarCambio } from '../services/tiempo-real.js';

const NOMBRES_PAPELERA = /^(\[gmail\]\/|\[google mail\]\/|inbox[./])?(trash|papelera|deleted items|deleted messages|elementos eliminados|bin)$/i;

/** La carpeta de papelera de la casilla: la marcada como \Trash o, si no, por su nombre. */
export async function carpetaPapelera(client) {
  const lista = (await client.list()) ?? [];
  return (lista.find((b) => b.specialUse === '\\Trash') ?? lista.find((b) => NOMBRES_PAPELERA.test(b.path)))?.path ?? null;
}

/** Mueve a la papelera los mails de la entrada con esos Message-ID. Devuelve cuántos movió. */
export async function moverAPapelera(client, messageIds) {
  const papelera = await carpetaPapelera(client);
  if (!papelera) return { movidos: 0, sinPapelera: true };
  const lock = await client.getMailboxLock('INBOX');
  let movidos = 0;
  try {
    for (const id of messageIds) {
      const uids = (await client.search({ header: { 'message-id': id } }, { uid: true })) ?? [];
      if (!uids.length) continue;
      await client.messageMove(uids, papelera, { uid: true });
      movidos += uids.length;
    }
  } finally {
    lock.release();
  }
  return { movidos, sinPapelera: false };
}

/** Los Message-ID de lo que está en la papelera desde esa fecha (como mucho los últimos 300). */
export async function idsEnPapelera(client, { desde }) {
  const papelera = await carpetaPapelera(client);
  if (!papelera) return new Set();
  const lock = await client.getMailboxLock(papelera);
  const ids = new Set();
  try {
    const uids = ((await client.search({ since: desde }, { uid: true })) ?? []).sort((a, b) => a - b).slice(-300);
    if (!uids.length) return ids;
    for await (const m of client.fetch(uids, { uid: true, envelope: true }, { uid: true })) {
      if (m.envelope?.messageId) ids.add(m.envelope.messageId);
    }
  } finally {
    lock.release();
  }
  return ids;
}

/**
 * Saca de Halyon esos mails (borrado suave) y deja al día el resumen de cada charla;
 * la charla que se queda sin mensajes se borra. Devuelve cuántos sacó.
 */
export async function sacarMailsDeHalyon(supabase, workspaceId, mensajeIds) {
  if (!mensajeIds.length) return 0;
  const ahora = new Date().toISOString();
  const tandas = [];
  for (let i = 0; i < mensajeIds.length; i += 100) tandas.push(mensajeIds.slice(i, i + 100));
  const charlas = new Set();
  let sacados = 0;
  for (const ids of tandas) {
    const { data, error } = await supabase
      .from('mensajes')
      .update({ deleted_at: ahora })
      .eq('workspace_id', workspaceId)
      .eq('channel', 'email')
      .in('id', ids)
      .is('deleted_at', null)
      .select('id, conversacion_id');
    if (error) throw new Error(error.message);
    sacados += data?.length ?? 0;
    for (const m of data ?? []) if (m.conversacion_id) charlas.add(m.conversacion_id);
  }
  await enTandas([...charlas], 5, (id) => alDiaLaCharla(supabase, workspaceId, id));
  if (sacados) avisarCambio(workspaceId, 'charlas');
  return sacados;
}

async function alDiaLaCharla(supabase, workspaceId, id) {
  const { data: ultimo } = await supabase
    .from('mensajes')
    .select('body, type, direction, sent_at')
    .eq('workspace_id', workspaceId)
    .eq('conversacion_id', id)
    .is('deleted_at', null)
    .order('sent_at', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  if (!ultimo) {
    await supabase.from('conversaciones').delete().eq('id', id).eq('workspace_id', workspaceId).eq('canal', 'email');
    return;
  }
  await supabase
    .from('conversaciones')
    .update({ ultimo_mensaje_texto: ultimo.body ?? null, ultimo_mensaje_tipo: ultimo.type ?? null, ultimo_mensaje_direccion: ultimo.direction ?? null, ultimo_mensaje_at: ultimo.sent_at })
    .eq('id', id)
    .eq('workspace_id', workspaceId);
}

/**
 * Lo borrado en la casilla también se va de Halyon: mira la papelera de los últimos 30 días
 * y saca los mails que estén ahí. Cada empresa, como mucho una vez cada 10 minutos.
 */
const ultimaRevision = new Map();
export async function revisarPapelera(supabase, workspaceId, cfg, { ahora = Date.now(), cadaMs = 10 * 60_000 } = {}) {
  if (ahora - (ultimaRevision.get(workspaceId) ?? 0) < cadaMs) return { revisada: false, sacados: 0 };
  ultimaRevision.set(workspaceId, ahora);
  let ids;
  const client = await getImapClient(cfg);
  try {
    ids = await idsEnPapelera(client, { desde: new Date(ahora - 30 * 86_400_000) });
  } finally {
    await cerrarImap(client);
  }
  if (!ids.size) return { revisada: true, sacados: 0 };
  const lista = [...ids];
  const mensajeIds = [];
  for (let i = 0; i < lista.length; i += 100) {
    const { data } = await supabase
      .from('mensajes')
      .select('id')
      .eq('workspace_id', workspaceId)
      .eq('channel', 'email')
      .eq('direction', 'inbound')
      .is('deleted_at', null)
      .in('external_id', lista.slice(i, i + 100));
    mensajeIds.push(...(data ?? []).map((m) => m.id));
  }
  return { revisada: true, sacados: await sacarMailsDeHalyon(supabase, workspaceId, mensajeIds) };
}

/** Solo para las pruebas: olvida cuándo se revisó cada papelera. */
export function _olvidarRevisiones() {
  ultimaRevision.clear();
}
