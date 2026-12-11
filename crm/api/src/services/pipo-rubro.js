// Pipo según el rubro (P1, Bloque 16 de la etapa 5). Lo que cambia de Pipo
// según lo que hace la empresa:
//  - Ventas: oportunidades, embudo, reuniones, semáforo y productos.
//  - Inmobiliaria: consultas, visitas, operaciones y la cartera de propiedades.
//  - Turnos, según el tipo de negocio: turnos de a uno (servicios y quién
//    atiende), clases con cupo (alumnos y lugares) o mesas (reservas y personas).
// Una empresa con dos rubros (por ejemplo ventas y turnos) sabe de los dos.
//
// Las herramientas nuevas son de lectura y respetan lo mismo que la pantalla
// (Bloque 15 bis): cada una pide su sección (Turnos, Proyectos, Embudo) y se
// vuelve a revisar al ejecutarla, aunque el modelo la pida sin que se la
// ofrezcan. Nunca devuelven teléfonos ni montos que el rol no ve.
import { formateador } from '../lib/hora.js';
import { PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { ejecutarAgenda } from './bot-agenda.js';
import { coincidencia, consultasParaPropiedad, disponible } from './coincidencias.js';
import { etapaProyecto } from './embudo.js';
import { herramienta } from './ia.js';
import { ajenosPara, esAjena, filtrarLoSuyo, soloLoSuyo } from './permisos.js';
import { paraVolver } from './preferencias.js';
import { reservasEntre } from './salon.js';
import { clasesDelDia, configTurnos, diaLocal, esDia, instante } from './turnos.js';
import { DIAS, listarFijas, lugaresFijos, verInscripcion } from './clases-fijas.js';
import { monedaDeLaEmpresa, textoPrecio } from '../lib/monedas.js';
const sinAcentos = (t) =>
  String(t ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
const hora = (iso) => formateador('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
const diaEnPalabras = (dia) => new Intl.DateTimeFormat('es-AR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${dia}T12:00:00Z`));
const fechaCorta = (iso) => formateador('es-AR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));

/** Qué rubros tiene la empresa (puede tener más de uno). */
export function rubrosDe(perfil) {
  const ps = perfil?.plantillas ?? ['ventas'];
  return {
    ventas: ps.includes('ventas'),
    inmobiliaria: ps.includes('inmobiliaria'),
    turnos: ps.includes('turnos'),
    tipo: perfil?.tipoNegocio ?? 'servicios',
  };
}

/** Las palabras de cada tipo de negocio de turnos. */
export const PALABRAS_TURNOS = {
  servicios: { seccion: 'Turnos', uno: 'turno', varios: 'turnos', clientes: 'clientes', libres: 'horarios libres', pide: 'sacar un turno' },
  clases: { seccion: 'Clases', uno: 'clase', varios: 'clases', clientes: 'alumnos', libres: 'lugares libres en las clases', pide: 'anotarse a una clase' },
  gastronomia: { seccion: 'Reservas', uno: 'reserva', varios: 'reservas', clientes: 'clientes', libres: 'mesas libres', pide: 'reservar una mesa' },
};
export const palabrasTurnos = (perfil) => PALABRAS_TURNOS[rubrosDe(perfil).tipo] ?? PALABRAS_TURNOS.servicios;

/**
 * Cómo trabaja Pipo en cada rubro: qué palabras usa, qué mira primero y qué
 * herramientas tiene. Va en las instrucciones del asistente.
 */
export function instruccionesDelRubro(perfil) {
  const r = rubrosDe(perfil);
  const partes = [];
  if (r.ventas) {
    const etapas = perfil.embudo.etapas.filter((e) => e.tipo === 'abierta').map((e) => e.nombre);
    partes.push(
      `Ventas: el equipo trabaja ${perfil.textos.oportunidades?.toLowerCase() || 'oportunidades'} en el ${perfil.textos.embudo || 'Embudo'}${etapas.length ? ` (etapas: ${etapas.join(', ')})` : ''}, agenda ${perfil.textos.reuniones?.toLowerCase() || 'reuniones'} y marca el semáforo (verde: necesidad e interés; amarillo: puede servir pero no ahora; rojo: no le interesa o no encaja). Con un cliente nuevo, lo primero es entender qué necesita; la ${perfil.textos.reunion || 'reunión'} se ofrece recién cuando hay una necesidad clara. Si preguntan por un producto, buscalo con buscar_productos y usá solo lo que devuelve.`,
    );
    if (perfil.pedidos) {
      partes.push(
        'Pedidos: el negocio toma pedidos (lo que lleva cada uno, si retira o va con envío, cómo paga) y los pasa por Nuevo → Confirmado → En preparación → Listo → En camino → Entregado; al cliente le llega un aviso en cada paso. Para ver cómo vienen, usá como_van_los_pedidos. Para cargar uno, proponelo con proponer_pedido (con los productos del catálogo); para moverlo, proponer_estado_pedido. Para saber quién debe en su cuenta corriente, quien_me_debe. Nunca inventes productos, precios ni pedidos.',
      );
    }
  }
  if (r.inmobiliaria) {
    partes.push(
      'Inmobiliaria: las consultas son de gente que quiere comprar, alquilar, vender o tasar; se coordinan visitas (no reuniones) y se cierran operaciones. La cartera son las propiedades. Con una consulta, lo primero es saber la operación, la zona, el presupuesto y los ambientes; recién con eso se ofrecen propiedades y una visita. Buscá en la cartera con buscar_propiedades y, para saber a quién ofrecerle una propiedad, usá interesados_en_propiedad. Nunca inventes propiedades, precios, direcciones ni disponibilidad. Usá el semáforo como en ventas.',
    );
  }
  if (r.turnos) {
    const p = palabrasTurnos(perfil);
    const sinVentas = !r.ventas && !r.inmobiliaria ? ' No hables de oportunidades, embudo ni semáforo: acá no se usan.' : '';
    if (r.tipo === 'clases') {
      partes.push(
        `Clases con cupo: a cada clase se anotan varios alumnos hasta llenar el cupo; algunos vienen fijos todas las semanas (con un plan de 1, 2 o 3 veces) y ya tienen su lugar. Hablás de clases, alumnos y lugares libres.${sinVentas} Ayudás a ver cómo vienen las clases del día (anotados, fijos y lugares), en qué clases queda lugar, quién viene fijo (clases_fijas), a quién escribirle porque hace rato que no viene y a responder a quien quiere anotarse: ahí conviene ir rápido a qué clase y qué día.`,
      );
    } else if (r.tipo === 'gastronomia') {
      partes.push(
        `Reservas de mesa: el lugar reserva mesas por horario y cantidad de personas. Hablás de reservas, mesas y personas (no de turnos).${sinVentas} Ayudás a ver las reservas del día, si hay mesa para tantas personas en un horario (huecos_libres con la cantidad de personas), a quién escribirle porque hace rato que no viene y a responder a quien quiere reservar: ahí conviene ir rápido a cuántos son, qué día y a qué hora.`,
      );
    } else {
      partes.push(
        `Turnos: el negocio atiende con turno, de a una persona, con sus servicios y quién atiende. Hablás de turnos y ${p.clientes}.${sinVentas} Ayudás a ver la agenda del día, los turnos por confirmar, los horarios libres y a quién escribirle porque hace rato que no viene. Con quien pide un turno conviene ir rápido: qué servicio, qué día y a qué hora.`,
      );
    }
  }
  if (partes.length > 1) partes.unshift('La empresa trabaja más de una cosa: fijate de cuál habla cada pregunta y usá las palabras de esa parte.');
  return partes.join('\n');
}

// ─── Herramientas por rubro ───────────────────────────────────────────────

const H = {
  agenda_del_dia: (p) =>
    herramienta(
      'agenda_del_dia',
      `La agenda de un día: ${p.varios === 'clases' ? 'las clases con sus anotados, el cupo y los lugares libres' : p.varios === 'reservas' ? 'las reservas con cuántas personas son, la mesa y el estado' : 'los turnos con el cliente, el servicio, quién atiende y el estado'}. Sin día, hoy.`,
      { dia: { type: 'string', description: 'Día AAAA-MM-DD (hora del negocio). Si no dice, hoy.' } },
    ),
  huecos_libres: (p) =>
    herramienta(
      'huecos_libres',
      p.varios === 'reservas'
        ? 'Horarios con mesa libre para una cantidad de personas. Sin día, los próximos días con lugar.'
        : `Los ${p.libres} reales${p.varios === 'clases' ? ' (con cuántos lugares quedan)' : ''}. Sin servicio, trae los próximos de cada servicio; sin día, los próximos días con lugar.`,
      p.varios === 'reservas'
        ? { personas: { type: 'integer', description: 'Cuántas personas son (si no dice, 2)' }, dia: { type: 'string', description: 'Día AAAA-MM-DD, solo si lo pidió' } }
        : { servicio: { type: 'string', description: `Nombre del servicio o de la ${p.uno}, si lo dijo` }, dia: { type: 'string', description: 'Día AAAA-MM-DD, solo si lo pidió' } },
    ),
  hace_rato_que_no_vienen: (p) => herramienta('hace_rato_que_no_vienen', `Los ${p.clientes} que hace rato que no vienen (más de lo que suelen tardar) y no tienen nada agendado, para escribirles.`, {}),
  // CL1 (Bloque 17 bis): quién viene fijo, a qué clases viene fijo un alumno y los lugares fijos que quedan
  clases_fijas: () =>
    herramienta(
      'clases_fijas',
      'Los alumnos que vienen fijos todas las semanas: a qué clases viene fijo un alumno (por su nombre), quiénes vienen fijos a una clase y cuántos lugares fijos quedan en cada día y hora. También los pedidos de clases fijas que falta confirmar.',
      {
        alumno: { type: 'string', description: 'Nombre del alumno, si preguntó por uno' },
        clase: { type: 'string', description: 'Nombre de la clase, si lo dijo' },
        dia: { type: 'string', description: 'Día de la semana (lunes, martes…), si lo dijo' },
      },
    ),
  buscar_propiedades: () =>
    herramienta(
      'buscar_propiedades',
      'Busca en la cartera de propiedades por texto (dirección, barrio, nombre) o por lo que busca alguien (operación, zona, presupuesto, ambientes). Devuelve las disponibles con su link. Usá solo lo que devuelve.',
      {
        texto: { type: 'string', description: 'Dirección, barrio o nombre puntual, si lo dijo (el tipo va en "tipo")' },
        tipo: { type: 'string', description: 'departamento, casa, ph, lote o local, si lo dijo' },
        operacion: { type: 'string', enum: ['compra', 'alquiler'], description: 'Si busca comprar o alquilar' },
        zona: { type: 'string' },
        presupuesto: { type: 'string', description: 'Ej: hasta USD 120.000' },
        ambientes: { type: 'string' },
      },
    ),
  interesados_en_propiedad: () =>
    herramienta(
      'interesados_en_propiedad',
      'Las consultas abiertas a las que les puede interesar una propiedad de la cartera (por operación, zona, presupuesto y ambientes), para ofrecérsela.',
      { propiedad: { type: 'string', description: 'Nombre, dirección o barrio de la propiedad' } },
      ['propiedad'],
    ),
  // CV-170: cómo vienen los pedidos (para quien tiene Pedidos)
  como_van_los_pedidos: () =>
    herramienta('como_van_los_pedidos', 'Los pedidos: cuántos hay en cada estado, los nuevos para confirmar (con el motivo), los atrasados, lo vendido (hoy o en la semana) y lo más pedido. Usá solo estos números.', {
      periodo: { type: 'string', enum: ['hoy', 'semana'], description: 'Para lo vendido y lo más pedido (si no dice, hoy)' },
    }),
  // CV-189: la cuenta corriente ("¿quién me debe más?")
  quien_me_debe: () =>
    herramienta('quien_me_debe', 'Los clientes con cuenta corriente que deben plata, del que más debe al que menos (con su límite y su último movimiento) y el total que te deben. Usá solo estos números; el pago se anota en la ficha del cliente → Cuenta corriente.', {}),
  buscar_productos: () =>
    herramienta('buscar_productos', 'Busca productos activos del catálogo por nombre o descripción, con su precio (o "a consultar") y su link para mandar. Usá solo lo que devuelve.', { texto: { type: 'string', description: 'Qué producto busca' } }),
};

/** ¿La persona ve esta sección? (sin accesos, como antes: sí). */
const ve = (accesos, seccion) => !accesos || accesos[seccion] !== 'no';

/**
 * Las herramientas del rubro que se le ofrecen a Pipo según la empresa y lo
 * que la persona puede ver. `modulos.productos`: la empresa tiene el catálogo.
 */
export function herramientasDelRubro(perfil, accesos = null, modulos = {}) {
  if (!perfil) return [];
  const r = rubrosDe(perfil);
  const out = [];
  if (r.turnos && ve(accesos, 'turnos')) {
    const p = palabrasTurnos(perfil);
    out.push(H.agenda_del_dia(p), H.huecos_libres(p), H.hace_rato_que_no_vienen(p));
    if (r.tipo === 'clases') out.push(H.clases_fijas());
  }
  if (r.inmobiliaria && ve(accesos, 'proyectos')) {
    out.push(H.buscar_propiedades());
    if (ve(accesos, 'embudo')) out.push(H.interesados_en_propiedad());
  }
  if (r.ventas && modulos.productos) out.push(H.buscar_productos());
  if (r.ventas && perfil.pedidos && ve(accesos, 'proyectos')) out.push(H.como_van_los_pedidos(), H.quien_me_debe());
  return out;
}

export const NOMBRES_DEL_RUBRO = new Set(Object.keys(H));

/** ¿Esta herramienta del rubro se le puede dar a esta persona? (doble control al ejecutar). */
function permitida(nombre, { perfil, accesos, modulos }) {
  return herramientasDelRubro(perfil, accesos, modulos).some((h) => h.function.name === nombre);
}

/**
 * Si la empresa tiene el catálogo de productos, como el menú: quien vende (la
 * plantilla Ventas, o sin plantillas con ventas prendidas) o si Halyon lo
 * prendió aparte. I1: la inmobiliaria no (sus "productos" son las propiedades).
 */
export async function modulosDe(ws) {
  const { data } = await supabase.from('workspaces').select('sales_enabled, products_enabled, plantillas').eq('id', ws).maybeSingle();
  const vende = data?.plantillas?.length ? data.plantillas.includes('ventas') : !!data?.sales_enabled;
  return { productos: !!(data?.products_enabled || vende) };
}

const ESTADO_TURNO = { requested: 'pedido', pending_confirmation: 'por confirmar', reschedule_requested: 'pide cambiar el horario', human_required: 'necesita a una persona', confirmed: 'confirmado', completed: 'vino', no_show: 'no vino' };
const ESTADO_RESERVA = { requested: 'pendiente', confirmed: 'confirmada', in_progress: 'en la mesa', completed: 'vinieron', no_show: 'no vinieron' };

async function agendaDelDia({ ws, w, perfil, user }, args) {
  const r = rubrosDe(perfil);
  const dia = esDia(args.dia) ? args.dia : diaLocal(new Date());
  const desde = instante(dia, 0);
  const hasta = instante(dia, 24 * 60);
  const base = { ok: true, dia: diaEnPalabras(dia) };
  if (r.tipo === 'gastronomia') {
    const reservas = (await reservasEntre(ws, desde, hasta, { todas: true })).filter((x) => x.status !== 'cancelled' && new Date(x.start_at) >= desde);
    return {
      ...base,
      reservas: reservas.map((x) => ({ hora: hora(x.start_at), a_nombre_de: x.contact?.name ?? x.contact_name ?? 'sin nombre', personas: x.guests, mesa: x.mesa?.name ?? 'sin mesa', estado: ESTADO_RESERVA[x.status] ?? x.status, ...(x.notes ? { nota: String(x.notes).slice(0, 120) } : {}) })),
      personas_en_total: reservas.reduce((s, x) => s + (Number(x.guests) || 0), 0),
    };
  }
  let q = supabase
    .from('appointments')
    .select('id, start_at, status, service_id, staff_member_id, contact_name_snapshot, service:services(name), staff:staff_members(name), contact:contacts(name)')
    .eq('workspace_id', ws)
    .is('deleted_at', null)
    .neq('status', 'cancelled')
    .gte('start_at', desde.toISOString())
    .lt('start_at', hasta.toISOString())
    .order('start_at')
    .limit(200);
  // Quien ve "solo lo suyo" y atiende: lo suyo y lo que no tiene a nadie (como Hoy)
  if (await soloLoSuyo(user)) {
    const { data: yo } = await supabase.from('staff_members').select('id').eq('workspace_id', ws).eq('team_member_id', user.memberId).is('deleted_at', null).limit(1).maybeSingle();
    if (yo) q = q.or(`staff_member_id.eq.${yo.id},staff_member_id.is.null`);
  }
  const { data: turnos, error } = await q;
  if (error) throw error;
  const nombre = (t) => t.contact?.name ?? t.contact_name_snapshot ?? 'sin nombre';
  if (r.tipo === 'clases') {
    const { data: servicios } = await supabase.from('services').select('*').eq('workspace_id', ws).is('deleted_at', null);
    const clases = await clasesDelDia({ ws, cfg: configTurnos(w), servicios: servicios ?? [], dia });
    const porId = new Map((turnos ?? []).map((t) => [t.id, t]));
    return {
      ...base,
      clases: clases.map((c) =>
        c.sesion
          ? { clase: c.nombre, hora: c.hora, estado: c.sesion.estado === 'cancelada' ? 'cancelada' : `se pasó a las ${hora(c.sesion.nuevo_inicio)}` }
          : {
              clase: c.nombre,
              hora: c.hora,
              anotados: c.turnos.length + (c.fijos?.length ?? 0),
              cupo: c.cupo,
              lugares_libres: c.lugares,
              alumnos: [...c.turnos.map((id) => porId.get(id)).filter(Boolean).map(nombre), ...(c.fijos ?? []).map((f) => `${f.nombre} (fijo)`)],
            },
      ),
    };
  }
  return {
    ...base,
    turnos: (turnos ?? []).map((t) => ({ hora: hora(t.start_at), cliente: nombre(t), servicio: t.service?.name ?? null, con: t.staff?.name ?? null, estado: ESTADO_TURNO[t.status] ?? t.status })),
  };
}

async function huecosLibres({ ws, w, perfil }, args) {
  const ctx = { ws, w };
  const dia = esDia(args.dia) ? args.dia : undefined;
  const limpiar = (r) => ({ ...r, horarios: (r.horarios ?? []).map(({ inicio: _i, ...h }) => h) });
  if (rubrosDe(perfil).tipo === 'gastronomia') {
    const personas = Number.isInteger(Number(args.personas)) && Number(args.personas) > 0 ? Number(args.personas) : 2;
    const r = await ejecutarAgenda('mesas_libres', { personas, dia }, ctx);
    return { ...limpiar(r), ...(args.personas ? {} : { nota_personas: 'Calculado para 2 personas: si es para otra cantidad, preguntá.' }) };
  }
  if (typeof args.servicio === 'string' && args.servicio.trim()) return limpiar(await ejecutarAgenda('turnos_libres', { servicio: args.servicio.trim().slice(0, 80), dia }, ctx));
  // Sin servicio: los próximos de cada uno (hasta 4 servicios con turno online)
  const { data: servicios } = await supabase.from('services').select('name').eq('workspace_id', ws).eq('active', true).eq('reserva_online', true).is('deleted_at', null).order('name').limit(4);
  if (!servicios?.length) return { ok: false, error: 'No hay servicios con turno online cargados: los horarios se ven en la agenda.' };
  const por_servicio = [];
  for (const s of servicios) {
    const r = await ejecutarAgenda('turnos_libres', { servicio: s.name, dia }, ctx);
    if (r.ok) por_servicio.push({ servicio: r.servicio, ...(r.es_clase ? { es_clase: true, cupo: r.cupo } : {}), horarios: (r.horarios ?? []).slice(0, 3).map(({ inicio: _i, ...h }) => h) });
  }
  return { ok: true, por_servicio };
}

const sinTildes = (t) => sinAcentos(t).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** CL1: quién viene fijo, a qué viene fijo un alumno y los lugares fijos que quedan (sin teléfonos). */
async function clasesFijas({ ws, w }, args) {
  const vigentes = (await listarFijas(ws, { estados: ['pendiente', 'activa', 'baja'] })).map((x) => verInscripcion(x)).filter((v) => v.vigente);
  const dicho = (x) => ({ alumno: x.nombre, plan: x.plan?.nombre ?? null, dias: x.texto, estado: x.estado === 'pendiente' ? 'pedido para confirmar' : x.estado === 'baja' ? `de baja (viene hasta el ${x.hasta})` : 'confirmada' });
  if (typeof args.alumno === 'string' && args.alumno.trim()) {
    const b = sinTildes(args.alumno);
    const suyas = vigentes.filter((x) => sinTildes(x.nombre).includes(b) || b.includes(sinTildes(x.nombre).split(' ')[0]));
    if (!suyas.length) return { ok: true, alumnos: [], nota: `No encontré a nadie que venga fijo con ese nombre.` };
    return { ok: true, alumnos: suyas.slice(0, 5).map(dicho) };
  }
  const { data: servicios } = await supabase.from('services').select('*').eq('workspace_id', ws).is('deleted_at', null);
  const dia = typeof args.dia === 'string' ? DIAS.findIndex((d) => sinTildes(d) === sinTildes(args.dia)) : -1;
  const clase = typeof args.clase === 'string' && args.clase.trim() ? sinTildes(args.clase) : null;
  const lugares = (await lugaresFijos({ ws, cfg: configTurnos(w), servicios: servicios ?? [] })).filter((h) => (dia < 0 || h.dia === dia) && (!clase || sinTildes(h.servicio).includes(clase)));
  return {
    ok: true,
    pendientes: vigentes.filter((x) => x.estado === 'pendiente').length,
    clases: lugares.slice(0, 30).map((h) => ({
      clase: h.servicio,
      dia: DIAS[h.dia],
      hora: h.hora,
      cupo: h.cupo,
      lugares_fijos_libres: h.lugares,
      vienen_fijos: vigentes.filter((x) => x.horarios.some((y) => y.servicio_id === h.servicio_id && y.dia === h.dia && y.hora === h.hora)).map((x) => x.nombre),
    })),
  };
}

async function noVienen({ ws }) {
  const r = await paraVolver(ws, { limite: 10 });
  return { ok: true, total: r.total, clientes: r.clientes.map((c) => ({ nombre: c.nombre, visitas: c.visitas, ultima_visita: c.ultima_visita ? fechaCorta(c.ultima_visita) : null, aviso: c.aviso })) };
}

const CAMPOS_PROPIEDAD = 'id, name, stage, rubro_data, share_enabled, share_token, contact_id, lead_id';
const linkPropiedad = (p) => (p.share_enabled && p.share_token ? `${PAGINAS_URL}/p/${p.share_token}` : null);
const precioPropiedad = (d) => (Number(d?.precio) ? textoPrecio(d.precio, d.moneda_precio) : 'a consultar');

/** La cartera que ve esta persona: como en Propiedades, sin lo que sale de una oportunidad de otro vendedor (si ve solo lo suyo). */
async function cartera(ws, user) {
  const [{ data, error }, ajenos] = await Promise.all([supabase.from('projects').select(CAMPOS_PROPIEDAD).eq('workspace_id', ws).is('deleted_at', null).limit(500), ajenosPara(user)]);
  if (error) throw error;
  return (data ?? []).filter((p) => !esAjena(ajenos, p));
}

const PALABRAS_VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'en', 'y', 'a', 'al', 'un', 'una', 'con', 'para', 'por', 'propiedad', 'propiedades', 'alquiler', 'alquilar', 'venta', 'vender', 'comprar', 'compra', 'zona', 'barrio', 'ambiente', 'ambientes']);
const TIPOS_PROPIEDAD = { depto: 'departamento', deptos: 'departamento', departamentos: 'departamento', dpto: 'departamento', monoambiente: 'departamento', casas: 'casa', lotes: 'lote', terreno: 'lote', locales: 'local', phs: 'ph' };
/** "deptos en el centro" → ['departamento', 'centro']: las palabras que importan, con el tipo normalizado. */
function palabrasBuscadas(t) {
  return sinAcentos(t)
    .split(/[^a-z0-9ñ]+/)
    .map((p) => TIPOS_PROPIEDAD[p] ?? p)
    .filter((p) => p.length > 1 && !PALABRAS_VACIAS.has(p));
}

/** Todo lo que se puede buscar de una propiedad, en minúsculas y sin acentos ("depto" cuenta como departamento). */
const donde = (p) => sinAcentos(`${p.name} ${p.rubro_data?.tipo ?? ''} ${p.rubro_data?.direccion ?? ''} ${p.rubro_data?.barrio ?? ''} ${p.rubro_data?.zona ?? ''}`).replace(/\bdepto\b/g, 'departamento');

async function buscarPropiedadesPipo({ ws, w, user }, args) {
  const palabras = palabrasBuscadas(`${String(args.texto ?? '').slice(0, 80)} ${String(args.tipo ?? '').slice(0, 30)}`);
  const operacion = ['compra', 'alquiler'].includes(args.operacion) ? args.operacion : null;
  const consulta = { necesidad: operacion, campos: { zona: args.zona ?? '', presupuesto: args.presupuesto ?? '', ambientes: args.ambientes ?? '' } };
  const todas = (await cartera(ws, user))
    .filter((p) => disponible(w, p))
    .filter((p) => !palabras.length || palabras.every((x) => donde(p).includes(x)))
    .map((p) => ({ p, c: operacion ? coincidencia(consulta, p) : { puntos: 1, razones: [], avisos: [] } }))
    .filter(({ c }) => c && c.puntos > 0)
    .sort((a, b) => b.c.puntos - a.c.puntos);
  if (!todas.length) return { ok: true, propiedades: [], nota: 'No hay propiedades disponibles que coincidan en la cartera.' };
  // 14/10: con el total (antes se cortaba en 5 y Pipo lo tomaba como "todas")
  const lista = todas.slice(0, 5);
  return {
    ok: true,
    total: todas.length,
    ...(todas.length > lista.length ? { nota: `Son ${todas.length}: acá van las ${lista.length} que mejor coinciden. Decilo así ("te muestro ${lista.length} de ${todas.length}").` } : {}),
    propiedades: lista.map(({ p, c }) => ({
      nombre: p.name,
      operacion: p.rubro_data?.operacion ?? null,
      direccion: p.rubro_data?.direccion ?? null,
      ambientes: p.rubro_data?.ambientes ?? null,
      precio: precioPropiedad(p.rubro_data),
      estado: etapaProyecto(w, p.stage)?.nombre ?? p.stage,
      ...(c.razones.length ? { por_que: c.razones } : {}),
      ...(c.avisos.length ? { ojo: c.avisos } : {}),
      link: linkPropiedad(p),
    })),
  };
}

async function interesados({ ws, w, user }, args) {
  const palabras = palabrasBuscadas(String(args.propiedad ?? '').slice(0, 80));
  if (!palabras.length) return { ok: false, error: 'Decime qué propiedad (nombre, dirección o barrio).' };
  const props = (await cartera(ws, user)).filter((p) => palabras.every((x) => donde(p).includes(x)));
  if (!props.length) return { ok: false, error: 'No encontré esa propiedad en la cartera.' };
  if (props.length > 1) return { ok: false, error: `Hay más de una propiedad así: ${props.slice(0, 5).map((p) => p.name).join(', ')}. Preguntá cuál.` };
  const p = props[0];
  // Las consultas que la persona puede ver (las de otro vendedor no, si ve solo lo suyo)
  const lista = await consultasParaPropiedad(w, p, (q) => filtrarLoSuyo(q, user, 'assigned_to'));
  return { ok: true, propiedad: p.name, consultas: lista.map((l) => ({ consulta: l.titulo, cliente: l.contacto, por_que: l.razones, ...(l.avisos.length ? { ojo: l.avisos } : {}) })) };
}

async function buscarProductos({ ws }, args) {
  const t = String(args.texto ?? '').replace(/[,()'"\\%]/g, '').trim().slice(0, 60);
  let q = supabase.from('products').select('name, description, precio, moneda, kind, stock, share_token', { count: 'exact' }).eq('workspace_id', ws).eq('active', true).is('deleted_at', null).order('name').limit(6);
  if (t) q = q.or(`name.ilike.%${t}%,description.ilike.%${t}%`);
  const { data, error, count } = await q;
  if (error) throw error;
  if (!data?.length) return { ok: true, productos: [], nota: 'No hay productos así en el catálogo.' };
  return {
    ok: true,
    // 14/10: con el total (la lista trae hasta 6)
    total: count ?? data.length,
    ...((count ?? 0) > data.length ? { nota: `Son ${count}: acá van ${data.length}. Decilo así y ofrecé buscar uno en particular.` } : {}),
    productos: data.map((p) => ({
      nombre: p.name,
      precio: Number(p.precio) ? textoPrecio(p.precio, p.moneda) : 'a consultar',
      ...(p.description ? { descripcion: String(p.description).slice(0, 160) } : {}),
      ...(p.stock !== null && p.stock <= 0 ? { stock: 'sin stock' } : {}),
      link: p.share_token ? `${PAGINAS_URL}/producto/${p.share_token}` : null,
    })),
  };
}

const NOMBRE_ESTADO_PEDIDO = { nuevo: 'nuevos', confirmado: 'confirmados', preparando: 'en preparación', listo: 'listos', en_camino: 'en camino', entregado: 'entregados', cancelado: 'cancelados' };

async function comoVanLosPedidos({ ws }, args) {
  const semana = args.periodo === 'semana';
  const desde = semana ? instante(diaLocal(new Date(Date.now() - 6 * 86_400_000)), 0) : instante(diaLocal(new Date()), 0);
  const [{ data: abiertos }, { data: delPeriodo }] = await Promise.all([
    supabase.from('pedidos').select('numero, estado, total, moneda, para_cuando, revisar_motivo, cliente_nombre, contact:contacts(name)').eq('workspace_id', ws).is('deleted_at', null).not('estado', 'in', '(entregado,cancelado)').order('created_at').limit(300),
    supabase.from('pedidos').select('estado, total, moneda, items:pedido_items(nombre, cantidad)').eq('workspace_id', ws).is('deleted_at', null).neq('estado', 'cancelado').gte('created_at', desde.toISOString()).limit(1000),
  ]);
  const quien = (p) => p.contact?.name || p.cliente_nombre || 'sin nombre';
  const porEstado = {};
  for (const p of abiertos ?? []) porEstado[NOMBRE_ESTADO_PEDIDO[p.estado]] = (porEstado[NOMBRE_ESTADO_PEDIDO[p.estado]] ?? 0) + 1;
  const ahora = Date.now();
  const moneda = (delPeriodo ?? [])[0]?.moneda ?? (abiertos ?? [])[0]?.moneda ?? 'ARS';
  const vendido = (delPeriodo ?? []).reduce((s, p) => s + Number(p.total || 0), 0);
  const conteo = new Map();
  for (const p of delPeriodo ?? []) for (const i of p.items ?? []) conteo.set(i.nombre, (conteo.get(i.nombre) ?? 0) + Number(i.cantidad || 0));
  return {
    ok: true,
    en_curso: (abiertos ?? []).length,
    por_estado: porEstado,
    // 14/10: las cantidades completas (las listas traen hasta 10)
    cuantos_para_confirmar: (abiertos ?? []).filter((p) => p.estado === 'nuevo').length,
    cuantos_atrasados: (abiertos ?? []).filter((p) => p.para_cuando && new Date(p.para_cuando).getTime() < ahora).length,
    para_confirmar: (abiertos ?? []).filter((p) => p.estado === 'nuevo').slice(0, 10).map((p) => ({ numero: p.numero, cliente: quien(p), total: textoPrecio(p.total, p.moneda), ...(p.revisar_motivo ? { motivo: p.revisar_motivo } : {}) })),
    atrasados: (abiertos ?? []).filter((p) => p.para_cuando && new Date(p.para_cuando).getTime() < ahora).slice(0, 10).map((p) => ({ numero: p.numero, cliente: quien(p), era_para: hora(p.para_cuando) })),
    periodo: semana ? 'últimos 7 días' : 'hoy',
    pedidos_del_periodo: (delPeriodo ?? []).length,
    vendido: textoPrecio(vendido, moneda),
    lo_mas_pedido: [...conteo.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([nombre, cantidad]) => ({ nombre, cantidad })),
  };
}

/** CV-189: quién debe (los saldos se suman en la base, con límite). */
async function quienMeDebe({ ws }) {
  // 14/10: el total y la cantidad de todos los que deben (antes sumaba solo los 15 que más deben)
  // (la base devuelve hasta 200: con más, el total es de los 200 que más deben y se dice)
  const { data: todos, error } = await supabase.rpc('cuenta_deudores', { p_ws: ws, p_limite: 200 });
  if (error) return { ok: false, error: error.message };
  const data = (todos ?? []).slice(0, 15);
  const ids = data.map((d) => d.contact_id);
  const [{ data: cs }, { data: w }] = await Promise.all([
    ids.length ? supabase.from('contacts').select('id, name, cuenta_limite').in('id', ids).eq('workspace_id', ws) : { data: [] },
    supabase.from('workspaces').select('config').eq('id', ws).maybeSingle(),
  ]);
  const moneda = monedaDeLaEmpresa(w ?? {});
  const porId = new Map((cs ?? []).map((c) => [c.id, c]));
  const total = (todos ?? []).reduce((s, d) => s + Number(d.saldo), 0);
  return {
    ok: true,
    clientes_que_deben: (data ?? []).map((d) => {
      const c = porId.get(d.contact_id);
      return { cliente: c?.name ?? 'Cliente', debe: textoPrecio(d.saldo, moneda), ...(c?.cuenta_limite != null ? { limite: textoPrecio(c.cuenta_limite, moneda), paso_el_limite: Number(d.saldo) > Number(c.cuenta_limite) } : {}), ultimo_movimiento: formateador('es-AR', { day: 'numeric', month: 'numeric' }).format(new Date(d.ultimo_at)) };
    }),
    total_que_te_deben: textoPrecio(total, moneda),
    cuantos_deben: (todos ?? []).length,
    ...((todos ?? []).length > data.length ? { nota: (todos ?? []).length >= 200 ? `Deben 200 clientes o más: la lista trae los ${data.length} que más deben y el total es de los 200 que más deben.` : `Deben ${(todos ?? []).length} clientes: la lista trae los ${data.length} que más deben; el total es de todos.` } : {}),
  };
}

const EJECUTAR = {
  quien_me_debe: quienMeDebe,
  agenda_del_dia: agendaDelDia,
  huecos_libres: huecosLibres,
  hace_rato_que_no_vienen: noVienen,
  clases_fijas: clasesFijas,
  buscar_propiedades: buscarPropiedadesPipo,
  interesados_en_propiedad: interesados,
  buscar_productos: buscarProductos,
  como_van_los_pedidos: comoVanLosPedidos,
};

/**
 * Ejecuta una herramienta del rubro. null si no es una de estas. Si la
 * persona no la puede usar (otra sección, otro rubro), no se ejecuta aunque
 * el modelo la pida.
 */
export async function ejecutarDelRubro(nombre, args, ctx) {
  if (!NOMBRES_DEL_RUBRO.has(nombre)) return null;
  if (!permitida(nombre, ctx)) return { ok: false, error: 'Sin permiso: tu rol no ve esa parte del CRM (o tu empresa no la usa). No lo inventes: decile que eso lo ve quien administra.' };
  return EJECUTAR[nombre](ctx, args ?? {});
}

// ─── "¿Qué podés hacer?" (P6) ─────────────────────────────────────────────

const PREGUNTA_QUE_PUEDO = /^\s*[¿?]*\s*(y\s+)?(qu[eé]|en qu[eé])\s+(pod[eé]s|sab[eé]s|pod[ée]s hacer|me pod[eé]s ayudar|me ayud[aá]s)(\s+hacer)?(\s+(vos|por m[ií]|conmigo|ac[aá]))?\s*[?!.]*\s*$/i;

/** ¿La persona preguntó qué puede hacer Pipo? (se responde sin gastar IA). */
export const preguntaQuePuedo = (texto) => PREGUNTA_QUE_PUEDO.test(String(texto ?? '').trim());

/**
 * La lista real de lo que Pipo puede hacer para esta persona: según el rubro,
 * su rol y las herramientas que tiene.
 */
/** Lo que Pipo hace en cada pantalla (P2, Bloque 17), para "¿Qué podés hacer?". */
function enEstaPantalla(pantalla, perfil, tiene) {
  const t = palabrasTurnos(perfil);
  const opos = (perfil.textos?.oportunidades || 'oportunidades').toLowerCase();
  return {
    embudo: `En el ${perfil.textos?.embudo || 'Embudo'}: te digo cómo viene, qué ${opos} están trabadas, qué mover primero y te ayudo a preparar seguimientos.`,
    chats: tiene.has('proponer_respuesta') ? 'En esta charla: qué le contestás (te dejo la respuesta lista para pasar al cuadro), qué te falta preguntar, un resumen y ponerte al día.' : 'En Chats: te ayudo a ver a quién responder primero. Abrí una charla y trabajo sobre ella.',
    correo: tiene.has('proponer_respuesta') ? 'En este mail: te resumo el hilo y te propongo la respuesta, lista para revisar.' : 'En Correo: abrí un mail y te lo resumo o te propongo la respuesta.',
    contacto: `En esta ficha: lo de esta persona y las acciones que necesites, para que las confirmes.`,
    productos: 'En Productos: busco en el catálogo y te escribo la descripción de un producto con "✨ Escribir con Pipo" (a partir del nombre, el precio y la foto).',
    propiedades: 'En Propiedades: busco en la cartera, te digo a quién ofrecerle cada una y te escribo la descripción del aviso con "✨ Escribir con Pipo".',
    turnos: `En ${t.seccion}: la agenda del día, los ${t.libres}, lo que falta confirmar y a qué ${t.clientes} recuperar.`,
    reportes: 'En Reportes: te explico los números en simple, qué está bien y qué conviene mejorar.',
  }[pantalla] ?? null;
}

export function loQuePuedo({ perfil, herramientas, puedeGestionar = false, pantalla = 'general' }) {
  const tiene = new Set(herramientas.map((h) => h.function.name));
  const r = rubrosDe(perfil);
  const t = palabrasTurnos(perfil);
  const vende = r.ventas || r.inmobiliaria;
  const items = [];
  const aca = enEstaPantalla(pantalla, perfil, tiene);
  if (aca) items.push(aca);
  if (tiene.has('mi_dia')) {
    const que = ['las charlas que esperan respuesta', 'tus tareas'];
    if (vende) que.push(`las ${(perfil.textos.reuniones || 'reuniones').toLowerCase()}`, `las ${(perfil.textos.oportunidades || 'oportunidades').toLowerCase()} para mover`);
    if (r.turnos && tiene.has('agenda_del_dia')) que.push(`los ${t.varios} de hoy y los que falta confirmar`);
    items.push(`Contarte qué tenés hoy: ${que.join(', ')}.`);
  }
  if (tiene.has('agenda_del_dia')) items.push(r.tipo === 'clases' ? 'Mostrarte las clases de un día con sus anotados y los lugares que quedan.' : r.tipo === 'gastronomia' ? 'Mostrarte las reservas de un día: cuántos son, la mesa y el estado.' : 'Mostrarte los turnos de un día: quién viene, qué servicio y con quién.');
  if (tiene.has('huecos_libres')) items.push(r.tipo === 'gastronomia' ? 'Decirte si hay mesa para tantas personas y a qué hora.' : r.tipo === 'clases' ? 'Decirte en qué clases queda lugar.' : 'Buscarte horarios libres para un servicio.');
  if (tiene.has('hace_rato_que_no_vienen')) items.push(`Decirte qué ${t.clientes} hace rato que no vienen, para escribirles.`);
  if (tiene.has('clases_fijas')) items.push('Decirte quién viene fijo a cada clase, a qué clases viene fijo un alumno y cuántos lugares fijos quedan.');
  if (tiene.has('buscar_propiedades')) items.push('Buscar propiedades de la cartera por operación, zona, presupuesto y ambientes.');
  if (tiene.has('interesados_en_propiedad')) items.push('Decirte a qué consultas les puede interesar una propiedad.');
  if (tiene.has('buscar_productos')) items.push('Buscar productos del catálogo con su precio y su link.');
  if (tiene.has('buscar_contacto')) items.push(`Buscar un ${(perfil.textos.contacto || 'contacto').toLowerCase()}${vende && tiene.has('mi_dia') ? ' y lo que tiene abierto' : ''}.`);
  items.push(`Ayudarte a responder: qué quiso decir un cliente, qué falta averiguar y una respuesta corta para WhatsApp${vende ? ', con el semáforo que le pondría' : ''}.`);
  items.push('Leer un audio, una foto o un texto que me adjuntes.');
  if (tiene.has('buscar_en_la_ayuda')) items.push('Explicarte cómo se usa o se configura algo, con los pasos de la guía y su link.');
  // P3 (Bloque 17): acciones que Pipo propone y la persona confirma
  const acciones = [];
  if (tiene.has('proponer_tarea')) acciones.push('anotar una tarea');
  if (tiene.has('proponer_nota')) acciones.push(`guardar una nota en un ${(perfil.textos.contacto || 'contacto').toLowerCase()}`);
  if (tiene.has('proponer_etapa')) acciones.push(`mover una ${(perfil.textos.oportunidad || 'oportunidad').toLowerCase()} de etapa`);
  if (tiene.has('proponer_proximo_paso')) acciones.push('poner el próximo paso');
  if (tiene.has('proponer_cita')) acciones.push(`agendar una ${perfil.bot?.cita === 'visita' ? 'visita' : 'reunión'}`);
  if (tiene.has('proponer_turno')) acciones.push(r.tipo === 'gastronomia' ? 'reservar una mesa' : r.tipo === 'clases' ? 'anotar a alguien en una clase' : 'dar un turno');
  if (tiene.has('proponer_contacto')) acciones.push(`cargar un ${(perfil.textos.contacto || 'contacto').toLowerCase()} nuevo`);
  if (tiene.has('proponer_respuesta')) acciones.push('dejarte lista una respuesta para el cliente');
  if (acciones.length) items.push(`Proponerte acciones que confirmás vos con un toque: ${acciones.join(', ')}.`);
  if (tiene.has('resumen_ventas')) items.push('Darte los números de la empresa: charlas, reuniones, oportunidades abiertas y ventas del mes.');
  items.push('Practicar charlas con clientes inventados, en Configuración → Laboratorio de Pipo.');
  const no = [
    'No mando mensajes a los clientes ni cambio nada por mi cuenta: te muestro lo que voy a hacer, con los datos para corregir, y lo hago solo si tocás Confirmar.',
    // CV-79: lo que no puede, dicho claro, con lo que sí
    'No creo imágenes, videos ni audios: si querés, te preparo el texto para acompañar una publicación.',
    // 14/10: Pipo sí tiene la guía (buscar_en_la_ayuda); lo que no sabe, lo dice sin inventar pasos
    `Si algo no está en la guía del CRM, te lo digo sin inventar pasos${puedeGestionar ? ' y te llevo a Configuración' : ' y te digo a quién preguntarle'}.`,
  ];
  return { items, no };
}

/** La respuesta a "¿Qué podés hacer?", armada con la lista real. */
export function respuestaQuePuedo(datos) {
  const { items, no } = loQuePuedo(datos);
  return `Esto puedo hacer con vos:\n${items.map((i) => `- ${i}`).join('\n')}\n\n${no.join(' ')}`;
}
