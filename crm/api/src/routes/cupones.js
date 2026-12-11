// CV-186 · Cupones de descuento (Pedidos → Configurar → Cupones). Los crean y
// cambian el dueño o un admin; cualquiera que vende puede revisar un código en
// el POS (vista previa: el uso se marca al crear el pedido, en la base).
import { puedeEscribir, requireRole, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { perfilDe } from '../services/plantillas.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { textoOpcional, uuid, validar, z } from '../lib/validar.js';
import { normalizarCodigo, revisarCupon } from '../services/cupones.js';
import { configPedidos } from '../services/pedidos.js';

const CAMPOS = 'id, codigo, tipo, valor, minimo, vence_at, tope_usos, tope_por_cliente, para, activo, usos, nota, created_at, clientes:cupon_clientes(contact:contacts(id, name, phone))';

// CV-220 (Maxi, 12/10 noche): los cupones son de Fidelización, para cualquier empresa que la tenga
// (con Pedidos o con turnos, clases o reservas), no solo para quien usa Pedidos
async function conPedidos(res, user) {
  const { data: w } = await supabase.from('workspaces').select('id, config, plantillas, appointments_enabled').eq('id', wsId(user)).maybeSingle();
  if (!w || !(configPedidos(w).usar || perfilDe(w).turnos)) {
    json(res, 403, { ok: false, error: 'Los cupones son para empresas con Pedidos o con turnos, clases o reservas' });
    return null;
  }
  return w;
}

const limpio = (c) => (c ? { ...c, valor: Number(c.valor), minimo: c.minimo == null ? null : Number(c.minimo), clientes: (c.clientes ?? []).map((x) => x.contact).filter(Boolean) } : c);

const codigo = z
  .string()
  .trim()
  .transform(normalizarCodigo)
  .pipe(z.string().regex(/^[A-Z0-9_-]{3,30}$/, 'El código va con letras, números, guiones o guion bajo (de 3 a 30)'));
const base = {
  codigo,
  tipo: z.enum(['porcentaje', 'monto']),
  valor: z.coerce.number().positive().max(1e10),
  minimo: z.coerce.number().nonnegative().max(1e10).nullish(),
  vence_at: z.string().datetime({ offset: true }).nullish(),
  tope_usos: z.coerce.number().int().positive().max(1_000_000).nullish(),
  tope_por_cliente: z.coerce.number().int().positive().max(1000).nullish(),
  para: z.enum(['todos', 'elegidos']).optional(),
  activo: z.boolean().optional(),
  nota: textoOpcional(200),
  clientes: z.array(uuid).max(500).optional(),
};
const porcentajeValido = (d) => d.tipo !== 'porcentaje' || d.valor == null || d.valor <= 100;
const esquemaNuevo = z.object(base).refine(porcentajeValido, { message: 'Un porcentaje va de 1 a 100', path: ['valor'] });
const esquemaCambio = z
  .object(base)
  .partial()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['codigo'] });

/** Los clientes elegidos tienen que ser de la empresa. */
async function clientesValidos(ws, ids) {
  if (!ids?.length) return true;
  const { data } = await supabase.from('contacts').select('id').eq('workspace_id', ws).in('id', ids).is('deleted_at', null);
  return (data ?? []).length === new Set(ids).size;
}

async function ponerClientes(ws, cuponId, ids) {
  await supabase.from('cupon_clientes').delete().eq('cupon_id', cuponId);
  if (ids.length) {
    const { error } = await supabase.from('cupon_clientes').insert([...new Set(ids)].map((contact_id) => ({ cupon_id: cuponId, contact_id, workspace_id: ws })));
    if (error) throw error;
  }
}

const repetido = (e) => e?.code === '23505';

/** GET /api/cupones — los cupones (los 200 más nuevos). */
export const handleListar = async (_req, res, _p, _url, user) => {
  const w = await conPedidos(res, user);
  if (!w) return;
  const { data, error } = await supabase.from('cupones').select(CAMPOS).eq('workspace_id', w.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(200);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, cupones: (data ?? []).map(limpio) });
};

/** POST /api/cupones */
export const handleCrear = async (req, res, _p, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  const d = validar(res, esquemaNuevo, await readBody(req));
  if (!d) return;
  const { clientes = [], ...fila } = d;
  if ((fila.para ?? 'todos') === 'elegidos' && !clientes.length) return json(res, 400, { ok: false, error: 'Elegí al menos un cliente' });
  if (!(await clientesValidos(w.id, clientes))) return json(res, 404, { ok: false, error: 'Uno de los clientes no es de tu empresa' });
  const { data, error } = await supabase
    .from('cupones')
    .insert({ ...fila, workspace_id: w.id, created_by: user.memberId ?? null })
    .select('id')
    .single();
  if (repetido(error)) return json(res, 409, { ok: false, error: 'Ya hay un cupón con ese código' });
  if (error) return supaErr(res, error);
  try {
    if ((fila.para ?? 'todos') === 'elegidos') await ponerClientes(w.id, data.id, clientes);
  } catch (e) {
    return supaErr(res, e);
  }
  const { data: c } = await supabase.from('cupones').select(CAMPOS).eq('id', data.id).single();
  json(res, 201, { ok: true, cupon: limpio(c) });
};

/** PATCH /api/cupones/:id */
export const handleCambiar = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'Cupón no encontrado' });
  const d = validar(res, esquemaCambio, await readBody(req));
  if (!d) return;
  const { data: antes } = await supabase.from('cupones').select('id, tipo, valor, para').eq('id', id).eq('workspace_id', w.id).is('deleted_at', null).maybeSingle();
  if (!antes) return json(res, 404, { ok: false, error: 'Cupón no encontrado' });
  const tipo = d.tipo ?? antes.tipo;
  const valor = d.valor ?? Number(antes.valor);
  if (tipo === 'porcentaje' && valor > 100) return json(res, 400, { ok: false, error: 'Un porcentaje va de 1 a 100' });
  const { clientes, ...cambio } = d;
  if (clientes && !(await clientesValidos(w.id, clientes))) return json(res, 404, { ok: false, error: 'Uno de los clientes no es de tu empresa' });
  if (Object.keys(cambio).length) {
    const { error } = await supabase.from('cupones').update({ ...cambio, updated_at: new Date().toISOString() }).eq('id', id).eq('workspace_id', w.id);
    if (repetido(error)) return json(res, 409, { ok: false, error: 'Ya hay un cupón con ese código' });
    if (error) return supaErr(res, error);
  }
  try {
    if (clientes) await ponerClientes(w.id, id, (d.para ?? antes.para) === 'elegidos' ? clientes : []);
  } catch (e) {
    return supaErr(res, e);
  }
  const { data: c } = await supabase.from('cupones').select(CAMPOS).eq('id', id).single();
  json(res, 200, { ok: true, cupon: limpio(c) });
};

/** DELETE /api/cupones/:id — deja de valer; los pedidos que lo usaron lo siguen mostrando. */
export const handleBorrar = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'Cupón no encontrado' });
  const { data, error } = await supabase.from('cupones').update({ deleted_at: new Date().toISOString(), activo: false }).eq('id', id).eq('workspace_id', w.id).is('deleted_at', null).select('id').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Cupón no encontrado' });
  json(res, 200, { ok: true });
};

/** GET /api/cupones/revisar?codigo=&subtotal=&contact_id= — vista previa en el POS (no lo usa). */
export const handleRevisar = async (_req, res, _p, url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conPedidos(res, user);
  if (!w) return;
  const contacto = url.searchParams.get('contact_id');
  if (contacto && !uuid.safeParse(contacto).success) return json(res, 400, { ok: false, error: 'Contacto no válido' });
  try {
    const r = await revisarCupon(w.id, { codigo: url.searchParams.get('codigo') ?? '', subtotal: Number(url.searchParams.get('subtotal')) || 0, contactId: contacto });
    json(res, 200, r.ok ? { ok: true, codigo: r.cupon.codigo, descuento: r.descuento, cupon: r.cupon } : { ok: false, code: r.motivo, error: r.error });
  } catch (e) {
    supaErr(res, e);
  }
};

export const rutas = [
  ['GET', '/api/cupones/revisar', handleRevisar],
  ['GET', '/api/cupones', handleListar],
  ['POST', '/api/cupones', handleCrear],
  ['PATCH', '/api/cupones/:id', handleCambiar],
  ['DELETE', '/api/cupones/:id', handleBorrar],
];
