// Recordatorio de turnos al cliente (plantilla Turnos): unas horas antes
// (24 por defecto) le llega un WhatsApp con el día, la hora y el link para
// ver o cancelar el turno. Si la empresa no tiene WhatsApp, va por mail (si el
// cliente dejó uno). Cada turno se recuerda una sola vez (appointments.recordado_at).
//
// El WhatsApp sale con la plantilla `recordatorio_turno` (hay que tenerla
// aprobada en la cuenta de la empresa): "Hola {{1}}, te recordamos tu turno
// de {{2}} el {{3}} en {{4}}. Si no podés venir, cancelalo desde este link: {{5}} ¡Te esperamos!".
//
// AU-45 (Bloque 17 bis): un turno que todavía está para confirmar no recibe
// ese texto (dice "¡Te esperamos!" como si estuviera confirmado). Dentro de
// las 24 h de su último mensaje le llega un texto que dice que falta
// confirmarlo; pasadas las 24 h, solo con la plantilla
// `recordatorio_turno_pendiente` si está aprobada. Si no, no sale y el turno
// lo dice ("El recordatorio no salió", con el motivo).
import { formateador } from '../lib/hora.js';
import { PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { sendEmail } from '../lib/email.js';
import { armarMail } from '../lib/mail-plantillas.js';
import { loadEmailConfig, usaCasillaDeHalyon } from '../lib/email-sync.js';
import { whatsappPrincipal } from '../canales/index.js';
import { avisarAlCliente } from './aviso-cliente.js';
import { avisar } from './notificaciones.js';
import { perfilDe } from './plantillas.js';
import { configTurnos } from './turnos.js';
import { encolar, procesarTrabajos, registrarManejador, TrabajoImposible } from './trabajos.js';

export const PLANTILLA_RECORDATORIO = 'recordatorio_turno';
export const PLANTILLA_PENDIENTE = 'recordatorio_turno_pendiente';
/** CV-67: el de una clase dice "tu clase" (si no está aprobada, sale la de turno). */
export const PLANTILLA_CLASE = 'recordatorio_clase';

/** AU-45: el recordatorio de un turno que falta confirmar (sin "¡Te esperamos!"). */
export const textoPendiente = ({ nombre, servicio, cuando, empresa, link, clase = false }) =>
  clase
    ? `Hola ${nombre}, te recordamos que pediste un lugar en ${servicio} para el ${cuando} en ${empresa}. Todavía falta que te lo confirmemos: te avisamos por acá. Si ya no lo necesitás, liberalo desde este link: ${link}`
    : `Hola ${nombre}, te recordamos que pediste un turno de ${servicio} para el ${cuando} en ${empresa}. Todavía falta que te lo confirmemos: te avisamos por acá. Si ya no lo necesitás, cancelalo desde este link: ${link}`;

/** CV-67: el recordatorio confirmado, de turno o de clase. */
export const textoRecordatorio = ({ nombre, servicio, cuando, empresa, link, clase = false }) =>
  clase
    ? `Hola ${nombre}, te recordamos tu clase de ${servicio} el ${cuando} en ${empresa}. Si no podés venir, liberá tu lugar desde este link: ${link} ¡Te esperamos!`
    : `Hola ${nombre}, te recordamos tu turno de ${servicio} el ${cuando} en ${empresa}. Si no podés venir, cancelalo desde este link: ${link} ¡Te esperamos!`;
const MAX_HORAS = 48;

const fecha = (iso) =>
  formateador('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

/**
 * Manda el recordatorio de un turno. Devuelve por dónde salió ('whatsapp' |
 * 'mail' | null) o 'sin_plantilla' (AU-45: está para confirmar, pasaron las
 * 24 h y la plantilla recordatorio_turno_pendiente no está aprobada).
 */
export async function mandarRecordatorio(t, w) {
  const nombre = (t.contact?.name || t.contact_name_snapshot || '').split(' ')[0] || 'hola';
  const empresa = w.commercial_name || w.name;
  const clase = (t.service?.cupo ?? 0) > 1;
  const servicio = t.service?.name ?? (clase ? 'la clase' : 'atención');
  const cuando = fecha(t.start_at);
  const link = `${PAGINAS_URL}/turno/${t.token}`;
  const pendiente = t.status !== 'confirmed';
  const texto = pendiente ? textoPendiente({ nombre, servicio, cuando, empresa, link, clase }) : textoRecordatorio({ nombre, servicio, cuando, empresa, link, clase });
  const telefono = t.contact?.phone || t.contact_phone_snapshot;

  const cuenta = telefono ? await whatsappPrincipal(w.id) : null;
  let sinPlantilla = false;
  if (cuenta) {
    // Igual para todos los turnos: dentro de las 24 h, texto común; si no, la
    // plantilla solo si Meta ya la aprobó (antes el confirmado mandaba
    // "recordatorio_turno" sin mirar y fallaba si no estaba aprobada).
    const parametros = [nombre, servicio, cuando, empresa, link];
    const plantilla = pendiente
      ? { nombre: PLANTILLA_PENDIENTE, parametros }
      : clase
        ? [{ nombre: PLANTILLA_CLASE, parametros }, { nombre: PLANTILLA_RECORDATORIO, parametros }]
        : { nombre: PLANTILLA_RECORDATORIO, parametros };
    const r = await avisarAlCliente({
      ws: w.id,
      contactId: t.contact_id,
      telefono,
      texto,
      plantilla,
      detalle: { turno: t.id, tipo: 'recordatorio' },
      idempotencia: `recordatorio:${t.id}:${new Date(t.start_at).toISOString()}`,
    });
    if (r.enviado) return 'whatsapp';
    if (r.motivo === 'error') throw Object.assign(new Error(r.explicacion), { status: 503 });
    // Sin plantilla aprobada: se prueba por mail y, si tampoco, se avisa al dueño
    sinPlantilla = r.motivo === 'fuera_24h';
  }
  if (t.contact?.email) {
    // Sale por la casilla de la empresa. Sin casilla propia no hay mail: la de
    // Halyon es solo de Halyon (SA-08).
    const cfg = await loadEmailConfig(supabase, w.id).catch(() => null);
    if (!cfg && !usaCasillaDeHalyon(w.id)) return null;
    // ON3: con la plantilla del recordatorio, con el nombre y el color del negocio (no los de Halyon)
    const mail = armarMail('recordatorio_turno', { nombre: t.contact?.name || t.contact_name_snapshot || null, servicio, cuando, empresa, color: w.brand_color ?? null, link, pendiente, clase });
    const r = await sendEmail({
      cfg,
      workspaceId: w.id,
      to: t.contact.email,
      ...mail,
      fromName: empresa,
    });
    if (r.ok) return 'mail';
    // El servidor de mail no lo tomó: se reintenta más tarde
    throw Object.assign(new Error(`El mail no salió: ${r.error ?? 'sin detalle'}`), { status: 503 });
  }
  return sinPlantilla ? 'sin_plantilla' : null;
}

/** Por qué no salió el recordatorio por WhatsApp, en simple, para el dueño. */
export function porQueSinPlantilla(t) {
  const clase = (t.service?.cupo ?? 0) > 1;
  if (t.status !== 'confirmed') return 'Está para confirmar, el cliente no escribió en las últimas 24 horas y la plantilla "Recordatorio de turno para confirmar" todavía no está aprobada. Confirmalo o avisale a mano.';
  const cual = clase ? '"Recordatorio de clase" (o "Recordatorio de turno")' : '"Recordatorio de turno"';
  return `El cliente no escribió en las últimas 24 horas y la plantilla ${cual} todavía no está aprobada en WhatsApp. Pedila en Configuración → Canales → Plantillas, o avisale a mano.`;
}

const ESTADOS_QUE_SE_RECUERDAN = ['confirmed', 'pending_confirmation'];

async function empresaDelTurno(id) {
  const { data } = await supabase.from('workspaces').select('id, name, commercial_name, brand_color, config, plantillas, suspendida_at').eq('id', id).maybeSingle();
  return data;
}

/**
 * Busca los turnos que hay que recordar ahora y deja un trabajo por cada uno
 * (SA-09). El trabajo es el que manda: si falla se reintenta, y recién cuando
 * salió el turno queda "recordado". Devuelve cuántos puso en la fila.
 */
export async function recordarTurnos(ahora = new Date()) {
  const desde = new Date(ahora.getTime() + 60 * 60_000); // si falta menos de una hora, ya no
  const hasta = new Date(ahora.getTime() + MAX_HORAS * 3_600_000);
  const { data: turnos } = await supabase
    .from('appointments')
    .select('id, workspace_id, start_at')
    .is('deleted_at', null)
    .is('recordado_at', null)
    // Los que ya fallaron o no tienen canal no se vuelven a intentar cada minuto
    // (con muchos así, los turnos nuevos quedaban afuera del límite de 200)
    .is('recordatorio_estado', null)
    .in('status', ESTADOS_QUE_SE_RECUERDAN)
    .gte('start_at', desde.toISOString())
    .lte('start_at', hasta.toISOString())
    .order('start_at')
    .limit(200);
  if (!turnos?.length) return 0;

  const empresas = new Map();
  let puestos = 0;
  for (const t of turnos) {
    if (!empresas.has(t.workspace_id)) empresas.set(t.workspace_id, await empresaDelTurno(t.workspace_id));
    const w = empresas.get(t.workspace_id);
    if (!w || w.suspendida_at || !perfilDe(w).turnos) continue;
    const { recordatorio } = configTurnos(w);
    if (!recordatorio.activo) continue;
    if (new Date(t.start_at).getTime() - ahora.getTime() > recordatorio.horas * 3_600_000) continue;
    // La clave lleva el horario: si el turno se mueve, el recordatorio viejo no sale y hay uno nuevo
    const inicio = new Date(t.start_at).toISOString();
    await encolar({ tipo: 'recordatorio_turno', clave: `recordatorio:${t.id}:${inicio}`, workspaceId: w.id, datos: { turno_id: t.id, start_at: inicio }, maxIntentos: 4 });
    puestos++;
  }
  if (puestos) await procesarTrabajos();
  return puestos;
}

const marcar = (id, cambios) => supabase.from('appointments').update(cambios).eq('id', id);

registrarManejador('recordatorio_turno', async (tr) => {
  const { data: t } = await supabase
    .from('appointments')
    .select('id, workspace_id, start_at, status, deleted_at, recordado_at, token, contact_id, contact_name_snapshot, contact_phone_snapshot, staff_member_id, service:services(name, cupo), contact:contacts(name, phone, email)')
    .eq('id', tr.datos.turno_id)
    .maybeSingle();
  // Justo antes de mandar se revisa que siga valiendo: ni borrado, ni
  // cancelado, ni movido, ni ya recordado, ni demasiado encima.
  if (!t || t.deleted_at || t.recordado_at || !ESTADOS_QUE_SE_RECUERDAN.includes(t.status)) return;
  if (new Date(t.start_at).toISOString() !== tr.datos.start_at) return;
  if (new Date(t.start_at).getTime() - Date.now() < 30 * 60_000) return;
  const w = await empresaDelTurno(t.workspace_id);
  if (!w || w.suspendida_at || !perfilDe(w).turnos || !configTurnos(w).recordatorio.activo) return;

  let por;
  try {
    por = await mandarRecordatorio(t, w);
  } catch (err) {
    const pasajero = err.status === 429 || err.status >= 500;
    if (pasajero) throw err; // se reintenta más tarde
    // No tiene arreglo solo (plantilla no aprobada, número inválido) o no se
    // sabe si salió (se cortó la conexión): no se manda de nuevo, se avisa.
    const detalle = err.status ? err.message : 'Se cortó la conexión y no sabemos si le llegó. Revisá la charla.';
    await marcar(t.id, { recordatorio_estado: 'fallo', recordatorio_detalle: String(detalle).slice(0, 300) });
    await avisar({
      workspaceId: w.id,
      tipo: 'turno',
      titulo: `No pudimos recordarle el turno a ${t.contact?.name || t.contact_name_snapshot || 'un cliente'}`,
      cuerpo: err.status ? `WhatsApp no aceptó el mensaje: ${detalle}` : detalle,
      link: '/crm/turnos',
      ficha: t.staff_member_id ?? null,
    });
    throw new TrabajoImposible(detalle);
  }
  if (por === 'sin_plantilla') {
    const detalle = porQueSinPlantilla(t);
    await marcar(t.id, { recordatorio_estado: 'fallo', recordatorio_detalle: detalle });
    await avisar({ workspaceId: w.id, tipo: 'turno', titulo: `No le recordamos el turno a ${t.contact?.name || t.contact_name_snapshot || 'un cliente'}`, cuerpo: detalle, link: `/crm/turnos?turno=${t.id}`, ficha: t.staff_member_id ?? null });
    return;
  }
  if (!por) {
    await marcar(t.id, { recordatorio_estado: 'sin_canal', recordatorio_detalle: 'No hay WhatsApp conectado ni mail propio para avisarle.' });
    return;
  }
  await marcar(t.id, { recordado_at: new Date().toISOString(), recordatorio_estado: 'enviado', recordatorio_detalle: por });
});
