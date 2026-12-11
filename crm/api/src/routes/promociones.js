// CV-210 · Promos automáticas (Fidelización → Promos). Las arman y cambian el
// dueño o un admin; cualquiera que vende ve en el POS cuánto descuentan antes
// de cobrar (la cuenta final la hace la API al crear el pedido).
import { puedeEscribir, requireRole, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { uuid, validar, z } from '../lib/validar.js';
import { armarRenglones, configPedidos } from '../services/pedidos.js';
import { ALCANCES_PROMO, CANALES_PROMO, etiquetaPromo, MAX_PROMOS, promosDelPedido, promosVigentes, TIPOS_PROMO, verPromo } from '../services/promociones.js';

const CAMPOS = 'id, nombre, tipo, valor, lleva, paga, alcance, product_ids, category_ids, dias, hora_desde, hora_hasta, desde, hasta, canales, activa, created_at';

/** Las promos son de Pedidos (el POS, la tienda y los pedidos). */
async function conPedidos(res, user) {
  const { data: w } = await supabase.from('workspaces').select('id, config').eq('id', wsId(user)).maybeSingle();
  if (!w || !configPedidos(w).usar) {
    json(res, 403, { ok: false, error: 'Las promos son para empresas con Pedidos' });
    return null;
  }
  return w;
}

const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'La hora va como 18:30');
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha va como 2026-10-31');
const base = {
  nombre: z.string().trim().min(2).max(80),
  tipo: z.enum(TIPOS_PROMO),
  valor: z.coerce.number().positive().max(1e10).nullish(),
  lleva: z.coerce.number().int().min(2).max(20).nullish(),
  paga: z.coerce.number().int().min(1).max(19).nullish(),
  alcance: z.enum(ALCANCES_PROMO).default('todo'),
  product_ids: z.array(uuid).max(200).default([]),
  category_ids: z.array(uuid).max(50).default([]),
  dias: z.array(z.number().int().min(0).max(6)).max(7).nullish(),
  hora_desde: hora.nullish(),
  hora_hasta: hora.nullish(),
  desde: fecha.nullish(),
  hasta: fecha.nullish(),
  canales: z.array(z.enum(CANALES_PROMO)).min(1).max(3).default([...CANALES_PROMO]),
  activa: z.boolean().default(true),
};

/** Lo que tiene que cumplir una promo entera (también después de un cambio). */
function problemaDe(p) {
  if (p.tipo === 'porcentaje' && !(p.valor > 0 && p.valor <= 100)) return 'El porcentaje va de 1 a 100';
  if (p.tipo === 'precio' && !(p.valor > 0)) return 'Poné el precio especial';
  if (p.tipo === 'nxm' && !(p.lleva && p.paga && p.paga < p.lleva)) return 'En "lleva X, paga Y", Y tiene que ser menor que X (por ejemplo, 2x1)';
  if (p.alcance === 'productos' && !p.product_ids?.length) return 'Elegí al menos un producto';
  if (p.alcance === 'categorias' && !p.category_ids?.length) return 'Elegí al menos una categoría';
  if (p.desde && p.hasta && p.hasta < p.desde) return 'La fecha de fin es antes que la de inicio';
  return null;
}

/** Los productos y las categorías elegidos tienen que ser de la empresa. */
async function deLaEmpresa(ws, p) {
  if (p.product_ids?.length) {
    const { data } = await supabase.from('products').select('id').eq('workspace_id', ws).in('id', p.product_ids).is('deleted_at', null);
    if ((data ?? []).length !== new Set(p.product_ids).size) return false;
  }
  if (p.category_ids?.length) {
    const { data } = await supabase.from('product_categories').select('id').eq('workspace_id', ws).in('id', p.category_ids);
    if ((data ?? []).length !== new Set(p.category_ids).size) return false;
  }
  return true;
}

/** Solo lo que corresponde a su tipo y su alcance (lo demás, vacío). */
function limpiar(p) {
  return {
    ...p,
    valor: p.tipo === 'nxm' ? null : p.valor,
    lleva: p.tipo === 'nxm' ? p.lleva : null,
    paga: p.tipo === 'nxm' ? p.paga : null,
    product_ids: p.alcance === 'productos' ? [...new Set(p.product_ids)] : [],
    category_ids: p.alcance === 'categorias' ? [...new Set(p.category_ids)] : [],
    dias: p.dias?.length && p.dias.length < 7 ? [...new Set(p.dias)].sort() : null,
  };
}

/** GET /api/promociones — las promos de la empresa, con si valen ahora. */
export const handleListar = async (_req, res, _p, _u, user) => {
  const w = await conPedidos(res, user);
  if (!w) return;
  const [{ data, error }, vigentes] = await Promise.all([
    supabase.from('promociones').select(CAMPOS).eq('workspace_id', w.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(MAX_PROMOS),
    promosVigentes(w.id, { canal: 'pos' }).catch(() => []),
  ]);
  if (error) return supaErr(res, error);
  const ahora = new Set(vigentes.map((p) => p.id));
  json(res, 200, { ok: true, promociones: (data ?? []).map((p) => ({ ...verPromo(p), etiqueta: etiquetaPromo(p), vale_ahora: ahora.has(p.id) })) });
};

/** POST /api/promociones — dueño o admin. */
export const handleCrear = async (req, res, _p, _u, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  const d = validar(res, z.object(base).strict(), await readBody(req));
  if (!d) return;
  const p = limpiar(d);
  const problema = problemaDe(p);
  if (problema) return json(res, 400, { ok: false, error: problema });
  if (!(await deLaEmpresa(w.id, p))) return json(res, 400, { ok: false, error: 'Algún producto o categoría no es de tu empresa' });
  const { count } = await supabase.from('promociones').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).is('deleted_at', null);
  if ((count ?? 0) >= MAX_PROMOS) return json(res, 400, { ok: false, error: `Como mucho ${MAX_PROMOS} promos: borrá alguna vieja.` });
  const { data, error } = await supabase.from('promociones').insert({ ...p, workspace_id: w.id, created_by: user.memberId ?? null }).select(CAMPOS).single();
  if (error) return supaErr(res, error);
  json(res, 201, { ok: true, promocion: { ...verPromo(data), etiqueta: etiquetaPromo(data) } });
};

/** PATCH /api/promociones/:id — dueño o admin. */
export const handleCambiar = async (req, res, { id }, _u, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'Promo no encontrada' });
  const d = validar(res, z.object(Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v.optional()]))).strict().refine((x) => Object.keys(x).length > 0, { message: 'Nada para cambiar' }), await readBody(req));
  if (!d) return;
  const { data: antes } = await supabase.from('promociones').select(CAMPOS).eq('id', id).eq('workspace_id', w.id).is('deleted_at', null).maybeSingle();
  if (!antes) return json(res, 404, { ok: false, error: 'Promo no encontrada' });
  const sinUndef = Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined));
  const p = limpiar({ ...verPromo(antes), ...sinUndef });
  const problema = problemaDe(p);
  if (problema) return json(res, 400, { ok: false, error: problema });
  if (!(await deLaEmpresa(w.id, p))) return json(res, 400, { ok: false, error: 'Algún producto o categoría no es de tu empresa' });
  const { id: _id, created_at: _c, etiqueta: _e, vale_ahora: _v, ...cambio } = p;
  const { data, error } = await supabase.from('promociones').update({ ...cambio, updated_at: new Date().toISOString() }).eq('id', id).eq('workspace_id', w.id).select(CAMPOS).single();
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, promocion: { ...verPromo(data), etiqueta: etiquetaPromo(data) } });
};

/** DELETE /api/promociones/:id — dueño o admin (los pedidos que la usaron la siguen mostrando). */
export const handleBorrar = async (_req, res, { id }, _u, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'Promo no encontrada' });
  const { data, error } = await supabase.from('promociones').update({ deleted_at: new Date().toISOString(), activa: false }).eq('id', id).eq('workspace_id', w.id).is('deleted_at', null).select('id').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Promo no encontrada' });
  json(res, 200, { ok: true });
};

const esquemaCarrito = z
  .object({
    items: z
      .array(
        z.object({
          product_id: uuid,
          variante_id: uuid.nullish(),
          cantidad: z.coerce.number().positive().max(10000),
          opciones: z.array(z.object({ grupo: z.string().max(60), opcion: z.string().max(60) })).max(30).optional(),
        }),
      )
      .min(1)
      .max(100),
    canal: z.enum(CANALES_PROMO).default('pos'),
  })
  .strict();

/** POST /api/promociones/calcular { items, canal } — cuánto descuentan las promos de ahora (el POS, antes de cobrar). */
export const handleCalcular = async (req, res, _p, _u, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  const d = validar(res, esquemaCarrito, await readBody(req));
  if (!d) return;
  const r = await armarRenglones(w.id, d.items);
  if (r.error) return json(res, 400, { ok: false, error: r.error });
  json(res, 200, { ok: true, ...(await promosDelPedido(w.id, r.renglones, { canal: d.canal })) });
};

/** POST /api/public/tienda/:empresa/promos { items } — lo mismo para el carrito de la tienda web. */
export const handleCalcularWeb = async (req, res, { empresa }) => {
  // Auditoría 14/10: la IP real (detrás de Cloudflare); antes tomaba la del nodo de Cloudflare
  // y todos los compradores que pasaban por el mismo nodo compartían un solo límite
  const ip = ipParaLimite(req);
  if (!dentroDelLimite(`pub-tienda-promos:${ip}`, 120, 10 * 60_000)) return json(res, 429, { ok: false, error: 'Muchos pedidos seguidos: esperá un momento.' });
  const slug = String(empresa ?? '').toLowerCase();
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return json(res, 404, { ok: false, error: 'No encontramos la tienda' });
  const { data: w } = await supabase.from('workspaces').select('id, config, suspendida_at, archivada_at').eq('slug', slug).maybeSingle();
  if (!w || w.suspendida_at || w.archivada_at || !configPedidos(w).usar || configPedidos(w).web !== true) return json(res, 404, { ok: false, error: 'No encontramos la tienda' });
  const d = validar(res, esquemaCarrito.omit({ canal: true }), await readBody(req));
  if (!d) return;
  const r = await armarRenglones(w.id, d.items, { soloActivos: true });
  if (r.error) return json(res, 400, { ok: false, error: r.error });
  json(res, 200, { ok: true, ...(await promosDelPedido(w.id, r.renglones, { canal: 'tienda' })) });
};

export const rutas = [
  ['POST', '/api/promociones/calcular', handleCalcular],
  ['GET', '/api/promociones', handleListar],
  ['POST', '/api/promociones', handleCrear],
  ['PATCH', '/api/promociones/:id', handleCambiar],
  ['DELETE', '/api/promociones/:id', handleBorrar],
];

/** Sin login: el carrito de la tienda web. */
export const rutasPublicas = [['POST', '/api/public/tienda/:empresa/promos', handleCalcularWeb]];
