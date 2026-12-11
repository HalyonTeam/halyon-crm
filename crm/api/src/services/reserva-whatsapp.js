// Todo pasa por WhatsApp (T15, Bloque 15): el cliente reserva en la página
// pública y, al terminar, la página lo lleva a mandarle un WhatsApp al
// negocio con el mensaje ya escrito y un código ("T-7K4M9Q" o "R-…").
//
// Cuando ese mensaje llega (services/mensaje-entrante.js), el turno o la
// reserva queda unido a la charla y al contacto, y se le confirma solo con
// texto libre: el mensaje del cliente abrió la ventana de 24 horas de Meta,
// así que no hace falta plantilla. Si el negocio lo apagó, solo se une.
//
// Por seguridad, el código tiene que venir del mismo teléfono con el que se
// reservó: si no, no se le cuenta nada (el equipo lo ve en la actividad).
import { PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { registrarActividad } from './actividad.js';
import { avisarAlCliente, queEs, textoConfirmacion, cuandoTexto } from './aviso-cliente.js';
import { configTurnos, codigoEnTexto, OCUPAN } from './turnos.js';
import { OCUPAN_MESA } from './salon.js';
import { mismoTelefono } from './telefono.js';


/**
 * m: el mensaje entrante ({ id, workspace_id, conversacion_id, contact_phone, body }).
 * Devuelve null si no traía un código de reserva, o { unida, confirmo, tipo, id }.
 */
export async function unirConReserva(m) {
  const codigo = codigoEnTexto(m.body);
  if (!codigo || !m.workspace_id) return null;
  // CL1: el pedido de clases fijas ("F-…") tiene su propio camino
  if (codigo.startsWith('F-')) return unirConFija(m, codigo);
  const esTurno = codigo.startsWith('T-');
  const tabla = esTurno ? 'appointments' : 'reservations';
  const campos = esTurno
    ? 'id, workspace_id, contact_id, contact_name_snapshot, contact_phone_snapshot, start_at, status, token, conversacion_id, whatsapp_at, service:services(name, cupo)'
    : 'id, workspace_id, contact_id, contact_name, contact_phone, guests, start_at, status, token, conversacion_id, whatsapp_at';
  const { data: x } = await supabase.from(tabla).select(campos).eq('workspace_id', m.workspace_id).eq('codigo', codigo).is('deleted_at', null).maybeSingle();
  if (!x) return null;
  const telefonoReserva = esTurno ? x.contact_phone_snapshot : x.contact_phone;
  // AU-35: el mismo teléfono aunque en la página lo hayan escrito distinto (con o sin 9, 0 o 15)
  if (!mismoTelefono(telefonoReserva, m.contact_phone)) {
    await registrarActividad({ workspaceId: m.workspace_id, contactId: x.contact_id, tipo: 'aviso_cliente', detalle: { id: x.id, aviso: 'codigo_otro_telefono', codigo } }).catch(() => {});
    return { unida: false, confirmo: false, tipo: tabla, id: x.id, motivo: 'otro_telefono' };
  }

  // La charla y el turno quedan unidos. La charla pasa a ser del mismo cliente
  // que la reserva (AU-35): si el teléfono vino escrito distinto, la entrada de
  // WhatsApp pudo haber creado otro contacto (ese queda para unir en Contactos).
  const yaUnida = x.conversacion_id === m.conversacion_id;
  const { data: conv } = await supabase.from('conversaciones').select('id, contact_id').eq('id', m.conversacion_id).maybeSingle();
  const contactId = x.contact_id ?? conv?.contact_id ?? null;
  // AU-26: si la base no guarda, se corta con error (el trabajo se reintenta) en vez de seguir como si nada
  const { error: e1 } = await supabase.from(tabla).update({ conversacion_id: m.conversacion_id, ...(x.contact_id ? {} : contactId ? { contact_id: contactId } : {}) }).eq('id', x.id).eq('workspace_id', m.workspace_id);
  if (e1) throw new Error(`No se pudo unir la reserva con la charla: ${e1.message}`);
  if (conv && contactId && conv.contact_id !== contactId) {
    const { error: e2 } = await supabase.from('conversaciones').update({ contact_id: contactId }).eq('id', conv.id).eq('workspace_id', m.workspace_id);
    if (e2) throw new Error(`No se pudo unir la charla con el cliente: ${e2.message}`);
  }

  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name, slug, config').eq('id', m.workspace_id).maybeSingle();
  const cfg = configTurnos(w);
  const vivo = esTurno ? OCUPAN.includes(x.status) : OCUPAN_MESA.includes(x.status);
  if (!cfg.confirmarPorWhatsapp || x.whatsapp_at || !vivo || new Date(x.start_at) < new Date()) {
    return { unida: true, confirmo: false, tipo: tabla, id: x.id };
  }
  const negocio = w.commercial_name || w.name;
  const nombre = esTurno ? x.contact_name_snapshot : x.contact_name;
  const que = esTurno ? queEs({ tipo: 'turno', servicio: x.service?.name, clase: Number(x.service?.cupo) > 1 }) : queEs({ tipo: 'reserva', personas: x.guests });
  const link = `${PAGINAS_URL}/${esTurno ? 'turno' : 'reserva'}/${x.token}`;
  const pendiente = esTurno ? x.status !== 'confirmed' : x.status === 'requested';
  // Pendiente y ya se le dijo que lo recibimos (volvió a mandar el código): no se repite
  if (pendiente && yaUnida) return { unida: true, confirmo: false, tipo: tabla, id: x.id };
  const texto = pendiente
    ? `¡Hola${nombre ? ` ${String(nombre).split(' ')[0]}` : ''}! Recibimos tu pedido de ${que.replace(/^tu /, '')} ${cuandoTexto(x.start_at)} en ${negocio}. En un ratito te lo confirmamos por acá.`
    : textoConfirmacion({ nombre, negocio, que, inicio: x.start_at, link });
  // AU-22: la misma clave en un reintento → WhatsApp no lo manda dos veces
  const r = await avisarAlCliente({ ws: m.workspace_id, contactId, telefono: m.contact_phone, texto, detalle: { [esTurno ? 'turno' : 'reserva']: x.id, tipo: 'confirmacion' }, idempotencia: `${tabla}:${x.id}:${pendiente ? 'recibido' : 'confirmacion'}` });
  if (!r.enviado) {
    // AU-54: si la confirmación automática no salió, queda a la vista (en el turno y en lo que entra)
    await supabase.from(tabla).update({ aviso_fallo: r.explicacion ?? 'No salió.' }).eq('id', x.id);
  }
  if (r.enviado) {
    // AU-89: "lo recibimos" no es una confirmación. whatsapp_at se marca solo al
    // confirmarlo de verdad; mientras esté pendiente, sigue "para confirmar".
    if (!pendiente) {
      const { error: e3 } = await supabase.from(tabla).update({ whatsapp_at: new Date().toISOString(), aviso_fallo: null }).eq('id', x.id);
      if (e3) throw new Error(`Se confirmó por WhatsApp pero no se pudo anotar: ${e3.message}`);
    }
    await registrarActividad({ workspaceId: m.workspace_id, contactId, tipo: 'aviso_cliente', detalle: { id: x.id, aviso: pendiente ? 'pedido_recibido' : 'confirmacion', por: r.enviado } }).catch(() => {});
  }
  // confirmo: se le contestó (el agente no contesta encima ese mismo mensaje)
  return { unida: true, confirmo: !!r.enviado, confirmado: !!r.enviado && !pendiente, tipo: tabla, id: x.id };
}

/**
 * AU-89/AU-54: cuando el equipo confirma un pedido de alguien que ya escribió
 * por WhatsApp (su turno o reserva está unido a la charla), se le manda la
 * confirmación por esa charla. Solo si el negocio tiene prendido "confirmarle
 * por WhatsApp" y todavía no se le confirmó. Devuelve { enviado, … } o null.
 */
export async function confirmarSiEscribio({ w, tabla, id }) {
  const esTurno = tabla === 'appointments';
  const campos = esTurno
    ? 'id, contact_id, contact_name_snapshot, contact_phone_snapshot, start_at, status, token, conversacion_id, whatsapp_at, service:services(name, cupo)'
    : 'id, contact_id, contact_name, contact_phone, guests, start_at, status, token, conversacion_id, whatsapp_at';
  const { data: x } = await supabase.from(tabla).select(campos).eq('id', id).eq('workspace_id', w.id).maybeSingle();
  if (!x || !x.conversacion_id || x.whatsapp_at || x.status !== 'confirmed' || new Date(x.start_at) < new Date()) return null;
  if (!configTurnos(w).confirmarPorWhatsapp) return null;
  const negocio = w.commercial_name || w.name;
  const nombre = esTurno ? x.contact_name_snapshot : x.contact_name;
  const que = esTurno ? queEs({ tipo: 'turno', servicio: x.service?.name, clase: Number(x.service?.cupo) > 1 }) : queEs({ tipo: 'reserva', personas: x.guests });
  const texto = textoConfirmacion({ nombre, negocio, que, inicio: x.start_at, link: `${PAGINAS_URL}/${esTurno ? 'turno' : 'reserva'}/${x.token}` });
  const r = await avisarAlCliente({ ws: w.id, contactId: x.contact_id, telefono: esTurno ? x.contact_phone_snapshot : x.contact_phone, texto, detalle: { [esTurno ? 'turno' : 'reserva']: x.id, tipo: 'confirmacion' }, idempotencia: `${tabla}:${x.id}:confirmacion` });
  // AU-54: si no salió, queda a la vista; si salió, se borra el fallo anterior
  await supabase.from(tabla).update(r.enviado ? { whatsapp_at: new Date().toISOString(), aviso_fallo: null } : { aviso_fallo: r.explicacion ?? 'No salió.' }).eq('id', x.id);
  if (r.enviado) {
    await registrarActividad({ workspaceId: w.id, contactId: x.contact_id, tipo: 'aviso_cliente', detalle: { id: x.id, aviso: 'confirmacion', por: r.enviado } }).catch(() => {});
  }
  return { enviado: r.enviado, ...(r.enviado ? {} : { motivo: r.motivo, explicacion: r.explicacion }) };
}

/**
 * CL1: llegó el WhatsApp de quien pidió clases fijas en la página (código
 * "F-…"). La inscripción queda unida a la charla y al contacto y, si todavía
 * está pendiente, se le contesta que la recibimos (sin decir que está
 * confirmada). Cuando el negocio la confirma, se le avisa por esa charla.
 */
async function unirConFija(m, codigo) {
  const { data: x } = await supabase.from('inscripciones_fijas').select('id, workspace_id, contact_id, contact_name_snapshot, contact_phone_snapshot, estado, conversacion_id, plan').eq('workspace_id', m.workspace_id).eq('codigo', codigo).is('deleted_at', null).maybeSingle();
  if (!x) return null;
  if (!mismoTelefono(x.contact_phone_snapshot, m.contact_phone)) {
    await registrarActividad({ workspaceId: m.workspace_id, contactId: x.contact_id, tipo: 'aviso_cliente', detalle: { id: x.id, aviso: 'codigo_otro_telefono', codigo } }).catch(() => {});
    return { unida: false, confirmo: false, tipo: 'inscripciones_fijas', id: x.id, motivo: 'otro_telefono' };
  }
  const yaUnida = x.conversacion_id === m.conversacion_id;
  const { data: conv } = await supabase.from('conversaciones').select('id, contact_id').eq('id', m.conversacion_id).maybeSingle();
  const contactId = x.contact_id ?? conv?.contact_id ?? null;
  const { error: e1 } = await supabase.from('inscripciones_fijas').update({ conversacion_id: m.conversacion_id, ...(x.contact_id ? {} : contactId ? { contact_id: contactId } : {}) }).eq('id', x.id).eq('workspace_id', m.workspace_id);
  if (e1) throw new Error(`No se pudo unir la inscripción con la charla: ${e1.message}`);
  if (conv && contactId && conv.contact_id !== contactId) await supabase.from('conversaciones').update({ contact_id: contactId }).eq('id', conv.id).eq('workspace_id', m.workspace_id);
  if (x.estado !== 'pendiente' || yaUnida) return { unida: true, confirmo: false, tipo: 'inscripciones_fijas', id: x.id };
  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name').eq('id', m.workspace_id).maybeSingle();
  const negocio = w?.commercial_name || w?.name || 'el negocio';
  const primer = String(x.contact_name_snapshot ?? '').split(' ')[0];
  const texto = `¡Hola${primer ? ` ${primer}` : ''}! Recibimos tu pedido${x.plan?.nombre ? ` del plan ${x.plan.nombre}` : ''} en ${negocio}. En un ratito te confirmamos por acá tus días y horarios.`;
  const r = await avisarAlCliente({ ws: m.workspace_id, contactId, telefono: m.contact_phone, texto, detalle: { fija: x.id, tipo: 'recibido' }, idempotencia: `fija:${x.id}:recibido` });
  if (!r.enviado) await supabase.from('inscripciones_fijas').update({ aviso_fallo: r.explicacion ?? 'No salió.' }).eq('id', x.id);
  else await registrarActividad({ workspaceId: m.workspace_id, contactId, tipo: 'aviso_cliente', detalle: { id: x.id, aviso: 'pedido_recibido', por: r.enviado } }).catch(() => {});
  return { unida: true, confirmo: !!r.enviado, confirmado: false, tipo: 'inscripciones_fijas', id: x.id };
}
