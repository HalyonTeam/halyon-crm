// Bandeja de trabajos de fondo (SA-06, migración 0021).
//
// Lo que se hace después de responder un webhook (bajar un archivo, crear el
// contacto, que conteste el agente, avisos de conexión) se guarda primero en la
// tabla `trabajos` y lo hace este procesador: si falla se reintenta más tarde,
// si la API se cae lo retoma al volver, y lo que se agota queda "fallido" a la
// vista del Super Admin para reprocesarlo.
import { conEmpresa } from '../lib/pais.js';
import { supabase } from '../db.js';
import { avisarAlSuperAdmin } from './notificaciones.js';
import { fueraDelPedido } from '../ia/contexto.js';

const manejadores = new Map(); // tipo → async (trabajo, { marcarPaso }) => void
const TOMA_SEGUNDOS = 300;
// AU-26: mientras trabaja, renueva su toma cada minuto (así nadie lo retoma
// estando vivo), pero no más de 15 minutos: si se colgó, otro lo retoma.
const RENOVAR_MS = Number(process.env.TRABAJOS_RENOVAR_MS ?? 60_000);
const PLAZO_TOTAL_MS = 15 * 60_000;
// Espera antes de cada reintento: 30 s, 2 min, 8 min, 30 min, 2 h
const ESPERAS_S = [30, 120, 480, 1800, 7200];

/** Registra qué hacer con un tipo de trabajo. */
export function registrarManejador(tipo, fn) {
  manejadores.set(tipo, fn);
}

/** Error que no vale la pena reintentar (se marca fallido de una). */
export class TrabajoImposible extends Error {}

/**
 * Guarda un trabajo (si ya existe uno con la misma clave, no hace nada).
 * Tira si no se pudo guardar: quien llama decide (el webhook responde 500 y
 * Kapso lo vuelve a mandar).
 */
export async function encolar({ tipo, clave, datos = {}, workspaceId = null, maxIntentos = 5, grupo = null }) {
  // grupo (AU-25): los de una misma charla se hacen de a uno y en orden
  const { error } = await supabase
    .from('trabajos')
    .upsert({ tipo, clave, datos, workspace_id: workspaceId, max_intentos: maxIntentos, ...(grupo ? { grupo } : {}) }, { onConflict: 'clave', ignoreDuplicates: true });
  if (error) throw new Error(`No se pudo guardar el trabajo: ${error.message}`);
}

/** AU-26: otro procesador retomó este trabajo (este se había colgado). No se toca más nada. */
export class TomaPerdida extends Error {}

/** Solo las filas que este procesador tiene tomadas (AU-26). */
const suyo = (q, t) => (t.tomado_por ? q.eq('tomado_por', t.tomado_por) : q);

async function terminar(t, cambios) {
  const { data, error } = await suyo(supabase.from('trabajos').update({ ...cambios, tomado_hasta: null, tomado_por: null, updated_at: new Date().toISOString() }).eq('id', t.id), t).select('id');
  if (error) console.error('[trabajos] no se pudo marcar', t.id, error.message);
  else if (!data?.length) console.warn('[trabajos] otro procesador retomó', t.id, ': este no lo marca');
}

// 14/10: cada trabajo corre con la hora y el país de su empresa (el agente, los avisos)
const hacerUno = (t) => conEmpresa(t.workspace_id ?? null, () => hacerUnoEnSuEmpresa(t));

async function hacerUnoEnSuEmpresa(t) {
  const fn = manejadores.get(t.tipo);
  if (!fn) return terminar(t, { estado: 'fallido', ultimo_error: `Tipo de trabajo desconocido: ${t.tipo}` });
  if (t.intentos > t.max_intentos) return terminar(t, { estado: 'fallido', ultimo_error: t.ultimo_error || 'Se cortó demasiadas veces' });
  // Progreso por pasos (así un reintento no repite lo que ya salió bien).
  // AU-26: si no se pudo anotar (la base falló u otro lo retomó), se corta:
  // no se sigue como si hubiera quedado guardado.
  const pasos = { ...(t.datos?.pasos ?? {}) };
  let perdida = false;
  const marcarPaso = async (paso, valor = true) => {
    if (perdida) throw new TomaPerdida('Otro procesador retomó este trabajo');
    const antes = pasos[paso];
    pasos[paso] = valor;
    const { data, error } = await suyo(supabase.from('trabajos').update({ datos: { ...t.datos, pasos }, updated_at: new Date().toISOString() }).eq('id', t.id), t).select('id');
    if (error) {
      pasos[paso] = antes;
      throw new Error(`No se pudo anotar el paso ${paso}: ${error.message}`);
    }
    if (!data?.length) {
      perdida = true;
      throw new TomaPerdida('Otro procesador retomó este trabajo');
    }
  };
  // Renueva la toma mientras trabaja (hasta el plazo total)
  const empezo = Date.now();
  const renovar = t.tomado_por
    ? setInterval(async () => {
        if (Date.now() - empezo > PLAZO_TOTAL_MS) return;
        const { data } = await supabase
          .from('trabajos')
          .update({ tomado_hasta: new Date(Date.now() + TOMA_SEGUNDOS * 1000).toISOString() })
          .eq('id', t.id)
          .eq('tomado_por', t.tomado_por)
          .eq('estado', 'en_curso')
          .select('id');
        if (!data?.length) perdida = true;
      }, RENOVAR_MS)
    : null;
  renovar?.unref?.();
  try {
    await fn({ ...t, datos: { ...t.datos, pasos } }, { marcarPaso, seguimos: () => !perdida });
    if (perdida) throw new TomaPerdida('Otro procesador retomó este trabajo');
    await terminar(t, { estado: 'hecho', ultimo_error: null });
  } catch (err) {
    if (err instanceof TomaPerdida) {
      console.warn(`[trabajos] ${t.tipo} ${t.id}: lo retomó otro procesador, este se hace a un lado`);
      return;
    }
    const mensaje = String(err?.message || err).slice(0, 500);
    const agotado = err instanceof TrabajoImposible || t.intentos >= t.max_intentos;
    console.warn(`[trabajos] ${t.tipo} ${t.id} intento ${t.intentos}:`, mensaje);
    if (agotado) {
      await terminar(t, { estado: 'fallido', ultimo_error: mensaje });
      await avisarAlSuperAdmin({
        tipo: 'trabajo_fallido',
        titulo: 'Una tarea de fondo no se pudo hacer',
        cuerpo: `${mensaje}. Se puede reprocesar desde Super Admin → Sistema.`,
        link: '/super/sistema',
        mail: false,
      }).catch(() => {});
    } else {
      const espera = ESPERAS_S[Math.min(t.intentos - 1, ESPERAS_S.length - 1)] ?? 60;
      await terminar(t, { estado: 'pendiente', ultimo_error: mensaje, proximo_at: new Date(Date.now() + espera * 1000).toISOString() });
    }
  } finally {
    if (renovar) clearInterval(renovar);
  }
}

let corriendo = null;
let pausado = false;
/** Solo pruebas: simula que la API está caída (nadie procesa). */
export function _pausar(v) {
  pausado = v;
}

/**
 * Cuántos trabajos a la vez (06/10, Maxi: a una inmobiliaria le pueden
 * escribir más de 10 personas juntas). Casi todo el tiempo un trabajo espera a
 * OpenAI o a Zernio, así que la máquina aguanta muchos más; el freno real es el
 * límite de la cuenta de OpenAI.
 */
export const TRABAJOS_A_LA_VEZ = Math.max(1, Number(process.env.TRABAJOS_A_LA_VEZ ?? 20) || 20);

/**
 * Toma los trabajos listos y los hace (en paralelo, hasta `limite`). Si ya
 * hay una pasada en curso, espera a que termine y hace otra (así un trabajo
 * recién guardado no queda esperando al próximo minuto).
 */
export async function procesarTrabajos({ limite = TRABAJOS_A_LA_VEZ } = {}) {
  if (pausado) return 0;
  // AU-24: se espera en un "mientras" y no en un "si". Con un "si", dos que
  // esperaban la misma pasada arrancaban juntas al terminar y se hacían 20 o
  // más trabajos a la vez en lugar de 10.
  while (corriendo) await corriendo.catch(() => {});
  if (pausado) return 0;
  // Fuera del pedido que la disparó: los trabajos no son de esa persona (B2)
  corriendo = fueraDelPedido(async () => {
    let hechos = 0;
    // 06/10: cada lugar que se libera toma el siguiente. Antes iban de a tandas
    // y la tanda esperaba a la respuesta más lenta (una charla trabada frenaba
    // a las otras nueve). Los de una misma charla siguen de a uno (AU-25: la
    // base no entrega otro del mismo grupo mientras uno está tomado).
    const enCurso = new Set();
    let vacia = false;
    let tomas = 0;
    for (;;) {
      if (!vacia && !pausado && enCurso.size < limite && tomas < 500) {
        tomas++;
        const { data, error } = await supabase.rpc('halyon_tomar_trabajos', { p_limite: limite - enCurso.size, p_segundos: TOMA_SEGUNDOS });
        if (error) {
          console.error('[trabajos] no se pudieron tomar:', error.message);
          vacia = true;
        } else if (!data?.length) {
          vacia = true;
        } else {
          for (const t of data) {
            const p = hacerUno(t)
              .catch((err) => console.error('[trabajos]', t.id, err?.message))
              .finally(() => enCurso.delete(p));
            enCurso.add(p);
            hechos++;
          }
        }
      }
      if (!enCurso.size) break;
      await Promise.race(enCurso);
      // Al terminar uno puede haber quedado listo el siguiente de su charla
      vacia = false;
    }
    return hechos;
  });
  try {
    return await corriendo;
  } finally {
    corriendo = null;
  }
}

/**
 * Al arrancar la API: retoma lo pendiente y revisa cada 15 segundos mientras
 * haya movimiento; con la fila vacía, cada minuto (05/10: eran 5.760 pedidos
 * por día a la base para no encontrar nada). Lo que llega por webhook o se
 * encola desde la app dispara su propia pasada, así que no espera.
 */
export function empezarTrabajos(cadaMs = 15_000, enReposoMs = 60_000) {
  let timer = null;
  const vuelta = async () => {
    let hechos = 0;
    try {
      hechos = await procesarTrabajos();
    } catch (e) {
      console.error('[trabajos]', e.message);
    }
    if (!apagando) timer = setTimeout(vuelta, hechos ? cadaMs : enReposoMs);
  };
  vuelta();
  return { parar: () => clearTimeout(timer) };
}

let apagando = false;
/**
 * La API se apaga (una publicación nueva): no se toma nada más y se espera,
 * hasta `maxMs`, a que termine lo que estaba en curso. Así un trabajo no queda
 * "tomado" 5 minutos hasta que venza su reserva.
 */
export async function apagarTrabajos(maxMs = 8_000) {
  apagando = true;
  pausado = true;
  if (!corriendo) return true;
  return Promise.race([corriendo.then(() => true, () => true), new Promise((ok) => setTimeout(() => ok(false), maxMs))]);
}

/** Vuelve a poner un trabajo fallido en la fila (Super Admin). */
export async function reintentarTrabajo(id) {
  const { data, error } = await supabase
    .from('trabajos')
    .update({ estado: 'pendiente', intentos: 0, proximo_at: new Date().toISOString(), tomado_hasta: null, tomado_por: null, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('estado', 'fallido')
    .select('id')
    .maybeSingle();
  if (error) throw new Error(error.message);
  return !!data;
}

/** Para el Super Admin: los fallidos (con su error) y cuántos esperan. */
export async function resumenTrabajos() {
  const [fallidos, pendientes] = await Promise.all([
    supabase.from('trabajos').select('id, tipo, workspace_id, intentos, ultimo_error, created_at, updated_at, workspace:workspaces(name, commercial_name)').eq('estado', 'fallido').order('updated_at', { ascending: false }).limit(50),
    supabase.from('trabajos').select('id', { count: 'exact', head: true }).in('estado', ['pendiente', 'en_curso']),
  ]);
  if (fallidos.error) throw new Error(fallidos.error.message);
  return { fallidos: fallidos.data ?? [], pendientes: pendientes.count ?? 0 };
}
