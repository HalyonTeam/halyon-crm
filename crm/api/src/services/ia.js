// IA: la fachada de la capa de IA (src/ia/) + registro de consumo por empresa.
// Todo el CRM llama acá (chat, vision, transcribir, voz); la capa elige el
// proveedor y el modelo por configuración (src/ia/config.js), arma los
// parámetros según lo que acepta cada modelo, protege (límites, recortes,
// tamaños, vueltas) y anota el gasto por empresa, persona, uso, proveedor y modelo.
// IA_MODE=simulado (tests y local sin gastar): respuestas armadas por reglas,
// con el mismo formato que OpenAI.
import { MARCA } from '../config.js';
import { supabase } from '../db.js';
import { avisar, avisarAlSuperAdmin } from './notificaciones.js';
import { capacidadesDe, configIA, modeloDeRespaldo, costoPorTokens, eleccionDelProveedor, eleccionPara, MODELOS, nivelDeRazonamiento, POR_MINUTO_MAS_CARO, PROVEEDORES_TEXTO, tokensDeSalida } from '../ia/config.js';
import { claudeConectado, llamarClaude, topeDeClaude } from '../ia/anthropic.js';
import { contarLlamada, miembroActual, plazoDelPedido, soporteActual } from '../ia/contexto.js';
import { PLAN_DUENO } from './planes-beta.js';
import { prepararMensajes, revisarArchivo } from '../ia/proteccion.js';
import { consumoDeTexto, cortada, hablar, llamarTexto, llamarTextoEnVivo, mensajeDe, pedidoTexto, transcribir as transcribirOpenAI } from '../ia/openai.js';

/** El modelo "normal" de texto de ahora (IA_MODELO u OPENAI_MODEL). */
export const modeloActual = () => configIA().modelos.normal;

// USD por millón de tokens: [entrada, entrada en caché, salida, escritura en caché]. Sale de la
// tabla de modelos de la capa (src/ia/config.js), que dice de dónde salen.
export const PRECIOS = Object.fromEntries(Object.entries(MODELOS).map(([m, c]) => [m, c.precio]));

export const iaSimulada = () => process.env.IA_MODE === 'simulado';

/**
 * Un solo texto para "la IA está apagada" (F2): se prende en Configuración →
 * Automatizaciones, que es donde está el interruptor.
 */
export const IA_APAGADA = 'La IA está apagada para tu empresa. Se prende en Configuración → Automatizaciones.';
if (iaSimulada() && process.env.NODE_ENV === 'production') {
  console.error('[ia] IA_MODE=simulado no se puede usar en producción');
  process.exit(1);
}

/**
 * Costo en USD. Un modelo sin precio conocido se cuenta al más caro (nunca de menos).
 * `entrada` incluye lo leído del caché (`cacheada`) y lo escrito en el caché
 * (`escrita`, que los modelos nuevos cobran 1,25 veces: antes se contaba como
 * entrada común y quedaba de menos, auditoría CV-71).
 */
export const costo = costoPorTokens;

// ─── Tope de IA por empresa y por mes ──────────────────────────────────────
// Lo define el Super Admin (workspaces.config.ia.tope_usd_mes); si no, vale
// IA_TOPE_USD_MES (20 USD por defecto). Al 80 % se avisa a la empresa; al
// llegar, la IA se pausa hasta el mes que viene y el CRM sigue andando.
//
// Es un tope estricto (SA-05): antes de cada llamada se RESERVA en la base,
// con candado por empresa, el costo máximo que puede tener (migración 0020).
// Si no entra, no se llama. Después se ajusta al costo real. Si la API se
// cae en el medio, queda anotado el máximo (nunca se cuenta de menos). Si no
// se puede leer el consumo, la IA se frena y el CRM sigue.

export const TOPE_POR_DEFECTO = () => Number(process.env.IA_TOPE_USD_MES || 20);
/** Lo que se le pasa a la base como tope cuando la empresa no tiene (plan Dueño). */
export const SIN_TOPE_USD = 1_000_000;
const OFFSET_H = 3;
/** El primer momento del mes en hora de Argentina (el mes del cupo). */
export const inicioDelMes = (ahora = new Date()) => {
  const a = new Date(ahora.getTime() - OFFSET_H * 3_600_000);
  return new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1, OFFSET_H));
};

export class SinCupoIA extends Error {
  constructor() {
    super(`Se terminó el uso de IA incluido este mes. El CRM sigue andando; la IA vuelve el mes que viene o si ${MARCA.nombreCorto} amplía el cupo.`);
    this.code = 'IA_SIN_CUPO';
    this.status = 402;
  }
}

export class CupoDesconocido extends Error {
  constructor(detalle) {
    super('No pudimos revisar el uso de IA de este mes. Probá de nuevo en un rato; el resto del CRM sigue andando.');
    this.code = 'IA_CUPO_DESCONOCIDO';
    this.status = 503;
    this.detalle = detalle;
  }
}

/** Mes actual en hora de Argentina: "2026-09". */
export const mesActual = (ahora = new Date()) => inicioDelMes(ahora).toISOString().slice(0, 7);

/**
 * Tope del mes según la config de la empresa: el propio (o el de todas) más
 * lo que Halyon amplió para este mes (config.ia.extra = { mes, usd }, P10).
 */
export function topeSegunConfig(config, ahora = new Date()) {
  // Plan Dueño (B3): sin tope por empresa. El freno general (IA_TOPE_GLOBAL_USD_MES) sigue valiendo.
  if (config?.plan?.id === PLAN_DUENO) return { base: Infinity, extra: 0, tope: Infinity, sinTope: true };
  const propio = config?.ia?.tope_usd_mes;
  const base = typeof propio === 'number' && propio >= 0 ? propio : TOPE_POR_DEFECTO();
  const extra = config?.ia?.extra;
  const deEsteMes = extra?.mes === mesActual(ahora) && typeof extra.usd === 'number' ? extra.usd : 0;
  return { base, extra: deEsteMes, tope: base + deEsteMes };
}

/** El tope del mes de una empresa (USD). Tira CupoDesconocido si no se puede leer. */
async function topeDe(workspaceId) {
  const { data: w, error } = await supabase.from('workspaces').select('config').eq('id', workspaceId).maybeSingle();
  if (error || !w) throw new CupoDesconocido(error?.message ?? 'empresa no encontrada');
  return topeSegunConfig(w.config).tope;
}

async function gastadoDesde(workspaceId, desde) {
  const { data, error } = await supabase.rpc('halyon_ia_gastado', { p_ws: workspaceId, p_desde: desde });
  if (error) throw new CupoDesconocido(error.message);
  return Number(data || 0);
}

/** Cuánto gastó la empresa en IA este mes y cuál es su tope (sumado en la base, sin límite de filas). */
export async function cupoDelMes(workspaceId) {
  const [gastado, tope] = await Promise.all([gastadoDesde(workspaceId, inicioDelMes().toISOString()), topeDe(workspaceId)]);
  return { gastado, tope };
}

/** Consumo por uso entre dos fechas (ws null = todas): { usd, pedidos, porUso }. Sumado en la base. */
export async function consumoIA(workspaceId, desde, hasta = new Date()) {
  const { data, error } = await supabase.rpc('halyon_ia_consumo', { p_ws: workspaceId, p_desde: new Date(desde).toISOString(), p_hasta: new Date(hasta).toISOString() });
  if (error) throw new CupoDesconocido(error.message);
  const porUso = Object.fromEntries((data ?? []).map((f) => [f.uso, { usd: Number(f.usd), pedidos: Number(f.cantidad) }]));
  const usd = Object.values(porUso).reduce((s, x) => s + x.usd, 0);
  const pedidos = Object.values(porUso).reduce((s, x) => s + x.pedidos, 0);
  return { usd, pedidos, porUso };
}

/** Se mantiene por compatibilidad (el tope ya no se guarda en memoria). */
export function olvidarCupo() {}

/** Corta antes de llamar al modelo si la empresa ya llegó a su tope. */
export async function revisarCupo(workspaceId) {
  if (!workspaceId) return;
  const { gastado, tope } = await cupoDelMes(workspaceId);
  if (gastado >= tope) throw new SinCupoIA();
}

/** Tokens que se cuentan por imagen al reservar (de más: una imagen grande en alta calidad ronda los 1.500). */
export const TOKENS_POR_IMAGEN = 3000;

/** Cuántas imágenes van en los mensajes (partes image_url). */
const imagenesEn = (mensajes) => (mensajes ?? []).reduce((n, m) => n + (Array.isArray(m.content) ? m.content.filter((p) => p?.type === 'image_url').length : 0), 0);

/** El texto de los mensajes sin las imágenes en base64 (para contar caracteres). */
const sinImagenes = (mensajes) => (mensajes ?? []).map((m) => (Array.isArray(m.content) ? { ...m, content: m.content.map((p) => (p?.type === 'image_url' ? { type: 'image_url' } : p)) } : m));

/**
 * Costo máximo posible de una llamada: el texto de entrada (contado de más,
 * 1 token cada 3 caracteres), cada imagen como TOKENS_POR_IMAGEN y toda la
 * salida permitida, al precio del modelo que se va a usar.
 */
export function costoMaximo(mensajes, herramientas, maxTokens, modelo = modeloActual(), razonamiento = null) {
  const caracteres = JSON.stringify(sinImagenes(mensajes)).length + JSON.stringify(herramientas ?? []).length;
  const entrada = Math.ceil(caracteres / 3) + imagenesEn(mensajes) * TOKENS_POR_IMAGEN;
  // Con razonamiento, la salida permitida incluye su lugar (se cobra como salida).
  // La entrada se cuenta como si toda se escribiera en el caché (lo más caro en los modelos nuevos)
  return costo(modelo, entrada, tokensDeSalida(maxTokens, nivelDeRazonamiento(modelo, razonamiento, !!herramientas?.length)), 0, entrada);
}

export class TopeGeneralIA extends Error {
  constructor() {
    super('La IA está en pausa por un rato. El resto del CRM sigue andando; probá más tarde.');
    this.code = 'IA_TOPE_GENERAL';
    this.status = 503;
  }
}

// IA3 · red de seguridad: el gasto de TODAS las empresas juntas en el mes no
// pasa de IA_TOPE_GLOBAL_USD_MES (si está puesto). Se lee de la base cada
// minuto como mucho (es un freno de emergencia, no el cupo de cada empresa,
// que sigue siendo estricto). Al llegar, se avisa una vez al Super Admin.
let _global = { hasta: 0, usd: 0, mes: null, avisado: null };
// Auditoría 05/10 (medio 10): un solo refresco a la vez; si dos pedidos lo pedían juntos, el segundo pisaba lo que el primero ya había reservado
let _refrescando = null;
export async function revisarTopeGeneral(maximo = 0, cfg = configIA()) {
  const tope = cfg.limites.topeGlobalMes;
  if (!tope) return;
  const mes = mesActual();
  if (Date.now() > _global.hasta || _global.mes !== mes) {
    _refrescando ??= consumoIA(null, inicioDelMes())
      .then(({ usd }) => {
        _global = { ..._global, hasta: Date.now() + 60_000, usd, mes };
      })
      .finally(() => {
        _refrescando = null;
      });
    await _refrescando;
  }
  if (_global.usd + maximo <= tope) {
    _global.usd += maximo;
    return;
  }
  // A8: el "ya avisé este mes" está en la base (un reinicio no lo repite); la
  // marca en memoria solo ahorra la consulta en los pedidos que siguen
  if (_global.avisado !== mes) {
    _global.avisado = mes;
    const { avisarAlSuperAdmin } = await import('./notificaciones.js');
    await avisarAlSuperAdmin({
      tipo: 'ia_tope_general',
      titulo: 'La IA del CRM llegó al tope general del mes',
      cuerpo: `Van USD ${_global.usd.toFixed(2)} de USD ${tope} entre todas las empresas. La IA quedó en pausa en todas hasta que empiece el mes o subas el tope general en la configuración de la API.`,
      link: '/super/sistema',
      mail: true,
      unaVezDesde: inicioDelMes().toISOString(),
    }).catch((err) => console.warn('[ia] no se pudo avisar del tope general:', err.message));
  }
  throw new TopeGeneralIA();
}

/** Solo pruebas: olvida lo leído del gasto general. */
export const _olvidarTopeGeneral = () => {
  _global = { hasta: 0, usd: 0, mes: null, avisado: null };
  _refrescando = null;
};

/** Reserva el máximo en la base. Devuelve el id de la fila en curso o tira SinCupoIA / CupoDesconocido / TopeGeneralIA. */
async function reservar({ workspaceId, uso, canal, maximo, modelo = modeloActual(), proveedor = 'openai', tarea = 'texto', miembro = miembroActual() }) {
  await revisarTopeGeneral(maximo);
  // 10/10 (Maxi): lo que usa Halyon como soporte no cuenta en el cupo de la empresa (0074)
  const deSoporte = !!soporteActual();
  const tope = deSoporte ? Infinity : await topeDe(workspaceId);
  const { data, error } = await supabase.rpc('halyon_ia_reservar', {
    p_ws: workspaceId,
    p_desde: inicioDelMes().toISOString(),
    // Sin tope por empresa (plan Dueño): la base necesita un número
    p_tope: Number.isFinite(tope) ? tope : SIN_TOPE_USD,
    p_maximo: Number(maximo.toFixed(6)),
    p_uso: uso,
    p_canal: canal,
    p_modelo: modelo,
    p_miembro: miembro,
    p_proveedor: iaSimulada() ? 'simulado' : proveedor,
    p_tarea: tarea,
    ...(deSoporte ? { p_soporte: true } : {}),
  });
  if (error) throw new CupoDesconocido(error.message);
  if (!data) throw new SinCupoIA();
  return { id: data, tope, miembro, proveedor, tarea };
}

/**
 * Para las llamadas que no son de chat (AU-13: la transcripción de audios):
 * reserva en la base el costo máximo antes de llamar, igual que chat(). Tira
 * SinCupoIA si no entra en el tope o CupoDesconocido si no se puede leer.
 */
export const reservarCupo = (datos) => reservar(datos);

/** Ajusta una reserva de reservarCupo al costo real (o la deja en el máximo si no se sabe). */
export const liquidarReserva = (reserva, datos) => liquidar(reserva, datos);

/** Avisa una vez por mes al pasar el 80 % y al llegar al tope. */
async function avisarUmbrales(workspaceId, tope, usd) {
  if (!(tope > 0) || !Number.isFinite(tope) || !(usd > 0)) return;
  const desde = inicioDelMes().toISOString();
  const despues = await gastadoDesde(workspaceId, desde);
  const antes = despues - usd;
  const mes = desde.slice(0, 7);
  for (const [umbral, clave, titulo] of [
    [tope * 0.8, 'ia_cupo_80', 'Usaron el 80 % de la IA del mes'],
    [tope, 'ia_cupo_100', 'Se terminó la IA del mes'],
  ]) {
    if (antes < umbral && despues >= umbral) {
      const { count } = await supabase.from('notificaciones').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).eq('tipo', clave).gte('created_at', desde);
      if (!count) {
        await avisar({
          workspaceId,
          tipo: clave,
          titulo,
          cuerpo: clave === 'ia_cupo_100' ? `El agente y el asistente se pausan hasta el mes que viene. El CRM sigue andando. Si necesitás más, escribinos a ${MARCA.soporte}.` : `Van USD ${despues.toFixed(2)} de USD ${tope.toFixed(2)} (${mes}).`,
          link: '/crm/ajustes?seccion=ia',
          mail: true,
        });
      }
    }
  }
}

/** Lo que se anota de cada llamada, además del costo (B6: persona, proveedor, modelo, tokens, audio e imágenes). */
function detalleGasto({ modelo, entrada = 0, salida = 0, cacheada = 0, segundos = null, imagenes = null, ms = 0, ok = true, error = null, proveedor = 'openai', tarea = 'texto', miembro = null }) {
  return {
    provider: iaSimulada() ? 'simulado' : proveedor,
    model: modelo,
    input_tokens: entrada,
    output_tokens: salida,
    cached_tokens: cacheada || 0,
    audio_segundos: segundos,
    imagenes,
    tarea,
    member_id: miembro,
    latency_ms: ms,
    success: ok,
    error_message: error,
  };
}

async function usageEvent({ workspaceId, uso, usd, runId, modelo, entrada, salida, cacheada, escrita = 0, proveedor = 'openai', tarea = 'texto', miembro = null, segundos = null, imagenes = null, razonamiento = null, nivel = null, api = null, cortada = false }) {
  // Auditoría del gasto (CV-71): si lo pidió Halyon entrando como soporte, queda
  // marcado (se le cuenta a la empresa, pero el Super Admin lo puede separar)
  const soporte = soporteActual() ? true : null;
  const { error } = await supabase.from('usage_events').insert({
    workspace_id: workspaceId,
    event_type: `ia_${uso}`,
    quantity: 1,
    estimated_cost_usd: usd,
    provider: iaSimulada() ? 'simulado' : proveedor,
    agent_run_id: runId ?? null,
    // razonamiento: tokens de razonamiento (ya van dentro de salida y se cobran como salida); nivel y api: cómo se pidió.
    // escrita: tokens escritos en el caché (van dentro de entrada; los modelos nuevos los cobran más caros)
    metadata: { modelo, entrada, salida, cacheada, ...(escrita ? { escrita } : {}), tarea, miembro, ...(segundos != null ? { segundos } : {}), ...(imagenes != null ? { imagenes } : {}), ...(nivel ? { nivel } : {}), ...(razonamiento ? { razonamiento } : {}), ...(api ? { api } : {}), ...(cortada ? { cortada: true } : {}), ...(soporte ? { soporte } : {}) },
  });
  // agent_runs es lo que cuenta para el cupo; este registro es el detalle. Si falla, que se vea en el log
  if (error) console.warn(`[ia] no se pudo anotar el detalle del gasto (${uso}):`, error.message);
}

/**
 * El costo de una llamada: por tokens, o por minuto si no hay tokens y sí
 * segundos de audio. Un modelo de audio sin precio por minuto en la tabla
 * (uno nuevo) se cuenta al minuto más caro: antes daba cero (auditoría CV-71).
 */
export function costoDe({ modelo, entrada = 0, salida = 0, cacheada = 0, escrita = 0, segundos = null }) {
  if (!entrada && !salida && segundos > 0 && modelo !== 'simulado') return (segundos / 60) * (capacidadesDe(modelo).porMinuto ?? POR_MINUTO_MAS_CARO);
  return costo(modelo, entrada, salida, cacheada, escrita);
}

/** Registra una llamada ya hecha en agent_runs y usage_events (sin reserva previa). */
export async function registrarConsumo({ workspaceId, uso, canal = null, miembro = miembroActual(), ...datos }) {
  const usd = costoDe(datos);
  const { data: run, error } = await supabase
    .from('agent_runs')
    .insert({ workspace_id: workspaceId, use_case: uso, agent_mode: uso, channel: canal, estimated_cost_usd: usd, ...detalleGasto({ ...datos, miembro }) })
    .select('id')
    .maybeSingle();
  if (error) console.warn(`[ia] no se pudo anotar el gasto (${uso}):`, error.message);
  await usageEvent({ workspaceId, uso, usd, runId: run?.id, miembro, ...datos });
  if (workspaceId && usd > 0) await avisarUmbrales(workspaceId, await topeDe(workspaceId).catch(() => 0), usd).catch((e) => console.warn('[ia] cupo:', e.message));
}

/** Ajusta la reserva al costo real de la llamada. */
async function liquidar(reserva, { workspaceId, uso, ...datos }) {
  const gasto = { proveedor: reserva.proveedor, tarea: reserva.tarea, ...datos, miembro: reserva.miembro ?? null };
  const usd = costoDe(gasto);
  const { error: errUpd } = await supabase
    .from('agent_runs')
    .update({ estimated_cost_usd: usd, ...detalleGasto(gasto) })
    .eq('id', reserva.id);
  // Si no se pudo ajustar, queda anotado el máximo reservado (se cuenta de más, nunca de menos)
  if (errUpd) console.warn('[ia] no se pudo ajustar la reserva:', errUpd.message);
  await usageEvent({ workspaceId, uso, usd, runId: reserva.id, ...gasto });
  if (usd > 0) await avisarUmbrales(workspaceId, reserva.tope, usd).catch((e) => console.warn('[ia] cupo:', e.message));
}

// Solo pruebas: las próximas n llamadas simuladas fallan (como un error de OpenAI).
// `despues`: cuántas llamadas salen bien antes de empezar a fallar (AU-16: la
// IA contesta con una herramienta y falla en la respuesta final).
let _fallasSimuladas = 0;
let _bienAntesDeFallar = 0;
export function _fallarIA(n, { despues = 0 } = {}) {
  _fallasSimuladas = n;
  _bienAntesDeFallar = despues;
}

// Solo pruebas: cuánto tarda en "pensar" la IA simulada.
let _demoraSimulada = 0;
export function _simularDemora(ms) {
  _demoraSimulada = ms;
}

// Solo pruebas: cuánto "gasta" una respuesta simulada (tokens de salida). null = nada.
let _tokensSimulados = null;
export function _simularTokens(t) {
  _tokensSimulados = t;
}

// Solo pruebas: lo que se le pidió a la IA simulada (los últimos 50), para
// revisar qué datos le llegan al modelo (AU-02, AU-03). Guarda lo que de
// verdad se mandaría (ya recortado) y el cuerpo que se armaría para el modelo.
const _pedidosSimulados = [];
export function _pedidosIA() {
  return _pedidosSimulados;
}

export class ProveedorNoConectado extends Error {
  constructor(tarea) {
    super('Esta función de IA todavía no está disponible.');
    this.code = 'IA_SIN_PROVEEDOR';
    this.status = 503;
    this.tarea = tarea;
  }
}

/**
 * Llama al modelo de texto (o de visión, con tarea 'vision'). `mensajes` en
 * formato OpenAI; `herramientas` opcionales. Devuelve el mensaje del
 * asistente ({ content, tool_calls }).
 *  - El modelo y su nivel de razonamiento salen de la configuración según el
 *    uso (o `modelo` y `razonamiento`, si se piden). La API (Chat Completions
 *    o Responses) sale de la tabla del modelo: quien llama no se entera.
 *  - Antes de llamar: lo que se manda se recorta (sin repetidos, dentro del
 *    tope de caracteres), se cuenta la llamada del pedido (bucles) y se
 *    reserva el costo máximo en el cupo de la empresa.
 */
/**
 * `enVivo` (14/10, opcional): { texto(pedacito), reiniciar() }. El texto de la respuesta se va
 * pasando mientras llega (Pipo lo muestra de a poco). Si la IA falla después de empezar y
 * contesta la otra, primero se llama a reiniciar() para borrar lo que se había mostrado.
 * Cuesta lo mismo y se anota igual. Sin `enVivo`, todo como siempre.
 */
export async function chat({ workspaceId, uso, canal, mensajes, herramientas = null, maxTokens = 600, simular = null, json = false, modelo = null, razonamiento = null, tarea = 'texto', enVivo = null }) {
  const cfg = configIA();
  const conDosIAs = tarea === 'texto' || tarea === 'vision';
  // CV-217: en texto y visión contesta la IA principal (OpenAI o Claude) y, si falla, la otra
  const principal = conDosIAs ? await proveedorDeTexto(cfg) : (cfg.proveedores[tarea] ?? cfg.proveedores.texto);
  if (!PROVEEDORES_TEXTO.includes(principal)) throw new ProveedorNoConectado(tarea);
  const base = modelo ? { modelo, razonamiento } : eleccionPara(uso, cfg, tarea);
  const eleccion = eleccionDelProveedor(principal, base, cfg);
  const elegido = eleccion.modelo;
  const nivel = principal === 'openai' ? nivelDeRazonamiento(elegido, razonamiento ?? eleccion.razonamiento, !!herramientas?.length) : null;
  contarLlamada(cfg.limites.llamadasPorPedido);
  const { mensajes: aMandar } = prepararMensajes(mensajes, cfg.limites.caracteresEntrada);
  // Con Claude, lo que piensa cuenta dentro del tope de salida: se reserva con su tope
  const maximo = costoMaximo(aMandar, herramientas, principal === 'anthropic' ? topeDeClaude(maxTokens) : maxTokens, elegido, nivel);
  const reserva = workspaceId ? await reservar({ workspaceId, uso, canal: canal ?? null, maximo, modelo: elegido, proveedor: principal, tarea }) : null;
  const imagenes = imagenesEn(aMandar) || null;
  const cerrar = (datos) => (reserva ? liquidar(reserva, { workspaceId, uso, imagenes, ...datos }) : registrarConsumo({ workspaceId, uso, canal, proveedor: principal, tarea, imagenes, ...datos }));
  const t0 = Date.now();
  if (iaSimulada()) {
    try {
      if (_demoraSimulada) await new Promise((ok) => setTimeout(ok, _demoraSimulada));
      if (_fallasSimuladas > 0 && _bienAntesDeFallar > 0) _bienAntesDeFallar--;
      else if (_fallasSimuladas > 0) {
        _fallasSimuladas--;
        throw new Error('OpenAI 500: falla simulada');
      }
      const { api, cuerpo } = principal === 'openai' ? pedidoTexto(elegido, { mensajes: [], herramientas, maxTokens, json, razonamiento: nivel }, cfg) : { api: 'messages', cuerpo: null };
      _pedidosSimulados.push({ workspaceId, uso, modelo: elegido, proveedor: principal, miembro: miembroActual(), mensajes: structuredClone(aMandar), herramientas: (herramientas ?? []).map((h) => h.function?.name), api, cuerpo });
      if (_pedidosSimulados.length > 50) _pedidosSimulados.shift();
      const msg = simular ? await simular(aMandar, herramientas) : { role: 'assistant', content: 'Respuesta simulada.' };
      // En vivo simulado: el texto en dos pedazos (las pruebas ven los eventos como en producción)
      if (enVivo && !msg.tool_calls?.length && msg.content) {
        const mitad = Math.ceil(msg.content.length / 2);
        enVivo.texto(msg.content.slice(0, mitad));
        enVivo.texto(msg.content.slice(mitad));
      }
      const gasto = _tokensSimulados ? { modelo: elegido, entrada: Math.ceil((JSON.stringify(aMandar).length + JSON.stringify(herramientas ?? []).length) / 3), salida: Math.min(_tokensSimulados.salida ?? 0, maxTokens) } : { modelo: 'simulado' };
      await cerrar({ ...gasto, ms: Date.now() - t0 });
      return msg;
    } catch (err) {
      await cerrar({ modelo: 'simulado', ms: Date.now() - t0, ok: false, error: String(err.message).slice(0, 300) });
      throw err;
    }
  }
  const hasta = plazoDelPedido();
  // La otra IA, si tiene su clave y puede hacer lo mismo (herramientas, JSON, imágenes)
  const otro = principal === 'openai' ? 'anthropic' : 'openai';
  const delOtro = conDosIAs && conectado(otro) ? eleccionDelProveedor(otro, base, cfg) : null;
  const capO = delOtro ? capacidadesDe(delOtro.modelo) : null;
  const intentos = [{ proveedor: principal, ...eleccion, nivel }];
  if (delOtro && !capO.desconocido && capO.tareas.includes(tarea) && (!herramientas?.length || capO.herramientas) && (!json || capO.json) && (!imagenes || capO.imagenes)) {
    intentos.push({ proveedor: otro, ...delOtro, nivel: otro === 'openai' ? nivelDeRazonamiento(delOtro.modelo, delOtro.razonamiento, !!herramientas?.length) : null });
  }
  let falla = null;
  let mostrado = false;
  const alTexto = enVivo
    ? (t) => {
        mostrado = true;
        enVivo.texto(t);
      }
    : null;
  for (const [i, x] of intentos.entries()) {
    // Si la anterior ya había mostrado algo y falló, se borra antes de que conteste la otra
    if (mostrado) {
      enVivo.reiniciar();
      mostrado = false;
    }
    const r = x.proveedor === 'openai' ? await pedirOpenAI({ modelo: x.modelo, nivel: x.nivel, aMandar, herramientas, maxTokens, json, tarea, cfg, hasta, uso, hayOtra: i < intentos.length - 1, cacheKey: `h:${uso}:${workspaceId ?? 'sistema'}`, alTexto }) : await pedirClaude({ modelo: x.modelo, aMandar, herramientas, maxTokens, json, hasta, alTexto });
    if (r.ok) {
      await cerrar({ modelo: r.usado, ...r.consumo, nivel: r.nivel ?? null, api: r.api ?? null, cortada: r.cortada, ms: Date.now() - t0, ...(i > 0 ? { proveedor: x.proveedor } : {}) });
      if (i > 0) avisarCambioDeIA(principal, x.proveedor, falla);
      return r.mensaje;
    }
    falla = { ...r, proveedor: x.proveedor };
    const hayOtra = i < intentos.length - 1;
    if (!hayOtra || !r.reintentable) break;
    console.warn(`[ia] ${nombreIA(x.proveedor)} no respondió (${r.status || r.error}): contesta ${nombreIA(intentos[i + 1].proveedor)}`);
  }
  // Sin respuesta (corte): no se sabe si cobró; queda el máximo reservado
  if (!falla.sinRespuesta) await cerrar({ modelo: falla.usado ?? elegido, ms: Date.now() - t0, ok: false, error: String(falla.error ?? '').slice(0, 300) });
  // 06/10: el pedido de una persona no espera más de un minuto
  if (falla.tiempo && hasta) throw iaOcupada('IA_TIEMPO', 'La IA está tardando más de lo normal. Probá de nuevo en un momento.');
  // 06/10: con muchas consultas a la vez, un mensaje claro en vez de "La IA no respondió"
  if (falla.status === 429) throw iaOcupada('IA_SATURADA', 'Hay muchas consultas a la IA en este momento. Probá de nuevo en unos segundos.');
  if (falla.excepcion) throw falla.excepcion;
  if (falla.sinClave) throw new Error(falla.error);
  throw new Error(`${nombreIA(falla.proveedor)} ${falla.status}: ${falla.error || 'sin detalle'}`);
}

const nombreIA = (p) => (p === 'anthropic' ? 'Claude' : 'OpenAI');
/** ¿Tiene su clave? */
const conectado = (p) => (p === 'anthropic' ? claudeConectado() : !!process.env.OPENAI_API_KEY);

/**
 * Una llamada a OpenAI (con su modelo de respaldo si llega al límite). Devuelve
 * { ok: true, mensaje, usado, consumo, nivel, api, cortada } o { ok: false,
 * status, error, reintentable, ... } para que la capa pruebe con la otra IA.
 */
async function pedirOpenAI({ modelo: elegido, nivel, aMandar, herramientas, maxTokens, json, tarea, cfg, hasta, uso, hayOtra = false, cacheKey = null, alTexto = null }) {
  if (!process.env.OPENAI_API_KEY) return { ok: false, status: 0, error: 'Falta OPENAI_API_KEY', reintentable: true, sinClave: true, usado: elegido };
  const cap = capacidadesDe(elegido);
  if (cap.desconocido) console.warn(`[ia] el modelo ${elegido} no está en la tabla de la capa: se manda sin parámetros extra y se cobra al precio más caro`);
  const pedido = pedidoTexto(elegido, { mensajes: aMandar, herramientas, maxTokens, json, razonamiento: nivel, cacheKey }, cfg);
  let r;
  let usado = elegido;
  let pedidoUsado = pedido;
  // 06/10 (Maxi): al límite de OpenAI, el modelo de respaldo contesta al instante (tiene su propio límite)
  const respaldo = modeloDeRespaldo();
  const capR = respaldo ? capacidadesDe(respaldo) : null;
  const conRespaldo = !!respaldo && respaldo !== elegido && !capR.desconocido && capR.tareas.includes(tarea) && (!herramientas?.length || capR.herramientas) && (!json || capR.json);
  try {
    // Con otra IA de respaldo (CV-217), al límite no se espera: contesta la otra
    // 14/10: en vivo solo por la Responses API (la que usa Pipo); por Chat Completions, como siempre
    const llamar = (p, opciones) => (alTexto && p.api === 'responses' ? llamarTextoEnVivo(p.cuerpo, { ...opciones, ruta: p.ruta, alTexto }) : llamarTexto(p.cuerpo, { ...opciones, ruta: p.ruta }));
    r = await llamar(pedido, { hasta, esperar429: !conRespaldo && !hayOtra });
    if (r.status === 429 && conRespaldo) {
      console.warn(`[ia] ${elegido} llegó al límite de OpenAI: contesta ${respaldo}`);
      avisarRespaldo(elegido, respaldo);
      pedidoUsado = pedidoTexto(respaldo, { mensajes: aMandar, herramientas, maxTokens, json, razonamiento: null, cacheKey }, cfg);
      usado = respaldo;
      r = await llamar(pedidoUsado, { hasta, esperar429: !hayOtra });
    }
  } catch (err) {
    console.warn('[ia] sin respuesta de OpenAI:', err.message);
    return { ok: false, status: 0, error: err.message, reintentable: true, sinRespuesta: true, tiempo: err.code === 'IA_TIEMPO' || err.name === 'AbortError', excepcion: err, usado };
  }
  if (!r.ok) return { ok: false, status: r.status, error: r.data?.error?.message, reintentable: r.status === 429 || r.status >= 500, usado };
  // Se cortó por el tope de tokens (el razonamiento también cuenta): queda anotado y se avisa en el log
  const seCorto = cortada(r.data);
  if (seCorto) console.warn(`[ia] respuesta cortada por el tope de tokens (${usado}, ${pedidoUsado.api}, razonamiento ${pedidoUsado.razonamiento ?? 'no'}, uso ${uso})`);
  return { ok: true, mensaje: mensajeDe(pedidoUsado.api, r.data), usado, consumo: consumoDeTexto(r.data), nivel: pedidoUsado.razonamiento, api: pedidoUsado.api, cortada: seCorto };
}

/** Una llamada a Claude (CV-217), con la misma forma de respuesta que pedirOpenAI. */
async function pedirClaude({ modelo, aMandar, herramientas, maxTokens, json, hasta, alTexto = null }) {
  if (!claudeConectado()) return { ok: false, status: 0, error: 'Falta ANTHROPIC_API_KEY', reintentable: true, sinClave: true, usado: modelo };
  const r = await llamarClaude({ modelo, mensajes: aMandar, herramientas, maxTokens, json, hasta, alTexto });
  if (!r.ok) {
    console.warn(`[ia] Claude no respondió (${r.status || 'sin respuesta'}): ${String(r.error ?? '').slice(0, 200)}`);
    return { ...r, usado: modelo, sinRespuesta: r.status === 0 };
  }
  // Claude no quiso responder (sus filtros): se trata como una respuesta vacía, que la charla pase a una persona
  if (r.rechazo) console.warn(`[ia] Claude no respondió por sus filtros (${modelo})`);
  if (r.cortada) console.warn(`[ia] respuesta de Claude cortada por el tope de tokens (${modelo})`);
  return { ok: true, mensaje: r.mensaje, usado: modelo, consumo: r.consumo, api: 'messages', cortada: r.cortada };
}

/** Aviso al Super Admin, como mucho cada 6 horas: la IA principal falló y contestó la otra. */
function avisarCambioDeIA(principal, contesto, falla) {
  avisarAlSuperAdmin({
    tipo: 'ia_tope_general',
    titulo: `${nombreIA(principal)} no respondió: contestó ${nombreIA(contesto)}`,
    cuerpo: `La IA principal (${nombreIA(principal)}) falló${falla?.status ? ` (${falla.status})` : falla?.sinClave ? ' (falta su clave)' : ''} y contestó ${nombreIA(contesto)}, que queda de respaldo. Si pasa seguido, revisalo en Super Admin → Sistema.`,
    link: '/super/sistema',
    unaVezDesde: new Date(Date.now() - 6 * 3_600_000).toISOString(),
  }).catch(() => {});
}

// ─── La IA principal de texto (CV-217) ──────────────────────────────────────
// La elige el Super Admin (halyon_ajustes 'ia'); si nunca la eligió, la de
// IA_PROVEEDOR_TEXTO (por defecto OpenAI). Se relee cada 30 segundos.
let ajusteIA = null;
let ajusteIAHasta = 0;

export async function proveedorDeTexto(cfg = configIA()) {
  // Uno mal escrito en el servidor no se reemplaza en silencio: chat() frena antes de gastar
  const porDefecto = cfg.proveedores.texto;
  if (ajusteIA === null || Date.now() > ajusteIAHasta) {
    const { data, error } = await supabase.from('halyon_ajustes').select('valor').eq('clave', 'ia').maybeSingle();
    ajusteIA = !error && PROVEEDORES_TEXTO.includes(data?.valor?.principal) ? data.valor.principal : '';
    ajusteIAHasta = Date.now() + 30_000;
  }
  return ajusteIA || porDefecto;
}

/** El Super Admin cambia la IA principal (la otra queda de respaldo). */
export async function cambiarProveedorDeTexto(principal, user) {
  if (!PROVEEDORES_TEXTO.includes(principal)) throw Object.assign(new Error('Esa IA no existe'), { status: 400 });
  const { error } = await supabase.from('halyon_ajustes').upsert({ clave: 'ia', valor: { principal }, cambiado_por: user?.email ?? user?.uid ?? null, updated_at: new Date().toISOString() }, { onConflict: 'clave' });
  if (error) throw error;
  ajusteIA = principal;
  ajusteIAHasta = Date.now() + 30_000;
}

/** Solo pruebas: fija la IA principal sin tocar la base ('' = la de IA_PROVEEDOR_TEXTO; null = volver a leerla). */
export const _usarProveedorDeTexto = (p) => {
  ajusteIA = p;
  ajusteIAHasta = p === null ? 0 : Date.now() + 3_600_000;
};

/** Cómo están las dos IAs (para Super Admin → Sistema; sin las claves). */
export async function estadoDeLasIAs() {
  const cfg = configIA();
  const principal = await proveedorDeTexto(cfg);
  return {
    principal,
    openai: { conectada: !!process.env.OPENAI_API_KEY, modelo: cfg.modelos.normal },
    anthropic: { conectada: claudeConectado(), modelo: cfg.modelos.claude.normal, complejo: cfg.modelos.claude.complejo },
  };
}

/** Aviso al Super Admin, como mucho cada 6 horas: OpenAI está al límite y contesta el de respaldo. */
function avisarRespaldo(elegido, respaldo) {
  avisarAlSuperAdmin({
    tipo: 'ia_tope_general',
    titulo: 'La IA llegó al límite de OpenAI',
    cuerpo: `${elegido} llegó al límite de la cuenta de OpenAI (por minuto o por día) y está contestando ${respaldo}, que responde un poco más simple. Si pasa seguido, subí de nivel en OpenAI (Settings → Limits).`,
    link: '/super/sistema',
    unaVezDesde: new Date(Date.now() - 6 * 3_600_000).toISOString(),
  }).catch(() => {});
}

/** Un error de la IA ocupada o lenta, con su mensaje para la pantalla (503). */
function iaOcupada(code, mensaje) {
  const e = new Error(mensaje);
  e.code = code;
  e.status = 503;
  return e;
}

/**
 * Visión: entender una imagen (describirla, leer lo que dice o contestar algo
 * sobre ella). Revisa el tamaño antes de llamar (IA_MAX_IMAGEN_MB) y usa el
 * modelo de visión de la configuración. Devuelve el texto.
 */
export async function vision({ workspaceId, uso, imagen, mime, instruccion, pregunta = null, maxTokens = 400, json = false, simular = null }) {
  revisarArchivo('imagen', imagen?.length ?? Infinity);
  if (!/^image\/(png|jpe?g|webp|gif)$/.test(mime || '')) {
    const e = new Error('La imagen tiene que ser PNG, JPG, WEBP o GIF.');
    e.code = 'IA_FORMATO';
    e.status = 415;
    throw e;
  }
  const msg = await chat({
    workspaceId,
    uso,
    canal: null,
    tarea: 'vision',
    maxTokens,
    json,
    mensajes: [
      { role: 'system', content: instruccion },
      { role: 'user', content: [...(pregunta ? [{ type: 'text', text: pregunta }] : []), { type: 'image_url', image_url: { url: `data:${mime};base64,${imagen.toString('base64')}` } }] },
    ],
    simular,
  });
  return (msg.content || '').trim();
}

// Transcripción: el máximo sale del tamaño del archivo contado de más (como
// si fuera un audio de muy baja calidad, 1 KB por segundo). Si el proveedor
// devuelve el consumo real, se cobra eso; si no, queda el máximo.
const BYTES_POR_SEGUNDO_MIN = 1000;
const TOKENS_AUDIO_POR_SEGUNDO = 20;
const TOKENS_TEXTO_POR_SEGUNDO = 5;
// Para anotar los segundos de audio cuando el proveedor no los dice: una nota
// de voz de WhatsApp (opus) ronda los 2 KB por segundo.
const BYTES_POR_SEGUNDO_TIPICO = 2000;

/** El modelo de transcripción de la configuración. */
export const modeloTranscripcion = () => configIA().modelos.transcripcion;

/** Tokens máximos (de audio y de texto) que puede costar transcribir un archivo de ese tamaño. */
export function maximoTranscripcion(bytes, modelo = modeloTranscripcion()) {
  const segundos = Math.max(1, Math.ceil((Number(bytes) || 0) / BYTES_POR_SEGUNDO_MIN));
  const entrada = segundos * TOKENS_AUDIO_POR_SEGUNDO;
  const salida = segundos * TOKENS_TEXTO_POR_SEGUNDO;
  return { entrada, salida, usd: costo(modelo, entrada, salida) };
}

/**
 * Transcribe un audio con la reserva del cupo (AU-13). Revisa el tamaño antes
 * (IA_MAX_AUDIO_MB). Devuelve { ok, texto } o { ok: false, motivo }. Tira
 * SinCupoIA si el máximo no entra en el tope.
 */
export async function transcribir({ workspaceId, uso, archivo, bytes, nombreArchivo, simulado, demoraSimulada = 0 }) {
  revisarArchivo('audio', bytes);
  const cfg = configIA();
  if (cfg.proveedores.transcripcion !== 'openai') throw new ProveedorNoConectado('transcripcion');
  const modeloReal = cfg.modelos.transcripcion;
  const maximo = maximoTranscripcion(bytes, modeloReal);
  const modelo = iaSimulada() ? 'simulado' : modeloReal;
  const segundosEstimados = Math.max(1, Math.round((Number(bytes) || 0) / BYTES_POR_SEGUNDO_TIPICO));
  // Reserva el máximo antes de llamar: si no entra en el tope, tira SinCupoIA y no se llama
  const reserva = await reservarCupo({ workspaceId, uso, canal: null, maximo: maximo.usd, modelo, tarea: 'transcripcion' });
  const t0 = Date.now();
  if (iaSimulada()) {
    if (demoraSimulada) await new Promise((ok) => setTimeout(ok, demoraSimulada));
    await liquidarReserva(reserva, { workspaceId, uso, modelo, segundos: segundosEstimados, ms: Date.now() - t0 });
    return { ok: true, texto: simulado };
  }
  let d;
  try {
    d = await transcribirOpenAI({ archivo, nombreArchivo, modelo: modeloReal });
  } catch (err) {
    // Sin respuesta: no se sabe si cobró; queda el máximo reservado
    console.warn('[audios] sin respuesta de OpenAI:', err.message);
    return { ok: false, motivo: 'error_ia' };
  }
  if (!d.ok) {
    // El proveedor dijo que no: no cobra, la reserva queda en cero
    await liquidarReserva(reserva, { workspaceId, uso, modelo, ms: Date.now() - t0, ok: false, error: d.error });
    return { ok: false, motivo: 'error_ia' };
  }
  // Con el consumo que dice el proveedor; si no lo dice, el máximo (nunca de menos)
  const gasto = d.entrada != null ? { entrada: d.entrada, salida: d.salida ?? 0 } : d.segundos ? { segundos: d.segundos } : { entrada: maximo.entrada, salida: maximo.salida };
  await liquidarReserva(reserva, { workspaceId, uso, modelo, segundos: d.segundos ?? segundosEstimados, ...gasto, ms: Date.now() - t0 });
  return { ok: true, texto: d.texto };
}

/** Tope de caracteres de una respuesta en audio (unos 3 minutos). */
export const VOZ_MAX_CARACTERES = 2500;
// Unos 15 caracteres por segundo hablado
const CARACTERES_POR_SEGUNDO = 15;

/**
 * Voz: texto a audio (mp3). Todavía no lo usa ninguna pantalla (las
 * respuestas en audio van después y opcionales), pero ya pasa por el cupo,
 * el registro y los topes. Devuelve { ok, audio: Buffer } o { ok: false, motivo }.
 */
export async function voz({ workspaceId, uso, texto, vozElegida = 'coral' }) {
  const t = String(texto || '').trim();
  if (!t) return { ok: false, motivo: 'sin_texto' };
  if (t.length > VOZ_MAX_CARACTERES) return { ok: false, motivo: 'texto_muy_largo' };
  const cfg = configIA();
  if (cfg.proveedores.voz !== 'openai') throw new ProveedorNoConectado('voz');
  const modeloReal = cfg.modelos.voz;
  const segundos = Math.max(1, Math.ceil(t.length / CARACTERES_POR_SEGUNDO));
  const porMinuto = capacidadesDe(modeloReal).porMinuto ?? 0.03;
  // Máximo: el doble de lo estimado por minuto (nunca de menos)
  const reserva = await reservarCupo({ workspaceId, uso, canal: null, maximo: (segundos / 60) * porMinuto * 2, modelo: iaSimulada() ? 'simulado' : modeloReal, tarea: 'voz' });
  const t0 = Date.now();
  if (iaSimulada()) {
    await liquidarReserva(reserva, { workspaceId, uso, modelo: 'simulado', segundos, ms: Date.now() - t0 });
    return { ok: true, audio: Buffer.from('audio simulado'), segundos };
  }
  let r;
  try {
    r = await hablar({ texto: t, voz: vozElegida, modelo: modeloReal });
  } catch (err) {
    console.warn('[voz] sin respuesta de OpenAI:', err.message);
    return { ok: false, motivo: 'error_ia' };
  }
  if (!r.ok) {
    await liquidarReserva(reserva, { workspaceId, uso, modelo: modeloReal, ms: Date.now() - t0, ok: false, error: r.error });
    return { ok: false, motivo: 'error_ia' };
  }
  await liquidarReserva(reserva, { workspaceId, uso, modelo: modeloReal, segundos, ms: Date.now() - t0 });
  return { ok: true, audio: r.audio, segundos };
}

/** Herramienta en formato OpenAI. */
export function herramienta(nombre, descripcion, propiedades, requeridas = []) {
  return {
    type: 'function',
    function: {
      name: nombre,
      description: descripcion,
      parameters: { type: 'object', properties: propiedades, required: requeridas, additionalProperties: false },
    },
  };
}
