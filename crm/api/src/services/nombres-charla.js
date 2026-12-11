// El nombre de quien escribe cuando la charla no tiene contacto (A5): el
// "De" del mail, el perfil de WhatsApp o el usuario de Instagram. Lo usan el
// listado de Chats y Hoy, así nunca se ve "fb:seed-3001" ni "ig:12345…".
import { supabase } from '../db.js';

/**
 * Cómo se presenta quien escribe, según lo que trae su último mensaje: el
 * nombre del remitente del mail, el perfil de WhatsApp o el usuario de
 * Instagram. Sirve para sugerir el nombre al agregarlo a contactos (P18).
 */
export function nombreSugerido(mensajes) {
  for (const m of [...mensajes].reverse()) {
    if (m.direction !== 'inbound' || !m.raw) continue;
    const r = m.raw;
    const deMail = typeof r.from === 'string' ? r.from.match(/^\s*"?([^"<]+?)"?\s*</)?.[1] : r.from?.name || r.from?.[0]?.name || null;
    const nombre = deMail || r.conversation?.contact_name || r.message?.kapso?.contact_name || r.contact?.profile?.name || r.perfil || null;
    if (nombre && nombre.trim()) return nombre.trim().slice(0, 120);
  }
  return null;
}

/**
 * Asuntos (de los mails) y nombres sugeridos de un grupo de charlas, en una
 * sola consulta. Solo mira las de mail y las que no tienen contacto.
 * Devuelve { asuntos: Map(id → asunto), nombres: Map(id → nombre) }.
 */
export async function datosDeCharlas(ws, charlas) {
  const conDatos = charlas.filter((c) => c.canal === 'email' || !(c.contact_id ?? c.contact?.id)).map((c) => c.id);
  const asuntos = new Map();
  const nombres = new Map();
  if (!conDatos.length) return { asuntos, nombres };
  const { data: ultimos } = await supabase
    .from('mensajes')
    .select('conversacion_id, sent_at, direction, asunto:raw->>subject, de:raw->from, perfil:raw->>perfil')
    .eq('workspace_id', ws)
    .in('conversacion_id', conDatos)
    .is('deleted_at', null)
    .order('sent_at', { ascending: false })
    .limit(conDatos.length * 5);
  for (const m of ultimos ?? []) {
    if (m.asunto && !asuntos.has(m.conversacion_id)) asuntos.set(m.conversacion_id, m.asunto);
    if (m.direction === 'inbound' && !nombres.has(m.conversacion_id)) {
      const n = nombreSugerido([{ direction: 'inbound', raw: { from: m.de, perfil: m.perfil } }]);
      if (n) nombres.set(m.conversacion_id, n);
    }
  }
  return { asuntos, nombres };
}
