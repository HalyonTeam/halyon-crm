// ─── Promos automáticas (CV-210, Maxi, 13/10) ───────────────────────────────
// Se aplican solas, sin código, en el POS, la tienda y los pedidos:
//   porcentaje  "20% en bebidas"
//   nxm         "2x1 en empanadas" (lleva 2, paga 1)
//   precio      "Picada a $25.000"
// Para todo, para algunos productos o para algunas categorías; con días,
// horario y fechas opcionales (en la hora de Argentina). A cada producto le
// toca la promo que más le conviene al cliente: no se suman entre sí. El
// cupón, si hay, va aparte y encima. La cuenta la hace siempre la API.
import { formateador } from '../lib/hora.js';
import { supabase } from '../db.js';

export const TIPOS_PROMO = ['porcentaje', 'nxm', 'precio'];
export const ALCANCES_PROMO = ['todo', 'productos', 'categorias'];
export const CANALES_PROMO = ['pos', 'tienda', 'pedidos'];
export const MAX_PROMOS = 50;

const redondo = (v) => Math.round(Number(v) * 100) / 100;

/** De qué canal es un pedido: la caja (mostrador o mesa), la tienda web o un pedido (el agente, el equipo). */
export function canalDelPedido({ origen = null, entrega = null } = {}) {
  if (origen === 'web') return 'tienda';
  if (origen === 'mostrador' || entrega === 'mesa') return 'pos';
  return 'pedidos';
}

/** Día (0 = domingo), fecha (AAAA-MM-DD) y hora (HH:MM) de Argentina. */
export function momentoArgentina(ahora = new Date()) {
  const p = Object.fromEntries(formateador('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(ahora).map((x) => [x.type, x.value]));
  const dias = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { dia: dias[p.weekday], fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}

const hhmm = (t) => (t ? String(t).slice(0, 5) : null);

/** ¿La promo vale ahora en este canal? (activa, fechas, días y horario; el horario puede pasar la medianoche). */
export function promoVigente(p, { ahora = new Date(), canal = 'pedidos' } = {}) {
  if (!p || p.activa === false || p.deleted_at) return false;
  if (Array.isArray(p.canales) && p.canales.length && !p.canales.includes(canal)) return false;
  const m = momentoArgentina(ahora);
  if (p.desde && m.fecha < String(p.desde).slice(0, 10)) return false;
  if (p.hasta && m.fecha > String(p.hasta).slice(0, 10)) return false;
  if (Array.isArray(p.dias) && p.dias.length && !p.dias.map(Number).includes(m.dia)) return false;
  const d = hhmm(p.hora_desde);
  const h = hhmm(p.hora_hasta);
  if (d && h) return d <= h ? m.hora >= d && m.hora < h : m.hora >= d || m.hora < h;
  if (d) return m.hora >= d;
  if (h) return m.hora < h;
  return true;
}

/** ¿La promo alcanza a este producto? */
function alcanza(p, productoId, categoriaId) {
  if (p.alcance === 'todo') return !!productoId;
  if (p.alcance === 'productos') return !!productoId && (p.product_ids ?? []).includes(productoId);
  if (p.alcance === 'categorias') return !!categoriaId && (p.category_ids ?? []).includes(categoriaId);
  return false;
}

/** Cuánto descuenta una promo sobre los renglones de un mismo producto. */
function descuentoDe(p, renglones) {
  if (p.tipo === 'porcentaje') return renglones.reduce((s, r) => s + Number(r.precio) * Number(r.cantidad), 0) * (Number(p.valor) / 100);
  if (p.tipo === 'precio') return renglones.reduce((s, r) => s + Math.max(0, Number(r.precio) - Number(p.valor)) * Number(r.cantidad), 0);
  if (p.tipo === 'nxm') {
    // "2x1": de cada 2 unidades, 1 gratis. Las gratis son las más baratas (si hay variantes u opciones con precios distintos)
    const unidades = renglones.flatMap((r) => Array.from({ length: Math.max(0, Math.floor(Number(r.cantidad))) }, () => Number(r.precio))).sort((a, b) => a - b);
    const gratis = Math.floor(unidades.length / Number(p.lleva)) * (Number(p.lleva) - Number(p.paga));
    return unidades.slice(0, gratis).reduce((s, x) => s + x, 0);
  }
  return 0;
}

/**
 * Las promos sobre los renglones de un pedido. promos: las vigentes;
 * categorias: Map product_id → category_id. Devuelve { descuento, detalle:
 * [{ id, nombre, descuento }] }: a cada producto, la promo que más descuenta.
 */
export function calcularPromos(renglones, promos, categorias = new Map()) {
  const porProducto = new Map();
  for (const r of renglones ?? []) {
    if (!r.product_id || !(Number(r.cantidad) > 0) || !(Number(r.precio) > 0)) continue;
    porProducto.set(r.product_id, [...(porProducto.get(r.product_id) ?? []), r]);
  }
  const porPromo = new Map();
  for (const [productoId, rs] of porProducto) {
    let mejor = null;
    for (const p of promos ?? []) {
      if (!alcanza(p, productoId, categorias.get(productoId) ?? null)) continue;
      const d = redondo(descuentoDe(p, rs));
      if (d > 0 && (!mejor || d > mejor.d)) mejor = { p, d };
    }
    if (mejor) {
      const ya = porPromo.get(mejor.p.id) ?? { id: mejor.p.id, nombre: mejor.p.nombre, descuento: 0 };
      ya.descuento = redondo(ya.descuento + mejor.d);
      porPromo.set(mejor.p.id, ya);
    }
  }
  const detalle = [...porPromo.values()];
  return { descuento: redondo(detalle.reduce((s, x) => s + x.descuento, 0)), detalle };
}

const CAMPOS = 'id, nombre, tipo, valor, lleva, paga, alcance, product_ids, category_ids, dias, hora_desde, hora_hasta, desde, hasta, canales, activa, created_at';

/** Las promos de la empresa que valen ahora en ese canal (con tope: una empresa no tiene cientos). */
export async function promosVigentes(ws, { canal = 'pedidos', ahora = new Date() } = {}) {
  const { data, error } = await supabase.from('promociones').select(CAMPOS).eq('workspace_id', ws).eq('activa', true).is('deleted_at', null).limit(MAX_PROMOS);
  // Sin la migración 0094 todavía: sin promos, como antes
  if (error?.code === '42P01') return [];
  if (error) throw error;
  return (data ?? []).filter((p) => promoVigente(p, { ahora, canal }));
}

/** Las promos de un pedido: busca las vigentes y las categorías de sus productos. */
export async function promosDelPedido(ws, renglones, { canal = 'pedidos', ahora = new Date() } = {}) {
  const promos = await promosVigentes(ws, { canal, ahora });
  if (!promos.length) return { descuento: 0, detalle: [] };
  const ids = [...new Set((renglones ?? []).map((r) => r.product_id).filter(Boolean))];
  const categorias = new Map();
  if (ids.length && promos.some((p) => p.alcance === 'categorias')) {
    const { data, error } = await supabase.from('products').select('id, category_id').eq('workspace_id', ws).in('id', ids);
    if (error) throw error;
    for (const p of data ?? []) categorias.set(p.id, p.category_id);
  }
  return calcularPromos(renglones, promos, categorias);
}

/** Lo que se guarda en el pedido con las promos. */
export const camposPromo = (r) => ({ promo_descuento: r.descuento, promos: r.detalle });

/** Cómo se ve una promo en el CRM. */
export const verPromo = (p) => ({ ...p, valor: p.valor == null ? null : Number(p.valor), hora_desde: hhmm(p.hora_desde), hora_hasta: hhmm(p.hora_hasta) });

/** "2x1", "20 %", "$25.000": lo corto de una promo (la tienda y el POS lo muestran al lado del producto). */
export function etiquetaPromo(p) {
  if (p.tipo === 'nxm') return `${p.lleva}x${p.paga}`;
  if (p.tipo === 'porcentaje') return `${Number(p.valor)}% off`;
  return 'Precio especial';
}
