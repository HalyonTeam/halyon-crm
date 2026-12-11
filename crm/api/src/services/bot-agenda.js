// Herramientas del agente de WhatsApp para Turnos e Inmobiliaria (pedido 3):
// sacar, ver, mover y cancelar turnos con la disponibilidad real (las mismas
// reglas que la página pública), y buscar en la cartera las propiedades que
// le sirven a una consulta. Todo cae en la misma agenda y avisa al equipo.
import { formateador } from '../lib/hora.js';
import { PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { registrarActividad } from './actividad.js';
import { propiedadesParaConsulta } from './coincidencias.js';
import { codigoParaCharla, conCodigo } from './links-enviados.js';
import { textoDelPrecio } from './precio-propiedad.js';
import { herramienta } from './ia.js';
import { nombreCanal } from '../canales/catalogo.js';
import { avisar } from './notificaciones.js';
import { crearReserva, horariosConMesa, OCUPAN_MESA } from './salon.js';
import { AgendaDesconocida, configTurnos, crearTurno, diaLocal, diasConLugar, equipoActivo, esClase, esDia, haceServicio, horariosLibres, OCUPAN } from './turnos.js';
import { DIAS, listarFijas, lugaresFijos, proximasDelFijo, verInscripcion } from './clases-fijas.js';
const fecha = (iso) =>
  formateador('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
const horaAr = (iso) => formateador('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** "Desde qué hora" que pidió la persona (HH:MM), o null. Acepta "15", "15:00" o "15 h". */
export function desdeHora(v) {
  const m = String(v ?? '').trim().match(/^(\d{1,2})(?::(\d{2}))?/);
  if (!m) return null;
  const h = `${m[1].padStart(2, '0')}:${m[2] ?? '00'}`;
  return HHMM.test(h) ? h : null;
}
/**
 * Los horarios de un día para el agente (CV-20): desde la hora que pidió la
 * persona y hasta `max`. Si ese día hay más de los que se muestran, lo dice
 * (antes se mandaban solo los primeros de la mañana y el agente contestaba que a
 * la tarde no había lugar).
 */
export function horariosDelDia(todos, { desde = null, max = 6 } = {}) {
  const lista = desde ? todos.filter((h) => horaAr(h.inicio) >= desde) : todos;
  const mostrados = lista.slice(0, max);
  const resto = lista.slice(max);
  const nota = resto.length
    ? `Ese día hay más horarios libres, hasta las ${horaAr(resto[resto.length - 1].inicio)}. Si pidió otra hora o franja (por ejemplo "a la tarde"), volvé a buscar con "desde" (14:00 para la tarde) antes de decir que no hay.`
    : desde && !lista.length && todos.length
      ? `Desde las ${desde} no hay lugar ese día; antes sí (de ${horaAr(todos[0].inicio)} a ${horaAr(todos[todos.length - 1].inicio)}). Ofrecé esos u otro día.`
      : null;
  return { horarios: mostrados, nota };
}
const sinAcentos = (t) =>
  String(t ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();

export const HERRAMIENTAS_TURNOS = new Set(['turnos_libres', 'sacar_turno', 'mis_turnos', 'mover_turno', 'cancelar_turno', 'mesas_libres', 'reservar_mesa', 'mis_reservas', 'cancelar_reserva', 'mis_clases_fijas', 'lugares_fijos']);

/** CL1 (Bloque 17 bis): lo que el agente sabe de las clases fijas (solo mira; anotarse fijo va por la página). */
function herramientasFijas() {
  return [
    herramienta('mis_clases_fijas', 'Las clases a las que viene fija la persona que escribe (su plan, sus días y sus próximas clases) y el link para avisar que falta o darse de baja.', {}),
    herramienta(
      'lugares_fijos',
      'Cuántos lugares fijos quedan en cada día y hora de cada clase (para quien quiere venir todas las semanas). Para anotarse fijo, pasale el link de la página: ahí elige el plan y los días, y el negocio lo confirma.',
      { clase: { type: 'string', description: 'Nombre de la clase, si lo dijo' } },
    ),
  ];
}
export const HERRAMIENTAS_PROPIEDADES = new Set(['buscar_propiedades']);

/** Reservar mesa por WhatsApp (T6, gastronomía): cuántos son → día → horario → confirmar. */
function herramientasMesas() {
  return [
    herramienta(
      'mesas_libres',
      'Horarios con mesa libre para esa cantidad de personas. Usala siempre antes de ofrecer horarios. Sin día, trae los próximos días con lugar.',
      { personas: { type: 'integer', description: 'Cuántas personas son' }, dia: { type: 'string', description: 'Día AAAA-MM-DD, solo si la persona pidió uno' }, desde: { type: 'string', description: 'Desde qué hora (HH:MM), si la persona pidió una hora o una franja: a la tarde 14:00, a la noche 19:00' } },
      ['personas'],
    ),
    herramienta(
      'reservar_mesa',
      'Reserva la mesa cuando la persona eligió uno de los horarios que devolvió mesas_libres.',
      {
        inicio: { type: 'string', description: 'Inicio exacto en ISO, copiado de mesas_libres' },
        personas: { type: 'integer', description: 'Cuántas personas son' },
        nombre: { type: 'string', description: 'A nombre de quién, si lo dijo (si es para otra persona, el nombre de esa persona)' },
        notas: { type: 'string', description: 'Algo que pidió (cumpleaños, silla para bebé, afuera), si lo dijo' },
      },
      ['inicio', 'personas'],
    ),
    herramienta('mis_reservas', 'Las próximas reservas de la persona que escribe (para cancelarlas).', {}),
    herramienta('cancelar_reserva', 'Cancela una reserva de la persona que escribe, cuando lo pidió.', { reserva_id: { type: 'string', description: 'id de la reserva, de mis_reservas' } }, ['reserva_id']),
  ];
}

/**
 * Herramientas de turnos según el tipo de negocio (T1 y T6, Bloque 12): los
 * de gastronomía reservan mesas; el resto saca turnos (servicio → profesional
 * → día → horario) o se anota a una clase con cupo.
 */
export function herramientasTurnos(tipo = 'servicios') {
  if (tipo === 'gastronomia') return herramientasMesas();
  const servicio = { type: 'string', description: 'Nombre del servicio, como figura en la lista de servicios' };
  const profesional = { type: 'string', description: 'Con quién quiere atenderse (nombre, de la lista de quiénes atienden). Solo si la persona eligió a alguien; si le da igual, no lo mandes' };
  return [
    herramienta(
      'turnos_libres',
      'Horarios libres reales. Usala siempre antes de ofrecer horarios. Sin día, trae los próximos días con lugar. Sin servicio (si pregunta qué turnos hay y todavía no eligió), trae los horarios libres en general, quién atiende y los servicios. Si el negocio tiene varias personas que atienden, dice con quién es cada horario.',
      { servicio: { ...servicio, description: `${servicio.description}. Si todavía no eligió servicio, no lo mandes` }, profesional, dia: { type: 'string', description: 'Día AAAA-MM-DD, solo si la persona pidió uno (hoy, mañana, el jueves)' }, desde: { type: 'string', description: 'Desde qué hora (HH:MM), si la persona pidió una hora o una franja: a la tarde 14:00, a la noche 19:00' } },
      [],
    ),
    herramienta(
      'sacar_turno',
      'Saca el turno (o anota a la persona en la clase) cuando eligió uno de los horarios que devolvió turnos_libres.',
      {
        servicio,
        profesional,
        inicio: { type: 'string', description: 'Inicio exacto en ISO, copiado de turnos_libres' },
        nombre: { type: 'string', description: 'Nombre y apellido de la persona, si lo dijo' },
      },
      ['servicio', 'inicio'],
    ),
    herramienta('mis_turnos', 'Los próximos turnos de la persona que escribe (para cambiarlos o cancelarlos).', {}),
    herramienta(
      'mover_turno',
      'Pasa un turno de la persona a otro horario libre (sacado de turnos_libres).',
      { turno_id: { type: 'string', description: 'id del turno, de mis_turnos' }, inicio: { type: 'string', description: 'Nuevo inicio exacto en ISO' } },
      ['turno_id', 'inicio'],
    ),
    herramienta(
      'cancelar_turno',
      'Cancela un turno de la persona que escribe, cuando lo pidió.',
      { turno_id: { type: 'string', description: 'id del turno, de mis_turnos' }, motivo: { type: 'string' } },
      ['turno_id'],
    ),
    ...(tipo === 'clases' ? herramientasFijas() : []),
  ];
}

export function herramientasPropiedades() {
  return [
    herramienta(
      'buscar_propiedades',
      'Busca en la cartera las propiedades que coinciden con lo que busca la persona (antes calificá la consulta con la operación, la zona, el presupuesto y los ambientes). Ofrecé solo las que devuelve. Trae sus datos (ambientes, metros, características, qué hay cerca, descripción) y el link del aviso: usalos para responder preguntas sobre esas propiedades; lo que no figura, decí que lo consultás.',
      {},
    ),
  ];
}

/** Servicios que se pueden sacar por el agente (los mismos que en la página pública). */
async function serviciosOnline(ws) {
  const { data } = await supabase
    .from('services')
    .select('id, name, slug, duration_minutes, price, currency, cupo, horarios_fijos')
    .eq('workspace_id', ws)
    .eq('active', true)
    .eq('reserva_online', true)
    .is('deleted_at', null);
  return data ?? [];
}

/**
 * Elige por nombre sin adivinar (AU-33). Primero el nombre exacto; si no hay,
 * cada criterio parecido en orden. Si un criterio encuentra más de uno ("Corte
 * mujer" y "Corte hombre" para "corte", o dos Ana para "Ana"), no elige el
 * primero: devuelve los parecidos para que el agente pregunte cuál.
 * criterios: funciones (nombreNormalizado, buscado) → boolean.
 */
export function elegirPorNombre(lista, nombre, criterios, nombreDe = (x) => x.name) {
  const buscado = sinAcentos(nombre);
  if (!buscado) return { uno: null, varios: [] };
  for (const cumple of criterios) {
    const hallados = lista.filter((x) => cumple(sinAcentos(nombreDe(x)), buscado, x));
    if (hallados.length === 1) return { uno: hallados[0], varios: [] };
    if (hallados.length > 1) return { uno: null, varios: hallados };
  }
  return { uno: null, varios: [] };
}

const CRITERIOS_SERVICIO = [
  (n, b, s) => n === b || s.slug === b,
  (n, b) => n.includes(b) || b.includes(n),
];
const CRITERIOS_PERSONA = [
  (n, b) => n === b,
  (n, b) => n.split(' ')[0] === b.split(' ')[0],
  (n, b) => n.includes(b),
];

/** El servicio con ese nombre. { uno } si es uno solo; { varios } si hay que preguntar. */
export async function servicioPorNombreConDudas(ws, nombre) {
  return elegirPorNombre(await serviciosOnline(ws), nombre, CRITERIOS_SERVICIO);
}

/** El servicio con ese nombre, o null si no está o hay más de uno parecido. */
export async function servicioPorNombre(ws, nombre) {
  return (await servicioPorNombreConDudas(ws, nombre)).uno;
}

/** La persona del equipo con ese nombre. { uno } si es una sola; { varios } si hay que preguntar. */
async function profesionalPorNombre(ws, nombre, equipo = null) {
  return elegirPorNombre(equipo ?? (await equipoActivo(ws)), nombre, CRITERIOS_PERSONA);
}

const hayQuePreguntar = (que, varios) => ({
  ok: false,
  error: `Hay más de ${que} con ese nombre: ${varios.map((x) => x.name).join(' o ')}. Preguntale cuál quiere; no elijas vos.`,
  [que === 'un servicio' ? 'servicios' : 'profesionales']: varios.map((x) => x.name),
});

const noEncontrado = async (ws) => ({
  ok: false,
  error: 'No encontré ese servicio. Preguntale cuál de estos quiere.',
  servicios: (await serviciosOnline(ws)).map((s) => s.name),
});

/**
 * Lo que el agente le pasa al modelo cuando algo no se pudo guardar (AU-20): que
 * no diga que se hizo y que pase la charla a una persona.
 */
export const NO_SE_PUDO = (que) => `No se pudo ${que}: no quedó hecho. No le digas que se hizo. Decile que hubo un problema y que enseguida le escribe una persona del equipo, y pasá la charla a una persona.`;

/**
 * CV-38: "¿Qué turnos hay hoy y quién atiende?" sin decir servicio. En vez de
 * preguntar primero el servicio, trae los horarios libres en general (con el
 * servicio más corto, que entra en más lugares), con quién es cada uno y la
 * lista de servicios, para que el agente conteste de una. Si son todas clases,
 * trae las clases con lugar.
 */
async function turnosLibresSinServicio(args, ctx) {
  const lista = await serviciosOnline(ctx.ws);
  if (!lista.length) return noEncontrado(ctx.ws);
  // 05/10: si el negocio eligió qué hace cada profesional, cada servicio dice quiénes lo hacen
  const cfg = configTurnos(ctx.w);
  const equipo = Object.keys(cfg.serviciosDe).length ? await equipoActivo(ctx.ws) : [];
  const hacen = (s) => (equipo.length && !esClase(s) ? { lo_hacen: equipo.filter((p) => haceServicio(cfg, p.id, s.id)).map((p) => p.name) } : {});
  const servicios = lista.map((s) => ({ nombre: s.name, minutos: s.duration_minutes, ...(Number(s.price) ? { precio: Number(s.price) } : {}), ...(esClase(s) ? { es_clase: true } : {}), ...hacen(s) }));
  // Las clases con lugar (clase, día, hora y lugares), si el negocio tiene clases
  const clasesConLugar = async (a) => {
    const horarios = [];
    for (const c of lista.filter(esClase).slice(0, 6)) {
      const r = await ejecutarAgendaSinCuidar('turnos_libres', { ...a, servicio: c.name }, ctx);
      if (r.ok) horarios.push(...r.horarios.map((h) => ({ ...h, clase: c.name })));
    }
    return horarios.sort((x, y) => new Date(x.inicio) - new Date(y.inicio)).slice(0, 8);
  };
  const comunes = lista.filter((s) => !esClase(s));
  if (!comunes.length) {
    let horarios = await clasesConLugar(args);
    const sinLugarEseDia = esDia(args.dia) && !horarios.length;
    if (sinLugarEseDia) horarios = await clasesConLugar({ ...args, dia: undefined });
    return {
      ok: true,
      sin_servicio: true,
      es_clase: true,
      servicios,
      horarios,
      nota_general: horarios.length
        ? `${sinLugarEseDia ? 'El día que pidió ya no queda lugar: decíselo en pocas palabras y ofrecé de una estas próximas. ' : ''}Son las clases con lugar. Contestale de una con estas (clase, día, hora y lugares que quedan) y preguntale a cuál se quiere anotar.`
        : 'No hay lugar en las próximas clases: ofrecé otro día o pasá la charla a una persona.',
    };
  }
  const corto = [...comunes].sort((a, b) => (a.duration_minutes || 0) - (b.duration_minutes || 0))[0];
  let r = await ejecutarAgendaSinCuidar('turnos_libres', { ...args, servicio: corto.name }, ctx);
  if (!r.ok) return r;
  // El día que pidió ya no tiene lugar (por ejemplo, hoy a la tarde): se ofrecen de una los próximos
  const sinLugarEseDia = esDia(args.dia) && !r.horarios.length;
  if (sinLugarEseDia) r = await ejecutarAgendaSinCuidar('turnos_libres', { ...args, dia: undefined, servicio: corto.name }, ctx);
  if (!r.ok) return r;
  const clases = comunes.length < lista.length ? await clasesConLugar(sinLugarEseDia ? { ...args, dia: undefined } : args) : [];
  const { servicio: _servicio, duracion_minutos: minutos, nota_profesional: _nota, ...resto } = r;
  return {
    ...resto,
    sin_servicio: true,
    servicios,
    ...(clases.length ? { clases } : {}),
    nota_general: `${sinLugarEseDia ? 'El día que pidió ya no queda lugar: decíselo en pocas palabras y ofrecé de una estos próximos (no le preguntes si quiere otro día). ' : ''}Todavía no eligió servicio: "horarios" son los turnos libres en general (para algo de ${minutos} min, como ${corto.name}; un servicio más largo puede no entrar en todos)${r.profesionales ? ', con quién es cada uno' : ''}.${clases.length ? ' "clases" son las clases grupales con lugar: si pregunta por clases, ofrecé primero esas.' : ''} Contestale de una con eso, nombrá los servicios en una línea y preguntale cuál quiere. No le preguntes primero el servicio. Antes de sacar el turno, volvé a buscar con el servicio que elija.`,
  };
}

/** El turno o la reserva que la persona ya tiene a esa hora (activo), o null. */
async function yaTieneA(ws, tabla, contactId, inicio, estados) {
  const ini = new Date(inicio);
  if (!contactId || Number.isNaN(ini.getTime())) return null;
  const { data } = await supabase.from(tabla).select('id, start_at, token').eq('workspace_id', ws).eq('contact_id', contactId).eq('start_at', ini.toISOString()).in('status', estados).is('deleted_at', null).limit(1).maybeSingle();
  return data ?? null;
}

async function turnoDeLaPersona(ctx, id) {
  if (!ctx.contacto?.id || !/^[0-9a-f-]{36}$/i.test(String(id || ''))) return null;
  const { data } = await supabase
    .from('appointments')
    .select('id, start_at, status, staff_member_id, service_id, token, service:services(id, name, duration_minutes, cupo, horarios_fijos)')
    .eq('id', id)
    .eq('workspace_id', ctx.ws)
    .eq('contact_id', ctx.contacto.id)
    .is('deleted_at', null)
    .maybeSingle();
  if (!data || !OCUPAN.includes(data.status) || new Date(data.start_at) <= new Date()) return null;
  return data;
}

// ficha: el profesional del turno (auditoría 14/10: con "solo lo suyo", no les llega a sus compañeros)
async function avisarTurno(ctx, titulo, cuerpo, dia, id, tipo = 'turno', ficha = null) {
  await avisar({
    workspaceId: ctx.ws,
    tipo,
    titulo,
    cuerpo,
    link: `/crm/turnos?dia=${dia}${id ? `&turno=${id}` : ''}`,
    ficha,
    mail: true,
  });
}

/**
 * Ejecuta una herramienta de turnos o propiedades. Devuelve el resultado para la IA.
 * Si el Google Calendar conectado no se puede leer (A11), no ofrece ni saca
 * turnos: le dice a la IA que pase la charla a una persona.
 */
const esNumero = (t) => /^\+?\d[\d\s-]{6,}$/.test(String(t ?? '').trim());
const primerNombre = (t) => sinAcentos(String(t ?? '').trim().split(/\s+/)[0] ?? '');

/**
 * CV-22: el nombre que dijo para el turno o la reserva. Si el contacto es solo
 * un número, ese nombre pasa a ser el del contacto (como antes). Si el contacto
 * ya tiene nombre y es otra persona ("es para Marcos"), devuelve para quién es.
 */
export async function nombreDelPedido(ws, contacto, nombre) {
  const dicho = typeof nombre === 'string' ? nombre.trim().slice(0, 120) : '';
  if (!dicho || esNumero(dicho)) return null;
  if (!contacto?.name || esNumero(contacto.name)) {
    if (contacto?.id) await supabase.from('contacts').update({ name: dicho }).eq('id', contacto.id).eq('workspace_id', ws);
    if (contacto) contacto.name = dicho;
    return null;
  }
  return primerNombre(dicho) === primerNombre(contacto.name) ? null : dicho;
}

export async function ejecutarAgenda(nombre, args, ctx) {
  try {
    return await ejecutarAgendaSinCuidar(nombre, args, ctx);
  } catch (err) {
    if (err instanceof AgendaDesconocida) return { ok: false, error: 'No se pudo revisar la agenda en este momento. No ofrezcas horarios: decile que en un rato le confirma una persona y pasá la charla.' };
    throw err;
  }
}

async function ejecutarAgendaSinCuidar(nombre, args, ctx) {
  const { ws } = ctx;
  const cfg = configTurnos(ctx.w);
  // Por dónde escribe (WhatsApp, Instagram o Facebook): el origen del turno y los avisos dicen esa red
  const origen = ['instagram', 'facebook'].includes(ctx.conv?.canal) ? ctx.conv.canal : 'whatsapp';
  const red = nombreCanal(origen);
  const quien = ctx.contacto?.name || (origen === 'whatsapp' ? ctx.conv?.contacto_ref : null) || 'Alguien';
  // En Instagram y Facebook la charla no trae teléfono (ig:…): solo el de la ficha, si lo tiene
  const telefono = () => ctx.contacto.phone || (origen === 'whatsapp' ? ctx.conv?.contacto_ref : null);

  if (nombre === 'turnos_libres') {
    if (!String(args.servicio ?? '').trim()) return turnosLibresSinServicio(args, ctx);
    const elegido = await servicioPorNombreConDudas(ws, args.servicio);
    if (elegido.varios.length) return hayQuePreguntar('un servicio', elegido.varios);
    const servicio = elegido.uno;
    if (!servicio) return noEncontrado(ws);
    const clase = esClase(servicio);
    // Con quién (T6): solo si el negocio tiene equipo y no es una clase; y solo quienes hacen ese servicio (05/10)
    const equipo = clase ? [] : (await equipoActivo(ws)).filter((p) => haceServicio(cfg, p.id, servicio.id));
    const atiende = args.profesional ? await profesionalPorNombre(ws, args.profesional, equipo) : { uno: null, varios: [] };
    if (atiende.varios.length) return hayQuePreguntar('una persona', atiende.varios);
    const persona = atiende.uno;
    if (args.profesional && !persona && equipo.length) return { ok: false, error: 'No encontré a esa persona en el equipo. Preguntale con quién de estos quiere.', profesionales: equipo.map((p) => p.name) };
    const personaId = persona?.id ?? null;
    let horarios = [];
    let notaDia = null;
    if (esDia(args.dia)) {
      ({ horarios, nota: notaDia } = horariosDelDia(await horariosLibres({ ws, cfg, servicio, dia: args.dia, personaId, publico: true }), { desde: desdeHora(args.desde) }));
    } else {
      const dias = (await diasConLugar({ ws, cfg, servicio, desdeDia: diaLocal(new Date()), dias: 14, personaId })).filter((d) => d.libres > 0).slice(0, 3);
      const desde = desdeHora(args.desde);
      for (const d of dias) horarios.push(...(await horariosLibres({ ws, cfg, servicio, dia: d.dia, personaId, publico: true })).filter((h) => !desde || horaAr(h.inicio) >= desde).slice(0, 3));
    }
    const nombres = new Map(equipo.map((p) => [p.id, p.name]));
    return {
      ok: true,
      servicio: servicio.name,
      duracion_minutos: servicio.duration_minutes,
      ...(clase ? { es_clase: true, cupo: Number(servicio.cupo) } : {}),
      ...(persona ? { con: persona.name } : equipo.length > 1 ? { profesionales: equipo.map((p) => p.name), nota_profesional: 'Si no dijo con quién, ofrecé estos horarios igual, diciendo con quién es cada uno. Cuando elija un horario, sacalo: si no eligió persona, no mandes profesional (le toca quien esté libre) y no vuelvas a preguntar con quién.' } : {}),
      horarios: horarios.map((h) => ({
        inicio: h.inicio,
        texto: fecha(h.inicio),
        ...(clase ? { lugares: h.lugares } : {}),
        ...(!persona && equipo.length > 1 ? { con: h.personas.map((id) => nombres.get(id)).filter(Boolean) } : {}),
      })),
      ...(notaDia ? { nota: notaDia } : horarios.length ? {} : { nota: clase ? 'No hay lugar en las próximas clases: ofrecé otro día o pasá la charla a una persona.' : 'No hay lugar en esos días: ofrecé otro día o pasá la charla a una persona.' }),
    };
  }

  if (nombre === 'sacar_turno') {
    const elegido = await servicioPorNombreConDudas(ws, args.servicio);
    if (elegido.varios.length) return hayQuePreguntar('un servicio', elegido.varios);
    const servicio = elegido.uno;
    if (!servicio) return noEncontrado(ws);
    if (!ctx.contacto?.id) return { ok: false, error: 'sin contacto' };
    const aNombreDe = await nombreDelPedido(ws, ctx.contacto, args.nombre);
    const estado = cfg.confirmacion === 'manual' ? 'pending_confirmation' : 'confirmed';
    const quienAtiende = args.profesional && !esClase(servicio) ? await profesionalPorNombre(ws, args.profesional) : { uno: null, varios: [] };
    if (quienAtiende.varios.length) return hayQuePreguntar('una persona', quienAtiende.varios);
    const persona = quienAtiende.uno;
    if (args.profesional && !esClase(servicio) && !persona) return { ok: false, error: 'No encontré a esa persona en el equipo. Usá turnos_libres para ver quiénes atienden.' };
    // Prueba de punta a punta (CV-20): después de sacar el turno, un "gracias" hizo que el modelo lo
    // volviera a sacar con otra profesional. Si ya tiene un turno a esa hora, no se saca otro.
    const ya = await yaTieneA(ws, 'appointments', ctx.contacto.id, args.inicio, OCUPAN);
    if (ya) {
      return { ok: true, ya_estaba: true, cuando: fecha(ya.start_at), estado: 'ya estaba agendado: no se sacó otro', nota: 'Ese turno ya lo tenía agendado (no se sacó otro). No digas que lo agendaste de nuevo: solo confirmale el que ya tiene.', link_para_cancelar: `${PAGINAS_URL}/turno/${ya.token}` };
    }
    const r = await crearTurno({
      ws,
      cfg,
      servicio,
      inicio: args.inicio,
      personaId: persona?.id ?? null,
      contacto: { id: ctx.contacto.id, name: ctx.contacto.name, phone: telefono() },
      aNombreDe,
      estado,
      origen,
      publico: true,
    });
    if (r.error) return { ok: false, error: r.code === 'ya_anotado' ? 'Esta persona ya está anotada en esa clase. Decíselo y preguntale si quiere otra.' : `${r.error} Ofrecé otros horarios con turnos_libres.` };
    const t = r.turno;
    await registrarActividad({ workspaceId: ws, contactId: ctx.contacto.id, tipo: 'turno', detalle: { id: t.id, servicio: servicio.name, inicio: t.start_at, origen } });
    // CV-67: en una clase, "Se anotó por WhatsApp" (no "Turno nuevo")
    const titulo = Number(servicio.cupo) > 1 ? `${estado === 'pending_confirmation' ? 'Para confirmar' : 'Se anotó'} por ${red} en ${servicio.name}` : `${estado === 'pending_confirmation' ? 'Turno para confirmar' : 'Turno nuevo'} por ${red}`;
    await avisarTurno(ctx, `${titulo}: ${aNombreDe ? `${aNombreDe} (lo pidió ${quien})` : quien}`, `${servicio.name} · ${fecha(t.start_at)}`, diaLocal(t.start_at), t.id, 'turno', t.staff_member_id ?? null);
    ctx.turno = t;
    const con = t.staff_member_id ? (await equipoActivo(ws)).find((p) => p.id === t.staff_member_id)?.name : null;
    return {
      ok: true,
      cuando: fecha(t.start_at),
      servicio: servicio.name,
      ...(con ? { con } : {}),
      ...(esClase(servicio) ? { es_clase: true } : {}),
      ...(aNombreDe ? { a_nombre_de: aNombreDe } : {}),
      estado: estado === 'pending_confirmation' ? 'pendiente: el negocio lo confirma' : 'confirmado',
      link_para_cancelar: `${PAGINAS_URL}/turno/${t.token}`,
    };
  }

  // ── Mesas (gastronomía) ──
  if (nombre === 'mesas_libres') {
    const personas = Number.isInteger(Number(args.personas)) && Number(args.personas) >= 1 && Number(args.personas) <= 50 ? Number(args.personas) : null;
    if (!personas) return { ok: false, error: 'Preguntale para cuántas personas es la mesa.' };
    let horarios = [];
    let notaDia = null;
    if (esDia(args.dia)) {
      ({ horarios, nota: notaDia } = horariosDelDia(await horariosConMesa({ ws, cfg, dia: args.dia, personas, publico: true }), { desde: desdeHora(args.desde), max: 12 }));
    } else {
      // Los próximos días con lugar (hasta 3), con algunos horarios de cada uno
      const hoy = diaLocal(new Date());
      for (let i = 0; i < 14 && horarios.length < 9; i++) {
        const dia = diaLocal(new Date(new Date(`${hoy}T15:00:00Z`).getTime() + i * 86_400_000));
        horarios.push(...(await horariosConMesa({ ws, cfg, dia, personas, publico: true })).slice(0, 3));
      }
    }
    return {
      ok: true,
      personas,
      horarios: horarios.slice(0, 12).map((h) => ({ inicio: h.inicio, texto: fecha(h.inicio) })),
      ...(notaDia ? { nota: notaDia } : horarios.length ? {} : { nota: 'No hay mesa para esa cantidad en esos días: ofrecé otro día o pasá la charla a una persona.' }),
    };
  }

  if (nombre === 'reservar_mesa') {
    if (!ctx.contacto?.id) return { ok: false, error: 'sin contacto' };
    const personas = Number.isInteger(Number(args.personas)) && Number(args.personas) >= 1 && Number(args.personas) <= 50 ? Number(args.personas) : null;
    if (!personas) return { ok: false, error: 'Preguntale para cuántas personas es la mesa.' };
    const aNombreDe = await nombreDelPedido(ws, ctx.contacto, args.nombre);
    const estado = cfg.confirmacion === 'manual' ? 'requested' : 'confirmed';
    // Igual que los turnos (CV-20): si ya tiene una reserva a esa hora, no se hace otra
    const ya = await yaTieneA(ws, 'reservations', ctx.contacto.id, args.inicio, OCUPAN_MESA);
    if (ya) {
      return { ok: true, ya_estaba: true, reservada: fecha(ya.start_at), estado: 'ya estaba reservada: no se hizo otra', nota: 'Esa reserva ya la tenía (no se hizo otra). No digas que reservaste de nuevo: solo confirmale la que ya tiene.', link_para_cancelar: `${PAGINAS_URL}/reserva/${ya.token}` };
    }
    const r = await crearReserva({
      ws,
      cfg,
      inicio: args.inicio,
      personas,
      contacto: { id: ctx.contacto.id, name: ctx.contacto.name, phone: telefono() },
      aNombreDe,
      notas: typeof args.notas === 'string' && args.notas.trim() ? args.notas.trim().slice(0, 500) : null,
      estado,
      origen,
      publico: true,
    });
    if (r.error) return { ok: false, error: `${r.error} Ofrecé otros horarios con mesas_libres.` };
    const x = r.reserva;
    await registrarActividad({ workspaceId: ws, contactId: ctx.contacto.id, tipo: 'reserva', detalle: { id: x.id, mesa: x.mesa?.name ?? null, personas, inicio: x.start_at, origen } });
    await avisar({
      workspaceId: ws,
      tipo: 'turno',
      titulo: `${estado === 'requested' ? 'Reserva para confirmar' : 'Reserva nueva'} por ${red}: ${aNombreDe ? `${aNombreDe} (la pidió ${quien})` : quien}`,
      cuerpo: `${personas} ${personas === 1 ? 'persona' : 'personas'} · ${fecha(x.start_at)} · ${x.mesa?.name ?? 'Mesa'}`,
      link: `/crm/turnos?dia=${diaLocal(x.start_at)}&reserva=${x.id}`,
      mail: true,
    });
    ctx.reserva = x;
    return {
      ok: true,
      reservada: fecha(x.start_at),
      personas,
      ...(aNombreDe ? { a_nombre_de: aNombreDe } : {}),
      estado: estado === 'requested' ? 'pendiente: el negocio la confirma' : 'confirmada',
      link_para_cancelar: `${PAGINAS_URL}/reserva/${x.token}`,
    };
  }

  if (nombre === 'mis_reservas') {
    if (!ctx.contacto?.id) return { ok: true, reservas: [] };
    const { data } = await supabase
      .from('reservations')
      .select('id, start_at, status, guests')
      .eq('workspace_id', ws)
      .eq('contact_id', ctx.contacto.id)
      .is('deleted_at', null)
      .in('status', OCUPAN_MESA)
      .gt('start_at', new Date().toISOString())
      .order('start_at')
      .limit(5);
    return { ok: true, reservas: (data ?? []).map((r) => ({ reserva_id: r.id, cuando: fecha(r.start_at), personas: r.guests ?? 1, estado: r.status === 'requested' ? 'pendiente' : 'confirmada' })) };
  }

  if (nombre === 'cancelar_reserva') {
    if (!ctx.contacto?.id || !/^[0-9a-f-]{36}$/i.test(String(args.reserva_id || ''))) return { ok: false, error: 'No encontré esa reserva. Usá mis_reservas.' };
    const { data: antes } = await supabase
      .from('reservations')
      .select('id, start_at, status, guests')
      .eq('id', args.reserva_id)
      .eq('workspace_id', ws)
      .eq('contact_id', ctx.contacto.id)
      .is('deleted_at', null)
      .maybeSingle();
    if (!antes || !OCUPAN_MESA.includes(antes.status) || antes.status === 'in_progress' || new Date(antes.start_at) <= new Date()) return { ok: false, error: 'No encontré esa reserva entre las próximas de esta persona. Usá mis_reservas.' };
    // AU-20: si no se pudo guardar, no se anuncia (ni al cliente ni al equipo)
    const { data: cancelada, error: errCancelar } = await supabase.from('reservations').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', antes.id).eq('workspace_id', ws).in('status', OCUPAN_MESA).select('id').maybeSingle();
    if (errCancelar || !cancelada) return { ok: false, error: NO_SE_PUDO('cancelar la reserva') };
    await registrarActividad({ workspaceId: ws, contactId: ctx.contacto.id, tipo: 'reserva_estado', detalle: { id: antes.id, estado: 'cancelada', inicio: antes.start_at, origen } });
    await avisar({ workspaceId: ws, tipo: 'turno_cambio', titulo: `${quien} canceló su reserva por ${red}`, cuerpo: `${antes.guests ?? 1} ${(antes.guests ?? 1) === 1 ? 'persona' : 'personas'} · ${fecha(antes.start_at)}. La mesa quedó libre.`, link: `/crm/turnos?dia=${diaLocal(antes.start_at)}`, mail: true });
    return { ok: true, reserva_cancelada: fecha(antes.start_at) };
  }

  if (nombre === 'mis_turnos') {
    if (!ctx.contacto?.id) return { ok: true, turnos: [] };
    const { data } = await supabase
      .from('appointments')
      .select('id, start_at, status, service:services(name)')
      .eq('workspace_id', ws)
      .eq('contact_id', ctx.contacto.id)
      .is('deleted_at', null)
      .in('status', OCUPAN)
      .gt('start_at', new Date().toISOString())
      .order('start_at')
      .limit(5);
    return {
      ok: true,
      turnos: (data ?? []).map((t) => ({ turno_id: t.id, servicio: t.service?.name ?? 'Turno', cuando: fecha(t.start_at), estado: t.status === 'confirmed' ? 'confirmado' : 'pendiente' })),
    };
  }

  if (nombre === 'mover_turno') {
    const antes = await turnoDeLaPersona(ctx, args.turno_id);
    if (!antes) return { ok: false, error: 'No encontré ese turno entre los próximos de esta persona. Usá mis_turnos.' };
    const inicio = new Date(args.inicio);
    if (Number.isNaN(inicio.getTime())) return { ok: false, error: 'Horario inválido' };
    const servicio = antes.service;
    const libres = await horariosLibres({ ws, cfg, servicio, dia: diaLocal(inicio), personaId: antes.staff_member_id, ignorar: antes.id, publico: true });
    if (!libres.some((h) => h.inicio === inicio.toISOString())) return { ok: false, error: 'Ese horario no está libre. Ofrecé otros con turnos_libres.' };
    const { data: movido, error } = await supabase
      .from('appointments')
      .update({
        start_at: inicio.toISOString(),
        end_at: new Date(inicio.getTime() + (servicio.duration_minutes || 30) * 60_000).toISOString(),
        recordado_at: null,
        recordatorio_estado: null,
        recordatorio_detalle: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', antes.id)
      .eq('workspace_id', ws)
      .select('id')
      .maybeSingle();
    if (error) return { ok: false, error: error.code === '23P01' ? 'Ese horario se acaba de ocupar. Ofrecé otro.' : NO_SE_PUDO('mover el turno') };
    if (!movido) return { ok: false, error: NO_SE_PUDO('mover el turno') };
    await registrarActividad({ workspaceId: ws, contactId: ctx.contacto.id, tipo: 'turno_movido', detalle: { id: antes.id, de: antes.start_at, a: inicio.toISOString(), origen } });
    await avisarTurno(ctx, Number(servicio?.cupo) > 1 ? `${quien} se cambió de clase por ${red}` : `${quien} movió su turno por ${red}`, `${servicio.name}: de ${fecha(antes.start_at)} a ${fecha(inicio)}`, diaLocal(inicio), antes.id, 'turno_cambio', antes.staff_member_id ?? null);
    return { ok: true, cuando: fecha(inicio), servicio: servicio.name };
  }

  if (nombre === 'cancelar_turno') {
    const antes = await turnoDeLaPersona(ctx, args.turno_id);
    if (!antes) return { ok: false, error: 'No encontré ese turno entre los próximos de esta persona. Usá mis_turnos.' };
    const motivo = typeof args.motivo === 'string' && args.motivo.trim() ? args.motivo.trim().slice(0, 200) : `Lo canceló el cliente por ${red}`;
    // AU-20: si no se pudo guardar, no se anuncia (ni al cliente ni al equipo)
    const { data: cancelado, error: errCancelar } = await supabase.from('appointments').update({ status: 'cancelled', cancellation_reason: motivo, updated_at: new Date().toISOString() }).eq('id', antes.id).eq('workspace_id', ws).in('status', OCUPAN).select('id').maybeSingle();
    if (errCancelar || !cancelado) return { ok: false, error: NO_SE_PUDO('cancelar el turno') };
    await registrarActividad({ workspaceId: ws, contactId: ctx.contacto.id, tipo: 'turno_estado', detalle: { id: antes.id, estado: 'cancelado', inicio: antes.start_at, origen } });
    await avisarTurno(
      ctx,
      Number(antes.service?.cupo) > 1 ? `${quien} liberó su lugar en ${antes.service?.name ?? 'la clase'} por ${red}` : `${quien} canceló su turno por ${red}`,
      Number(antes.service?.cupo) > 1 ? `${fecha(antes.start_at)}. Quedó un lugar más.` : `${antes.service?.name ?? 'Turno'} · ${fecha(antes.start_at)}. El horario quedó libre.`, diaLocal(antes.start_at), antes.id, 'turno_cambio', antes.staff_member_id ?? null);
    return { ok: true, cancelado: fecha(antes.start_at) };
  }

  // ── Clases fijas (CL1) ──
  if (nombre === 'mis_clases_fijas') {
    if (!ctx.contacto?.id) return { ok: true, clases_fijas: [], nota: 'No viene fija a ninguna clase.' };
    const vigentes = (await listarFijas(ws, { estados: ['pendiente', 'activa', 'baja'], contacto: ctx.contacto.id })).filter((x) => verInscripcion(x).vigente);
    if (!vigentes.length) return { ok: true, clases_fijas: [], nota: 'No viene fija a ninguna clase. Si quiere venir todas las semanas, usá lugares_fijos y pasale el link de la página.' };
    const servicios = await serviciosOnline(ws);
    const out = [];
    for (const x of vigentes) {
      const v = verInscripcion(x);
      const proximas = (await proximasDelFijo({ ws, cfg, fila: x, servicios })).slice(0, 4);
      out.push({
        plan: v.plan?.nombre ?? null,
        dias: v.texto,
        estado: v.estado === 'pendiente' ? 'pendiente: el negocio la confirma' : v.estado === 'baja' ? `de baja: viene hasta el ${v.hasta}` : 'confirmada',
        proximas: proximas.map((c) => ({ cuando: fecha(c.inicio), clase: c.servicio, estado: { va: 'va', falta: 'avisó que falta', cerrado: `no hay clase (${c.motivo ?? 'cerrado'})`, cancelada: 'se canceló la clase', movida: `se pasó al ${c.nuevo_inicio ? fecha(c.nuevo_inicio) : 'otro horario'}`, vino: 'vino', no_vino: 'no vino' }[c.estado] ?? c.estado })),
        link_para_avisar_o_darse_de_baja: v.link,
      });
    }
    return { ok: true, clases_fijas: out };
  }

  if (nombre === 'lugares_fijos') {
    const servicios = await serviciosOnline(ws);
    const buscada = typeof args.clase === 'string' && args.clase.trim() ? elegirPorNombre(servicios.filter(esClase), args.clase, CRITERIOS_SERVICIO) : null;
    if (buscada?.varios.length) return hayQuePreguntar('un servicio', buscada.varios);
    const lista = (await lugaresFijos({ ws, cfg, servicios: buscada?.uno ? [buscada.uno] : servicios, soloOnline: true })).slice(0, 30);
    const planes = cfg.planes.filter((p) => p.activo);
    return {
      ok: true,
      horarios: lista.map((h) => ({ clase: h.servicio, dia: DIAS[h.dia], hora: h.hora, lugares_fijos: h.lugares })),
      ...(planes.length ? { planes: planes.map((p) => `${p.nombre} (${p.veces} ${p.veces === 1 ? 'vez' : 'veces'} por semana)`) } : { nota_planes: 'El negocio todavía no armó planes: para venir fijo, pasá la charla a una persona.' }),
      ...(ctx.w?.slug && planes.length ? { link_para_anotarse_fijo: `${PAGINAS_URL}/reservar/${ctx.w.slug}?fijo=1` } : {}),
      nota: 'Anotarse fijo va por la página (elige el plan y los días) y el negocio lo confirma. No digas que quedó anotada.',
    };
  }

  if (nombre === 'buscar_propiedades') {
    if (!ctx.lead?.necesidad) return { ok: false, error: 'Primero calificá la consulta: si compra o alquila, zona, presupuesto y ambientes.' };
    const lista = (await propiedadesParaConsulta(ctx.w, ctx.lead, { paraClientes: true })).slice(0, 3);
    ctx.propiedades = lista;
    if (!lista.length) return { ok: true, propiedades: [], nota: 'Ahora no hay propiedades que coincidan: decile que le avisás apenas entre algo parecido.' };
    // CV-165: cada link lleva su código, así en la charla se ve si el cliente abrió el aviso
    for (const p of lista) {
      if (!p.link || !ctx.conv?.id) continue;
      const codigo = await codigoParaCharla({ ws: ctx.w.id, conversacionId: ctx.conv.id, tipo: 'propiedad', refId: p.id }).catch(() => null);
      p.link = conCodigo(p.link, codigo);
    }
    return {
      ok: true,
      propiedades: lista.map((p) => ({
        nombre: p.nombre,
        // 09/10: con su período ("por mes", "por noche"): el agente lo dice tal cual
        precio: textoDelPrecio(p.precio, p.moneda, p.periodo),
        ...p.detalles,
        por_que: p.razones,
        ojo: p.avisos,
        link: p.link,
      })),
    };
  }

  return { ok: false, error: 'herramienta desconocida' };
}
