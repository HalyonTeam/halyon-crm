// Qué le gusta a cada cliente (T5, Bloque 12): con quién se atiende, qué
// servicio pide, qué mesa prefiere, cada cuánto viene y si hace rato que no
// viene. Las sugerencias salen del historial de turnos y reservas (no gastan
// IA); la persona las confirma y quedan en contacts.preferencias. Nada se
// guarda solo.
import { leer, supabase } from '../db.js';
import { OCUPAN_MESA } from './salon.js';
import { diaDeLaSemana, diaLocal, horaLocal, OCUPAN } from './turnos.js';

const DIA_MS = 86_400_000;
const DIAS = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];

/** Cuánto para atrás se mira el historial. */
const MESES_DE_HISTORIAL = 18;
/** Visitas mínimas para hablar de una costumbre. */
const MINIMO_PARA_SUGERIR = 2;
/** Visitas mínimas (en días distintos) para calcular cada cuánto viene. */
const MINIMO_PARA_FRECUENCIA = 3;

export const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** "cada 3 semanas", "cada 10 días", "cada 2 meses". */
/** T1: cada cuántos días viene, en promedio: de la primera a la última visita, sobre los saltos entre visitas. */
export function cadaCuantosDias(dias) {
  const orden = [...dias].sort();
  const total = Math.round((new Date(`${orden.at(-1)}T12:00:00Z`) - new Date(`${orden[0]}T12:00:00Z`)) / DIA_MS);
  return Math.max(1, Math.round(total / Math.max(1, orden.length - 1)));
}

export function cadaCuanto(dias) {
  if (dias <= 10) return dias <= 1 ? 'todos los días' : `cada ${dias} días`;
  if (dias <= 49) {
    const s = Math.round(dias / 7);
    return s === 1 ? 'cada semana' : `cada ${s} semanas`;
  }
  const m = Math.round(dias / 30);
  return m <= 1 ? 'cada mes' : `cada ${m} meses`;
}

/** "hace 5 semanas", "hace 12 días", "hace 3 meses". */
export function haceCuanto(dias) {
  if (dias <= 0) return 'hoy';
  if (dias < 14) return `hace ${plural(dias, 'día', 'días')}`;
  if (dias <= 62) return `hace ${plural(Math.round(dias / 7), 'semana', 'semanas')}`;
  return `hace ${plural(Math.round(dias / 30), 'mes', 'meses')}`;
}

const franjaDe = (hhmm) => {
  const h = Number(hhmm.slice(0, 2));
  if (h < 12) return 'a la mañana';
  if (h < 15) return 'al mediodía';
  if (h < 20) return 'a la tarde';
  return 'a la noche';
};

/** Lo que más se repite, si es una costumbre (al menos 2 veces y la mitad de las veces). */
function loMasRepetido(valores, minimoParte = 0.5) {
  const cuenta = new Map();
  for (const v of valores) if (v) cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
  const [id, veces] = [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!id || veces < MINIMO_PARA_SUGERIR || veces / valores.length < minimoParte) return null;
  return { id, veces, de: valores.length };
}

/**
 * Cálculo puro: de las visitas (ya hechas) sale qué se le puede sugerir.
 * visitas: [{ inicio, profesional_id, servicio_id, mesa_id }]
 * proximo: inicio del próximo turno o reserva por venir (o null).
 */
export function sugerir(visitas, { proximo = null, ahora = new Date() } = {}) {
  const hechas = [...visitas].sort((a, b) => new Date(a.inicio) - new Date(b.inicio));
  const out = { visitas: hechas.length, profesional: null, servicio: null, mesa: null, horario: null, frecuencia: null, ultima_visita: null, aviso: null };
  if (!hechas.length) return out;
  out.ultima_visita = hechas[hechas.length - 1].inicio;
  out.profesional = loMasRepetido(hechas.map((v) => v.profesional_id).filter(Boolean));
  out.servicio = loMasRepetido(hechas.map((v) => v.servicio_id).filter(Boolean));
  out.mesa = loMasRepetido(hechas.map((v) => v.mesa_id).filter(Boolean));

  // Día y momento del día en que suele venir
  const dia = loMasRepetido(hechas.map((v) => String(diaDeLaSemana(diaLocal(v.inicio)) + 1)));
  const franja = loMasRepetido(hechas.map((v) => franjaDe(horaLocal(v.inicio))), 0.6);
  if (dia || franja) out.horario = { texto: [dia ? `los ${DIAS[Number(dia.id) - 1]}` : null, franja?.id ?? null].filter(Boolean).join(' '), veces: (dia ?? franja).veces, de: hechas.length };

  // Cada cuánto viene (T1): el tiempo entre la primera y la última visita, repartido entre las visitas
  // (antes, la mediana de los saltos: visitas agrupadas daban "cada 2 días" a quien viene cada 5)
  const dias = [...new Set(hechas.map((v) => diaLocal(v.inicio)))];
  if (dias.length >= MINIMO_PARA_FRECUENCIA) {
    const cada = cadaCuantosDias(dias);
    out.frecuencia = { dias: cada, texto: cadaCuanto(cada) };
    const desde = Math.floor((ahora.getTime() - new Date(out.ultima_visita).getTime()) / DIA_MS);
    // Se avisa cuando pasó bastante más de lo que suele tardar, y no tiene nada agendado
    const limite = Math.max(Math.round(cada * 1.5), cada + 7);
    if (!proximo && desde >= limite) out.aviso = { dias: desde, texto: `${haceCuanto(desde).replace(/^h/, 'H')} que no viene (suele venir ${cadaCuanto(cada)})` };
  }
  return out;
}

const desdeCuando = (ahora = new Date()) => new Date(ahora.getTime() - MESES_DE_HISTORIAL * 30 * DIA_MS).toISOString();

/** ¿Cuenta como una visita hecha? Atendido, o confirmado y ya pasó (no todos marcan "atendido"). */
const turnoHecho = (t, ahora) => t.status === 'completed' || (t.status === 'confirmed' && new Date(t.end_at) < ahora);
const reservaHecha = (r, ahora) => r.status === 'completed' || (['confirmed', 'in_progress'].includes(r.status) && new Date(r.end_at) < ahora);

async function turnosDe(ws, contactos, ahora) {
  let q = supabase.from('appointments').select('contact_id, start_at, end_at, status, staff_member_id, service_id').eq('workspace_id', ws).is('deleted_at', null).gte('start_at', desdeCuando(ahora)).not('contact_id', 'is', null).order('start_at').limit(5000);
  if (contactos) q = q.in('contact_id', contactos);
  return leer(q, 'las visitas');
}

async function reservasDe(ws, contactos, ahora) {
  let q = supabase.from('reservations').select('contact_id, start_at, end_at, status, resource_id').eq('workspace_id', ws).is('deleted_at', null).gte('start_at', desdeCuando(ahora)).not('contact_id', 'is', null).order('start_at').limit(5000);
  if (contactos) q = q.in('contact_id', contactos);
  return leer(q, 'las visitas');
}

/** Visitas hechas y próximo turno o reserva, por contacto. */
async function historial(ws, contactos = null, ahora = new Date()) {
  const [turnos, reservas] = await Promise.all([turnosDe(ws, contactos, ahora), reservasDe(ws, contactos, ahora)]);
  const por = new Map();
  const de = (id) => {
    if (!por.has(id)) por.set(id, { visitas: [], proximo: null });
    return por.get(id);
  };
  const anotarProximo = (h, inicio) => {
    if (new Date(inicio) > ahora && (!h.proximo || new Date(inicio) < new Date(h.proximo))) h.proximo = inicio;
  };
  for (const t of turnos) {
    const h = de(t.contact_id);
    if (turnoHecho(t, ahora)) h.visitas.push({ inicio: t.start_at, profesional_id: t.staff_member_id, servicio_id: t.service_id, mesa_id: null });
    else if (OCUPAN.includes(t.status)) anotarProximo(h, t.start_at);
  }
  for (const r of reservas) {
    const h = de(r.contact_id);
    if (reservaHecha(r, ahora)) h.visitas.push({ inicio: r.start_at, profesional_id: null, servicio_id: null, mesa_id: r.resource_id });
    else if (OCUPAN_MESA.includes(r.status)) anotarProximo(h, r.start_at);
  }
  return por;
}

/** Nombres de profesionales, servicios y mesas de la empresa (para mostrar las preferencias). */
async function nombresDe(ws) {
  const [{ data: equipo }, { data: servicios }, { data: mesas }] = await Promise.all([
    supabase.from('staff_members').select('id, name').eq('workspace_id', ws).is('deleted_at', null),
    supabase.from('services').select('id, name').eq('workspace_id', ws).is('deleted_at', null),
    supabase.from('resources').select('id, name').eq('workspace_id', ws).eq('type', 'mesa').is('deleted_at', null),
  ]);
  const mapa = (xs) => new Map((xs ?? []).map((x) => [x.id, x.name]));
  return { profesional: mapa(equipo), servicio: mapa(servicios), mesa: mapa(mesas) };
}

const conNombre = (s, nombres) => (s && nombres.has(s.id) ? { id: s.id, nombre: nombres.get(s.id), veces: s.veces, de: s.de } : null);

/** Lo confirmado, con sus nombres (lo que ya no existe en la empresa no se muestra). */
function confirmadasDe(preferencias, nombres) {
  const p = preferencias ?? {};
  const dato = (id, mapa) => (id && mapa.has(id) ? { id, nombre: mapa.get(id) } : null);
  return {
    profesional: dato(p.profesional_id, nombres.profesional),
    servicio: dato(p.servicio_id, nombres.servicio),
    mesa: dato(p.mesa_id, nombres.mesa),
    nota: typeof p.nota === 'string' && p.nota.trim() ? p.nota.trim() : null,
    confirmada_at: p.confirmada_at ?? null,
  };
}

/**
 * Las preferencias de un cliente: lo confirmado, lo que sugiere el historial
 * (solo lo que todavía no está confirmado igual), cada cuánto viene y el aviso.
 */
export async function preferenciasDe(ws, contacto, ahora = new Date()) {
  const [por, nombres] = await Promise.all([historial(ws, [contacto.id], ahora), nombresDe(ws)]);
  const h = por.get(contacto.id) ?? { visitas: [], proximo: null };
  const s = sugerir(h.visitas, { proximo: h.proximo, ahora });
  const confirmadas = confirmadasDe(contacto.preferencias, nombres);
  const nueva = (sug, conf) => (sug && sug.id !== conf?.id ? sug : null);
  return {
    confirmadas,
    sugeridas: {
      profesional: nueva(conNombre(s.profesional, nombres.profesional), confirmadas.profesional),
      servicio: nueva(conNombre(s.servicio, nombres.servicio), confirmadas.servicio),
      mesa: nueva(conNombre(s.mesa, nombres.mesa), confirmadas.mesa),
    },
    horario: s.horario,
    frecuencia: s.frecuencia,
    visitas: s.visitas,
    ultima_visita: s.ultima_visita,
    proximo: h.proximo,
    aviso: s.aviso,
  };
}

/** Clientes que hace rato que no vienen (más tiempo que el que suelen tardar), sin nada agendado. */
export async function paraVolver(ws, { limite = 50, ahora = new Date() } = {}) {
  const por = await historial(ws, null, ahora);
  const lista = [];
  for (const [id, h] of por) {
    const s = sugerir(h.visitas, { proximo: h.proximo, ahora });
    if (s.aviso) lista.push({ contact_id: id, aviso: s.aviso, frecuencia: s.frecuencia, ultima_visita: s.ultima_visita, visitas: s.visitas, atraso: s.aviso.dias - s.frecuencia.dias });
  }
  // Primero los más fieles (más visitas); entre iguales, el que se fue hace menos
  lista.sort((a, b) => b.visitas - a.visitas || a.atraso - b.atraso);
  const elegidos = lista.slice(0, limite);
  if (!elegidos.length) return { total: 0, clientes: [] };
  const { data: contactos } = await supabase.from('contacts').select('id, name, phone').eq('workspace_id', ws).is('deleted_at', null).in('id', elegidos.map((x) => x.contact_id));
  const de = new Map((contactos ?? []).map((c) => [c.id, c]));
  return {
    total: lista.length,
    clientes: elegidos.filter((x) => de.has(x.contact_id)).map((x) => ({ id: x.contact_id, nombre: de.get(x.contact_id).name, telefono: de.get(x.contact_id).phone, visitas: x.visitas, ultima_visita: x.ultima_visita, frecuencia: x.frecuencia, aviso: x.aviso.texto, dias: x.aviso.dias })),
  };
}

/** Las preferencias confirmadas, en una línea para el agente ("se atiende con Ana; suele pedir Corte"). */
export async function preferenciasParaElBot(ws, contacto) {
  const p = contacto?.preferencias ?? {};
  if (!p.profesional_id && !p.servicio_id && !p.mesa_id && !p.nota) return null;
  const c = confirmadasDe(p, await nombresDe(ws));
  const partes = [c.profesional && `se atiende con ${c.profesional.nombre}`, c.servicio && `suele pedir ${c.servicio.nombre}`, c.mesa && `prefiere la ${c.mesa.nombre}`, c.nota].filter(Boolean);
  return partes.length ? partes.join('; ') : null;
}
