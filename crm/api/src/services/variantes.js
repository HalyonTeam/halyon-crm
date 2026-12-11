// CV-190 · Variantes del producto (migración 0090): talle, tamaño, color.
// Cada una con su precio (o el del producto), su stock y su código. Se cargan
// junto con el producto (la lista entera: las que no vienen se sacan).
import { supabase } from '../db.js';

const TOPE = 1_000_000_000_000;
export const CAMPOS_VARIANTE = 'id, product_id, nombre, precio, stock, sku, orden, activa';

/** La lista que llega del formulario, revisada. Devuelve { variantes } o { error }. */
export function limpiarVariantes(crudo) {
  if (crudo == null) return { variantes: [] };
  if (!Array.isArray(crudo) || crudo.length > 50) return { error: 'Las variantes no son válidas (hasta 50)' };
  const out = [];
  const nombres = new Set();
  for (const [orden, v] of crudo.entries()) {
    const nombre = String(v?.nombre ?? '').trim().slice(0, 60);
    if (!nombre) return { error: 'A una variante le falta el nombre (ej: M, 500 g)' };
    if (nombres.has(nombre.toLowerCase())) return { error: `La variante "${nombre}" está dos veces` };
    nombres.add(nombre.toLowerCase());
    const num = (x) => (x == null || x === '' ? null : Number(x));
    const precio = num(v.precio);
    const stock = num(v.stock);
    if (precio != null && (!Number.isFinite(precio) || precio < 0 || precio > TOPE)) return { error: `El precio de "${nombre}" no es válido` };
    if (stock != null && (!Number.isInteger(stock) || Math.abs(stock) > 1e9)) return { error: `El stock de "${nombre}" tiene que ser un número entero` };
    const sku = v.sku == null || v.sku === '' ? null : String(v.sku).trim().slice(0, 60) || null;
    const id = typeof v.id === 'string' && /^[0-9a-f-]{36}$/i.test(v.id) ? v.id : null;
    out.push({ id, nombre, precio, stock, sku, orden, activa: v.activa !== false });
  }
  return { variantes: out };
}

/** Guarda la lista entera de variantes de un producto (las que no vienen se sacan). */
export async function guardarVariantes(ws, productId, lista) {
  const { data: antes, error } = await supabase.from('product_variantes').select('id').eq('workspace_id', ws).eq('product_id', productId).is('deleted_at', null);
  if (error) throw error;
  const existentes = new Set((antes ?? []).map((v) => v.id));
  const quedan = new Set(lista.filter((v) => v.id && existentes.has(v.id)).map((v) => v.id));
  const sacar = [...existentes].filter((id) => !quedan.has(id));
  const ahora = new Date().toISOString();
  if (sacar.length) {
    const { error: e } = await supabase.from('product_variantes').update({ deleted_at: ahora, sku: null }).in('id', sacar).eq('workspace_id', ws);
    if (e) throw e;
  }
  for (const v of lista.filter((x) => x.id && quedan.has(x.id))) {
    const { id, ...resto } = v;
    const { error: e } = await supabase.from('product_variantes').update({ ...resto, updated_at: ahora }).eq('id', id).eq('workspace_id', ws);
    if (e) throw e;
  }
  const nuevas = lista.filter((v) => !v.id || !quedan.has(v.id)).map(({ id: _id, ...v }) => ({ ...v, workspace_id: ws, product_id: productId }));
  if (nuevas.length) {
    const { error: e } = await supabase.from('product_variantes').insert(nuevas);
    if (e) throw e;
  }
}

/** Les suma a los productos sus variantes (las activas o todas), en una sola consulta. */
export async function conVariantes(ws, productos, { soloActivas = false } = {}) {
  const ids = productos.map((p) => p.id);
  if (!ids.length) return productos;
  let q = supabase.from('product_variantes').select(CAMPOS_VARIANTE).eq('workspace_id', ws).in('product_id', ids).is('deleted_at', null).order('orden');
  if (soloActivas) q = q.eq('activa', true);
  const { data, error } = await q.limit(5000);
  if (error) throw error;
  const por = new Map();
  for (const v of data ?? []) por.set(v.product_id, [...(por.get(v.product_id) ?? []), { ...v, precio: v.precio == null ? null : Number(v.precio) }]);
  return productos.map((p) => ({ ...p, variantes: por.get(p.id) ?? [] }));
}

/** "Remera (M)": el nombre del renglón con su variante. */
export const nombreConVariante = (producto, variante) => `${producto} (${variante})`;
