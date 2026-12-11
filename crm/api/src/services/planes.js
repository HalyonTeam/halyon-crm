// Catálogo de planes (SA-5). Los planes viven en la tabla `planes`; cada
// empresa guarda una copia en workspaces.config.plan con el id del plan, así
// lo que ya leía config.plan (personas, IA, Mi plan) sigue andando. Cuando el
// Super Admin cambia un plan del catálogo, se actualiza la copia de todas las
// empresas que lo tienen.
import { MARCA } from '../config.js';
import { supabase } from '../db.js';
import { olvidarCupo } from './ia.js';
import { guardarConfig } from './config-empresa.js';
import { PLAN_DUENO } from './planes-beta.js';
import { z } from '../lib/validar.js';

const CAMPOS_VIEJOS = 'id, nombre, descripcion, precio_ars, usuarios, cuentas_por_canal, ia_usd_mes, incluye, agregados, orden, activo';
// CV-48: con el precio en dólares (migración 0053); CV-49: con las funciones
// y el tope de contactos (0055). Sin las columnas, se leen las de antes.
const CAMPOS_0053 = `${CAMPOS_VIEJOS}, precio_usd`;
const CAMPOS_0055 = `${CAMPOS_0053}, funciones, contactos_max`;
// 05/10: los topes de canales por tipo y en total, y el precio del canal extra (0059)
const CAMPOS_0059 = `${CAMPOS_0055}, canales, canal_extra_usd`;
// CV-193: lo que sale sumar el POS (0091)
const CAMPOS = `${CAMPOS_0059}, pos_extra_usd`;
const conCampos = async (armar) => {
  for (const campos of [CAMPOS, CAMPOS_0059, CAMPOS_0055, CAMPOS_0053, CAMPOS_VIEJOS]) {
    const r = await armar(campos);
    if (r.error?.code !== '42703') return r;
  }
  return armar(CAMPOS_VIEJOS);
};

/** Soporte de Halyon: por mail (decisión de Maxi, 29/09). El WhatsApp de Halyon es para ventas. */
/** El mail de soporte (sale de la marca, ON6). */
export const MAIL_SOPORTE = MARCA.soporte;

/**
 * El mensaje de "plan lleno", igual en la API y en la pantalla (la app tiene
 * la misma función en lib/ayuda.ts). que: 'cuenta' (de un canal) o 'persona'.
 */
export function textoPlanLleno({ maximo, que = 'cuenta', canal = null }) {
  const n = Number(maximo) || 0;
  const uno = n === 1;
  const cosa = que === 'persona' ? (uno ? 'persona' : 'personas') : `${uno ? 'cuenta' : 'cuentas'}${canal ? ` de ${canal}` : ''}`;
  const estan = que === 'persona' ? (uno ? 'ya está' : 'ya están todas') : uno ? 'ya está conectada' : 'ya están todas';
  return `Tu plan incluye ${n} ${cosa} y ${estan}. Para sumar ${que === 'persona' ? 'más' : 'otra'}, escribinos a ${MAIL_SOPORTE}.`;
}

export async function listarPlanes({ soloActivos = false } = {}) {
  const { data, error } = await conCampos((campos) => {
    let q = supabase.from('planes').select(campos).order('orden').order('nombre');
    if (soloActivos) q = q.eq('activo', true);
    return q;
  });
  if (error) throw error;
  return (data ?? []).map(normalizar);
}

export async function planDelCatalogo(id) {
  const { data, error } = await conCampos((campos) => supabase.from('planes').select(campos).eq('id', id).maybeSingle());
  if (error) throw error;
  return data ? normalizar(data) : null;
}

function normalizar(p) {
  const n = (v) => (v === null || v === undefined ? null : Number(v));
  return { ...p, precio_ars: n(p.precio_ars), precio_usd: n(p.precio_usd), ia_usd_mes: n(p.ia_usd_mes), usuarios: n(p.usuarios), cuentas_por_canal: n(p.cuentas_por_canal), contactos_max: n(p.contactos_max), canales: p.canales ?? null, canal_extra_usd: n(p.canal_extra_usd), pos_extra_usd: n(p.pos_extra_usd), funciones: p.funciones ?? {}, incluye: p.incluye ?? [], agregados: p.agregados ?? [] };
}

// Plan "Dueño" y plan "Beta" (B3): viven en planes-beta.js, sin dependencias,
// para que el script de la base use los mismos valores.
export { PLAN_DUENO, PLANES_BETA } from './planes-beta.js';

/** ¿Es la empresa del dueño (tiene el plan Dueño)? */
export const esEmpresaDelDueno = (config) => config?.plan?.id === PLAN_DUENO;

/** Lo que se copia a la empresa (config.plan) desde el catálogo, con sus extras. */
export function copiaDelPlan(p, extras = null) {
  return {
    ...(p.id === PLAN_DUENO ? { ilimitado: true } : {}),
    id: p.id,
    nombre: p.nombre,
    precio_ars: p.precio_ars,
    precio_usd: p.precio_usd ?? null,
    usuarios: p.usuarios,
    cuentas_por_canal: p.cuentas_por_canal,
    ia_usd_mes: p.ia_usd_mes,
    // CV-49: lo que el plan no incluye (en false) y el tope de contactos
    ...(p.funciones && Object.keys(p.funciones).length ? { funciones: p.funciones } : {}),
    ...(typeof p.contactos_max === 'number' ? { contactos_max: p.contactos_max } : {}),
    // 05/10: canales por tipo y en total, y lo que sale uno de más
    ...(p.canales ? { canales: p.canales } : {}),
    ...(typeof p.canal_extra_usd === 'number' ? { canal_extra_usd: p.canal_extra_usd } : {}),
    // CV-193: lo que sale el POS si el plan no lo trae, y si la empresa lo sumó
    ...(typeof p.pos_extra_usd === 'number' ? { pos_extra_usd: p.pos_extra_usd } : {}),
    extras: { usuarios: extras?.usuarios ?? 0, cuentas: extras?.cuentas ?? 0, ...(extras?.pos ? { pos: true } : {}) },
  };
}

/** CV-49: lo que cada función es, para los mensajes ("Tu plan no incluye…"). */
export const NOMBRE_FUNCION = {
  ia: 'el agente con IA ni Pipo',
  chats: 'los chats de WhatsApp, Instagram y Facebook',
  facebook: 'Facebook',
  fidelizacion: 'la fidelización',
  recordatorios: 'los recordatorios automáticos',
  casilla_mail: 'conectar una casilla de mail',
  google_calendar: 'Google Calendar',
  varios_atienden: 'más de una persona que atiende',
  // CV-193: Pedidos en los planes
  pedidos_completo: 'Pedidos completo (tienda con carrito, avisos automáticos, el agente toma pedidos y variantes)',
  pos: 'el POS',
  cuenta_corriente: 'la cuenta corriente de clientes',
};

/** CV-71: las funciones que se prenden y apagan por plan, en el orden en que se muestran. */
export const FUNCIONES_PLAN = ['ia', 'chats', 'facebook', 'fidelizacion', 'recordatorios', 'casilla_mail', 'google_calendar', 'varios_atienden', 'pedidos_completo', 'pos', 'cuenta_corriente'];

/** CV-71: el plan Personalizado, armado a medida para una empresa (por ejemplo, para tener dos rubros). */
export const PLAN_A_MEDIDA = 'a-medida';

/** CV-71: ¿esta empresa puede tener más de un rubro? Solo con el plan Personalizado (o la de Halyon). */
export const puedeVariosRubros = (config) => [PLAN_A_MEDIDA, PLAN_DUENO].includes(config?.plan?.id) || !config?.plan?.id;

const LINEA_FUNCION = {
  ia: 'Agente con IA y Pipo',
  chats: 'Chats de WhatsApp, Instagram y Facebook',
  facebook: 'Facebook e Instagram',
  fidelizacion: 'Fidelización y gift cards',
  recordatorios: 'Recordatorios automáticos',
  casilla_mail: 'Casilla de mail conectada',
  google_calendar: 'Google Calendar',
  varios_atienden: 'Varias personas que atienden',
  pedidos_completo: 'Pedidos completo: tienda con carrito, avisos y el agente toma pedidos',
  pos: 'POS (caja de mostrador y mesas)',
  cuenta_corriente: 'Cuenta corriente de clientes',
};

/**
 * CV-71: "Qué incluye" se arma solo con los topes y las funciones, así lo que
 * se muestra es siempre lo que el plan hace.
 */
export function incluyeDe(p) {
  const n = (v, uno, varios) => (typeof v === 'number' ? `${v} ${v === 1 ? uno : varios}` : null);
  const lineas = [
    typeof p.usuarios === 'number' ? n(p.usuarios, 'persona', 'personas') : 'Personas sin tope',
    p.canales ? textoCanalesDelPlan(topesDeCanales(p)) : typeof p.cuentas_por_canal === 'number' ? `${n(p.cuentas_por_canal, 'cuenta', 'cuentas')} por canal` : 'Cuentas por canal sin tope',
    ...(typeof p.canal_extra_usd === 'number' ? [`Canal extra: US$ ${p.canal_extra_usd} por mes`] : []),
    typeof p.contactos_max === 'number' ? `Hasta ${p.contactos_max.toLocaleString('es-AR')} contactos cargados a mano` : 'Contactos sin tope',
  ];
  const f = p.funciones ?? {};
  // Con los canales del plan, "Facebook e Instagram" ya está dicho arriba
  for (const k of FUNCIONES_PLAN) if (f[k] !== false && !((k === 'facebook' || k === 'chats') && p.canales)) lineas.push(LINEA_FUNCION[k]); // 08/10: con canales, la línea de canales ya dice cuáles (sin "Chats de WhatsApp, Instagram y Facebook" en Inicial) // Maxi (06/10): el tope de IA en dólares no se muestra
  // CV-193: sin Pedidos completo, el básico (el menú manda el pedido a su WhatsApp); sin POS, lo que sale sumarlo
  if (f.pedidos_completo === false) lineas.push('Pedidos básico: el menú público manda el pedido a tu WhatsApp');
  if (f.pos === false && typeof p.pos_extra_usd === 'number') lineas.push(`POS extra: US$ ${p.pos_extra_usd} por mes`);
  return lineas;
}

/** CV-49: ¿el plan de la empresa incluye esta función? (lo que no está marcado en false, sí) */
export function planIncluye(config, funcion) {
  if (esEmpresaDelDueno(config)) return true;
  // CV-193: el POS sumado como extra
  if (funcion === 'pos' && config?.plan?.extras?.pos) return true;
  return config?.plan?.funciones?.[funcion] !== false;
}

/** 05/10: desde qué plan viene cada función (lo que no está, desde el Inicial). */
// 08/10 (Maxi): Facebook entra desde Inicial (1 canal a elección entre los tres)
const DESDE_PLAN = { fidelizacion: 'Negocio', pos: 'Negocio (o como extra en Inicial)', cuenta_corriente: 'Pro' };

/** El mensaje cuando el plan no incluye algo (igual en todos lados). */
export function textoNoIncluye(funcion) {
  return `Tu plan no incluye ${NOMBRE_FUNCION[funcion] ?? 'esto'}. Lo tenés desde el plan ${DESDE_PLAN[funcion] ?? 'Inicial'}: escribinos a ${MAIL_SOPORTE} o mirá Configuración → Mi cuenta → Plan.`;
}

/**
 * 10/10 (Maxi): lo que Pipo tiene que saber del plan de la empresa para no
 * ofrecer ni preparar algo que no incluye. Vacío si incluye todo (la de Halyon,
 * la beta o un plan sin recortes).
 */
export function planParaPipo(config) {
  if (esEmpresaDelDueno(config)) return '';
  const falta = FUNCIONES_PLAN.filter((f) => !planIncluye(config, f));
  if (!falta.length) return '';
  const nombre = config?.plan?.nombre ? `el plan ${config.plan.nombre}` : 'su plan';
  return `La empresa tiene ${nombre}, que no incluye: ${falta.map((f) => `${NOMBRE_FUNCION[f]?.replace(/ ni Pipo$/, '')} (desde el plan ${DESDE_PLAN[f] ?? 'Inicial'})`).join('; ')}. Si te piden algo de eso, no lo ofrezcas ni lo prepares: decí en una frase que su plan no lo incluye, desde qué plan viene y que se suma desde Configuración → Mi cuenta → Plan (lo ve el dueño).`;
}

/** Corta el pedido con 403 si el plan no incluye la función. Devuelve true si cortó. */
export async function noIncluido(res, json, workspaceId, funcion) {
  const { data: w } = await supabase.from('workspaces').select('config').eq('id', workspaceId).maybeSingle();
  if (planIncluye(w?.config, funcion)) return false;
  json(res, 403, { ok: false, code: 'plan_no_incluye', funcion, error: textoNoIncluye(funcion) });
  return true;
}

/**
 * CV-49: ¿puede sumar otra persona en "Quiénes atienden"? Con un plan sin
 * "varios_atienden" (Gratis) entra una sola. Devuelve el mensaje si no puede.
 */
export async function lugarParaOtroQueAtiende(workspaceId, config) {
  if (planIncluye(config, 'varios_atienden')) return null;
  const { count } = await supabase.from('staff_members').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).eq('active', true).is('deleted_at', null);
  return (count ?? 0) >= 1 ? textoNoIncluye('varios_atienden') : null;
}

/**
 * CV-49: cuántos contactos más puede cargar a mano o importar (null = sin
 * tope). Los que entran solos por un mensaje no cuentan para frenar.
 */
export async function contactosQueEntran(workspaceId) {
  const { data: w } = await supabase.from('workspaces').select('config').eq('id', workspaceId).maybeSingle();
  const max = esEmpresaDelDueno(w?.config) ? null : w?.config?.plan?.contactos_max;
  if (typeof max !== 'number') return null;
  const { count } = await supabase.from('contacts').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).is('deleted_at', null);
  return Math.max(0, max - (count ?? 0));
}

export const textoTopeContactos = (max) => `Tu plan incluye hasta ${max} contactos cargados a mano. Los que te escriben siguen entrando solos. Para cargar más, pasate al plan Inicial: escribinos a ${MAIL_SOPORTE}.`;

/** CV-49: la IA de la empresa sigue al plan (sin IA en Gratis; con IA al pasar a uno que la incluye). */
export async function iaSegunPlan(workspaceId, plan) {
  if (!plan) return;
  await supabase.from('workspaces').update({ ai_features_enabled: plan.funciones?.ia !== false }).eq('id', workspaceId);
}

/**
 * Los límites que valen para una empresa: los del plan más sus extras.
 * null = sin límite. Un plan cargado a mano (sin id) no limita cuentas.
 * canales: los topes por tipo y en total (topesDeCanales); canales_extra: los
 * que cargó Super Admin (sirven para cualquier tipo).
 */
export function limitesDe(config) {
  const p = config?.plan;
  if (!p || esEmpresaDelDueno(config)) return { usuarios: null, cuentas_por_canal: null, canales: null, canales_extra: 0, canal_extra_usd: null };
  const extras = p.extras ?? {};
  const mas = (base, extra) => (typeof base === 'number' ? base + (Number(extra) || 0) : null);
  return {
    usuarios: mas(p.usuarios, extras.usuarios),
    cuentas_por_canal: mas(p.cuentas_por_canal, extras.cuentas),
    canales: topesDeCanales(p),
    canales_extra: Number(extras.cuentas) || 0,
    canal_extra_usd: typeof p.canal_extra_usd === 'number' ? p.canal_extra_usd : null,
  };
}

// ─── Canales del plan (05/10) ─────────────────────────────────────────────────
// Cada canal le cuesta a Halyon (Zernio), así que el plan dice cuántos entran
// de cada tipo y en total. Los canales extra (Super Admin) cubren los que
// pasan esos topes, de cualquier tipo.

export const TIPOS_CANAL = ['whatsapp', 'instagram', 'facebook'];

/** Lo que se puede guardar en planes.canales (Super Admin). */
const topeCanal = z.number().int().min(0).max(50).nullable();
export const esquemaCanales = z.object({ whatsapp: topeCanal, instagram: topeCanal, facebook: topeCanal, total: topeCanal.optional().default(null) }).strict();
const NOMBRE_TIPO = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook' };

/** Los topes del plan { whatsapp, instagram, facebook, total } (null = sin tope). Sin `canales`, vale cuentas_por_canal. */
export function topesDeCanales(plan) {
  const n = (v) => (typeof v === 'number' ? v : v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null);
  if (plan?.canales && typeof plan.canales === 'object') {
    const c = plan.canales;
    return { whatsapp: n(c.whatsapp), instagram: n(c.instagram), facebook: n(c.facebook), total: n(c.total) };
  }
  const x = typeof plan?.cuentas_por_canal === 'number' ? plan.cuentas_por_canal : null;
  return { whatsapp: x, instagram: x, facebook: x, total: null };
}

/** Cuántas cuentas pasan lo que incluye el plan (las que tienen que cubrir los canales extra). */
export function canalesDeMas(usadas, topes) {
  const porTipo = TIPOS_CANAL.reduce((s, t) => s + (topes[t] === null ? 0 : Math.max(0, (usadas[t] ?? 0) - topes[t])), 0);
  const total = TIPOS_CANAL.reduce((s, t) => s + (usadas[t] ?? 0), 0);
  return Math.max(porTipo, topes.total === null ? 0 : Math.max(0, total - topes.total));
}

/** ¿Entra una cuenta más de ese canal, con los extras que tiene? */
export const cabeOtroCanal = ({ usadas, topes, extras = 0, canal }) => canalesDeMas({ ...usadas, [canal]: (usadas[canal] ?? 0) + 1 }, topes) <= extras;

const lista = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);

/** "1 canal a elección (WhatsApp o Instagram)", "1 WhatsApp, 1 Instagram y 1 Facebook", "Sin canales ni chats". */
export function textoCanalesDelPlan(topes) {
  if (!topes || TIPOS_CANAL.every((t) => topes[t] === null) && topes.total === null) return 'Canales sin tope';
  if (topes.total === 0 || TIPOS_CANAL.every((t) => topes[t] === 0)) return 'Sin canales ni chats';
  if (topes.total !== null) {
    const cuales = TIPOS_CANAL.filter((t) => topes[t] !== 0).map((t) => NOMBRE_TIPO[t]);
    const elegir = cuales.length > 1 ? ` (${cuales.slice(0, -1).join(', ')} o ${cuales.at(-1)})` : cuales.length ? ` (${cuales[0]})` : '';
    return `${topes.total} ${topes.total === 1 ? 'canal' : 'canales'} a elección${elegir}`;
  }
  return lista(TIPOS_CANAL.filter((t) => topes[t] !== 0).map((t) => (topes[t] === null ? `${NOMBRE_TIPO[t]} sin tope` : `${topes[t]} ${NOMBRE_TIPO[t]}`)));
}

/**
 * El aviso cuando no entra otra cuenta de ese canal: qué incluye el plan,
 * cuántas tiene y cuánto sale una más (si el plan tiene canal extra).
 */
export function textoCanalLleno({ topes, usadas, canal, extraUsd = null }) {
  const contacto = `escribinos a ${MAIL_SOPORTE}`;
  // 08/10: el canal extra y el cambio de plan se hacen solos desde Tu plan
  const mas = typeof extraUsd === 'number' ? `Un canal más sale US$ ${extraUsd} por mes: sumalo en Configuración → Mi cuenta → Plan.` : `Para sumar otro, ${contacto}.`;
  const nombre = NOMBRE_TIPO[canal] ?? canal;
  if (topes.total === 0 || TIPOS_CANAL.every((t) => topes[t] === 0)) return `Tu plan no incluye canales (WhatsApp, Instagram ni Facebook). Vienen desde el plan Inicial: ${contacto}.`;
  if (topes[canal] === 0) return `Tu plan no incluye ${nombre}. ${typeof extraUsd === 'number' ? mas : `Lo tenés desde el plan Negocio: ${contacto}.`}`;
  const total = TIPOS_CANAL.reduce((s, t) => s + (usadas[t] ?? 0), 0);
  if (topes.total !== null && total >= topes.total && (topes[canal] === null || (usadas[canal] ?? 0) < topes[canal])) {
    const uno = topes.total === 1;
    return `Tu plan incluye ${topes.total} ${uno ? 'canal' : 'canales'} (${textoCanalesDelPlan(topes).replace(/^.*?\(|\)$/g, '')}) y ${uno ? 'ya está conectado' : 'ya están todos'}. ${typeof extraUsd === 'number' ? mas : 'Para tener más, pasate al plan Negocio en Configuración → Mi cuenta → Plan.'}`;
  }
  const max = topes[canal] ?? 0;
  const uno = max === 1;
  return `Tu plan incluye ${max} ${uno ? 'cuenta' : 'cuentas'} de ${nombre} y ${uno ? 'ya está conectada' : 'ya están todas'}. ${mas}`;
}

/** Config de la empresa con el plan del catálogo aplicado (la IA incluida pasa a ser el tope del mes). */
export function configConPlan(config, plan, extras) {
  const nueva = { ...(config ?? {}) };
  if (!plan) {
    nueva.plan = null;
    return nueva;
  }
  nueva.plan = copiaDelPlan(plan, extras ?? config?.plan?.extras);
  nueva.ia = { ...(nueva.ia ?? {}) };
  if (plan.ia_usd_mes === null) delete nueva.ia.tope_usd_mes;
  else nueva.ia.tope_usd_mes = plan.ia_usd_mes;
  return nueva;
}

/** Actualiza la copia del plan en todas las empresas que lo tienen. Devuelve cuántas. */
export async function propagarPlan(plan) {
  // CV-71: cada empresa con el Personalizado tiene lo suyo; cambiar la plantilla del catálogo no la toca
  if (plan.id === PLAN_A_MEDIDA) return 0;
  const { data, error } = await supabase.from('workspaces').select('id, config').filter('config->plan->>id', 'eq', plan.id);
  if (error) throw error;
  for (const w of data ?? []) {
    const { error: e2 } = await guardarConfig(w.id, w.config, configConPlan(w.config, plan));
    if (e2) throw e2;
    // CV-49: si el plan cambia si incluye la IA, la empresa la sigue
    if (plan.funciones && 'ia' in plan.funciones) await iaSegunPlan(w.id, plan);
    olvidarCupo(w.id);
  }
  return (data ?? []).length;
}

/** Cuántas cuentas de cada canal ocupan lugar (las desconectadas no cuentan). */
export async function cuentasPorTipo(workspaceId) {
  const { data } = await supabase.from('cuentas_canal').select('canal').eq('workspace_id', workspaceId).in('estado', ['conectada', 'vencida', 'error']);
  const usadas = Object.fromEntries(TIPOS_CANAL.map((t) => [t, 0]));
  for (const c of data ?? []) if (c.canal in usadas) usadas[c.canal] += 1;
  return usadas;
}

/**
 * ¿Puede la empresa conectar otra cuenta de ese canal? Cuenta por tipo y en
 * total, con los canales extra (05/10). maximo/usadas: los de ese canal.
 */
export async function lugarParaOtraCuenta(workspaceId, canal) {
  const { data: w } = await supabase.from('workspaces').select('config').eq('id', workspaceId).maybeSingle();
  const lim = limitesDe(w?.config);
  if (!lim.canales) return { hay: true, maximo: null };
  const usadas = await cuentasPorTipo(workspaceId);
  const hay = cabeOtroCanal({ usadas, topes: lim.canales, extras: lim.canales_extra, canal });
  return {
    hay,
    maximo: lim.canales[canal],
    usadas: usadas[canal] ?? 0,
    texto: hay ? null : textoCanalLleno({ topes: lim.canales, usadas, canal, extraUsd: lim.canal_extra_usd }),
  };
}
