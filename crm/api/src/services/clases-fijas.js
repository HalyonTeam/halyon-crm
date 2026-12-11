// Clases fijas y planes por semana (CL1, Bloque 17 bis de la etapa 5).
//
// Un alumno queda anotado todas las semanas en sus clases (por ejemplo,
// lunes, miércoles y viernes a las 18) sin reservar cada una. Su lugar queda
// tomado en cada clase de esos días (ver `fijosEn` en services/turnos.js y
// halyon_fijos_en en la base, migración 0046).
//
// Los planes (1, 2 o 3 veces por semana, con precio) los arma cada negocio
// en Configurar turnos (config.turnos.planes). El precio es informativo: no
// se cobra nada online.
//
// REGLAS reúne las decisiones que Maxi todavía no tomó (provisorias,
// 29/09): cambiar una regla es cambiar un valor acá.
import { PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { cerradoEl, diaDeLaSemana, diaLocal, esClase, horaLocal, instante, normalizarHorariosFijos, nuevoToken, ocupacionDeClases, fijosEn, sesionDe, aMinutos } from './turnos.js';

export const REGLAS = {
  // Cuántas semanas hacia adelante se revisa que haya lugar al anotarse fijo
  semanas: 12,
  // Feriados y cierres: esa semana no hay clase, no se guarda el lugar ni se descuenta nada
  feriados: 'no_hay_clase',
  // Faltas: el alumno avisa con su link (o se lo marca el negocio) y el lugar se libera solo esa vez
  faltaHastaElInicio: true,
  // Baja: desde el link o desde el negocio; libera los lugares desde la semana siguiente
  bajaDesde: 'semana_siguiente',
  // Cupo: una clase fija no se pasa del cupo; si un día no tiene lugar, no se puede elegir
  // Un pedido pendiente ya guarda el lugar (como un turno por confirmar)
  pendienteOcupa: true,
};

export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;

/** Hoy en la zona del negocio ("2026-09-30"). */
export const hoyAR = (ahora = new Date()) => diaLocal(ahora);

/** Suma días a "AAAA-MM-DD". */
export function sumarDias(dia, n) {
  return new Date(new Date(`${dia}T12:00:00Z`).getTime() + n * DIA_MS).toISOString().slice(0, 10);
}

/** El domingo de la semana de ese día (la semana va de lunes a domingo). */
export function domingoDe(dia) {
  const dow = diaDeLaSemana(dia);
  return sumarDias(dia, dow === 0 ? 0 : 7 - dow);
}

/** Último día que ocupa una baja pedida hoy (REGLAS.bajaDesde). */
export function hastaDeLaBaja(hoy = hoyAR()) {
  return REGLAS.bajaDesde === 'semana_siguiente' ? domingoDe(hoy) : sumarDias(hoy, -1);
}

/** "18:00" → "18" / "18:30" → "18:30" (así se dice). */
export const horaDicha = (h) => (h.endsWith(':00') ? String(Number(h.slice(0, 2))) : h.replace(/^0/, ''));

/**
 * Los días y horas de una inscripción en palabras: "lunes, miércoles y
 * viernes a las 18" (o por clase si son varias: "Yoga: lunes 18 · Pilates: jueves 9").
 */
export function textoHorarios(horarios, nombres = new Map()) {
  const orden = (h) => ((h.dia + 6) % 7) * 10000 + aMinutos(h.hora);
  const lista = [...horarios].sort((a, b) => orden(a) - orden(b));
  const porClase = new Map();
  for (const h of lista) {
    const k = h.service_id;
    if (!porClase.has(k)) porClase.set(k, []);
    porClase.get(k).push(h);
  }
  const una = (hs) => {
    const horas = [...new Set(hs.map((h) => h.hora))];
    if (horas.length === 1) {
      const dias = hs.map((h) => DIAS[h.dia]);
      const juntos = dias.length > 1 ? `${dias.slice(0, -1).join(', ')} y ${dias[dias.length - 1]}` : dias[0];
      return `${juntos} a las ${horaDicha(horas[0])}`;
    }
    return hs.map((h) => `${DIAS[h.dia]} ${horaDicha(h.hora)}`).join(', ');
  };
  if (porClase.size <= 1) return una(lista);
  return [...porClase.entries()].map(([id, hs]) => `${nombres.get(id) ?? 'Clase'}: ${una(hs)}`).join(' · ');
}

/** "Lun 18:00" (para la pantalla). */
export const horarioCorto = (h) => `${DIAS_CORTOS[h.dia]} ${h.hora}`;

const CAMPOS = 'id, workspace_id, contact_id, contact_name_snapshot, contact_phone_snapshot, plan, estado, desde, hasta, origen, notas, motivo, token, codigo, visto_at, conversacion_id, whatsapp_at, aviso_fallo, created_at, updated_at, contact:contacts(id, name, phone, email), horarios:inscripciones_fijas_horarios(service_id, dia, hora, servicio:services(id, name, color))';

/** Cómo se ve una inscripción en el CRM. */
export function verInscripcion(x, hoy = hoyAR()) {
  const horarios = (x.horarios ?? []).map((h) => ({ servicio_id: h.service_id, servicio: h.servicio?.name ?? 'Clase', color: h.servicio?.color ?? null, dia: Number(h.dia), hora: h.hora }));
  const nombres = new Map(horarios.map((h) => [h.servicio_id, h.servicio]));
  const vigente = ['pendiente', 'activa'].includes(x.estado) || (x.estado === 'baja' && (!x.hasta || x.hasta >= hoy));
  return {
    id: x.id,
    estado: x.estado,
    vigente,
    contacto: x.contact ? { id: x.contact.id, nombre: x.contact.name, telefono: x.contact.phone } : null,
    nombre: x.contact?.name ?? x.contact_name_snapshot ?? 'Sin nombre',
    telefono: x.contact?.phone ?? x.contact_phone_snapshot ?? null,
    plan: x.plan ?? null,
    horarios: horarios.map((h) => ({ ...h, texto: horarioCorto(h) })),
    texto: textoHorarios(horarios.map((h) => ({ ...h, service_id: h.servicio_id })), nombres),
    desde: x.desde,
    hasta: x.hasta,
    origen: x.origen,
    notas: x.notas,
    motivo: x.motivo,
    codigo: x.codigo,
    visto: !!x.visto_at,
    conversacion_id: x.conversacion_id,
    whatsapp_at: x.whatsapp_at,
    aviso_fallo: x.aviso_fallo ?? null,
    link: `${PAGINAS_URL}/fijo/${x.token}`,
    creada: x.created_at,
  };
}

/** Las inscripciones de la empresa (con sus días), filtradas. */
export async function listarFijas(ws, { estados = null, contacto = null, id = null } = {}) {
  let q = supabase.from('inscripciones_fijas').select(CAMPOS).eq('workspace_id', ws).is('deleted_at', null).order('created_at', { ascending: false }).limit(500);
  if (estados) q = q.in('estado', estados);
  if (contacto) q = q.eq('contact_id', contacto);
  if (id) q = q.eq('id', id);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function fijaDe(ws, id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return null;
  return (await listarFijas(ws, { id }))[0] ?? null;
}

export async function fijaPorToken(token) {
  if (!/^[a-f0-9]{32}$/.test(token || '')) return null;
  const { data } = await supabase.from('inscripciones_fijas').select(CAMPOS).eq('token', token).is('deleted_at', null).maybeSingle();
  return data;
}

// ─── Días y horarios que se pueden elegir ────────────────────────────────

/** Las clases con sus días y horas fijas: [{ servicio, dia, hora }]. */
export function horariosDeClases(servicios, { soloOnline = false } = {}) {
  const out = [];
  for (const s of servicios) {
    if (!esClase(s) || s.active === false || s.deleted_at) continue;
    if (soloOnline && s.reserva_online === false) continue;
    const fijos = normalizarHorariosFijos(s.horarios_fijos);
    if (!fijos) continue;
    for (let d = 0; d <= 6; d++) for (const hora of fijos[d] ?? []) out.push({ servicio: s, dia: d, hora });
  }
  return out;
}

/**
 * Revisa los días elegidos: que sean horarios reales de una clase y sin
 * repetir. Devuelve { horarios: [{ service_id, dia, hora }] } o { error }.
 */
export function validarHorarios(servicios, elegidos) {
  const validos = horariosDeClases(servicios);
  const vistos = new Set();
  const out = [];
  for (const e of elegidos ?? []) {
    const s = validos.find((v) => (v.servicio.id === e.servicio_id || (e.servicio && v.servicio.slug === e.servicio)) && v.dia === Number(e.dia) && v.hora === e.hora);
    if (!s) return { error: 'Uno de los horarios elegidos no es de una clase. Elegí de la lista.' };
    const k = `${s.servicio.id}|${s.dia}|${s.hora}`;
    if (vistos.has(k)) return { error: 'Elegiste dos veces el mismo horario.' };
    vistos.add(k);
    out.push({ service_id: s.servicio.id, dia: s.dia, hora: s.hora });
  }
  if (!out.length) return { error: 'Elegí al menos un día y horario.' };
  return { horarios: out };
}

/** Las próximas n clases de ese día y hora (sin las de días cerrados), desde hoy. */
function proximasSesiones({ cfg, dia, hora, desde, semanas, ahora }) {
  const out = [];
  let d = sumarDias(desde, (dia - diaDeLaSemana(desde) + 7) % 7);
  for (let k = 0; k < semanas; k++, d = sumarDias(d, 7)) {
    const ini = instante(d, aMinutos(hora));
    if (ini.getTime() <= ahora.getTime()) continue;
    // Feriado, cierre o vacaciones: esa semana no hay clase (REGLAS.feriados)
    if (cerradoEl(cfg, d)) continue;
    out.push(ini);
  }
  return out;
}

/**
 * Los lugares fijos que quedan en cada día y hora de cada clase: el cupo
 * menos lo más lleno de las próximas semanas (anotados sueltos y fijos).
 * ignorar: una inscripción que no se cuenta (al cambiarle los días).
 * Devuelve [{ servicio_id, slug, servicio, dia, hora, cupo, lugares }].
 */
export async function lugaresFijos({ ws, cfg, servicios, soloOnline = false, ignorar = null, semanas = REGLAS.semanas, ahora = new Date() }) {
  const lista = horariosDeClases(servicios, { soloOnline });
  if (!lista.length) return [];
  const hoy = hoyAR(ahora);
  const ocup = await ocupacionDeClases(ws, instante(hoy, 0), instante(sumarDias(hoy, semanas * 7 + 7), 0));
  if (ignorar) ocup.fijas = ocup.fijas.filter((f) => f.inscripcion_id !== ignorar);
  return lista.map(({ servicio, dia, hora }) => {
    const dur = Math.max(5, Number(servicio.duration_minutes) || 60);
    let peor = 0;
    for (const ini of proximasSesiones({ cfg, dia, hora, desde: hoy, semanas, ahora })) {
      if (sesionDe(ocup, servicio.id, ini)) continue;
      const fin = new Date(ini.getTime() + dur * 60_000);
      const sueltos = ocup.turnos.filter((o) => o.service_id === servicio.id && new Date(o.start_at) < fin && new Date(o.end_at) > ini).length;
      peor = Math.max(peor, sueltos + fijosEn(ocup, servicio, ini).length);
    }
    // Aunque no haya clases por venir (vacaciones largas), los fijos siguen ocupando
    const fijos = ocup.fijas.filter((f) => f.service_id === servicio.id && f.dia === dia && f.hora === hora && (!f.hasta || f.hasta >= hoy)).length;
    peor = Math.max(peor, fijos);
    const cupo = Number(servicio.cupo);
    return { servicio_id: servicio.id, slug: servicio.slug, servicio: servicio.name, color: servicio.color ?? null, dia, hora, cupo, lugares: Math.max(0, cupo - peor), fijos };
  });
}

// ─── Alta, cambio y baja ───────────────────────────────────────────────────

/**
 * Guarda una inscripción (alta o cambio de días) en la base, que revisa el
 * cupo con el candado de la empresa. Devuelve { id } o { status, error, code }.
 */
export async function guardarFija({ ws, id = null, datos = {}, horarios }) {
  const { data, error } = await supabase.rpc('halyon_fija_guardar', { p_ws: ws, p_id: id, p_datos: datos, p_horarios: horarios, p_semanas: REGLAS.semanas });
  if (!error) return { id: data };
  if (error.code === '23P01') {
    const [, dia, hora] = String(error.details ?? '').split('|');
    const cuando = dia !== undefined && hora ? ` el ${DIAS[Number(dia)]} a las ${horaDicha(hora)}` : '';
    return { status: 409, code: 'sin_lugar', error: `No hay lugar fijo${cuando}: esa clase ya está completa alguna de las próximas semanas. Elegí otro horario.`, horario: dia !== undefined ? { dia: Number(dia), hora } : null };
  }
  if (error.code === 'P0001') return { status: 400, error: error.message };
  if (error.code === 'P0002') return { status: 409, error: error.message };
  if (error.code === '23503') return { status: 404, error: 'Ese dato es de otra empresa.' };
  throw new Error(error.message);
}

/**
 * Da de baja una inscripción. Pendiente: se cancela ya (no llegó a ocupar).
 * Activa: libera los lugares desde la semana siguiente (REGLAS.bajaDesde).
 * Devuelve la fila nueva o null si ya no estaba vigente.
 */
export async function darDeBaja({ ws, fila, motivo, hoy = hoyAR() }) {
  if (!['pendiente', 'activa'].includes(fila.estado)) return null;
  const pendiente = fila.estado === 'pendiente';
  const hasta = pendiente ? sumarDias(fila.desde, -1) : hastaDeLaBaja(hoy) < fila.desde ? sumarDias(fila.desde, -1) : hastaDeLaBaja(hoy);
  const { data, error } = await supabase
    .from('inscripciones_fijas')
    .update({ estado: pendiente ? 'cancelada' : 'baja', hasta, motivo: motivo ?? null, updated_at: new Date().toISOString() })
    .eq('id', fila.id)
    .eq('workspace_id', ws)
    .eq('estado', fila.estado)
    .select('id')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  // Las clases que ya se habían pasado a un turno propio (una clase movida) después de la baja, se cancelan
  if (hasta) {
    await supabase
      .from('appointments')
      .update({ status: 'cancelled', cancellation_reason: 'Se dio de baja del plan', updated_at: new Date().toISOString() })
      .eq('workspace_id', ws)
      .eq('inscripcion_id', fila.id)
      .in('status', ['confirmed', 'pending_confirmation'])
      .gt('start_at', instante(sumarDias(hasta, 1), 0).toISOString());
  }
  return { ...fila, estado: pendiente ? 'cancelada' : 'baja', hasta };
}

/**
 * La clase puntual de un alumno fijo pasa a ser un turno propio (para marcar
 * que vino, que no vino o que avisó que falta). Si ya lo tenía, lo devuelve.
 * estado: 'confirmed' (queda como turno para tocarlo), 'cancelled' (avisó que falta).
 * Devuelve { turno } o { status, error, code }.
 */
export async function claseDelFijo({ ws, fila, servicio, inicio, estado = 'confirmed', motivo = null, origen = 'manual', creadoPor = null }) {
  const ini = new Date(inicio);
  const iso = ini.toISOString();
  const { data: ya } = await supabase.from('appointments').select('*').eq('workspace_id', ws).eq('inscripcion_id', fila.id).eq('inscripcion_inicio', iso).is('deleted_at', null).maybeSingle();
  if (ya) return { turno: ya, ya: true };
  const fin = new Date(ini.getTime() + Math.max(5, Number(servicio.duration_minutes) || 60) * 60_000);
  const { data, error } = await supabase
    .from('appointments')
    .insert({
      workspace_id: ws,
      contact_id: fila.contact_id ?? null,
      contact_name_snapshot: fila.contact?.name ?? fila.contact_name_snapshot ?? null,
      contact_phone_snapshot: fila.contact?.phone ?? fila.contact_phone_snapshot ?? null,
      service_id: servicio.id,
      staff_member_id: null,
      start_at: iso,
      end_at: fin.toISOString(),
      status: estado,
      cancellation_reason: estado === 'cancelled' ? motivo || 'Avisó que falta' : null,
      source: origen === 'web' ? 'web' : 'manual',
      token: nuevoToken(),
      created_by: creadoPor,
      visto_at: new Date().toISOString(),
      inscripcion_id: fila.id,
      inscripcion_inicio: iso,
    })
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') {
      const { data: otra } = await supabase.from('appointments').select('*').eq('workspace_id', ws).eq('inscripcion_id', fila.id).eq('inscripcion_inicio', iso).is('deleted_at', null).maybeSingle();
      if (otra) return { turno: otra, ya: true };
    }
    if (error.code === '23P01') return { status: 409, code: 'ocupado', error: 'Esa clase ya está completa.' };
    throw new Error(error.message);
  }
  return { turno: data };
}

/**
 * ¿Esa clase es de ese alumno fijo? (un día y hora suyos, con la inscripción
 * vigente ese día). Devuelve el servicio o null.
 */
export function esSuClase(fila, servicios, inicio) {
  const ini = new Date(inicio);
  if (Number.isNaN(ini.getTime())) return null;
  const dia = diaLocal(ini);
  const dow = diaDeLaSemana(dia);
  const hh = horaLocal(ini);
  if (fila.desde > dia || (fila.hasta && dia > fila.hasta)) return null;
  const h = (fila.horarios ?? []).find((x) => Number(x.dia) === dow && x.hora === hh);
  return h ? (servicios.find((s) => s.id === h.service_id) ?? null) : null;
}

/**
 * Las próximas clases de un alumno fijo (para su link y para su ficha):
 * [{ inicio, servicio, estado: 'va' | 'falta' | 'vino' | 'no_vino' | 'cerrado' | 'cancelada' | 'movida', motivo?, nuevo_inicio? }].
 */
export async function proximasDelFijo({ ws, cfg, fila, servicios, dias = 14, ahora = new Date() }) {
  const hoy = hoyAR(ahora);
  const desde = fila.desde > hoy ? fila.desde : hoy;
  const hasta = fila.hasta && fila.hasta < sumarDias(hoy, dias) ? fila.hasta : sumarDias(hoy, dias);
  if (hasta < desde) return [];
  const { data: suyos } = await supabase.from('appointments').select('id, start_at, status, cancellation_reason, inscripcion_inicio').eq('workspace_id', ws).eq('inscripcion_id', fila.id).is('deleted_at', null);
  const porInicio = new Map((suyos ?? []).map((t) => [new Date(t.inscripcion_inicio).toISOString(), t]));
  const { data: sesiones } = await supabase.from('clases_sesiones').select('service_id, inicio, estado, nuevo_inicio, motivo').eq('workspace_id', ws).gte('inicio', instante(desde, 0).toISOString()).lt('inicio', instante(sumarDias(hasta, 1), 0).toISOString());
  const out = [];
  for (let d = desde; d <= hasta; d = sumarDias(d, 1)) {
    const dow = diaDeLaSemana(d);
    for (const h of fila.horarios ?? []) {
      if (Number(h.dia) !== dow) continue;
      const servicio = servicios.find((s) => s.id === h.service_id);
      if (!servicio) continue;
      const ini = instante(d, aMinutos(h.hora));
      if (ini.getTime() + Math.max(5, Number(servicio.duration_minutes) || 60) * 60_000 <= ahora.getTime()) continue;
      const iso = ini.toISOString();
      const base = { inicio: iso, servicio: servicio.name, servicio_id: servicio.id };
      const cierre = cerradoEl(cfg, d);
      const sesion = (sesiones ?? []).find((x) => x.service_id === servicio.id && new Date(x.inicio).toISOString() === iso);
      const t = porInicio.get(iso);
      if (sesion?.estado === 'cancelada') out.push({ ...base, estado: 'cancelada', motivo: sesion.motivo ?? null });
      else if (sesion?.estado === 'movida') out.push({ ...base, estado: t?.status === 'cancelled' ? 'falta' : 'movida', nuevo_inicio: new Date(sesion.nuevo_inicio).toISOString() });
      else if (cierre) out.push({ ...base, estado: 'cerrado', motivo: cierre.motivo });
      else if (t?.status === 'cancelled') out.push({ ...base, estado: 'falta', motivo: t.cancellation_reason });
      else if (t?.status === 'completed') out.push({ ...base, estado: 'vino' });
      else if (t?.status === 'no_show') out.push({ ...base, estado: 'no_vino' });
      else out.push({ ...base, estado: 'va' });
    }
  }
  return out.sort((a, b) => a.inicio.localeCompare(b.inicio));
}

/** ¿Todavía puede avisar que falta a esa clase? (hasta que empiece: REGLAS.faltaHastaElInicio) */
export const puedeAvisarFalta = (inicio, ahora = new Date()) => (REGLAS.faltaHastaElInicio ? new Date(inicio).getTime() > ahora.getTime() : new Date(inicio).getTime() - ahora.getTime() > 2 * HORA_MS);
