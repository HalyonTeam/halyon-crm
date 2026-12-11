// Un agente por número (Bloque 16 bis). Cada WhatsApp conectado (fila de
// cuentas_canal) tiene su agente en `cuentas_canal.bot`, que hereda la
// configuración general hasta que se cambia:
//   tareas       ['turnos' | 'ventas' | 'atencion'] o ['todo'] (null = todo)
//   prompt       instrucciones propias (null = las generales)
//   saludo       / cierre (null = los generales)
//   horario      { modo: siempre | dentro | fuera | propio, dias?, desde?, hasta? }
//   herramientas ['turnos', 'calificar', 'cita', 'propiedades', 'datos'] (null = todas las de sus tareas)
//   derivar_a    { turnos?: memberId, ventas?: memberId, atencion?: memberId }
//
// Con varias tareas (BOT2) el agente trabaja un tema por vez: detecta de qué
// habla la persona (turnos, ventas o consulta), usa solo las instrucciones y
// herramientas de ese tema, y el tema queda en la charla (Chats lo muestra).
import { diaLocal, formateador, instanteLocal, sumarDias } from '../lib/hora.js';
import { supabase } from '../db.js';
import { chat } from './ia.js';
import { normalizarHorarios } from './turnos.js';

export const TAREAS = ['turnos', 'ventas', 'atencion'];
export const HERRAMIENTAS = ['turnos', 'calificar', 'cita', 'propiedades', 'datos'];
/** Qué herramientas corresponden a cada tema. */
const POR_TEMA = {
  turnos: ['turnos', 'datos'],
  ventas: ['calificar', 'cita', 'propiedades', 'pedidos', 'datos'],
  atencion: ['datos'],
};
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Nombre de la tarea como la ve la dueña ("Turnos", "Clases", "Propiedades"…). */
export function nombreTarea(perfil, t) {
  if (t === 'turnos') return perfil?.tipoNegocio === 'clases' ? 'Clases' : perfil?.tipoNegocio === 'gastronomia' ? 'Reservas' : 'Turnos';
  if (t === 'ventas') return (perfil?.principalEmpresa ?? perfil?.principal) === 'inmobiliaria' ? 'Propiedades' : 'Ventas';
  return 'Atención al cliente';
}

/** Nombre del tema de una charla (Chats): igual que la tarea, pero la atención es "Consulta". */
export const nombreTema = (perfil, t) => (t === 'atencion' ? 'Consulta' : nombreTarea(perfil, t));

/** Las tareas que puede tener un número en esta empresa. La atención, siempre. */
export function tareasDisponibles(perfil) {
  return [...(perfil?.turnos ? ['turnos'] : []), ...(perfil?.ventas ? ['ventas'] : []), 'atencion'];
}

/** Las herramientas que tiene sentido elegir en esta empresa, con su nombre. */
export function herramientasDisponibles(perfil) {
  const hs = [];
  if (perfil?.turnos) hs.push({ id: 'turnos', tarea: 'turnos', nombre: perfil.tipoNegocio === 'gastronomia' ? 'Reservar, ver y cancelar mesas' : perfil.tipoNegocio === 'clases' ? 'Anotar, cambiar y dar de baja en clases' : 'Sacar, mover y cancelar turnos' });
  if (perfil?.ventas) hs.push({ id: 'calificar', tarea: 'ventas', nombre: 'Anotar la consulta y calificarla' });
  if (perfil?.ventas && perfil.bot?.cita) hs.push({ id: 'cita', tarea: 'ventas', nombre: perfil.bot.cita === 'visita' ? 'Ofrecer y agendar una visita' : 'Ofrecer y agendar una reunión' });
  if (perfil?.plantillas?.includes('inmobiliaria')) hs.push({ id: 'propiedades', tarea: 'ventas', nombre: 'Buscar propiedades en la cartera' });
  // CV-170: un comercio con Pedidos
  if (perfil?.ventas && perfil?.pedidos) hs.push({ id: 'pedidos', tarea: 'ventas', nombre: 'Tomar pedidos y decir cómo van' });
  hs.push({ id: 'datos', tarea: null, nombre: 'Guardar los datos que da el cliente' });
  return hs;
}

/** Lo que guarda cada número, limpio (lo que falta o no vale se hereda). */
export function normalizarBotNumero(b) {
  const x = b && typeof b === 'object' ? b : {};
  const out = {};
  if (Array.isArray(x.tareas)) {
    const t = x.tareas.includes('todo') ? ['todo'] : TAREAS.filter((id) => x.tareas.includes(id));
    if (t.length) out.tareas = t;
  }
  for (const k of ['prompt', 'saludo', 'cierre']) if (typeof x[k] === 'string' && x[k].trim()) out[k] = x[k].trim();
  if (x.horario && ['siempre', 'dentro', 'fuera', 'propio'].includes(x.horario.modo)) {
    const h = { modo: x.horario.modo };
    if (h.modo === 'propio') {
      h.dias = [...new Set((x.horario.dias ?? []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
      h.desde = HHMM.test(x.horario.desde ?? '') ? x.horario.desde : '09:00';
      h.hasta = HHMM.test(x.horario.hasta ?? '') ? x.horario.hasta : '18:00';
    }
    out.horario = h;
  }
  if (Array.isArray(x.herramientas)) out.herramientas = HERRAMIENTAS.filter((id) => x.herramientas.includes(id));
  if (x.derivar_a && typeof x.derivar_a === 'object') {
    const d = {};
    for (const t of TAREAS) if (typeof x.derivar_a[t] === 'string' && x.derivar_a[t]) d[t] = x.derivar_a[t];
    if (Object.keys(d).length) out.derivar_a = d;
  }
  return out;
}

/**
 * La configuración que de verdad usa el agente en un número: la del número y, lo
 * que no tiene, la general. `perfil` es el de la empresa (plantillas.js). La
 * general (Bloque 17) también tiene "Cuándo responde" y "Derivar a…"
 * (config.bot.horario y config.bot.derivar_a): con un solo número es lo que
 * vale, y con varios, lo que cada número no cambió.
 */
export function botEfectivo(perfil, botNumero = {}) {
  const b = normalizarBotNumero(botNumero);
  const general = normalizarBotNumero({ horario: perfil?.bot?.general?.horario, derivar_a: perfil?.bot?.general?.derivar_a });
  const disponibles = tareasDisponibles(perfil);
  // "Todo" (o sin elegir): lo que la empresa hace (turnos y/o ventas). La
  // atención va incluida en cualquiera de las dos; si no hace ninguna, atención.
  const todo = disponibles.filter((t) => t !== 'atencion');
  let tareas = !b.tareas || b.tareas.includes('todo') ? todo : b.tareas.filter((t) => disponibles.includes(t));
  if (!tareas.length) tareas = ['atencion'];
  const posibles = new Set(herramientasDisponibles(perfil).map((h) => h.id));
  return {
    tareas,
    todo: !b.tareas || b.tareas.includes('todo'),
    varias: tareas.length > 1,
    prompt: b.prompt ?? null,
    saludo: b.saludo ?? null,
    cierre: b.cierre ?? null,
    horario: b.horario ?? general.horario ?? { modo: 'siempre' },
    herramientas: b.herramientas ? b.herramientas.filter((h) => posibles.has(h)) : null,
    derivar_a: { ...(general.derivar_a ?? {}), ...(b.derivar_a ?? {}) },
    propio: Object.keys(b).length > 0,
  };
}

/** Las herramientas (grupos) que usa el agente en un tema, según lo elegido en el número. */
export function herramientasDelTema(perfil, efectivo, tema) {
  const posibles = new Set(herramientasDisponibles(perfil).map((h) => h.id));
  const elegidas = efectivo.herramientas ? new Set(efectivo.herramientas) : null;
  return POR_TEMA[tema].filter((h) => posibles.has(h) && (!elegidas || elegidas.has(h)));
}

/**
 * El perfil de la empresa recortado a un tema: el agente habla y actúa solo como
 * turnos, como ventas o como atención (las reglas, los pasos y las
 * herramientas salen de acá). También pone el saludo y el cierre del número.
 */
export function perfilDelTema(perfil, efectivo, tema) {
  const p = structuredClone({ ...perfil, grupos: null });
  p.principalEmpresa = perfil.principalEmpresa ?? perfil.principal;
  p.bot = { ...p.bot, ...(efectivo.saludo ? { saludo: efectivo.saludo } : {}), ...(efectivo.cierre ? { cierre: efectivo.cierre } : {}) };
  const grupos = new Set(herramientasDelTema(perfil, efectivo, tema));
  p.grupos = grupos;
  p.tema = tema;
  if (tema === 'turnos') {
    p.ventas = false;
    p.bot.cita = null;
    p.plantillas = p.plantillas.filter((x) => x === 'turnos');
    p.principal = 'turnos';
  } else if (tema === 'ventas') {
    p.turnos = false;
    p.plantillas = p.plantillas.filter((x) => x !== 'turnos');
    if (!grupos.has('cita')) p.bot.cita = null;
  } else {
    p.turnos = false;
    p.ventas = false;
    p.bot.cita = null;
    p.plantillas = [];
  }
  // Atención: responde consultas y, si la empresa da turnos, pasa el link (no los saca)
  p.atencion = tema === 'atencion' ? { conTurnos: !!perfil.turnos, conVentas: !!perfil.ventas } : null;
  return p;
}

/** ¿Es hora de que el agente responda en este número? `negocio`: horarios del negocio (normalizados) o null. */
export function dentroDelHorario(horario, negocio, ahora = new Date()) {
  const h = horario ?? { modo: 'siempre' };
  if (h.modo === 'siempre') return true;
  const partes = Object.fromEntries(formateador('en-US', { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(ahora).map((x) => [x.type, x.value]));
  const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(partes.weekday);
  const hora = `${partes.hour === '24' ? '00' : partes.hour}:${partes.minute}`;
  if (h.modo === 'propio') return (h.dias ?? []).includes(dia) && hora >= (h.desde ?? '00:00') && hora < (h.hasta ?? '24:00');
  if (!negocio) return true; // sin horario del negocio cargado: responde siempre
  const abierto = (negocio[dia] ?? []).some(([a, b]) => hora >= a && hora < b);
  return h.modo === 'dentro' ? abierto : !abierto;
}

/** La fecha de Argentina (AAAA-MM-DD) de un momento. */

/**
 * Cuándo vuelve a ser hora de que el agente responda (CV-09): el primer borde de
 * franja de los próximos 8 días en el que dentroDelHorario da sí. Devuelve
 * `ahora` si ya es su horario y null si no vuelve en esa semana. Cada borde se arma en la
 * zona de la empresa (14/10: con su horario de verano, si tiene).
 */
export function proximoDentroDelHorario(horario, negocio, ahora = new Date()) {
  const h = horario ?? { modo: 'siempre' };
  if (dentroDelHorario(h, negocio, ahora)) return ahora;
  const horas = new Set(['00:00']);
  if (h.modo === 'propio') {
    if (h.desde) horas.add(h.desde);
    if (h.hasta) horas.add(h.hasta);
  } else for (const franjas of Object.values(negocio ?? {})) for (const [a, b] of franjas ?? []) horas.add(a).add(b);
  let mejor = null;
  for (let d = 0; d <= 8; d++) {
    const dia = sumarDias(diaLocal(ahora), d);
    for (const hhmm of horas) {
      const [hh, mm] = hhmm.split(':').map(Number);
      const t = instanteLocal(dia, hh * 60 + mm);
      if (t > ahora && (!mejor || t < mejor) && dentroDelHorario(h, negocio, t)) mejor = t;
    }
    if (mejor) return mejor;
  }
  return null;
}

/** Los horarios del negocio (los de turnos o los generales), o null. */
export const horarioDelNegocio = (w) => normalizarHorarios(w?.config?.turnos?.horarios) ?? normalizarHorarios(w?.config?.negocio?.horarios);

/** El agente de un número (por la clave de la charla o por el id de la cuenta). */
export async function botDelNumero(ws, { clave = null, id = null } = {}) {
  if (!ws || (!clave && !id)) return { cuenta: null, bot: {} };
  let q = supabase.from('cuentas_canal').select('id, nombre, clave, canal, bot').eq('workspace_id', ws);
  q = id ? q.eq('id', id) : q.eq('clave', clave);
  const { data } = await q.maybeSingle();
  return { cuenta: data ?? null, bot: data?.bot ?? {} };
}

// ─── Tema de la charla (BOT2) ──────────────────────────────────────────────

const sinTildes = (t) =>
  String(t ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

const PALABRAS = {
  turnos: /\b(turno|turnos|reserv\w*|agend\w*|clase|clases|anot\w*|mesa|mesas|cita|cancel\w*|reprogram\w*|cambiar (el|mi) (turno|horario|dia)|hay lugar|tenes lugar|para el (lunes|martes|miercoles|jueves|viernes|sabado|domingo)|manana a las)\b/,
  ventas: /\b(precio|precios|cuanto (sale|cuesta|esta)|presupuesto|cotiz\w*|compr\w*|vend\w*|alquil\w*|propiedad\w*|depto|departamento|casa|catalogo|producto|productos|pagina web|tienda|plan|planes)\b/,
  atencion: /\b(horario|horarios|donde (estan|queda)|direccion|como llego|estacionamiento|aceptan|medios de pago|consulta|pregunta|reclamo|factura|atienden)\b/,
};

/** Tema por palabras (el simulador de la IA y la red de seguridad si la IA no contesta algo que sirva). */
export function temaPorPalabras(texto, tareas, actual = null) {
  const t = sinTildes(texto);
  const encontrados = tareas.filter((x) => PALABRAS[x]?.test(t));
  if (encontrados.length === 1) return encontrados[0];
  if (encontrados.length > 1) return encontrados.includes(actual) ? actual : encontrados[0];
  return actual && tareas.includes(actual) ? actual : tareas[0];
}

/** Solo pruebas: reemplazar lo que "contesta" la IA simulada al detectar el tema. */
export const _pruebasTema = { simulador: null };

/**
 * De qué habla la persona ahora. Con una sola tarea, esa. Con varias, le
 * pregunta a la IA (un pedido chiquito, con los últimos mensajes y el tema
 * de antes) y, si no responde algo que sirva, se queda con el tema de antes.
 */
export async function detectarTema({ ws, perfil, tareas, actual = null, lineas = [] }) {
  if (tareas.length <= 1) return tareas[0] ?? 'atencion';
  const ultimo = [...lineas].reverse().find((l) => l.rol === 'cliente')?.texto ?? '';
  const opciones = tareas.map((t) => `- ${t}: ${t === 'turnos' ? `${nombreTarea(perfil, 'turnos').toLowerCase()} (sacar, cambiar o cancelar)` : t === 'ventas' ? (perfil.principal === 'inmobiliaria' ? 'propiedades (comprar, alquilar, vender, tasar)' : 'comprar o contratar algo, precios y presupuestos') : 'consultas generales (horarios, dónde están, cómo funciona, reclamos)'}`).join('\n');
  const mensajes = [
    {
      role: 'system',
      content: `Clasificá de qué tema habla el cliente en su ÚLTIMO mensaje de WhatsApp. Temas posibles:\n${opciones}\nTema de antes: ${actual ?? 'ninguno'}. Si el último mensaje sigue con lo mismo o no dice nada nuevo (un "dale", un "gracias", un horario), es el tema de antes. Contestá solo una palabra: ${tareas.join(', ')}.`,
    },
    { role: 'user', content: lineas.slice(-6).map((l) => `${l.rol === 'cliente' ? 'Cliente' : 'Bot'}: ${String(l.texto ?? '').slice(0, 300)}`).join('\n') || ultimo },
  ];
  const simular = _pruebasTema.simulador ?? (() => ({ role: 'assistant', content: temaPorPalabras(ultimo, tareas, actual) }));
  try {
    const r = await chat({ workspaceId: ws, uso: 'bot_tema', canal: 'whatsapp', mensajes, maxTokens: 10, simular });
    const dicho = sinTildes(r?.content).match(/[a-z]+/g) ?? [];
    const tema = tareas.find((t) => dicho.includes(t)) ?? (dicho.includes('consulta') && tareas.includes('atencion') ? 'atencion' : null);
    return tema ?? (actual && tareas.includes(actual) ? actual : temaPorPalabras(ultimo, tareas, actual));
  } catch (err) {
    if (err.code === 'IA_SIN_CUPO' || err.code === 'IA_CUPO_DESCONOCIDO') throw err;
    return temaPorPalabras(ultimo, tareas, actual);
  }
}

// ─── Derivar (BOT3) ────────────────────────────────────────────────────────

/**
 * A quién se le asigna la charla cuando el agente la pasa a una persona: lo que
 * se eligió en el número para ese tema (o para su única tarea). Solo si la
 * persona sigue activa en la empresa. null = como siempre (sin asignar).
 */
export async function aQuienDerivar(ws, efectivo, tema) {
  const id = efectivo?.derivar_a?.[tema] ?? (efectivo?.tareas?.length === 1 ? efectivo.derivar_a?.[efectivo.tareas[0]] : null) ?? null;
  if (!id) return null;
  const { data } = await supabase.from('team_members').select('id, name').eq('workspace_id', ws).eq('id', id).eq('status', 'activo').maybeSingle();
  return data ?? null;
}
