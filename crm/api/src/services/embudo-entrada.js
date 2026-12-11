// CV-175 (12/10, decisión de Maxi): un solo embudo. Con "Cada consulta nueva
// entra sola" prendido, la primera vez que alguien escribe (o vuelve después
// de un mes) entra al embudo de oportunidades en la primera etapa, con el
// canal de donde vino y la charla para el botón "Ver chat". Si ya tiene una
// oportunidad abierta, no se crea otra. Apagado, entra solo lo que carga una
// persona o arma el agente.
import { supabase } from '../db.js';
import { registrarActividad } from './actividad.js';
import { etapaConRol, perfilDe } from './plantillas.js';

/** Volver a escribir después de esto cuenta como una consulta nueva. */
const NUEVA_DESPUES_DE_MS = 30 * 24 * 60 * 60 * 1000;
const NOMBRE_CANAL = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook' };

/**
 * CV-191: ¿usa el Embudo? Viene prendido, salvo con Pedidos: ahí el tablero de
 * Pedidos hace de embudo. Se cambia en Configuración → Empresa → Secciones.
 */
export function usaEmbudo(config = {}) {
  const v = config?.embudo_seccion?.usar;
  if (typeof v === 'boolean') return v;
  return config?.pedidos?.usar !== true;
}

/** ¿Las consultas nuevas entran solas? Solo si usa el Embudo; viene prendido. */
export function entranSolas(config = {}) {
  return usaEmbudo(config) && config?.embudo_auto?.activo !== false;
}

/** ¿Este mensaje abre una consulta nueva? (el primero de la charla, o vuelve después de un mes) */
async function esConsultaNueva(m) {
  const { data } = await supabase
    .from('mensajes')
    .select('created_at')
    .eq('conversacion_id', m.conversacion_id)
    .eq('direction', 'inbound')
    .lt('created_at', m.created_at)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return !data || Date.parse(m.created_at) - Date.parse(data.created_at) > NUEVA_DESPUES_DE_MS;
}

/**
 * Después de guardar un mensaje entrante (y su contacto): si corresponde, crea
 * la oportunidad. Devuelve la oportunidad creada o null.
 */
export async function entrarAlEmbudo(m) {
  if (!(await esConsultaNueva(m))) return null;
  const [{ data: w }, { data: conv }] = await Promise.all([
    supabase.from('workspaces').select('id, config, plantillas').eq('id', m.workspace_id).maybeSingle(),
    supabase.from('conversaciones').select('id, canal, contact_id, contacto_ref').eq('id', m.conversacion_id).maybeSingle(),
  ]);
  if (!w || !conv || !NOMBRE_CANAL[conv.canal] || !entranSolas(w.config)) return null;
  // Ya tiene una oportunidad abierta (de esta charla o del mismo contacto): no se duplica
  let q = supabase.from('leads').select('id').eq('workspace_id', w.id).is('deleted_at', null).is('cerrada_at', null).limit(1);
  q = conv.contact_id ? q.or(`contact_id.eq.${conv.contact_id},conversacion_id.eq.${conv.id}`) : q.eq('conversacion_id', conv.id);
  const { data: abierta } = await q.maybeSingle();
  if (abierta) return null;
  const perfil = perfilDe(w);
  const etapa = (etapaConRol(perfil, 'nuevo') ?? perfil.embudo.etapas.find((e) => e.tipo === 'abierta'))?.id;
  if (!etapa) return null;
  const { data: contacto } = conv.contact_id
    ? await supabase.from('contacts').select('id, name, phone, company').eq('id', conv.contact_id).maybeSingle()
    : { data: null };
  const quien = contacto?.company || contacto?.name || null;
  const { data: lead, error } = await supabase
    .from('leads')
    .insert({
      workspace_id: w.id,
      contact_id: contacto?.id ?? null,
      conversacion_id: conv.id,
      title: `Consulta por ${NOMBRE_CANAL[conv.canal]}${quien ? ` · ${quien}` : ''}`.slice(0, 200),
      company: contacto?.company ?? null,
      stage: etapa,
      channel: conv.canal,
      contact_name: contacto?.name ?? null,
      contact_phone: contacto?.phone ?? (conv.canal === 'whatsapp' ? conv.contacto_ref : null),
    })
    .select('id')
    .single();
  if (error) throw new Error(`No se pudo crear la oportunidad: ${error.message}`);
  await registrarActividad({ workspaceId: w.id, contactId: contacto?.id, leadId: lead.id, tipo: 'oportunidad_creada', detalle: { etapa, origen: 'consulta', canal: conv.canal } });
  return lead;
}
