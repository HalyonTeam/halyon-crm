// País de cada empresa (14/10, Maxi): Halyon se puede vender en cualquier país de habla
// hispana. Del país salen la zona horaria (cuándo empieza "hoy", la hora de los turnos, lo
// que dice Pipo), los feriados, el código de teléfono, la moneda sugerida y el trato (vos o
// tú). Se guarda en `config.negocio.pais` (lo elige en el alta o en Configuración → Empresa);
// si no hay, el de los feriados de Turnos; si tampoco, Argentina (lo de siempre).
//
// Cada pedido corre dentro de un "contexto de empresa" (como el de la persona en
// ia/contexto.js): las funciones de hora (lib/hora.js) usan la zona de la empresa del pedido
// sin pasarla por todos lados. Sin empresa conocida, Argentina.
//
// Lo que es de Halyon (Super Admin, el mes de los topes de IA, los cobros de Halyon) sigue en
// hora de Argentina a propósito: Halyon está acá.
import { AsyncLocalStorage } from 'node:async_hooks';

/** La zona de Argentina: la de Halyon y la de toda empresa sin país. */
export const ZONA_AR = 'America/Argentina/Buenos_Aires';

/**
 * Los países (los mismos que los feriados de services/feriados.js y los códigos de teléfono
 * de la app). `zonas`: la principal primero; los países con más de una zona se pueden
 * cambiar en Configuración → Empresa.
 */
export const PAISES = {
  AR: { prefijo: '54', nombre: 'Argentina', zonas: [ZONA_AR], locale: 'es-AR' },
  UY: { prefijo: '598', nombre: 'Uruguay', zonas: ['America/Montevideo'], locale: 'es-UY' },
  CL: { prefijo: '56', nombre: 'Chile', zonas: ['America/Santiago', 'America/Punta_Arenas', 'Pacific/Easter'], locale: 'es-CL' },
  PY: { prefijo: '595', nombre: 'Paraguay', zonas: ['America/Asuncion'], locale: 'es-PY' },
  BO: { prefijo: '591', nombre: 'Bolivia', zonas: ['America/La_Paz'], locale: 'es-BO' },
  PE: { prefijo: '51', nombre: 'Perú', zonas: ['America/Lima'], locale: 'es-PE' },
  EC: { prefijo: '593', nombre: 'Ecuador', zonas: ['America/Guayaquil', 'Pacific/Galapagos'], locale: 'es-EC' },
  CO: { prefijo: '57', nombre: 'Colombia', zonas: ['America/Bogota'], locale: 'es-CO' },
  VE: { prefijo: '58', nombre: 'Venezuela', zonas: ['America/Caracas'], locale: 'es-VE' },
  MX: { prefijo: '52', nombre: 'México', zonas: ['America/Mexico_City', 'America/Cancun', 'America/Monterrey', 'America/Chihuahua', 'America/Hermosillo', 'America/Mazatlan', 'America/Tijuana'], locale: 'es-MX' },
  CR: { prefijo: '506', nombre: 'Costa Rica', zonas: ['America/Costa_Rica'], locale: 'es-CR' },
  PA: { prefijo: '507', nombre: 'Panamá', zonas: ['America/Panama'], locale: 'es-PA' },
  DO: { prefijo: '1', nombre: 'República Dominicana', zonas: ['America/Santo_Domingo'], locale: 'es-DO' },
  GT: { prefijo: '502', nombre: 'Guatemala', zonas: ['America/Guatemala'], locale: 'es-GT' },
  HN: { prefijo: '504', nombre: 'Honduras', zonas: ['America/Tegucigalpa'], locale: 'es-HN' },
  SV: { prefijo: '503', nombre: 'El Salvador', zonas: ['America/El_Salvador'], locale: 'es-SV' },
  NI: { prefijo: '505', nombre: 'Nicaragua', zonas: ['America/Managua'], locale: 'es-NI' },
  ES: { prefijo: '34', nombre: 'España', zonas: ['Europe/Madrid', 'Atlantic/Canary'], locale: 'es-ES' },
};

/** El código de teléfono del país de la empresa del pedido ("54", "52"…). */
export const prefijoActual = () => PAISES[empresaActual().pais]?.prefijo ?? '54';

export const esPais = (p) => Object.prototype.hasOwnProperty.call(PAISES, p);

/** El país de la empresa (de su fila de workspaces, con `config`). */
export function paisDe(w) {
  const c = w?.config ?? {};
  if (esPais(c.negocio?.pais)) return c.negocio.pais;
  if (esPais(c.turnos?.pais)) return c.turnos.pais;
  return 'AR';
}

/** La zona horaria de la empresa: la que eligió (si es de su país) o la principal de su país. */
export function zonaDe(w) {
  const pais = paisDe(w);
  const elegida = w?.config?.negocio?.zona_horaria;
  return PAISES[pais].zonas.includes(elegida) ? elegida : PAISES[pais].zonas[0];
}

/** Lo que se guarda del pedido: { pais, zona, locale }. */
export const datosDeEmpresa = (w) => {
  const pais = paisDe(w);
  return { pais, zona: zonaDe(w), locale: PAISES[pais].locale };
};

const POR_DEFECTO = Object.freeze({ pais: 'AR', zona: ZONA_AR, locale: 'es-AR' });
const almacen = new AsyncLocalStorage();

/** La empresa del pedido actual: { pais, zona, locale } (Argentina si no se sabe). */
export const empresaActual = () => almacen.getStore()?.empresa ?? POR_DEFECTO;
/** La zona horaria del pedido actual. */
export const zonaActual = () => empresaActual().zona;

/**
 * Corre `fn` con la empresa del pedido. `w` puede ser la fila (con `config`), su id o null
 * (se completa después con fijarEmpresa, cuando se sabe: páginas públicas por link).
 */
export async function conEmpresa(w, fn) {
  const caja = { empresa: null };
  if (w && typeof w === 'object') caja.empresa = datosDeEmpresa(w);
  else if (typeof w === 'string') caja.empresa = await datosPorId(w);
  return almacen.run(caja, fn);
}

/**
 * Cuando el pedido recién sabe de qué empresa es (una página pública por link, un
 * webhook): desde acá, la hora es la de esa empresa. Sin contexto abierto, no hace nada.
 */
export async function fijarEmpresa(w) {
  const caja = almacen.getStore();
  if (!caja || !w) return;
  caja.empresa = typeof w === 'object' && w.config !== undefined ? datosDeEmpresa(w) : await datosPorId(typeof w === 'object' ? w.id : w);
}

// Un minuto en memoria por empresa (cada pedido con login pregunta)
const CACHE = new Map();
async function datosPorId(id) {
  if (!id) return POR_DEFECTO;
  const c = CACHE.get(id);
  if (c && c.vence > Date.now()) return c.datos;
  // La base se carga recién acá: este archivo lo usan también las respuestas de la API (lib/http.js) y las pruebas sin base
  const { supabase } = await import('../db.js');
  const { data, error } = await supabase.from('workspaces').select('config').eq('id', id).maybeSingle();
  const datos = data ? datosDeEmpresa(data) : POR_DEFECTO;
  if (!error) {
    if (CACHE.size > 5000) CACHE.clear();
    CACHE.set(id, { datos, vence: Date.now() + 60_000 });
  }
  return datos;
}

/** Al cambiar el país o la zona en Configuración, que se use ya (sin esperar el minuto). */
export const olvidarEmpresa = (id) => CACHE.delete(id);

const CON_VOS = new Set(['AR', 'UY']);
/**
 * Cómo habla la IA con la empresa y sus clientes (14/10): de vos en Argentina y Uruguay; en
 * los demás países, español neutro de tú. (El agente de cada empresa además puede elegir su
 * trato en Configuración; esto es lo de entrada y lo de Pipo.)
 */
export function idioma(pais = empresaActual().pais) {
  return CON_VOS.has(pais) ? 'castellano rioplatense (de vos)' : `español neutro como se habla en ${PAISES[pais]?.nombre ?? 'Latinoamérica'}, de tú (nunca de vos)`;
}
/** Lo mismo, con mayúscula (para empezar una frase). */
export const Idioma = (pais) => {
  const t = idioma(pais);
  return t.charAt(0).toUpperCase() + t.slice(1);
};
