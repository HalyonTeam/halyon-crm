// Las preguntas del Super Admin en lenguaje natural (CV-74): consultas de
// SOLO LECTURA sobre cómo viene Halyon. Las usan Pipo dentro del Super Admin
// (POST /api/super/preguntar) y el MCP de Halyon (POST /mcp), así los dos
// dicen lo mismo que las pantallas de Super Admin.
//
// Reglas:
//  - Nada de acá escribe en la base (solo select y las funciones de lectura).
//  - Solo métricas de cada empresa: nunca mensajes, contactos ni teléfonos de
//    los clientes de cada empresa. El mail del dueño sí.
//  - Las empresas demo y la de Halyon (plan Dueño) no cuentan como clientes
//    (igual que esCliente de super-numeros.js); donde aparecen, van marcadas.
import { supabase } from '../db.js';
import { MARCA } from '../config.js';
import { z } from '../lib/validar.js';
import { consumoIA, topeSegunConfig } from './ia.js';
import { listarPlanes } from './planes.js';
import { alertasDe, cuentasPorEmpresa, estadoDe, fallidosPorEmpresa } from './super-cabina.js';
import { clientesVivos, esCliente, esDeHalyon, seriesInicio } from './super-numeros.js';
import { resumenTrabajos } from './trabajos.js';
import { estadoDelBackup } from './vigilar-backup.js';
import { zernioConfig } from '../lib/zernio.js';

const OFFSET_H = 3; // Argentina: UTC-3 todo el año
const DIA = 86_400_000;

/** El primer momento del mes (hora de Argentina), `atras` meses para atrás. */
const inicioMes = (atras = 0, ahora = new Date()) => {
  const a = new Date(ahora.getTime() - OFFSET_H * 3_600_000);
  return new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() - atras, 1, OFFSET_H));
};
const nombreDe = (w) => (w ? w.commercial_name || w.name : null);
const redondear = (n, d = 2) => Math.round((Number(n) || 0) * 10 ** d) / 10 ** d;
const esUuid = (t) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(t ?? ''));
/** Link a la ficha de la empresa en Super Admin (lo usa la pantalla y Pipo). */
export const linkDeEmpresa = (id) => `/super/empresas/${id}`;

/** 'cliente' · 'demo' · 'halyon' (la empresa propia, plan Dueño). */
export const tipoDeEmpresa = (w) => (w.config?.demo === true ? 'demo' : esDeHalyon(w) ? 'halyon' : 'cliente');

/**
 * Un error que puede llegar a pantalla o a un mensaje (trabajos, cuentas): sin
 * números largos (teléfonos) ni mails, por si el proveedor los nombra.
 */
export const sinDatosPersonales = (t) =>
  t == null
    ? null
    : String(t)
        .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '(mail)')
        .replace(/\+?\d[\d\s().-]{6,}\d/g, '(número)')
        .slice(0, 160);

const CAMPOS = 'id, name, commercial_name, slug, plantillas, suspendida_at, archivada_at, created_at, config';

async function todasLasEmpresas() {
  const { data, error } = await supabase.from('workspaces').select(CAMPOS);
  if (error) throw error;
  return data ?? [];
}

/** Lo que paga por mes con su plan de hoy (0 si es gratis o está en prueba). */
function cuotaDe(w, planes, ahora = new Date()) {
  if (estadoDe(w, ahora) === 'prueba') return { usd: 0, ars: 0 };
  const id = w.config?.plan?.id;
  const p = (id && planes.get(id)) || w.config?.plan || {};
  return { usd: Number(p.precio_usd) || 0, ars: Number(p.precio_ars) || 0 };
}

const planDe = (w, planes) => {
  const id = w.config?.plan?.id ?? null;
  return { id, nombre: (id && planes.get(id)?.nombre) || w.config?.plan?.nombre || 'Sin plan' };
};

/** Corre `fn` sobre la lista de a `n` por vez (para no abrir cien consultas juntas). */
async function enTandas(lista, n, fn) {
  const salida = [];
  for (let i = 0; i < lista.length; i += n) salida.push(...(await Promise.all(lista.slice(i, i + n).map(fn))));
  return salida;
}

/** Gasto de IA de cada empresa entre dos fechas: Map id → { usd, pedidos, porUso }. */
async function gastoDeCadaUna(ids, desde, hasta) {
  const filas = await enTandas(ids, 8, async (id) => [id, await consumoIA(id, desde, hasta).catch(() => ({ usd: 0, pedidos: 0, porUso: {} }))]);
  return new Map(filas);
}

/**
 * Equipo de varias empresas de una vez: Map id → { activos, invitaciones,
 * ultima, recientes } (recientes: activos que entraron en los últimos 7 días).
 */
async function equiposPorEmpresa(ids, ahora = new Date()) {
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from('team_members').select('workspace_id, status, last_active_at').in('workspace_id', ids).is('deleted_at', null).limit(10_000);
  if (error) throw error;
  const por = new Map();
  for (const m of data ?? []) {
    const e = por.get(m.workspace_id) ?? { activos: 0, invitaciones: 0, ultima: null, recientes: 0 };
    if (m.status === 'activo') {
      e.activos++;
      if (m.last_active_at && (!e.ultima || m.last_active_at > e.ultima)) e.ultima = m.last_active_at;
      if (m.last_active_at && ahora - new Date(m.last_active_at) <= 7 * DIA) e.recientes++;
    }
    if (m.status === 'pendiente') e.invitaciones++;
    por.set(m.workspace_id, e);
  }
  return por;
}

// ─── Nombres simples de cada uso de IA ──────────────────────────────────────
// Los da services/usos-ia.js (la auditoría de la IA, CV-71): categoría simple
// ("Agente que responde", "Pipo en el CRM"…) y el detalle de cada uso. Se
// carga sin depender de él: si no estuviera, quedan los nombres de acá.
const NOMBRES_PROPIOS = {
  bot_whatsapp: 'Agente que responde',
  bot_tema: 'Agente que responde',
  bot_comentario: 'Agente que responde',
  bot_ensayo: 'Probar el agente',
  asistente: 'Pipo en el CRM',
  pipo_web: 'Pipo de ayuda (webs)',
  pipo_team: 'Pipo de ayuda (webs)',
  analizar_charla: 'Resúmenes',
  ponerme_al_dia: 'Resúmenes',
  sugerir_respuesta: 'Respuestas sugeridas',
  redactar: 'Respuestas sugeridas',
  seguimientos: 'Respuestas sugeridas',
  completar_solo: 'Detección de datos',
  transcripcion: 'Audios',
  audio_acciones: 'Audios',
};
/** Lo que gasta Pipo del Super Admin (CV-74): es de Halyon, no de un cliente. */
export const USO_SUPER_PIPO = 'super_pipo';
let _usos = null;
const usosIA = async () => (_usos ??= await import('./usos-ia.js').catch(() => ({})));

/** La categoría simple de un uso de IA ("bot_whatsapp" → "Agente que responde"). */
export async function nombreDeUsoIA(uso) {
  if (uso === USO_SUPER_PIPO) return 'Pipo del Super Admin';
  const m = await usosIA();
  if (typeof m.nombreUsoIA === 'function') return m.nombreUsoIA(uso);
  const t = String(uso ?? 'otro').replace(/_/g, ' ');
  return NOMBRES_PROPIOS[uso] ?? t.charAt(0).toUpperCase() + t.slice(1);
}

/** El consumo por uso agrupado por categoría simple, de mayor a menor gasto. */
async function porFuncion(porUso, maximo = 20) {
  const m = await usosIA();
  const grupos = new Map();
  for (const [uso, v] of Object.entries(porUso ?? {})) {
    const funcion = await nombreDeUsoIA(uso);
    const g = grupos.get(funcion) ?? { funcion, usd: 0, pedidos: 0, detalle: [] };
    g.usd += Number(v?.usd) || 0;
    g.pedidos += Number(v?.pedidos) || 0;
    g.detalle.push(uso === USO_SUPER_PIPO ? 'Preguntas del Super Admin' : typeof m.detalleUsoIA === 'function' ? m.detalleUsoIA(uso) : uso);
    grupos.set(funcion, g);
  }
  return [...grupos.values()]
    .map((g) => ({ ...g, usd: redondear(g.usd, 4) }))
    .filter((g) => g.usd > 0 || g.pedidos > 0)
    .sort((a, b) => b.usd - a.usd || b.pedidos - a.pedidos)
    .slice(0, maximo);
}

// ─── resumen_general ────────────────────────────────────────────────────────

/**
 * ¿Cómo venimos? Empresas clientes (activas, en prueba, pagando, gratis),
 * personas usándolo, mensajes e IA del mes (con el mes anterior), ingresos
 * estimados, altas esperando y pruebas que vencen pronto.
 */
export async function resumenGeneral({ ahora = new Date() } = {}) {
  const [empresas, planesLista, series] = await Promise.all([todasLasEmpresas(), listarPlanes().catch(() => []), seriesInicio({ meses: 3, ahora })]);
  const planes = new Map(planesLista.map((p) => [p.id, p]));
  const clientes = empresas.filter((w) => esCliente(w) && !w.archivada_at);
  // S1: los mismos clientes vivos que Inicio y la tarjeta del mes
  const activas = clientesVivos(empresas, ahora);
  const enPrueba = activas.filter((w) => estadoDe(w, ahora) === 'prueba');
  const fueraDePrueba = activas.filter((w) => estadoDe(w, ahora) !== 'prueba');
  const pagando = fueraDePrueba.filter((w) => {
    const c = cuotaDe(w, planes, ahora);
    return c.usd > 0 || c.ars > 0;
  });
  const equipos = await equiposPorEmpresa(activas.map((w) => w.id), ahora);
  const personas = [...equipos.values()].reduce((s, e) => s + e.activos, 0);
  const entraronEstaSemana = [...equipos.values()].reduce((s, e) => s + e.recientes, 0);
  const empresasConUso = [...equipos.values()].filter((e) => e.recientes > 0).length;

  const [mes, anterior] = [series.meses.at(-1), series.meses.at(-2)];
  const mesFila = (m) =>
    m && {
      mes: m.mes,
      empresas_nuevas: m.empresas.nuevas,
      bajas: m.empresas.bajas,
      mensajes_recibidos: m.mensajes.recibidos,
      mensajes_enviados: m.mensajes.enviados,
      ia_usd: m.ia.usd,
      ingresos_estimados: m.ingresos,
    };
  const altas = empresas.filter((w) => !w.archivada_at && w.config?.alta?.estado === 'esperando');
  const porVencer = enPrueba
    .filter((w) => w.config?.prueba?.hasta && new Date(w.config.prueba.hasta) - ahora <= 3 * DIA)
    .map((w) => ({ id: w.id, nombre: nombreDe(w), vence: w.config.prueba.hasta, link: linkDeEmpresa(w.id) }))
    .sort((a, b) => a.vence.localeCompare(b.vence));
  return {
    hoy: ahora.toISOString(),
    empresas: {
      clientes_activas: activas.length,
      en_prueba: enPrueba.length,
      pagando: pagando.length,
      gratis: fueraDePrueba.length - pagando.length,
      suspendidas: clientes.length - activas.length,
      con_uso_esta_semana: empresasConUso,
      demo: empresas.filter((w) => !w.archivada_at && w.config?.demo === true).length,
      nota: `Sin las demo ni la de ${MARCA.nombre} (plan Dueño).`,
    },
    personas: { usando: personas, entraron_ultimos_7_dias: entraronEstaSemana },
    este_mes: mesFila(mes),
    mes_anterior: mesFila(anterior),
    por_plan: series.por_plan,
    nota_ingresos: series.nota_ingresos,
    altas_esperando: { cantidad: altas.length, empresas: altas.slice(0, 10).map((w) => ({ id: w.id, nombre: nombreDe(w), link: linkDeEmpresa(w.id) })) },
    pruebas_por_vencer: porVencer.slice(0, 10),
  };
}

// ─── empresas_con_problemas ────────────────────────────────────────────────

/**
 * Las empresas con algo que mirar: 'problema' (cuenta caída, tareas de fondo
 * fallidas, IA agotada) primero y después 'atención' (sin canales, sin uso,
 * invitaciones sin aceptar…). Las demo, solo si se piden.
 */
export async function empresasConProblemas({ incluirDemo = false, ahora = new Date() } = {}) {
  const empresas = (await todasLasEmpresas()).filter((w) => !w.archivada_at && !w.suspendida_at && (incluirDemo || w.config?.demo !== true));
  const ids = empresas.map((w) => w.id);
  if (!ids.length) return { con_problemas: [], para_mirar: [], total_revisadas: 0 };
  const desde = inicioMes(0, ahora);
  const [cuentas, fallidos, equipos, gasto] = await Promise.all([cuentasPorEmpresa(ids), fallidosPorEmpresa(), equiposPorEmpresa(ids, ahora), gastoDeCadaUna(ids, desde, ahora)]);
  const filas = empresas
    .map((w) => {
      const eq = equipos.get(w.id) ?? { activos: 0, invitaciones: 0, ultima: null };
      const alertas = alertasDe({
        empresa: w,
        cuentas: cuentas.get(w.id) ?? [],
        mes: { ia_usd: redondear(gasto.get(w.id)?.usd ?? 0) },
        tope: topeSegunConfig(w.config).tope,
        invitaciones: eq.invitaciones,
        fallidos: fallidos.get(w.id) ?? 0,
        ultimaActividad: eq.ultima,
        ahora,
      }).map((a) => ({ nivel: a.nivel, tipo: a.tipo, texto: sinDatosPersonales(a.texto) }));
      return { id: w.id, nombre: nombreDe(w), tipo: tipoDeEmpresa(w), estado: estadoDe(w, ahora), link: linkDeEmpresa(w.id), alertas };
    })
    .filter((f) => f.alertas.length);
  const conProblema = filas.filter((f) => f.alertas.some((a) => a.nivel === 'problema'));
  return {
    total_revisadas: empresas.length,
    con_problemas: conProblema,
    para_mirar: filas.filter((f) => !conProblema.includes(f)).slice(0, 25),
  };
}

// ─── altas_y_pedidos ────────────────────────────────────────────────────────

/**
 * Lo que espera una respuesta de Halyon: altas para habilitar (CV-68),
 * registros que no confirmaron el código y pedidos de acceso de gente que
 * entró sin empresa.
 */
export async function altasYPedidos({ ahora = new Date() } = {}) {
  const hace14 = new Date(ahora.getTime() - 14 * DIA).toISOString();
  const [altas, registros, solicitudes] = await Promise.all([
    supabase.from('workspaces').select('id, name, commercial_name, plantillas, created_at, config').eq('config->alta->>estado', 'esperando').is('archivada_at', null).order('created_at', { ascending: true }).limit(50),
    supabase.from('registros').select('id, email, nombre, negocio, plantilla, tipo_negocio, created_at, codigo_envios', { count: 'exact' }).eq('estado', 'pendiente').gte('created_at', hace14).order('created_at', { ascending: false }).limit(20),
    supabase.from('pending_signups').select('id, email, display_name, attempts, last_attempt_at', { count: 'exact' }).eq('status', 'pending').order('last_attempt_at', { ascending: false }).limit(20),
  ]);
  for (const r of [altas, registros, solicitudes]) if (r.error) throw r.error;
  const ids = (altas.data ?? []).map((w) => w.id);
  const { data: duenos } = ids.length ? await supabase.from('team_members').select('workspace_id, name, email').in('workspace_id', ids).eq('role', 'owner').is('deleted_at', null) : { data: [] };
  const duenoDe = new Map((duenos ?? []).map((d) => [d.workspace_id, d]));
  return {
    altas_esperando: {
      cantidad: altas.data?.length ?? 0,
      donde: 'Super Admin → Inicio (Altas para habilitar)',
      empresas: (altas.data ?? []).map((w) => {
        const pedida = w.config?.alta?.pedida_at ?? w.created_at;
        return {
          id: w.id,
          nombre: nombreDe(w),
          rubros: w.plantillas ?? [],
          tipo_negocio: w.config?.turnos?.tipo ?? null,
          plan_elegido: w.config?.registro?.plan_elegido ?? null,
          pedida_at: pedida,
          dias_esperando: Math.floor((ahora - new Date(pedida)) / DIA),
          dueno: duenoDe.has(w.id) ? { nombre: duenoDe.get(w.id).name, email: duenoDe.get(w.id).email } : null,
          link: linkDeEmpresa(w.id),
        };
      }),
    },
    registros_sin_confirmar: {
      cantidad: registros.count ?? 0,
      nota: 'Empezaron el alta en los últimos 14 días y no pusieron el código del mail.',
      ultimos: (registros.data ?? []).map((r) => ({ email: r.email, nombre: r.nombre, negocio: r.negocio, rubro: r.plantilla, tipo_negocio: r.tipo_negocio, empezo_at: r.created_at, codigos_mandados: r.codigo_envios ?? 0 })),
    },
    solicitudes_de_acceso: {
      cantidad: solicitudes.count ?? 0,
      donde: 'Super Admin → Solicitudes',
      ultimas: (solicitudes.data ?? []).map((s) => ({ email: s.email, nombre: s.display_name, intentos: s.attempts, ultimo_intento_at: s.last_attempt_at })),
    },
  };
}

// ─── gasto_ia ───────────────────────────────────────────────────────────────

/** 'AAAA-MM-DD' o 'AAAA-MM' (hora de Argentina) o una fecha ISO → Date. `fin`: el día/mes entero. */
export function leerFecha(t, { fin = false } = {}) {
  if (t == null || t === '') return null;
  const s = String(t).trim();
  let m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + (fin ? 1 : 0), 1, OFFSET_H));
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (fin ? 1 : 0), OFFSET_H));
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export class ConsultaInvalida extends Error {}

/**
 * ¿Cuánto gastamos en IA y quién? Total, por función (nombres simples) y por
 * empresa (las que más gastan primero). Con `empresa` (id o nombre), solo esa,
 * con su tope del mes. Por defecto, el mes en curso.
 */
export async function gastoIA({ desde = null, hasta = null, empresa = null, ahora = new Date() } = {}) {
  const d = leerFecha(desde) ?? inicioMes(0, ahora);
  const h = leerFecha(hasta, { fin: true }) ?? ahora;
  if (d === undefined || h === undefined) throw new ConsultaInvalida('Las fechas van como AAAA-MM-DD o AAAA-MM.');
  const hastaReal = h > ahora ? ahora : h;
  if (!(d < hastaReal)) throw new ConsultaInvalida('"desde" tiene que ser antes que "hasta".');
  if (hastaReal - d > 400 * DIA) throw new ConsultaInvalida('Como mucho, un año por consulta.');
  const periodo = { desde: d.toISOString(), hasta: hastaReal.toISOString() };

  const empresas = await todasLasEmpresas();
  if (empresa) {
    let w = esUuid(empresa) ? empresas.find((x) => x.id === empresa) : null;
    if (!w) {
      const encontradas = await buscarEmpresa(empresa);
      if (encontradas.empresas.length !== 1) return { periodo, empresa: null, nota: encontradas.empresas.length ? 'Hay varias con ese nombre: elegí una por su id.' : 'No encontré esa empresa.', opciones: encontradas.empresas };
      w = empresas.find((x) => x.id === encontradas.empresas[0].id);
    }
    const c = await consumoIA(w.id, d, hastaReal);
    const tope = topeSegunConfig(w.config);
    return {
      periodo,
      empresa: { id: w.id, nombre: nombreDe(w), tipo: tipoDeEmpresa(w), link: linkDeEmpresa(w.id), tope_mes_usd: Number.isFinite(tope.tope) ? tope.tope : null },
      total_usd: redondear(c.usd, 4),
      pedidos: c.pedidos,
      por_funcion: await porFuncion(c.porUso),
    };
  }

  const vivas = empresas.filter((w) => !w.archivada_at);
  const [total, gasto] = await Promise.all([consumoIA(null, d, hastaReal), gastoDeCadaUna(vivas.map((w) => w.id), d, hastaReal)]);
  const porEmpresa = await Promise.all(
    vivas
      .map((w) => ({ w, c: gasto.get(w.id) }))
      .filter(({ c }) => c && (c.usd > 0 || c.pedidos > 0))
      .sort((a, b) => b.c.usd - a.c.usd || b.c.pedidos - a.c.pedidos)
      .slice(0, 15)
      .map(async ({ w, c }) => ({ id: w.id, nombre: nombreDe(w), tipo: tipoDeEmpresa(w), link: linkDeEmpresa(w.id), usd: redondear(c.usd, 4), pedidos: c.pedidos, en_que: (await porFuncion(c.porUso, 3)).map((f) => ({ funcion: f.funcion, usd: f.usd })) })),
  );
  const sumado = [...gasto.values()].reduce((s, c) => s + c.usd, 0);
  return {
    periodo,
    total_usd: redondear(total.usd, 4),
    pedidos: total.pedidos,
    por_funcion: await porFuncion(total.porUso),
    por_empresa: porEmpresa,
    empresas_con_gasto: [...gasto.values()].filter((c) => c.usd > 0).length,
    // Lo de empresas archivadas o borradas que sigue en el registro
    otros_usd: redondear(Math.max(0, total.usd - sumado), 4),
    nota: `En dólares, estimado con los precios del proveedor de IA. Las demo y la de ${MARCA.nombre} van marcadas en "tipo".`,
  };
}

// ─── salud_del_sistema ──────────────────────────────────────────────────────

/** Lo último que llegó de afuera: un mensaje recibido o un aviso del proveedor de canales. */
async function ultimoAvisoRecibido() {
  const [{ data: msj }, { data: ev }] = await Promise.all([
    supabase.from('mensajes').select('created_at').eq('direction', 'inbound').order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('trabajos').select('created_at').in('tipo', ['zernio_evento', 'zernio_mensaje']).order('created_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  return [msj?.created_at, ev?.created_at].filter(Boolean).sort().at(-1) ?? null;
}

/** Backup, trabajos de fondo, cuentas de canal y el último aviso recibido (lo mismo que el Resumen). */
export async function saludDelSistema({ ahora = new Date() } = {}) {
  const [backup, trabajos, cuentas, aviso, empresas] = await Promise.all([
    estadoDelBackup().catch(() => ({ estado: 'desconocido' })),
    resumenTrabajos().catch(() => null),
    cuentasPorEmpresa().catch(() => new Map()),
    ultimoAvisoRecibido().catch(() => null),
    todasLasEmpresas(),
  ]);
  const porId = new Map(empresas.map((w) => [w.id, w]));
  const todas = [...cuentas.values()].flat().filter((c) => c.canal !== 'email' && !porId.get(c.workspace_id)?.archivada_at);
  const conProblemas = todas.filter((c) => ['error', 'vencida'].includes(c.estado));
  const horasDelAviso = aviso ? Math.round(((ahora - new Date(aviso)) / 3_600_000) * 10) / 10 : null;
  return {
    backup: { estado: backup?.estado ?? 'desconocido', horas_desde_el_ultimo: backup?.horas ?? null, ultimo: backup?.ultimo ?? null },
    trabajos_de_fondo: trabajos
      ? {
          esperando: trabajos.pendientes,
          fallidos: trabajos.fallidos.length,
          ultimos_fallidos: trabajos.fallidos.slice(0, 5).map((t) => ({
            tipo: t.tipo,
            empresa: t.workspace_id ? { id: t.workspace_id, nombre: nombreDe(t.workspace), link: linkDeEmpresa(t.workspace_id) } : null,
            intentos: t.intentos,
            error: sinDatosPersonales(t.ultimo_error),
            cuando: t.updated_at,
          })),
          donde: 'Super Admin → Inicio (Trabajos de fondo)',
        }
      : { estado: 'no_se_pudo_leer' },
    cuentas_de_canal: {
      total: todas.length,
      conectadas: todas.filter((c) => c.estado === 'conectada').length,
      con_problemas: conProblemas.length,
      cuales: conProblemas.slice(0, 10).map((c) => ({
        empresa: { id: c.workspace_id, nombre: nombreDe(porId.get(c.workspace_id)), link: linkDeEmpresa(c.workspace_id) },
        canal: c.canal,
        cuenta: c.nombre,
        estado: c.estado === 'vencida' ? 'hay que reconectar' : 'con error',
        error: sinDatosPersonales(c.datos?.ultimo_error),
      })),
    },
    ultimo_aviso_recibido: { cuando: aviso, horas: horasDelAviso },
    canales: { proveedor_configurado: zernioConfig.hasApiKey, simulado: !!zernioConfig.simulado },
  };
}

// ─── buscar_empresa y ficha_empresa ─────────────────────────────────────────

/** Busca empresas por nombre, dirección (slug) o mail del dueño. Hasta 10. */
export async function buscarEmpresa(texto) {
  const t = String(texto ?? '').trim().slice(0, 80);
  if (!t) return { empresas: [] };
  const empresas = await todasLasEmpresas();
  if (esUuid(t)) {
    const w = empresas.find((x) => x.id === t.toLowerCase());
    return { empresas: w ? [filaDeBusqueda(w)] : [] };
  }
  const normal = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const q = normal(t);
  const porNombre = empresas.filter((w) => [w.commercial_name, w.name, w.slug].some((c) => normal(c).includes(q)));
  let porMail = [];
  if (t.includes('@') || porNombre.length < 10) {
    // Sin armar filtros con texto: se trae el dueño de cada una y se compara acá
    const { data } = await supabase.from('team_members').select('workspace_id, email').eq('role', 'owner').is('deleted_at', null).limit(10_000);
    const ids = new Set((data ?? []).filter((m) => normal(m.email).includes(q)).map((m) => m.workspace_id));
    porMail = empresas.filter((w) => ids.has(w.id));
  }
  const juntas = [...new Map([...porNombre, ...porMail].map((w) => [w.id, w])).values()];
  // Primero las vivas y las que empiezan con lo buscado
  juntas.sort((a, b) => Number(!!a.archivada_at) - Number(!!b.archivada_at) || Number(!normal(nombreDe(a)).startsWith(q)) - Number(!normal(nombreDe(b)).startsWith(q)) || String(nombreDe(a)).localeCompare(String(nombreDe(b))));
  return { empresas: juntas.slice(0, 10).map(filaDeBusqueda), total: juntas.length };
}

const filaDeBusqueda = (w) => ({ id: w.id, nombre: nombreDe(w), direccion: w.slug, estado: estadoDe(w), tipo: tipoDeEmpresa(w), rubros: w.plantillas ?? [], link: linkDeEmpresa(w.id) });

/**
 * La ficha de una empresa, solo con sus métricas: plan, estado, dueño (nombre
 * y mail), equipo, uso del mes, canales (sin números), alertas y la última
 * actividad. Nada de sus clientes.
 */
export async function fichaEmpresa(id, { ahora = new Date() } = {}) {
  if (!esUuid(id)) {
    const b = await buscarEmpresa(id);
    if (b.empresas.length !== 1) return { empresa: null, nota: b.empresas.length ? 'Hay varias: elegí una por su id.' : 'No encontré esa empresa.', opciones: b.empresas };
    id = b.empresas[0].id;
  }
  const { data: w, error } = await supabase.from('workspaces').select(`${CAMPOS}, ai_features_enabled`).eq('id', id).maybeSingle();
  if (error) throw error;
  if (!w) return { empresa: null, nota: 'No encontré esa empresa.' };
  const desde = inicioMes(0, ahora);
  const cuenta = (q) => q.eq('workspace_id', id).gte('created_at', desde.toISOString()).then((r) => r.count ?? 0);
  const [{ data: equipo }, cuentasMap, fallidos, ia, recibidos, enviados, delAgente, turnos, planesLista] = await Promise.all([
    supabase.from('team_members').select('name, email, role, status, last_active_at').eq('workspace_id', id).is('deleted_at', null),
    cuentasPorEmpresa([id]),
    fallidosPorEmpresa(),
    consumoIA(id, desde, ahora).catch(() => ({ usd: 0, pedidos: 0, porUso: {} })),
    cuenta(supabase.from('mensajes').select('id', { count: 'exact', head: true }).eq('direction', 'inbound')),
    cuenta(supabase.from('mensajes').select('id', { count: 'exact', head: true }).eq('direction', 'outbound')),
    cuenta(supabase.from('mensajes').select('id', { count: 'exact', head: true }).eq('sent_by', 'bot')),
    cuenta(supabase.from('appointments').select('id', { count: 'exact', head: true }).is('deleted_at', null)),
    listarPlanes().catch(() => []),
  ]);
  const planes = new Map(planesLista.map((p) => [p.id, p]));
  const activos = (equipo ?? []).filter((m) => m.status === 'activo');
  const ultima = activos.map((m) => m.last_active_at).filter(Boolean).sort().at(-1) ?? null;
  const invitaciones = (equipo ?? []).filter((m) => m.status === 'pendiente').length;
  const dueno = (equipo ?? []).find((m) => m.role === 'owner');
  const cuentas = cuentasMap.get(id) ?? [];
  const tope = topeSegunConfig(w.config, ahora);
  const mes = { ia_usd: redondear(ia.usd), ia_pedidos: ia.pedidos, mensajes_recibidos: recibidos, mensajes_enviados: enviados, mensajes_del_agente: delAgente, turnos_nuevos: turnos };
  const cuota = cuotaDe(w, planes, ahora);
  return {
    empresa: {
      id: w.id,
      nombre: nombreDe(w),
      razon_social: w.name,
      direccion: w.slug,
      link: linkDeEmpresa(w.id),
      tipo: tipoDeEmpresa(w),
      estado: estadoDe(w, ahora),
      rubros: w.plantillas ?? [],
      tipo_negocio: (w.plantillas ?? []).includes('turnos') ? (w.config?.turnos?.tipo ?? 'servicios') : null,
      ciudad: w.config?.negocio?.ciudad ?? null,
      creada_at: w.created_at,
      suspendida_at: w.suspendida_at,
      archivada_at: w.archivada_at,
      alta_esperando: w.config?.alta?.estado === 'esperando',
      prueba_hasta: w.config?.prueba?.hasta && !w.config?.prueba?.vencida_at ? w.config.prueba.hasta : null,
      primer_ingreso: w.config?.primer_ingreso ?? null,
      ia_prendida: !!w.ai_features_enabled,
    },
    plan: { ...planDe(w, planes), cuota_mes: cuota },
    dueno: dueno ? { nombre: dueno.name, email: dueno.email } : null,
    equipo: { activos: activos.length, invitaciones_sin_aceptar: invitaciones },
    ultima_actividad: ultima,
    este_mes: { ...mes, ia_tope_usd: Number.isFinite(tope.tope) ? tope.tope : null, ia_en_que: (await porFuncion(ia.porUso, 5)).map((f) => ({ funcion: f.funcion, usd: f.usd })) },
    canales: cuentas.filter((c) => c.canal !== 'email').map((c) => ({ canal: c.canal, cuenta: c.nombre, estado: c.estado, conectada_at: c.conectada_at })),
    alertas: alertasDe({ empresa: w, cuentas, mes, tope: tope.tope, invitaciones, fallidos: fallidos.get(id) ?? 0, ultimaActividad: ultima, ahora }).map((a) => ({ nivel: a.nivel, texto: sinDatosPersonales(a.texto) })),
  };
}

// ─── Las herramientas (Pipo del Super Admin y MCP) ──────────────────────────

const sinArgs = { type: 'object', properties: {}, additionalProperties: false };
const fecha = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}(-\d{2})?$/, 'va como AAAA-MM-DD o AAAA-MM')
  .optional()
  .nullable();

/**
 * Catálogo único: nombre, descripción (en castellano, para la IA y para
 * Claude), esquema JSON de lo que recibe, validación y la consulta. Todas
 * son de solo lectura.
 */
export const HERRAMIENTAS_SUPER = [
  {
    nombre: 'resumen_general',
    titulo: 'Cómo venimos',
    descripcion:
      `Resumen de ${MARCA.nombre} hoy: empresas clientes (activas, en prueba, pagando, gratis, suspendidas), personas usándolo, mensajes e IA de este mes y del anterior, ingresos estimados por plan, altas esperando habilitación y pruebas que vencen en 3 días. Sin las empresas demo ni la de ${MARCA.nombre}. Usala para "¿cómo venimos?", "¿cómo viene el mes?", "¿cuánta gente lo usa?".`,
    esquema: sinArgs,
    validar: z.object({}).passthrough(),
    ejecutar: () => resumenGeneral(),
  },
  {
    nombre: 'empresas_con_problemas',
    titulo: 'Empresas con problemas',
    descripcion:
      'Empresas con algo para mirar: primero las que tienen un problema (cuenta de canal caída o para reconectar, tareas de fondo fallidas, IA del mes agotada) y después las de atención (sin canales, sin uso hace 2 semanas, primer ingreso sin hacer, invitaciones sin aceptar, IA al 80 %). Usala para "¿qué problemas hay?", "¿a quién tengo que llamar?".',
    esquema: { type: 'object', properties: { incluir_demo: { type: 'boolean', description: 'Sumar las empresas demo (por defecto no).' } }, additionalProperties: false },
    validar: z.object({ incluir_demo: z.boolean().optional().nullable() }),
    ejecutar: (a) => empresasConProblemas({ incluirDemo: !!a.incluir_demo }),
  },
  {
    nombre: 'altas_y_pedidos',
    titulo: 'Altas y pedidos',
    descripcion:
      `Lo que espera una respuesta de ${MARCA.nombre}: altas de empresas esperando que las habiliten (con el dueño y hace cuántos días), registros que empezaron y no confirmaron el código del mail (últimos 14 días) y pedidos de acceso de gente que entró sin empresa. Usala para "¿qué altas esperan?", "¿quién se anotó?".`,
    esquema: sinArgs,
    validar: z.object({}).passthrough(),
    ejecutar: () => altasYPedidos(),
  },
  {
    nombre: 'gasto_ia',
    titulo: 'Gasto de IA',
    descripcion:
      'Cuánto se gastó en IA (en dólares) y quién: total, por función (agente, Pipo, audios, etc.) y por empresa, las que más gastan primero. Por defecto el mes en curso. Con "empresa", solo esa (con su tope del mes). Usala para "¿cuánto gastamos en IA este mes y quién?".',
    esquema: {
      type: 'object',
      properties: {
        desde: { type: 'string', description: 'Desde qué día (AAAA-MM-DD) o mes (AAAA-MM), hora de Argentina. Por defecto, el 1 de este mes.' },
        hasta: { type: 'string', description: 'Hasta qué día o mes, incluido (AAAA-MM-DD o AAAA-MM). Por defecto, ahora.' },
        empresa: { type: 'string', description: 'Id o nombre de una empresa, para ver solo la suya.' },
      },
      additionalProperties: false,
    },
    validar: z.object({ desde: fecha, hasta: fecha, empresa: z.string().trim().max(80).optional().nullable() }),
    ejecutar: (a) => gastoIA({ desde: a.desde, hasta: a.hasta, empresa: a.empresa || null }),
  },
  {
    nombre: 'salud_del_sistema',
    titulo: 'Salud del sistema',
    descripcion:
      'Cómo anda la plataforma: el backup de la base (al día o atrasado), las tareas de fondo esperando y fallidas, las cuentas de canal conectadas y con problemas (de qué empresa) y cuándo llegó el último mensaje o aviso de afuera. Usala para "¿anda todo bien?", "¿está el backup?".',
    esquema: sinArgs,
    validar: z.object({}).passthrough(),
    ejecutar: () => saludDelSistema(),
  },
  {
    nombre: 'buscar_empresa',
    titulo: 'Buscar empresa',
    descripcion: 'Busca empresas por nombre, dirección de su página o mail del dueño. Devuelve hasta 10 con su id, estado y tipo (cliente, demo o halyon). Usala antes de ficha_empresa si solo tenés el nombre.',
    esquema: { type: 'object', properties: { texto: { type: 'string', description: 'Parte del nombre, la dirección o el mail del dueño.' } }, required: ['texto'], additionalProperties: false },
    validar: z.object({ texto: z.string().trim().min(1).max(80) }),
    ejecutar: (a) => buscarEmpresa(a.texto),
  },
  {
    nombre: 'ficha_empresa',
    titulo: 'Ficha de una empresa',
    descripcion:
      'La ficha de una empresa: plan y cuota, estado (activa, en prueba, suspendida), dueño (nombre y mail), equipo, uso de este mes (mensajes, turnos, IA y en qué), canales y su estado, alertas y la última actividad. Solo métricas: nada de los clientes de la empresa. Recibe el id (o un nombre que no se repita).',
    esquema: { type: 'object', properties: { id: { type: 'string', description: 'El id de la empresa (de buscar_empresa) o su nombre.' } }, required: ['id'], additionalProperties: false },
    validar: z.object({ id: z.string().trim().min(1).max(80) }),
    ejecutar: (a) => fichaEmpresa(a.id),
  },
];

export const NOMBRES_HERRAMIENTAS_SUPER = HERRAMIENTAS_SUPER.map((h) => h.nombre);

export class HerramientaDesconocida extends Error {
  constructor(nombre) {
    super(`No existe la herramienta "${String(nombre).slice(0, 60)}".`);
    this.code = 'herramienta_desconocida';
  }
}

/**
 * Corre una herramienta por su nombre con sus argumentos ya parseados. Tira
 * HerramientaDesconocida si no existe y ConsultaInvalida si los argumentos no
 * van; si no, devuelve los datos.
 */
export async function ejecutarHerramientaSuper(nombre, args = {}) {
  const h = HERRAMIENTAS_SUPER.find((x) => x.nombre === nombre);
  if (!h) throw new HerramientaDesconocida(nombre);
  const r = h.validar.safeParse(args ?? {});
  if (!r.success) {
    const p = r.error.issues[0];
    throw new ConsultaInvalida(`Revisá "${p?.path?.join('.') || 'datos'}": ${p?.message ?? 'dato inválido'}`);
  }
  return h.ejecutar(r.data);
}
