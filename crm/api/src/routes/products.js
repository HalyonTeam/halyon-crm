import { wsId } from '../auth.js';
import { limpiarOpciones } from '../services/pedidos.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { esDeLaEmpresa } from '../services/permisos.js';
import { conFotos } from './productos-ventas.js';
import { monedaValida } from '../lib/monedas.js';
import { conVariantes, guardarVariantes, limpiarVariantes } from '../services/variantes.js';
import { noIncluido } from '../services/planes.js';

const TOPE = 1_000_000_000_000;
const textoCorto = (v, max) => (v == null ? null : String(v).trim().slice(0, max) || null);
const numero = (v) => (v == null || v === '' ? null : Number(v));

/**
 * Lo que llega del formulario, revisado antes de guardar: textos con tope de
 * largo y números de verdad (ni negativos ni desmedidos). Devuelve el motivo
 * si algo no sirve, o null.
 */
function revisar(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'Faltan los datos del producto';
  if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim())) return 'El nombre es obligatorio';
  if (typeof body.name === 'string' && body.name.trim().length > 200) return 'El nombre es demasiado largo';
  for (const k of ['sku', 'description', 'image_url', 'color']) if (body[k] != null && typeof body[k] !== 'string') return 'Hay un dato que no es texto';
  if (body.image_url && !/^https?:\/\//i.test(body.image_url.trim())) return 'El link de la imagen tiene que empezar con http';
  if (body.color && !/^#[0-9a-f]{3,8}$/i.test(body.color.trim())) return 'El color no es válido';
  for (const k of ['precio', 'price_usd', 'stock', 'stock_alert']) {
    const n = numero(body[k]);
    if (n !== null && (!Number.isFinite(n) || n < 0 || n > TOPE)) return 'Hay un número que no es válido';
  }
  if (body.tags !== undefined && (!Array.isArray(body.tags) || body.tags.length > 20 || body.tags.some((t) => typeof t !== 'string' || t.length > 40))) return 'Las etiquetas no son válidas';
  return null;
}

/** Precio y moneda (V1, Bloque 11): en pesos por defecto; vacío = a consultar. */
function precioDe(body) {
  const out = {};
  if (body.precio !== undefined) out.precio = body.precio === null || body.precio === '' ? null : Math.max(0, Number(body.precio) || 0);
  if (body.moneda !== undefined) out.moneda = monedaValida(body.moneda);
  return out;
}


// ─── Productos (Sprint 82 + 104, Maxi 2026-05-21) ─────────────────────────
// Catálogo simple: productos físicos / digitales / servicios + categorías.
// Variantes / órdenes / facturas son sprints futuros (105 / 106 / 107).

export const handleGetProducts = async (_req, res, _params, url, user) => {
  const category_id = url.searchParams.get('category_id');
  const kind        = url.searchParams.get('kind');
  const active      = url.searchParams.get('active');
  const lowStock    = url.searchParams.get('low_stock') === '1';

  let query = supabase
    .from('products')
    .select('*, category:product_categories(id, name, color)')
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(500);

  if (category_id) query = query.eq('category_id', category_id);
  if (kind)        query = query.eq('kind', kind);
  if (active === 'true')  query = query.eq('active', true);
  if (active === 'false') query = query.eq('active', false);

  const { data, error } = await query;
  if (error) return supaErr(res, error);

  let result = data || [];
  // low_stock se filtra en aplicación: stock !== null && stock_alert !== null && stock <= stock_alert
  if (lowStock) {
    result = result.filter((p) => p.stock != null && p.stock_alert != null && p.stock <= p.stock_alert);
  }

  // CV-190: con sus variantes (una consulta para todos)
  json(res, 200, { ok: true, products: await conVariantes(wsId(user), await conFotos(result)) });
};


export const handleCreateProduct = async (req, res, _params, _url, user) => {
  const body = await readBody(req);
  const motivo = revisar(body) ?? (body.name === undefined ? 'El nombre es obligatorio' : null);
  if (motivo) return json(res, 400, { ok: false, error: motivo });
  // CV-170, etapa 4: tamaño, gustos, agregados
  const opciones = limpiarOpciones(body.opciones);
  if (opciones.error) return json(res, 400, { ok: false, error: opciones.error });
  // CV-190: talle, tamaño (cada una con su precio, stock y código)
  const variantes = limpiarVariantes(body.variantes);
  if (variantes.error) return json(res, 400, { ok: false, error: variantes.error });
  // CV-193: las variantes son de Pedidos completo (desde Inicial)
  if (variantes.variantes.length && (await noIncluido(res, json, wsId(user), 'pedidos_completo'))) return;
  if (!(await esDeLaEmpresa('product_categories', body.category_id, wsId(user)))) {
    return json(res, 404, { ok: false, error: 'Categoría no encontrada' });
  }
  const row = {
    workspace_id: wsId(user),
    name:         String(body.name).trim(),
    sku:          textoCorto(body.sku, 80),
    description:  textoCorto(body.description, 2000),
    kind:         ['fisico', 'digital', 'servicio'].includes(body.kind) ? body.kind : 'fisico',
    category_id:  body.category_id || null,
    price_usd:    Number(body.price_usd) || 0,
    stock:        body.stock == null || body.stock === '' ? null : Number(body.stock),
    stock_alert:  body.stock_alert == null || body.stock_alert === '' ? null : Number(body.stock_alert),
    image_url:    textoCorto(body.image_url, 500),
    active:       body.active !== false,
    // CV-200: arriba de la tienda, en "Destacados"
    destacado:    body.destacado === true,
    tags:         Array.isArray(body.tags) ? body.tags : [],
    created_by:   user?.memberId || null,
    opciones:     opciones.opciones,
    variantes_titulo: textoCorto(body.variantes_titulo, 40),
    ...precioDe(body),
  };
  const { data, error } = await supabase
    .from('products')
    .insert(row)
    .select('*, category:product_categories(id, name, color)')
    .single();
  if (error) return supaErr(res, error);
  try {
    if (variantes.variantes.length) await guardarVariantes(wsId(user), data.id, variantes.variantes);
    json(res, 201, { ok: true, product: (await conVariantes(wsId(user), await conFotos([data])))[0] });
  } catch (e) {
    if (e?.code === '23505') return json(res, 409, { ok: false, error: 'Ya hay otra variante con ese código' });
    supaErr(res, e);
  }
};


export const handleUpdateProduct = async (req, res, { id }, _url, user) => {
  const body = await readBody(req);
  const motivo = revisar(body);
  if (motivo) return json(res, 400, { ok: false, error: motivo });
  if (!(await esDeLaEmpresa('product_categories', body.category_id, wsId(user)))) {
    return json(res, 404, { ok: false, error: 'Categoría no encontrada' });
  }
  // Solo aceptamos campos conocidos para evitar inyección de columnas inválidas.
  const fields = {};
  if (body.name !== undefined)        fields.name = String(body.name).trim();
  if (body.sku !== undefined)         fields.sku = textoCorto(body.sku, 80);
  if (body.description !== undefined) fields.description = textoCorto(body.description, 2000);
  if (body.kind !== undefined && ['fisico', 'digital', 'servicio'].includes(body.kind)) fields.kind = body.kind;
  if (body.category_id !== undefined) fields.category_id = body.category_id || null;
  if (body.price_usd !== undefined)   fields.price_usd = Number(body.price_usd) || 0;
  if (body.stock !== undefined)       fields.stock = body.stock == null || body.stock === '' ? null : Number(body.stock);
  if (body.stock_alert !== undefined) fields.stock_alert = body.stock_alert == null || body.stock_alert === '' ? null : Number(body.stock_alert);
  if (body.image_url !== undefined)   fields.image_url = textoCorto(body.image_url, 500);
  if (body.active !== undefined)      fields.active = !!body.active;
  if (body.destacado !== undefined)   fields.destacado = body.destacado === true;
  if (body.tags !== undefined)        fields.tags = Array.isArray(body.tags) ? body.tags : [];
  if (body.opciones !== undefined) {
    const o = limpiarOpciones(body.opciones);
    if (o.error) return json(res, 400, { ok: false, error: o.error });
    fields.opciones = o.opciones;
  }
  if (body.variantes_titulo !== undefined) fields.variantes_titulo = textoCorto(body.variantes_titulo, 40);
  const variantes = body.variantes !== undefined ? limpiarVariantes(body.variantes) : null;
  if (variantes?.error) return json(res, 400, { ok: false, error: variantes.error });
  if (variantes?.variantes.length && (await noIncluido(res, json, wsId(user), 'pedidos_completo'))) return;
  Object.assign(fields, precioDe(body));
  fields.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from('products')
    .update(fields)
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select('*, category:product_categories(id, name, color)')
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Producto no encontrado' });
  try {
    if (variantes) await guardarVariantes(wsId(user), data.id, variantes.variantes);
    json(res, 200, { ok: true, product: (await conVariantes(wsId(user), await conFotos([data])))[0] });
  } catch (e) {
    if (e?.code === '23505') return json(res, 409, { ok: false, error: 'Ya hay otra variante con ese código' });
    supaErr(res, e);
  }
};


export const handleDeleteProduct = async (_req, res, { id }, _url, user) => {
  const { data, error } = await supabase
    .from('products')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select('id')
    .maybeSingle();
  if (error) return supaErr(res, error);
  // Si no es de esta empresa (o ya no existe), se dice: antes respondía "listo" sin haber borrado nada
  if (!data) return json(res, 404, { ok: false, error: 'Producto no encontrado' });
  json(res, 200, { ok: true });
};


// Categorías
export const handleGetProductCategories = async (_req, res, _params, _url, user) => {
  const { data, error } = await supabase
    .from('product_categories')
    .select('*')
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .order('name', { ascending: true });
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, categories: data || [] });
};


export const handleCreateProductCategory = async (req, res, _params, _url, user) => {
  const body = await readBody(req);
  const motivo = revisar(body) ?? (body.name === undefined ? 'El nombre es obligatorio' : null);
  if (motivo) return json(res, 400, { ok: false, error: motivo });
  const { data, error } = await supabase
    .from('product_categories')
    .insert({
      workspace_id: wsId(user),
      name: String(body.name).trim(),
      color: body.color || '#6366f1',
    })
    .select()
    .single();
  if (error) return supaErr(res, error);
  json(res, 201, { ok: true, category: data });
};


export const handleUpdateProductCategory = async (req, res, { id }, _url, user) => {
  const body = await readBody(req);
  const motivo = revisar(body);
  if (motivo) return json(res, 400, { ok: false, error: motivo });
  const fields = { updated_at: new Date().toISOString() };
  if (body.name !== undefined)  fields.name = String(body.name).trim();
  if (body.color !== undefined) fields.color = body.color;
  const { data, error } = await supabase
    .from('product_categories')
    .update(fields)
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select()
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Categoría no encontrada' });
  json(res, 200, { ok: true, category: data });
};


export const handleDeleteProductCategory = async (_req, res, { id }, _url, user) => {
  const { data, error } = await supabase
    .from('product_categories')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select('id')
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Categoría no encontrada' });
  json(res, 200, { ok: true });
};


export const rutas = [
  ['GET', '/api/products', handleGetProducts],
  ['POST', '/api/products', handleCreateProduct],
  ['PATCH', '/api/products/:id', handleUpdateProduct],
  ['DELETE', '/api/products/:id', handleDeleteProduct],
  ['GET', '/api/product-categories', handleGetProductCategories],
  ['POST', '/api/product-categories', handleCreateProductCategory],
  ['PATCH', '/api/product-categories/:id', handleUpdateProductCategory],
  ['DELETE', '/api/product-categories/:id', handleDeleteProductCategory],
];
