// Turnos (plantilla Turnos): horarios de atención, equipo, horarios libres y
// alta de turnos. Todo en la hora de la empresa (14/10: según su país, lib/hora.js; antes,
// Argentina UTC-3 fijo).
//
// Horarios: { "0".."6": [["09:00","13:00"], ["16:00","20:00"]] } (0 = domingo).
// Los de la empresa están en workspaces.config.turnos.horarios; una persona
// del equipo con horarios propios (staff_members.working_hours) usa los suyos.
import { AgendaDesconocida, ocupadoEnGoogle } from './reuniones.js';
import { randomBytes } from 'node:crypto';
import { leer, supabase } from '../db.js';
import { cerradoEl, normalizarCierres, normalizarFeriadosAbiertos, paisValido } from './feriados.js';
import { contactoConTelefono } from './telefono.js';
import { monedaValida } from '../lib/monedas.js';
import { diaLocal as diaDeLaZona, horaLocal as horaDeLaZona, instanteLocal } from '../lib/hora.js';

const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;

/** Estados que ocupan el horario. */
export const OCUPAN = ['requested', 'pending_confirmation', 'confirmed', 'reschedule_requested', 'human_required'];

/**
 * En una clase, además, el que vino o el que no vino sigue ocupando su lugar
 * (AU-39): tomar asistencia no le devuelve el lugar a la clase ni lo saca de
 * la lista. La base cuenta igual (0043).
 */
export const OCUPAN_CLASE = [...OCUPAN, 'completed', 'no_show'];

const LUN_A_VIE = [['09:00', '18:00']];
export const HORARIOS_BASE = { 0: [], 1: LUN_A_VIE, 2: LUN_A_VIE, 3: LUN_A_VIE, 4: LUN_A_VIE, 5: LUN_A_VIE, 6: [] };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const aMinutos = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Horarios prolijos (o null si no hay ninguno válido). */
export function normalizarHorarios(h) {
  if (!h || typeof h !== 'object') return null;
  const out = {};
  let alguno = false;
  for (let d = 0; d <= 6; d++) {
    const franjas = Array.isArray(h[d] ?? h[String(d)]) ? (h[d] ?? h[String(d)]) : [];
    out[d] = franjas
      .filter((f) => Array.isArray(f) && HHMM.test(f[0]) && HHMM.test(f[1]) && aMinutos(f[0]) < aMinutos(f[1]))
      .map((f) => [f[0], f[1]])
      .sort((a, b) => aMinutos(a[0]) - aMinutos(b[0]));
    if (out[d].length) alguno = true;
  }
  return alguno ? out : null;
}

export const HORAS_RECORDATORIO = [2, 4, 12, 24, 48];

/**
 * Tipos de negocio (T1, Bloque 12): turnos de a uno (peluquería, estética),
 * clases con cupo, o gastronomía (reserva de mesas). La pantalla se adapta.
 */
export const TIPOS_NEGOCIO = ['servicios', 'clases', 'gastronomia'];
export const DURACIONES_RESERVA = [60, 90, 120, 150, 180];

/** Un servicio con cupo mayor a 1 es una clase: entran varias personas a la vez. */
export const esClase = (servicio) => Number(servicio?.cupo) > 1;

/** Días y horas fijas de una clase, prolijos (o null si no tiene). */
export function normalizarHorariosFijos(h) {
  if (!h || typeof h !== 'object') return null;
  const out = {};
  let alguno = false;
  for (let d = 0; d <= 6; d++) {
    const horas = Array.isArray(h[d] ?? h[String(d)]) ? (h[d] ?? h[String(d)]) : [];
    out[d] = [...new Set(horas.filter((x) => typeof x === 'string' && HHMM.test(x)))].sort((a, b) => aMinutos(a) - aMinutos(b)).slice(0, 12);
    if (out[d].length) alguno = true;
  }
  return alguno ? out : null;
}

const entre = (v, min, max, def) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(max, Math.max(min, Number(v))) : def);

/** Reglas de turnos de la empresa, con valores por defecto. */
export function configTurnos(workspace) {
  const c = workspace?.config?.turnos ?? {};
  return {
    tipo: TIPOS_NEGOCIO.includes(c.tipo) ? c.tipo : 'servicios',
    // Gastronomía: cuánto se guarda la mesa en cada reserva
    duracionReserva: DURACIONES_RESERVA.includes(Number(c.duracion_reserva)) ? Number(c.duracion_reserva) : 120,
    horarios: normalizarHorarios(c.horarios) ?? normalizarHorarios(workspace?.config?.negocio?.horarios) ?? HORARIOS_BASE,
    intervalo: [10, 15, 20, 30, 45, 60].includes(Number(c.intervalo)) ? Number(c.intervalo) : 30,
    anticipacionHoras: entre(c.anticipacion_horas, 0, 168, 2),
    diasAdelante: entre(c.dias_adelante, 1, 120, 30),
    confirmacion: c.confirmacion === 'manual' ? 'manual' : 'auto',
    mensaje: typeof c.mensaje === 'string' ? c.mensaje.slice(0, 500) : '',
    // Recordatorio al cliente por WhatsApp (o mail): prendido y 24 h antes por defecto
    recordatorio: {
      // CV-49: el plan Gratis no incluye recordatorios automáticos
      activo: c.recordatorio?.activo !== false && workspace?.config?.plan?.funciones?.recordatorios !== false,
      horas: HORAS_RECORDATORIO.includes(Number(c.recordatorio?.horas)) ? Number(c.recordatorio.horas) : 24,
    },
    // T10 (Bloque 15): cierres puntuales y vacaciones, y los feriados en que abre igual
    cierres: normalizarCierres(c.cierres),
    // CV-66: de qué país son los feriados (Argentina si no eligió)
    pais: paisValido(c.pais),
    feriadosAbiertos: normalizarFeriadosAbiertos(c.feriados_abiertos, paisValido(c.pais)),
    // T5: marcar "vino" solo los turnos que pasaron sin que nadie anote una ausencia (apagado por defecto)
    autoVino: c.auto_vino === true,
    // T15: al llegar el WhatsApp de quien reservó en la página, se le confirma solo (prendido por defecto)
    confirmarPorWhatsapp: c.confirmar_por_whatsapp !== false,
    // AU-50 (decisión de Maxi, 29/09): cuántas reservas a futuro puede tener una persona
    // desde la página pública. Lo elige cada negocio: por defecto 3 en turnos de a uno y 10 en clases.
    // Las clases fijas no cuentan.
    topeReservas: entre(c.tope_reservas, 1, 50, c.tipo === 'clases' ? TOPE_CLASES : TOPE_TURNOS),
    // CL1 (Bloque 17 bis): los planes por semana que arma el negocio (1, 2 o 3 veces, con precio informativo)
    planes: normalizarPlanes(c.planes),
    // 05/10 (Maxi): qué servicios hace cada profesional ({ persona: [servicios] }); quien no está, hace todos
    serviciosDe: normalizarServiciosDe(c.servicios_de),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** { persona: [servicios] } prolijo: ids válidos y sin repetir. Una lista vacía no cuenta (hace todos). */
export function normalizarServiciosDe(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return {};
  const out = {};
  for (const [persona, lista] of Object.entries(x)) {
    if (!UUID.test(persona) || !Array.isArray(lista)) continue;
    const ids = [...new Set(lista.filter((id) => typeof id === 'string' && UUID.test(id)))].slice(0, 200);
    if (ids.length) out[persona] = ids;
  }
  return out;
}

/** ¿Esa persona hace ese servicio? Sí, salvo que el negocio haya elegido otros para ella. */
export const haceServicio = (cfg, personaId, servicioId) => {
  const lista = cfg?.serviciosDe?.[personaId];
  return !lista || lista.includes(servicioId);
};

export const TOPE_TURNOS = 3;
export const TOPE_CLASES = 10;

/** Los planes de clases fijas, prolijos: [{ id, nombre, veces, precio, moneda, detalle, activo }]. */
export function normalizarPlanes(planes) {
  if (!Array.isArray(planes)) return [];
  const vistos = new Set();
  const out = [];
  for (const p of planes.slice(0, 20)) {
    if (!p || typeof p !== 'object') continue;
    const id = typeof p.id === 'string' && /^[a-z0-9-]{1,40}$/i.test(p.id) ? p.id : null;
    const veces = Number(p.veces);
    const nombre = typeof p.nombre === 'string' ? p.nombre.trim().slice(0, 60) : '';
    if (!id || vistos.has(id) || !Number.isInteger(veces) || veces < 1 || veces > 7 || !nombre) continue;
    vistos.add(id);
    const precio = p.precio === null || p.precio === undefined || p.precio === '' ? null : Number(p.precio);
    out.push({
      id,
      nombre,
      veces,
      precio: Number.isFinite(precio) && precio > 0 ? Math.round(precio * 100) / 100 : null,
      moneda: monedaValida(p.moneda),
      detalle: typeof p.detalle === 'string' && p.detalle.trim() ? p.detalle.trim().slice(0, 80) : null,
      activo: p.activo !== false,
    });
  }
  return out;
}

export { cerradoEl };

// ─── Fechas ────────────────────────────────────────────────────────────────

/** "2026-09-28" + minutos del día (hora de la empresa) → Date. */
export function instante(dia, minutos) {
  return instanteLocal(dia, minutos);
}

/** Date → "2026-09-28" (día en la zona de la empresa). */
export function diaLocal(fecha) {
  return diaDeLaZona(fecha);
}

/** Date → "14:30" (hora en la zona de la empresa). */
export function horaLocal(fecha) {
  return horaDeLaZona(fecha);
}

export function diaDeLaSemana(dia) {
  const [y, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

const NOMBRE_DIAS = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];

/**
 * T3 y M2: ¿el negocio está cerrado ese día? Feriado, cierre o vacaciones (el
 * motivo), o un día de la semana sin horario ("Los lunes no abre"). null si abre.
 * Es la misma cuenta que hace la app (turnos/util.ts → estadoDelDia).
 */
export function diaCerrado(cfg, dia) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia || '')) return null;
  const c = cerradoEl(cfg, dia);
  if (c) return c;
  const dow = diaDeLaSemana(dia);
  if (!(cfg?.horarios?.[String(dow)] ?? []).length) return { tipo: 'sin_horario', motivo: `Los ${NOMBRE_DIAS[dow]} no abre` };
  return null;
}

/** P2: los días cerrados de los próximos `dias` (para la tira de la página de mesas): { 'AAAA-MM-DD': motivo }. */
export function diasCerrados(cfg, desdeDia, dias) {
  const out = {};
  for (let i = 0; i < dias; i++) {
    const dia = diaLocal(instante(desdeDia, 12 * 60 + i * 24 * 60));
    const c = diaCerrado(cfg, dia);
    if (c) out[dia] = c.motivo;
  }
  return out;
}

export const esDia = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(new Date(`${v}T12:00:00Z`).getTime());

// ─── Equipo y horarios libres ──────────────────────────────────────────────

export async function equipoActivo(ws) {
  const { data } = await supabase
    .from('staff_members')
    .select('id, name, color, working_hours, team_member_id, descripcion')
    .eq('workspace_id', ws)
    .eq('active', true)
    .is('deleted_at', null)
    .order('display_order')
    .order('name');
  return data ?? [];
}

/** Franjas de ese día para una persona (o para la empresa si no hay equipo). */
export function franjas(cfg, persona, dow) {
  const propios = normalizarHorarios(persona?.working_hours);
  return (propios ?? cfg.horarios)[dow] ?? [];
}

/**
 * Lo ocupado en el Google Calendar conectado (A11): cuenta como ocupado para
 * todos (la empresa tiene un solo calendario conectado). Si Google está
 * conectado pero no se puede leer, tira AgendaDesconocida: nunca se toma como
 * "todo libre" (lo mismo que en las reuniones, SA-11).
 */
async function ocupadoEnGoogleComoTurnos(ws, desde, hasta) {
  const lista = await ocupadoEnGoogle({ workspaceId: ws, desde, hasta });
  return lista.map((o, i) => ({ id: `google-${i}`, start_at: o.inicio, end_at: o.fin, staff_member_id: null }));
}

async function ocupadosEntre(ws, desde, hasta) {
  const [propios, google] = await Promise.all([turnosEntre(ws, desde, hasta), ocupadoEnGoogleComoTurnos(ws, desde, hasta)]);
  return [...propios, ...google];
}

async function turnosEntre(ws, desde, hasta) {
  // Si la base no contesta se corta: una agenda vacía por un corte se leería como "todo libre"
  const data = await leer(
    supabase
      .from('appointments')
      .select('id, start_at, end_at, status, staff_member_id, service_id, contact_id, inscripcion_id, service:services(cupo)')
      .eq('workspace_id', ws)
      .is('deleted_at', null)
      .in('status', OCUPAN_CLASE)
      .lt('start_at', hasta.toISOString())
      .gt('end_at', desde.toISOString()),
    'los turnos',
  );
  // Los anotados a una clase no le sacan lugar a los turnos de a uno (T1). De
  // los turnos de a uno solo cuentan los vivos; de las clases, también los que
  // ya vinieron o faltaron (AU-39).
  return data
    .map(({ service, ...t }) => ({ ...t, clase: Number(service?.cupo) > 1 }))
    .filter((t) => t.clase || OCUPAN.includes(t.status));
}

// ─── Clases: fijos (CL1) y clases movidas o canceladas (AU-50) ────────────

/** Estados de una inscripción fija que ocupan su lugar (la baja, hasta su último día). */
export const FIJA_OCUPA = ['pendiente', 'activa', 'baja'];

/**
 * Las inscripciones fijas vigentes de la empresa, una fila por día y hora:
 * { inscripcion_id, service_id, dia, hora, desde, hasta, estado, contact_id, nombre, plan }.
 */
export async function fijasVigentes(ws) {
  const data = await leer(
    supabase
      .from('inscripciones_fijas_horarios')
      .select('service_id, dia, hora, inscripcion:inscripciones_fijas!inner(id, contact_id, contact_name_snapshot, plan, estado, desde, hasta, deleted_at, contact:contacts(name))')
      .eq('workspace_id', ws)
      .in('inscripcion.estado', FIJA_OCUPA)
      .is('inscripcion.deleted_at', null)
      .limit(5000),
    'los alumnos fijos',
  );
  return data
    .filter((f) => f.inscripcion && FIJA_OCUPA.includes(f.inscripcion.estado) && !f.inscripcion.deleted_at)
    .map((f) => ({
      inscripcion_id: f.inscripcion.id,
      service_id: f.service_id,
      dia: Number(f.dia),
      hora: f.hora,
      desde: f.inscripcion.desde,
      hasta: f.inscripcion.hasta,
      estado: f.inscripcion.estado,
      contact_id: f.inscripcion.contact_id,
      nombre: f.inscripcion.contact?.name ?? f.inscripcion.contact_name_snapshot ?? 'Sin nombre',
      plan: f.inscripcion.plan?.nombre ?? null,
    }));
}

const claveSesion = (servicioId, inicio) => `${servicioId}|${new Date(inicio).toISOString()}`;

/**
 * Todo lo que ocupa en las clases entre dos momentos: los turnos, los
 * alumnos fijos, las clases puntuales que ya tienen un turno de un fijo
 * (vino, no vino, avisó que falta) y las clases movidas o canceladas.
 */
export async function ocupacionDeClases(ws, desde, hasta) {
  const d = desde.toISOString();
  const h = hasta.toISOString();
  // Primero los turnos: si la base no contesta, el error es el de siempre
  const turnos = await turnosEntre(ws, desde, hasta);
  const [fijas, hechas, sesiones] = await Promise.all([
    fijasVigentes(ws),
    leer(supabase.from('appointments').select('inscripcion_id, inscripcion_inicio').eq('workspace_id', ws).not('inscripcion_id', 'is', null).is('deleted_at', null).gte('inscripcion_inicio', d).lt('inscripcion_inicio', h).limit(5000), 'las clases de los fijos'),
    leer(
      supabase
        .from('clases_sesiones')
        .select('service_id, inicio, estado, nuevo_inicio, motivo')
        .eq('workspace_id', ws)
        .or(`and(inicio.gte.${d},inicio.lt.${h}),and(nuevo_inicio.gte.${d},nuevo_inicio.lt.${h})`)
        .limit(2000),
      'las clases movidas',
    ),
  ]);
  return {
    turnos,
    fijas,
    hechas: new Set(hechas.map((x) => claveSesion(x.inscripcion_id, x.inscripcion_inicio))),
    sesiones: new Map(sesiones.map((x) => [claveSesion(x.service_id, x.inicio), x])),
    movidas: sesiones.filter((x) => x.estado === 'movida' && x.nuevo_inicio),
  };
}

/** Los alumnos fijos que ocupan su lugar (virtual) en una clase puntual. */
export function fijosEn(ocup, servicio, inicio) {
  if (!ocup?.fijas?.length) return [];
  const ini = new Date(inicio);
  const iso = ini.toISOString();
  // Clase cancelada o movida entera (AU-50): ahí no ocupa nadie fijo
  if (ocup.sesiones?.has(claveSesion(servicio.id, iso))) return [];
  const dia = diaLocal(ini);
  const dow = diaDeLaSemana(dia);
  const hh = horaLocal(ini);
  return ocup.fijas.filter((f) => f.service_id === servicio.id && f.dia === dow && f.hora === hh && f.desde <= dia && (!f.hasta || dia <= f.hasta) && !ocup.hechas?.has(claveSesion(f.inscripcion_id, iso)));
}

/** La clase puntual se canceló o se movió entera (AU-50). */
export const sesionDe = (ocup, servicioId, inicio) => ocup?.sesiones?.get(claveSesion(servicioId, inicio)) ?? null;

/**
 * A qué horas arranca una clase ese día: sus horas fijas o, si no tiene, las
 * del horario de atención. Sin las que se cancelaron o se movieron (AU-50) y
 * con las que se movieron a ese día.
 */
function iniciosDeClase({ cfg, servicio, dia, ocup = null }) {
  const out = [];
  // Feriado, cierre o vacaciones (T10): ese día no hay clases
  if (!cerradoEl(cfg, dia)) {
    const dow = diaDeLaSemana(dia);
    const fijos = normalizarHorariosFijos(servicio.horarios_fijos);
    if (fijos) out.push(...(fijos[dow] ?? []).map(aMinutos));
    else {
      const dur = Math.max(5, Number(servicio.duration_minutes) || 60);
      for (const [a, b] of franjas(cfg, null, dow)) {
        for (let m = aMinutos(a); m + dur <= aMinutos(b); m += cfg.intervalo) out.push(m);
      }
    }
  }
  const quedan = out.filter((m) => !sesionDe(ocup, servicio.id, instante(dia, m)));
  // Una clase movida a este día (la decidió el negocio: vale aunque el día esté cerrado)
  for (const x of ocup?.movidas ?? []) {
    if (x.service_id !== servicio.id || diaLocal(x.nuevo_inicio) !== dia) continue;
    const m = aMinutos(horaLocal(x.nuevo_inicio));
    if (!quedan.includes(m)) quedan.push(m);
  }
  return quedan.sort((a, b) => a - b);
}

/** Clases de un día con los lugares que quedan. conCompletas: también las que ya no tienen lugar. */
function calcularClase({ cfg, servicio, dia, ocup, ignorar, minimo, maximo, conCompletas = false }) {
  const dur = Math.max(5, Number(servicio.duration_minutes) || 60);
  const cupo = Number(servicio.cupo);
  const out = [];
  for (const m of iniciosDeClase({ cfg, servicio, dia, ocup })) {
    const ini = instante(dia, m);
    if (ini.getTime() < minimo || ini.getTime() > maximo) continue;
    const fin = new Date(ini.getTime() + dur * 60_000);
    const anotados = ocup.turnos.filter((o) => o.id !== ignorar && o.service_id === servicio.id && new Date(o.start_at) < fin && new Date(o.end_at) > ini);
    // CL1: los alumnos fijos ocupan su lugar en cada clase de sus días
    const fijos = fijosEn(ocup, servicio, ini);
    const lugares = Math.max(0, cupo - anotados.length - fijos.length);
    if (!lugares && !conCompletas) continue;
    out.push({
      inicio: ini.toISOString(),
      hora: horaLocal(ini),
      personas: [],
      lugares,
      cupo,
      anotados: [...anotados.map((o) => o.contact_id), ...fijos.map((f) => f.contact_id)].filter(Boolean),
      fijos: fijos.map((f) => ({ inscripcion_id: f.inscripcion_id, contact_id: f.contact_id, nombre: f.nombre, plan: f.plan, estado: f.estado })),
    });
  }
  return out.sort((a, b) => a.inicio.localeCompare(b.inicio));
}

/** Cálculo puro de los horarios libres de un día. */
function calcular({ cfg, servicio, dia, personas, ocupados, ignorar, minimo, maximo }) {
  // Feriado, cierre o vacaciones (T10): ese día no se ofrece nada
  if (cerradoEl(cfg, dia)) return [];
  const dur = Math.max(5, Number(servicio.duration_minutes) || 30);
  const dow = diaDeLaSemana(dia);
  const libres = new Map(); // inicio → ids de personas libres
  for (const p of personas.length ? personas : [null]) {
    for (const [a, b] of franjas(cfg, p, dow)) {
      for (let m = aMinutos(a); m + dur <= aMinutos(b); m += cfg.intervalo) {
        const ini = instante(dia, m);
        if (ini.getTime() < minimo || ini.getTime() > maximo) continue;
        const fin = new Date(ini.getTime() + dur * 60_000);
        const choca = ocupados.some(
          (o) => !o.clase && o.id !== ignorar && (!p || !o.staff_member_id || o.staff_member_id === p.id) && new Date(o.start_at) < fin && new Date(o.end_at) > ini,
        );
        if (choca) continue;
        const k = ini.toISOString();
        if (!libres.has(k)) libres.set(k, []);
        if (p) libres.get(k).push(p.id);
      }
    }
  }
  return [...libres.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([inicio, ps]) => ({ inicio, hora: horaLocal(inicio), personas: ps }));
}

function limites(cfg, publico, ahora) {
  return {
    minimo: publico ? ahora.getTime() + cfg.anticipacionHoras * HORA_MS : ahora.getTime(),
    maximo: publico ? ahora.getTime() + cfg.diasAdelante * DIA_MS : Infinity,
  };
}

/**
 * En una clase, quien atiende puede anotar a alguien mientras la clase no haya
 * terminado (el que llegó sobre la hora). Por la página pública y por el agente
 * se respeta la anticipación, como en cualquier turno.
 */
function limitesDeClase(cfg, servicio, publico, ahora) {
  const l = limites(cfg, publico, ahora);
  if (publico) return l;
  const dur = Math.max(5, Number(servicio.duration_minutes) || 60);
  return { ...l, minimo: ahora.getTime() - dur * 60_000 };
}

/**
 * Horarios libres de un día para un servicio.
 * publico: respeta la anticipación mínima y hasta cuántos días se puede sacar.
 * Si la empresa tiene equipo, un horario está libre si alguien lo tiene libre.
 */
export async function horariosLibres({ ws, cfg, servicio, dia, personaId = null, equipo = null, ignorar = null, publico = false, ahora = new Date(), conCompletas = false }) {
  if (!esDia(dia)) return [];
  if (esClase(servicio)) {
    // La clase la pone el negocio: no depende del equipo ni del Google Calendar
    const { minimo, maximo } = limitesDeClase(cfg, servicio, publico, ahora);
    const desde = instante(dia, 0);
    const hasta = instante(dia, 24 * 60);
    if (hasta.getTime() < minimo || desde.getTime() > maximo) return [];
    return calcularClase({ cfg, servicio, dia, ocup: await ocupacionDeClases(ws, desde, hasta), ignorar, minimo, maximo, conCompletas });
  }
  const todos = (equipo ?? (await equipoActivo(ws))).filter((p) => haceServicio(cfg, p.id, servicio.id));
  const personas = personaId ? todos.filter((p) => p.id === personaId) : todos;
  if (personaId && !personas.length) return [];
  // Si hay equipo pero nadie hace este servicio, no hay horarios (sin equipo, atiende el negocio)
  if (!personas.length && (equipo ?? (await equipoActivo(ws))).length) return [];
  const { minimo, maximo } = limites(cfg, publico, ahora);
  const desde = instante(dia, 0);
  const hasta = instante(dia, 24 * 60);
  if (hasta.getTime() < minimo || desde.getTime() > maximo) return [];
  const ocupados = await ocupadosEntre(ws, desde, hasta);
  return calcular({ cfg, servicio, dia, personas, ocupados, ignorar, minimo, maximo });
}

/** Próximos días con cuántos horarios libres hay en cada uno (una sola consulta). */
export async function diasConLugar({ ws, cfg, servicio, desdeDia, dias = 14, personaId = null, publico = true, ahora = new Date() }) {
  if (esClase(servicio)) {
    const { minimo, maximo } = limites(cfg, publico, ahora);
    const lista = [];
    for (let i = 0; i < dias; i++) lista.push(diaLocal(instante(desdeDia, 12 * 60 + i * 24 * 60)));
    const ocup = await ocupacionDeClases(ws, instante(lista[0], 0), instante(lista[lista.length - 1], 24 * 60));
    return lista.map((dia) => {
      const libres = calcularClase({ cfg, servicio, dia, ocup, ignorar: null, minimo, maximo }).length;
      const cierre = motivoDeCierre(cfg, dia);
      // P2: un día sin clase no es un día lleno (la página lo dice distinto)
      if (!cierre.cerrado && !libres && !iniciosDeClase({ cfg, servicio, dia, ocup }).length) return { dia, libres, cerrado: 'No hay clase ese día' };
      return { dia, libres, ...cierre };
    });
  }
  const equipo = await equipoActivo(ws);
  const todos = equipo.filter((p) => haceServicio(cfg, p.id, servicio.id));
  const personas = personaId ? todos.filter((p) => p.id === personaId) : todos;
  if (personaId && !personas.length) return [];
  if (!personas.length && equipo.length) return [];
  const { minimo, maximo } = limites(cfg, publico, ahora);
  const lista = [];
  for (let i = 0; i < dias; i++) lista.push(diaLocal(instante(desdeDia, 12 * 60 + i * 24 * 60)));
  const ocupados = await ocupadosEntre(ws, instante(lista[0], 0), instante(lista[lista.length - 1], 24 * 60));
  return lista.map((dia) => {
    const libres = calcular({ cfg, servicio, dia, personas, ocupados, ignorar: null, minimo, maximo }).length;
    // P2: un día sin horario está cerrado (no "completo"), salvo que igual haya lugar
    const cierre = libres ? motivoDeCierre(cfg, dia) : diaCerrado(cfg, dia) ? { cerrado: diaCerrado(cfg, dia).motivo } : {};
    return { dia, libres, ...cierre };
  });
}

/** { cerrado: 'Feriado: …' } si ese día el negocio no abre (para mostrarlo en la página). */
function motivoDeCierre(cfg, dia) {
  const c = cerradoEl(cfg, dia);
  return c ? { cerrado: c.motivo } : {};
}

// ─── Contacto y alta ───────────────────────────────────────────────────────

/**
 * El contacto de ese teléfono (o uno nuevo, con nuevo: true). Lo encuentra
 * aunque esté escrito distinto (AU-35: con o sin 9, 0 o 15), sin unir números
 * de otros países por parecido. completarMail: si ya existía sin mail, se le
 * carga el que vino. La reserva pública no lo hace: cualquiera que sepa el
 * teléfono de un cliente podría cargarle su propio mail y recibir sus
 * recordatorios.
 */
export async function contactoPorTelefono(ws, { nombre, telefono, email = null, origen = 'otro', completarMail = true }) {
  if (String(telefono || '').replace(/\D/g, '').length >= 8) {
    const data = await contactoConTelefono(ws, telefono, 'id, name, phone, email');
    if (data) {
      if (completarMail && email && !data.email) await supabase.from('contacts').update({ email }).eq('id', data.id).eq('workspace_id', ws);
      return data;
    }
  }
  const { data, error } = await supabase
    .from('contacts')
    .insert({ workspace_id: ws, name: nombre, phone: telefono, email, source: origen })
    .select('id, name, phone, email')
    .single();
  if (error) throw new Error(`No se pudo guardar el contacto: ${error.message}`);
  return { ...data, nuevo: true };
}

export const nuevoToken = () => randomBytes(12).toString('base64url');

const LETRAS_CODIGO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I: se leen bien en un mensaje

/** Código corto para el WhatsApp que manda el cliente al reservar (T15): "T-7K4M9Q" o "R-…". */
export function nuevoCodigo(prefijo = 'T') {
  return `${prefijo}-${[...randomBytes(6)].map((x) => LETRAS_CODIGO[x % LETRAS_CODIGO.length]).join('')}`;
}

/** Busca el código ("T-7K4M9Q", "R-…" o "F-…" de clases fijas, también en minúsculas) dentro de un mensaje (o null). */
export function codigoEnTexto(texto) {
  const m = String(texto ?? '').toUpperCase().match(/(?:^|[^A-Z0-9])([TRF])-([A-HJ-NP-Z2-9]{6})(?![A-Z0-9])/);
  return m ? `${m[1]}-${m[2]}` : null;
}

/** Lo que carga el equipo nace visto; lo que entra por la página o el agente, no (T11/T12). */
export const nuevoSinVer = (origen) => ['web', 'whatsapp', 'instagram', 'facebook'].includes(origen);

/**
 * Crea un turno. Si no se fuerza, el horario tiene que estar libre; si la
 * empresa tiene equipo y no se eligió a nadie, se asigna a quien esté libre.
 * Devuelve { turno } o { error, status }.
 */
export async function crearTurno({ ws, cfg, servicio, inicio, personaId = null, contacto, aNombreDe = null, notas = null, estado = 'confirmed', origen = 'manual', forzar = false, publico = false, creadoPor = null }) {
  const ini = new Date(inicio);
  if (Number.isNaN(ini.getTime())) return { status: 400, error: 'La hora del turno no es válida' };
  const fin = new Date(ini.getTime() + Math.max(5, Number(servicio.duration_minutes) || 30) * 60_000);
  const clase = esClase(servicio);
  // En una clase no se elige con quién: el lugar es de la clase
  if (clase) personaId = null;
  let persona = personaId;
  if (clase && contacto?.id) {
    // La misma persona no se anota dos veces a la misma clase
    const { data: ya } = await supabase
      .from('appointments')
      .select('id')
      .eq('workspace_id', ws)
      .eq('service_id', servicio.id)
      .eq('contact_id', contacto.id)
      .eq('start_at', ini.toISOString())
      .is('deleted_at', null)
      .in('status', OCUPAN_CLASE)
      .limit(1)
      .maybeSingle();
    if (ya) return { status: 409, error: 'Esa persona ya está anotada en esa clase.', code: 'ya_anotado' };
  }
  if (personaId && !clase && !forzar && !haceServicio(cfg, personaId, servicio.id)) return { status: 409, error: 'Esa persona no hace ese servicio. Elegí a otra.', code: 'no_hace_servicio' };
  if (!forzar) {
    let libres;
    try {
      libres = await horariosLibres({ ws, cfg, servicio, dia: diaLocal(ini), personaId, publico });
    } catch (err) {
      if (err instanceof AgendaDesconocida) return { status: 409, error: 'No pudimos revisar el Google Calendar conectado. Probá de nuevo en un rato.', code: 'agenda_desconocida' };
      throw err;
    }
    const hueco = libres.find((h) => h.inicio === ini.toISOString());
    if (!hueco) return { status: 409, error: clase ? 'Esa clase ya no tiene lugar. Elegí otra.' : 'Ese horario ya no está libre. Elegí otro.' };
    // CL1: quien viene fijo a esa clase ya tiene su lugar
    if (clase && contacto?.id && hueco.fijos?.some((f) => f.contact_id === contacto.id)) return { status: 409, error: 'Esa persona ya viene fija a esa clase.', code: 'ya_anotado' };
    persona = personaId ?? hueco.personas[0] ?? null;
  }
  const { data, error } = await supabase
    .from('appointments')
    .insert({
      workspace_id: ws,
      contact_id: contacto?.id ?? null,
      contact_name_snapshot: contacto?.name ?? null,
      contact_phone_snapshot: contacto?.phone ?? null,
      ...(aNombreDe ? { a_nombre_de: aNombreDe } : {}),
      service_id: servicio.id,
      staff_member_id: persona,
      start_at: ini.toISOString(),
      end_at: fin.toISOString(),
      status: estado,
      source: origen,
      notes: notas,
      token: nuevoToken(),
      created_by: creadoPor,
      sobreturno: !!forzar,
      visto_at: nuevoSinVer(origen) ? null : new Date().toISOString(),
      codigo: origen === 'web' ? nuevoCodigo('T') : null,
    })
    .select('*')
    .single();
  // Si dos entraron a la vez por el último lugar, la base deja pasar uno solo (0019)
  if (error) {
    if (error.code === '23P01') return { status: 409, error: clase ? 'Esa clase ya no tiene lugar. Elegí otra.' : 'Ese horario ya no está libre. Elegí otro.' };
    throw new Error(error.message);
  }
  return { turno: data };
}

/** ¿Esa persona ya está anotada en esa clase a esa hora (sin contar un turno dado)? (AU-42) */
export async function yaAnotado({ ws, servicioId, contactId, inicio, ignorar = null }) {
  if (!contactId) return false;
  let q = supabase.from('appointments').select('id').eq('workspace_id', ws).eq('service_id', servicioId).eq('contact_id', contactId).eq('start_at', new Date(inicio).toISOString()).is('deleted_at', null).in('status', OCUPAN_CLASE);
  if (ignorar) q = q.neq('id', ignorar);
  const { data } = await q.limit(1).maybeSingle();
  return !!data;
}

/**
 * Las clases de un día con sus anotados (T1): para la pantalla de Clases.
 * Devuelve [{ servicio_id, nombre, color, inicio, fin, hora, cupo, lugares,
 * turnos: [ids], fijos: [{ inscripcion_id, contact_id, nombre, plan }],
 * sesion?: { estado: 'cancelada' | 'movida', nuevo_inicio, motivo }, movida_de? }].
 */
export async function clasesDelDia({ ws, cfg, servicios, dia }) {
  if (!esDia(dia)) return [];
  if (!servicios.some(esClase)) return [];
  const desde = instante(dia, 0);
  const hasta = instante(dia, 24 * 60);
  const ocup = await ocupacionDeClases(ws, desde, hasta);
  const ocupados = ocup.turnos;
  // Una clase dada de baja igual se ve si ese día tiene anotados (AU-40): nunca se esconde a nadie
  const clases = servicios.filter((s) => esClase(s) && (s.active !== false || ocupados.some((o) => o.service_id === s.id)));
  const out = [];
  for (const s of clases) {
    const dur = Math.max(5, Number(s.duration_minutes) || 60);
    // Dada de baja: solo los horarios con gente
    const sesiones = s.active === false ? [] : calcularClase({ cfg, servicio: s, dia, ocup, ignorar: null, minimo: -Infinity, maximo: Infinity, conCompletas: true });
    const vistas = new Set(sesiones.map((x) => x.inicio));
    // Si alguien quedó anotado en un horario que ya no figura (se cambió la clase), igual se muestra
    for (const o of ocupados.filter((x) => x.service_id === s.id && !vistas.has(new Date(x.start_at).toISOString()))) {
      const inicio = new Date(o.start_at).toISOString();
      if (vistas.has(inicio)) continue;
      vistas.add(inicio);
      const n = ocupados.filter((x) => x.service_id === s.id && new Date(x.start_at).toISOString() === inicio).length;
      sesiones.push({ inicio, hora: horaLocal(inicio), lugares: Math.max(0, Number(s.cupo) - n), cupo: Number(s.cupo), fijos: [] });
    }
    for (const x of sesiones) {
      const turnos = ocupados.filter((o) => o.service_id === s.id && new Date(o.start_at).toISOString() === x.inicio).map((o) => o.id);
      const movidaDe = ocup.movidas.find((m) => m.service_id === s.id && new Date(m.nuevo_inicio).toISOString() === x.inicio);
      out.push({
        servicio_id: s.id,
        nombre: s.name,
        color: s.color ?? null,
        inicio: x.inicio,
        fin: new Date(new Date(x.inicio).getTime() + dur * 60_000).toISOString(),
        hora: x.hora,
        cupo: x.cupo,
        lugares: x.lugares,
        turnos,
        fijos: x.fijos ?? [],
        ...(movidaDe ? { movida_de: new Date(movidaDe.inicio).toISOString() } : {}),
      });
    }
    // AU-50: las clases de ese día que se cancelaron o se movieron se ven igual, con lo que pasó
    for (const [, x] of ocup.sesiones) {
      if (x.service_id !== s.id || diaLocal(x.inicio) !== dia) continue;
      const inicio = new Date(x.inicio).toISOString();
      out.push({
        servicio_id: s.id,
        nombre: s.name,
        color: s.color ?? null,
        inicio,
        fin: new Date(new Date(inicio).getTime() + dur * 60_000).toISOString(),
        hora: horaLocal(inicio),
        cupo: Number(s.cupo),
        lugares: 0,
        turnos: [],
        fijos: [],
        sesion: { estado: x.estado, nuevo_inicio: x.nuevo_inicio ? new Date(x.nuevo_inicio).toISOString() : null, motivo: x.motivo ?? null },
      });
    }
  }
  return out.sort((a, b) => a.inicio.localeCompare(b.inicio) || a.nombre.localeCompare(b.nombre));
}

export { AgendaDesconocida };
