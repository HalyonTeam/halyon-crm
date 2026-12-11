// Reserva de mesas (T2, Bloque 12): el salón con sus mesas (capacidad y
// ubicación), las reservas por horario y qué mesa está libre en cada momento.
// Se apoya en las tablas `resources` (las mesas, type = 'mesa') y
// `reservations` del sistema anterior. La base no deja dos reservas vivas de
// la misma mesa en el mismo horario (migración 0039).
import { randomBytes } from 'node:crypto';
import { leer, supabase } from '../db.js';
import { aMinutos, cerradoEl, diaDeLaSemana, esDia, horaLocal, instante, nuevoCodigo, nuevoSinVer } from './turnos.js';

const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;

/** Estados de una reserva que ocupan la mesa. */
export const OCUPAN_MESA = ['requested', 'confirmed', 'in_progress'];

/** Una reserva tiene que empezar al menos esto antes de que cierre el local. */
const MINIMO_ANTES_DE_CERRAR = 60;

export const CAMPOS_MESA = 'id, name, capacity, description, active, display_order, metadata';
export const CAMPOS_RESERVA =
  'id, resource_id, contact_id, contact_name, contact_phone, a_nombre_de, guests, start_at, end_at, status, source, notes, token, codigo, visto_at, conversacion_id, whatsapp_at, created_at, updated_at, mesa:resources(id, name, capacity, metadata), contact:contacts(id, name, phone, email)';

/** La zona de una mesa ("Salón", "Vereda", "Patio"…). */
export const zonaDe = (mesa) => (typeof mesa?.metadata?.zona === 'string' && mesa.metadata.zona.trim() ? mesa.metadata.zona.trim() : 'Salón');

/** Cómo se ve una mesa en la app. */
export const verMesa = (m) => ({ id: m.id, nombre: m.name, capacidad: Number(m.capacity) || 1, zona: zonaDe(m), nota: m.description ?? null, activa: m.active !== false, orden: m.display_order ?? 0 });

export async function mesasDe(ws, { soloActivas = false } = {}) {
  let q = supabase.from('resources').select(CAMPOS_MESA).eq('workspace_id', ws).eq('type', 'mesa').is('deleted_at', null).order('display_order').order('name');
  if (soloActivas) q = q.eq('active', true);
  return leer(q, 'las mesas');
}

/** Reservas que ocupan alguna mesa entre dos momentos. */
export async function reservasEntre(ws, desde, hasta, { todas = false } = {}) {
  let q = supabase.from('reservations').select(CAMPOS_RESERVA).eq('workspace_id', ws).is('deleted_at', null).lt('start_at', hasta.toISOString()).gt('end_at', desde.toISOString()).order('start_at').limit(2000);
  if (!todas) q = q.in('status', OCUPAN_MESA);
  return leer(q, 'las reservas');
}

const chocan = (r, ini, fin) => new Date(r.start_at) < fin && new Date(r.end_at) > ini;

/** Mesas libres para esa cantidad de personas en ese horario (de la más justa a la más grande). */
export function mesasLibres({ mesas, reservas, inicio, fin, personas = 1, ignorar = null }) {
  return mesas
    .filter((m) => m.active !== false && (Number(m.capacity) || 1) >= personas)
    .filter((m) => !reservas.some((r) => r.id !== ignorar && r.resource_id === m.id && OCUPAN_MESA.includes(r.status) && chocan(r, inicio, fin)))
    .sort((a, b) => (Number(a.capacity) || 1) - (Number(b.capacity) || 1) || (a.display_order ?? 0) - (b.display_order ?? 0) || a.name.localeCompare(b.name));
}

function limites(cfg, publico, ahora) {
  return {
    minimo: publico ? ahora.getTime() + cfg.anticipacionHoras * HORA_MS : ahora.getTime(),
    maximo: publico ? ahora.getTime() + cfg.diasAdelante * DIA_MS : Infinity,
  };
}

/** Horas a las que se puede reservar ese día, según el horario de atención. */
function iniciosDelDia(cfg, dia) {
  // Feriado, cierre o vacaciones (T10): ese día no se toman reservas
  if (cerradoEl(cfg, dia)) return [];
  const out = [];
  for (const [a, b] of cfg.horarios[diaDeLaSemana(dia)] ?? []) {
    for (let m = aMinutos(a); m + MINIMO_ANTES_DE_CERRAR <= aMinutos(b); m += cfg.intervalo) out.push(m);
  }
  return out;
}

/**
 * Horarios de un día con lugar para esa cantidad de personas.
 * Devuelve [{ inicio, hora, mesas: cuántas mesas sirven }].
 */
export async function horariosConMesa({ ws, cfg, dia, personas = 2, publico = false, ahora = new Date(), mesas = null, ignorar = null }) {
  if (!esDia(dia)) return [];
  const { minimo, maximo } = limites(cfg, publico, ahora);
  const desde = instante(dia, 0);
  const hasta = instante(dia, 24 * 60 + cfg.duracionReserva);
  if (hasta.getTime() < minimo || desde.getTime() > maximo) return [];
  const [todas, reservas] = await Promise.all([mesas ?? mesasDe(ws, { soloActivas: true }), reservasEntre(ws, desde, hasta)]);
  const out = [];
  for (const m of iniciosDelDia(cfg, dia)) {
    const ini = instante(dia, m);
    if (ini.getTime() < minimo || ini.getTime() > maximo) continue;
    const fin = new Date(ini.getTime() + cfg.duracionReserva * 60_000);
    const libres = mesasLibres({ mesas: todas, reservas, inicio: ini, fin, personas, ignorar });
    if (libres.length) out.push({ inicio: ini.toISOString(), hora: horaLocal(ini), mesas: libres.length });
  }
  return out;
}

export const nuevoToken = () => randomBytes(12).toString('base64url');

/**
 * Crea una reserva de mesa. Sin mesa elegida, toma la más justa que esté
 * libre. Devuelve { reserva } o { status, error, code }.
 */
export async function crearReserva({ ws, cfg, inicio, personas, mesaId = null, contacto = null, nombre = null, telefono = null, aNombreDe = null, notas = null, estado = 'confirmed', origen = 'manual', publico = false, ahora = new Date() }) {
  const ini = new Date(inicio);
  if (Number.isNaN(ini.getTime())) return { status: 400, error: 'La hora de la reserva no es válida' };
  const fin = new Date(ini.getTime() + cfg.duracionReserva * 60_000);
  const { minimo, maximo } = limites(cfg, publico, ahora);
  if (publico && (ini.getTime() < minimo || ini.getTime() > maximo)) return { status: 409, error: 'Ese horario no se puede reservar desde acá. Elegí otro.', code: 'fuera_de_horario' };
  const [mesas, reservas] = await Promise.all([mesasDe(ws, { soloActivas: true }), reservasEntre(ws, ini, fin)]);
  if (!mesas.length) return { status: 409, error: 'Todavía no hay mesas cargadas.', code: 'sin_mesas' };
  if (publico) {
    // Desde afuera solo se reserva en los horarios de atención
    const dia = new Date(ini.getTime() - 3 * HORA_MS).toISOString().slice(0, 10);
    const minutos = aMinutos(horaLocal(ini));
    if (!iniciosDelDia(cfg, dia).includes(minutos)) return { status: 409, error: 'A esa hora no tomamos reservas. Elegí otro horario.', code: 'fuera_de_horario' };
  }
  const libres = mesasLibres({ mesas, reservas, inicio: ini, fin, personas });
  let mesa;
  if (mesaId) {
    const pedida = mesas.find((m) => m.id === mesaId);
    if (!pedida) return { status: 404, error: 'Mesa no encontrada' };
    if ((Number(pedida.capacity) || 1) < personas) return { status: 409, error: `En ${pedida.name} entran hasta ${pedida.capacity} personas.`, code: 'no_entran' };
    if (!libres.some((m) => m.id === mesaId)) return { status: 409, error: `${pedida.name} ya está reservada en ese horario.`, code: 'ocupado' };
    mesa = pedida;
  } else {
    mesa = libres[0];
    if (!mesa) return { status: 409, error: mesas.some((m) => (Number(m.capacity) || 1) >= personas) ? 'No queda una mesa libre para esa cantidad de personas en ese horario.' : 'No tenemos una mesa para tantas personas. Escribinos y lo vemos.', code: 'ocupado' };
  }
  const { data, error } = await supabase
    .from('reservations')
    .insert({
      workspace_id: ws,
      resource_id: mesa.id,
      contact_id: contacto?.id ?? null,
      contact_name: contacto?.name ?? nombre ?? null,
      contact_phone: contacto?.phone ?? telefono ?? null,
      ...(aNombreDe ? { a_nombre_de: aNombreDe } : {}),
      guests: personas,
      start_at: ini.toISOString(),
      end_at: fin.toISOString(),
      status: estado,
      source: origen,
      notes: notas,
      token: nuevoToken(),
      visto_at: nuevoSinVer(origen) ? null : new Date().toISOString(),
      codigo: origen === 'web' ? nuevoCodigo('R') : null,
    })
    .select(CAMPOS_RESERVA)
    .single();
  // Si dos entraron a la vez por la última mesa, la base deja pasar una sola (0039)
  if (error) {
    if (error.code === '23P01') return { status: 409, error: 'Esa mesa se acaba de reservar. Elegí otro horario.', code: 'ocupado' };
    throw new Error(error.message);
  }
  return { reserva: data };
}

/** Cómo se ve una reserva en la app. */
export const verReserva = (r) => ({
  id: r.id,
  mesa_id: r.resource_id,
  mesa: r.mesa ? { id: r.mesa.id, nombre: r.mesa.name, capacidad: Number(r.mesa.capacity) || 1, zona: zonaDe(r.mesa) } : null,
  contacto_id: r.contact_id,
  nombre: r.contact?.name ?? r.contact_name ?? 'Sin nombre',
  a_nombre_de: r.a_nombre_de ?? null,
  telefono: r.contact?.phone ?? r.contact_phone ?? null,
  personas: r.guests ?? 1,
  inicio: r.start_at,
  fin: r.end_at,
  estado: r.status,
  origen: r.source,
  notas: r.notes,
  token: r.token,
  visto: !!r.visto_at,
  conversacion_id: r.conversacion_id ?? null,
  whatsapp_at: r.whatsapp_at ?? null,
});
