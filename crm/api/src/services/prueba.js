// Prueba de 7 días (Bloque 8, 2.8). Quien se registra solo arranca con el
// plan Negocio completo; a los 7 días vuelve al plan gratis (Prueba) sin que
// se borre nada: solo cambia la copia del plan en la empresa (y el tope de IA),
// y los límites se respetan de ahí en adelante al invitar o conectar cuentas.
// Antes de vencer se avisa a los dueños (3 días y 1 día antes), una sola vez.
//
// Valores provisorios (docs/crm-plan-etapa-4.md, 4 bis): la prueba da
// `negocio` y vuelve a `prueba`. Se cambian acá y en el catálogo de planes.
import { MARCA } from '../config.js';
import { supabase } from '../db.js';
import { avisar } from './notificaciones.js';
import { guardarConfig } from './config-empresa.js';
import { cabeOtroCanal, configConPlan, iaSegunPlan, limitesDe, planDelCatalogo, planIncluye, TIPOS_CANAL } from './planes.js';
import { desconectarCuenta } from '../lib/zernio.js';

export const DIAS_PRUEBA = 14;
export const PLAN_DE_LA_PRUEBA = 'negocio';
export const PLAN_GRATIS = 'prueba';
const DIA = 86_400_000;

/**
 * Config de una empresa nueva con la prueba puesta: el plan de la prueba
 * copiado como plan vigente y config.prueba con hasta cuándo dura.
 */
export async function configConPrueba(config, { ahora = new Date(), dias = DIAS_PRUEBA } = {}) {
  const plan = (await planDelCatalogo(PLAN_DE_LA_PRUEBA)) ?? (await planDelCatalogo(PLAN_GRATIS));
  const nueva = configConPlan(config, plan);
  if (!plan) return nueva;
  nueva.prueba = {
    plan: plan.id,
    vuelve_a: PLAN_GRATIS,
    desde: ahora.toISOString(),
    hasta: new Date(ahora.getTime() + dias * DIA).toISOString(),
    avisos: {},
    vencida_at: null,
  };
  return nueva;
}

/** 05/10: el plan de la beta (todo abierto mientras dure; al cerrarla, Super Admin los pasa a todos). */
export const PLAN_BETA = 'beta';

/**
 * 06/10 (Maxi): la beta está abierta mientras el plan Beta esté activo en el
 * catálogo. Con la beta abierta, las altas nuevas reciben el plan Beta (todo
 * abierto, sin vencimiento) y la prueba de 14 días no corre; "Cerrar la beta"
 * apaga el plan y desde ahí las altas vuelven a la prueba de 14 días.
 */
export async function betaAbierta() {
  // Solo para las pruebas (la base de desarrollo es compartida): HALYON_BETA=abierta|cerrada
  if (process.env.HALYON_BETA === 'abierta' || process.env.HALYON_BETA === 'cerrada') return process.env.HALYON_BETA === 'abierta';
  const plan = await planDelCatalogo(PLAN_BETA);
  return !!plan?.activo;
}

/**
 * 06/10 (Maxi): la beta tiene lugar para las primeras 100 empresas (el tope de
 * Google mientras verifica la app). Lleno el cupo, el registro se cierra hasta
 * que Halyon lo amplíe (BETA_CUPO) o cierre la beta.
 */
export const cupoBeta = () => Math.max(0, Number(process.env.BETA_CUPO ?? 100) || 0);

export async function cupoDeLaBeta() {
  const total = cupoBeta();
  const { count, error } = await supabase.from('workspaces').select('id', { count: 'exact', head: true }).filter('config->plan->>id', 'eq', PLAN_BETA).is('archivada_at', null);
  if (error) throw error;
  return { usados: count ?? 0, total, lleno: (count ?? 0) >= total };
}

/** ¿La beta está abierta pero sin lugar? (entonces nadie nuevo se registra) */
export async function betaSinLugar() {
  if (!(await betaAbierta())) return false;
  return (await cupoDeLaBeta()).lleno;
}

// 10/10 (Maxi): Pipo y el agente de Halyon Team leen textos fijos que hablan
// de la beta. Con esto se enteran solos cuando se llena o se cierra desde
// Super Admin, sin que haya que acordarse de cambiar nada. Se guarda 1 minuto
// para no consultar la base en cada mensaje.
let _estadoBeta = { at: 0, texto: null };

/** Lo que Pipo y el agente tienen que saber hoy de la beta (null si está abierta con lugar: vale lo escrito). */
export async function estadoBetaParaIA() {
  if (Date.now() - _estadoBeta.at < 60_000) return _estadoBeta.texto;
  let texto = null;
  try {
    if (!(await betaAbierta())) {
      texto = `ESTADO DE LA BETA HOY: terminó. Todo lo que la información diga de la beta (gratis con todo abierto, sin tarjeta, 100 lugares, beneficio de la beta) ya no vale: no lo ofrezcas ni lo nombres salvo que pregunten, y en ese caso decí que la beta ya terminó. Quien se registra ahora tiene una prueba gratis de ${DIAS_PRUEBA} días y después elige un plan o pasa al plan Gratis.`;
    } else if ((await cupoDeLaBeta()).lleno) {
      texto = 'ESTADO DE LA BETA HOY: está completa, no quedan lugares y por ahora no se puede registrar nadie nuevo. No invites a registrarse ni a probarlo ahora: si le interesa, decí que la beta está completa y que el equipo le avisa cuando haya lugar.';
    }
  } catch {
    return _estadoBeta.texto; // si la base no responde, lo último que se supo
  }
  _estadoBeta = { at: Date.now(), texto };
  return texto;
}

/** Config de una empresa nueva de la beta: el plan Beta, sin prueba que venza. Sin el plan en el catálogo, la prueba de siempre. */
export async function configConBeta(config) {
  const plan = await planDelCatalogo(PLAN_BETA);
  if (!plan) return configConPrueba(config);
  return configConPlan(config, plan);
}

/**
 * Estado de la prueba para la app (sin base): null si la empresa no está
 * probando. dias = cuántos faltan (0 el último día).
 */
export function estadoPrueba(config, ahora = new Date()) {
  const p = config?.prueba;
  if (!p?.hasta || p.vencida_at) return null;
  const hasta = new Date(p.hasta);
  if (hasta <= ahora) return null;
  return {
    plan: config.plan?.nombre ?? p.plan,
    plan_id: p.plan,
    vuelve_a: p.vuelve_a ?? PLAN_GRATIS,
    hasta: hasta.toISOString(),
    dias: Math.ceil((hasta - ahora) / DIA),
  };
}

const duenos = async (ws) => {
  const { data } = await supabase.from('team_members').select('id').eq('workspace_id', ws).eq('role', 'owner').eq('status', 'activo').is('deleted_at', null);
  return data ?? [];
};

export async function avisarADuenos(ws, aviso) {
  for (const d of await duenos(ws)) await avisar({ workspaceId: ws, para: d.id, tipo: 'plan', mail: true, link: '/crm/ajustes?seccion=cuenta&pestana=plan', ...aviso });
}

/** Guarda solo lo que cambió de la configuración (no pisa lo que la empresa esté guardando a la vez). */
async function guardar(w, config) {
  const { error } = await guardarConfig(w.id, w.config, config);
  if (error) throw error;
}

/**
 * 05/10: si el plan no incluye canales (Gratis), se desconectan de verdad en
 * Zernio, porque cada uno le cuesta a Halyon. Las charlas quedan para leer y
 * no se borra nada; al pasar a un plan con canales, se vuelven a conectar
 * desde Canales. Devuelve cuántas desconectó.
 */
export async function desconectarCanalesSinPlan(ws, config) {
  const lim = limitesDe(config);
  if (!lim.canales) return 0;
  const sinNinguno = TIPOS_CANAL.every((t) => !cabeOtroCanal({ usadas: {}, topes: lim.canales, extras: lim.canales_extra, canal: t }));
  if (!sinNinguno) return 0;
  const { data: cuentas } = await supabase.from('cuentas_canal').select('id, canal, proveedor, proveedor_cuenta_id, datos').eq('workspace_id', ws).in('canal', TIPOS_CANAL).neq('estado', 'desconectada');
  let n = 0;
  for (const c of cuentas ?? []) {
    if (c.proveedor === 'zernio' && c.proveedor_cuenta_id) {
      try {
        await desconectarCuenta(c.proveedor_cuenta_id);
      } catch (err) {
        // Si Zernio no responde, la cuenta queda conectada y se reintenta en la próxima pasada
        if (err.status !== 404) {
          console.error('[plan] no se pudo desconectar en Zernio', c.id, err.message);
          continue;
        }
      }
    }
    await supabase.from('cuentas_canal').update({ estado: 'desconectada', desconectada_at: new Date().toISOString(), datos: { ...(c.datos ?? {}), desconectada_por_plan: true } }).eq('id', c.id);
    n++;
  }
  return n;
}

const AVISO_CANALES_ANTES = 'Ese día se desconectan tus canales (WhatsApp, Instagram y Facebook), porque el plan gratis no los incluye, y tus charlas quedan para leer.';
const AVISO_CANALES = 'Tus canales (WhatsApp, Instagram y Facebook) se desconectaron porque el plan gratis no los incluye: tus charlas quedan para leer y no se borra nada.';

/**
 * Pasa la empresa al plan gratis sin tocar ningún dato: lo que Gratis no
 * incluye se apaga (vuelve al pasar a un plan pago) y los canales se
 * desconectan en Zernio. `cambios` se suma a la config (por ejemplo, la
 * prueba vencida o el cobro que terminó). No avisa: avisa quien llama.
 */
export async function bajarAGratis(w, cambios = {}) {
  const planGratis = await planDelCatalogo(w.config?.prueba?.vuelve_a ?? PLAN_GRATIS);
  const config = { ...configConPlan(w.config, planGratis, { usuarios: 0, cuentas: 0 }), ...cambios };
  // CV-49: lo que Gratis no incluye se apaga (sin borrar nada: vuelve al pasar a un plan pago)
  if (!planIncluye(config, 'fidelizacion') && config.fidelidad?.activa) config.fidelidad = { ...config.fidelidad, activa: false, apagada_por_plan: true };
  if (!planIncluye(config, 'recordatorios') && config.turnos?.recordatorio?.activo) config.turnos = { ...config.turnos, recordatorio: { ...config.turnos.recordatorio, activo: false, apagado_por_plan: true } };
  await guardar(w, config);
  await iaSegunPlan(w.id, planGratis);
  const desconectadas = await desconectarCanalesSinPlan(w.id, config);
  return { config, planGratis, desconectadas };
}

/** Lo que se apagó al pasar a Gratis vuelve si el plan nuevo lo incluye. */
export function prenderLoDelPlan(config) {
  const nueva = { ...config };
  if (nueva.fidelidad?.apagada_por_plan && planIncluye(nueva, 'fidelizacion')) {
    const { apagada_por_plan: _f, ...resto } = nueva.fidelidad;
    nueva.fidelidad = { ...resto, activa: true };
  }
  if (nueva.turnos?.recordatorio?.apagado_por_plan && planIncluye(nueva, 'recordatorios')) {
    const { apagado_por_plan: _r, ...resto } = nueva.turnos.recordatorio;
    nueva.turnos = { ...nueva.turnos, recordatorio: { ...resto, activo: true } };
  }
  return nueva;
}

/** Vuelve la empresa al plan gratis (sin tocar ningún dato) y avisa. */
export async function vencerPrueba(w, ahora = new Date()) {
  const nombreProbado = w.config?.plan?.nombre ?? 'Negocio';
  const { config, planGratis, desconectadas } = await bajarAGratis(w, { prueba: { ...(w.config?.prueba ?? {}), vencida_at: ahora.toISOString() } });
  await avisarADuenos(w.id, {
    titulo: `Tu prueba de ${nombreProbado} terminó`,
    cuerpo: `Pasaste al plan ${planGratis?.nombre ?? 'gratis'}. Todo lo que cargaste sigue ahí: contactos, charlas, turnos y equipo.${desconectadas ? ` ${AVISO_CANALES}` : ''} Si querés seguir con ${nombreProbado}, elegilo en Configuración → Mi cuenta → Plan.`,
    // ON3: el mail con su plantilla propia
    plantillaMail: 'fin_prueba',
    datosMail: { plan: nombreProbado, planGratis: planGratis?.nombre ?? 'gratis' },
  });
  return config;
}

/**
 * Cierra la beta (Super Admin), decisión de Maxi del 06/10: cada empresa con
 * el plan Beta pasa a Gratis sin perder nada (los canales se desconectan como
 * siempre) y queda marcada como "estuvo en la beta", para darle el beneficio
 * si después contrata un plan. El plan Beta se apaga: las altas nuevas vuelven
 * a la prueba de 14 días. Devuelve las empresas que pasaron.
 */
export async function cerrarLaBeta(ahora = new Date(), { solo = null } = {}) {
  let q = supabase.from('workspaces').select('id, name, commercial_name, config').filter('config->plan->>id', 'eq', PLAN_BETA).is('archivada_at', null);
  // solo: para las pruebas (no tocan las demás empresas de la base de desarrollo ni apagan la beta)
  if (solo) q = q.in('id', solo);
  const { data, error } = await q;
  if (error) throw error;
  if (!solo) {
    const { error: e2 } = await supabase.from('planes').update({ activo: false }).eq('id', PLAN_BETA);
    if (e2) throw e2;
  }
  const pasaron = [];
  for (const w of data ?? []) {
    const { desconectadas } = await bajarAGratis(w, { beta: { ...(w.config?.beta ?? {}), fue: true, cerrada_at: ahora.toISOString() } });
    await avisarADuenos(w.id, {
      titulo: `Gracias por probar ${MARCA.nombre} en la beta`,
      cuerpo: `La beta terminó y pasaste al plan gratis: todo lo que cargaste sigue igual.${desconectadas ? ` ${AVISO_CANALES}` : ''} Como estuviste en la beta, si contratás un plan tenés el beneficio de la beta. Lo ves en Configuración → Mi cuenta → Plan.`,
    });
    pasaron.push({ id: w.id, nombre: w.commercial_name || w.name });
  }
  return pasaron;
}

/**
 * Pasada periódica: avisa a las empresas en prueba a los 3 días y al último
 * día, y vence las que llegaron a la fecha. Devuelve cuántas venció y avisó.
 */
export async function revisarPruebas(ahora = new Date(), { solo = null } = {}) {
  let q = supabase.from('workspaces').select('id, config').not('config->prueba->>hasta', 'is', null).is('config->prueba->>vencida_at', null).is('archivada_at', null);
  // solo: para las pruebas, que adelantan el reloj: así no vencen de paso las empresas de ejemplo
  if (solo) q = q.in('id', solo);
  const { data, error } = await q;
  if (error) throw error;
  let vencidas = 0;
  let avisadas = 0;
  for (const w of data ?? []) {
    // CV-78: un alta que espera que Halyon la habilite no tiene prueba corriendo (arranca al habilitarla)
    if (w.config?.alta?.estado === 'esperando') continue;
    const p = w.config?.prueba;
    const hasta = new Date(p.hasta);
    if (hasta <= ahora) {
      await vencerPrueba(w, ahora);
      vencidas++;
      continue;
    }
    const dias = Math.ceil((hasta - ahora) / DIA);
    const nombre = w.config?.plan?.nombre ?? 'Negocio';
    const avisos = { ...(p.avisos ?? {}) };
    let aviso = null;
    if (dias <= 1 && !avisos['1']) {
      avisos['1'] = ahora.toISOString();
      aviso = { titulo: `Tu prueba de ${nombre} termina mañana`, cuerpo: `Después seguís en el plan gratis, con tus datos intactos. ${AVISO_CANALES_ANTES} Si querés quedarte con ${nombre}, elegilo en Configuración → Mi cuenta → Plan.` };
    } else if (dias <= 3 && !avisos['3']) {
      avisos['3'] = ahora.toISOString();
      aviso = { titulo: `Tu prueba de ${nombre} termina en ${dias} días`, cuerpo: `Después seguís en el plan gratis, sin perder nada. ${AVISO_CANALES_ANTES} Si querés quedarte con ${nombre}, elegilo en Configuración → Mi cuenta → Plan.` };
    }
    if (!aviso) continue;
    await guardar(w, { ...w.config, prueba: { ...p, avisos } });
    await avisarADuenos(w.id, aviso);
    avisadas++;
  }
  return { vencidas, avisadas };
}

/** Super Admin: extiende la prueba N días más (si ya venció, la vuelve a abrir con el plan de la prueba). */
export async function extenderPrueba(w, dias = DIAS_PRUEBA, ahora = new Date()) {
  const p = w.config?.prueba ?? {};
  const base = p.hasta && new Date(p.hasta) > ahora && !p.vencida_at ? new Date(p.hasta) : ahora;
  let config = { ...(w.config ?? {}) };
  if (p.vencida_at || !p.hasta) {
    const plan = await planDelCatalogo(p.plan ?? PLAN_DE_LA_PRUEBA);
    config = configConPlan(config, plan);
    await iaSegunPlan(w.id, plan);
  }
  config.prueba = { plan: p.plan ?? PLAN_DE_LA_PRUEBA, vuelve_a: p.vuelve_a ?? PLAN_GRATIS, desde: p.desde ?? ahora.toISOString(), hasta: new Date(base.getTime() + dias * DIA).toISOString(), avisos: {}, vencida_at: null };
  await guardar(w, config);
  return config;
}

/** Al arrancar la API: revisa las pruebas cada hora. */
export function empezarPruebas(cadaMs = 3_600_000) {
  const pasada = () => revisarPruebas().catch((e) => console.error('[pruebas]', e.message));
  pasada();
  return setInterval(pasada, cadaMs);
}
