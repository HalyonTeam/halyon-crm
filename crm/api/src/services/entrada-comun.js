// Lo que comparten los canales al guardar mensajes: el mensaje que mandamos
// nosotros, el estado de un enviado y el contacto de una charla nueva.
import { supabase } from '../db.js';
import { contactoConTelefono } from './telefono.js';
import { avisarCambio } from './tiempo-real.js';

const ORDEN_ESTADO = { pending: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

/**
 * Guarda un mensaje que mandamos nosotros (CRM, bot, recordatorios). Si el eco
 * del webhook del proveedor llegó antes y ya lo guardó, se completa esa fila en vez
 * de fallar (el mensaje ya salió: no hay que decir que no se pudo mandar).
 */
export async function guardarEnviado(fila, campos = '*') {
  const { data, error } = await supabase.from('mensajes').insert(fila).select(campos).single();
  avisarCambio(fila.workspace_id, 'charlas');
  if (!error) return data;
  if (error.code !== '23505' || !fila.external_id) throw Object.assign(new Error('No se pudo guardar el mensaje'), { detalle: error });
  const { workspace_id, channel, external_id, status: _estado, ...resto } = fila;
  const { data: eco, error: e2 } = await supabase
    .from('mensajes')
    .update(resto)
    .eq('workspace_id', workspace_id)
    .eq('channel', channel)
    .eq('external_id', external_id)
    .select(campos)
    .single();
  if (e2) throw Object.assign(new Error('No se pudo guardar el mensaje'), { detalle: e2 });
  return eco;
}

/** Estado de un mensaje enviado (sin retroceder: leído no vuelve a entregado). */
export async function actualizarEstado(workspaceId, externalId, estado, statuses) {
  const nuevo = estado === 'failed' ? 'failed' : estado;
  if (!(nuevo in ORDEN_ESTADO)) return;
  const { data: m } = await supabase
    .from('mensajes')
    .select('id, status')
    .eq('workspace_id', workspaceId)
    .eq('external_id', externalId)
    .maybeSingle();
  if (!m) return;
  if ((ORDEN_ESTADO[m.status] ?? 0) >= ORDEN_ESTADO[nuevo] && nuevo !== 'failed') return;
  const error = Array.isArray(statuses) ? statuses.find((s) => s.errors?.length)?.errors?.[0] : null;
  await supabase
    .from('mensajes')
    .update({
      status: nuevo,
      ...(nuevo === 'failed' ? { error_message: error?.title || error?.message || 'WhatsApp no pudo entregar el mensaje', error_code: error?.code ? String(error.code) : null } : {}),
    })
    .eq('id', m.id);
}

/**
 * Contacto nuevo para la charla (si no tenía). WhatsApp: con el teléfono y el
 * nombre del perfil. Instagram o Facebook (ig:… / fb:…): con su id en esa red
 * y el usuario, sin teléfono.
 */
export async function asegurarContacto({ workspaceId, conversacionId, contactoRef, perfil, usuario = null }) {
  const { data: conv } = await supabase.from('conversaciones').select('contact_id').eq('id', conversacionId).maybeSingle();
  if (conv?.contact_id) return conv.contact_id;
  const red = contactoRef.startsWith('ig:') ? 'instagram' : contactoRef.startsWith('fb:') ? 'facebook' : null;
  // AU-35: si ya hay un contacto con ese teléfono (escrito de otra forma, por
  // ejemplo desde la página de reservas), la charla es de ese contacto.
  const existente = red ? null : await contactoConTelefono(workspaceId, contactoRef);
  if (existente) {
    await supabase.from('conversaciones').update({ contact_id: existente.id }).eq('id', conversacionId).is('contact_id', null);
    await supabase.from('mensajes').update({ contact_id: existente.id }).eq('conversacion_id', conversacionId).is('contact_id', null);
    return existente.id;
  }
  const fila = red
    ? {
        workspace_id: workspaceId,
        name: perfil || (usuario ? `@${usuario}` : red === 'instagram' ? 'Cliente de Instagram' : 'Cliente de Facebook'),
        instagram: red === 'instagram' ? usuario : null,
        source: red,
        module_key: 'sales',
        custom_fields: { [`${red}_psid`]: contactoRef.slice(3) },
      }
    : { workspace_id: workspaceId, name: perfil || contactoRef, phone: contactoRef, source: 'whatsapp', module_key: 'sales' };
  const { data: c, error } = await supabase.from('contacts').insert(fila).select('id').single();
  if (error) {
    console.warn('[entrada] no se pudo crear el contacto:', error.message);
    return null;
  }
  await supabase.from('conversaciones').update({ contact_id: c.id }).eq('id', conversacionId);
  await supabase.from('mensajes').update({ contact_id: c.id }).eq('conversacion_id', conversacionId).is('contact_id', null);
  await supabase.from('actividad').insert({ workspace_id: workspaceId, contact_id: c.id, tipo: 'contacto_creado', detalle: { origen: red ?? 'whatsapp' }, autor_nombre: red === 'instagram' ? 'Instagram' : red === 'facebook' ? 'Facebook' : 'WhatsApp' });
  return c.id;
}
