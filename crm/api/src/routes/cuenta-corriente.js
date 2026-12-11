// CV-189 · Cuenta corriente de clientes (plan Pro): en la ficha del cliente,
// la pestaña "Cuenta" (movimientos, saldo, registrar pago, mandar el estado
// de cuenta), y la lista de quién debe más. La venta a cuenta se hace desde el
// POS o un pedido (routes/pedidos.js, `a_cuenta`).
import { puedeEscribir, requireRole, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { textoOpcional, uuid, validar, z } from '../lib/validar.js';
import { accesosDe } from '../services/accesos.js';
import { avisarAlCliente } from '../services/aviso-cliente.js';
import { saldoDe, textoEstadoDeCuenta } from '../services/cuenta-corriente.js';
import { monedaPedidos } from '../services/pedidos.js';
import { noIncluido } from '../services/planes.js';

const CAMPOS_MOV = 'id, tipo, importe, pedido_id, forma_pago, nota, created_at, anulado_at, autor:team_members(name)';

async function contactoDe(ws, id) {
  if (!uuid.safeParse(id).success) return null;
  const { data } = await supabase.from('contacts').select('id, name, phone, cuenta_habilitada, cuenta_limite').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  return data;
}

async function estado(ws, c) {
  const [saldo, { data: movimientos, error }] = await Promise.all([
    saldoDe(ws, c.id),
    supabase.from('cuenta_movimientos').select(CAMPOS_MOV).eq('workspace_id', ws).eq('contact_id', c.id).order('created_at', { ascending: false }).limit(100),
  ]);
  if (error) throw error;
  return {
    habilitada: c.cuenta_habilitada,
    limite: c.cuenta_limite == null ? null : Number(c.cuenta_limite),
    saldo,
    movimientos: (movimientos ?? []).map((m) => ({ ...m, importe: Number(m.importe), autor: m.autor?.name ?? null })),
  };
}

/** GET /api/contacts/:id/cuenta */
export const handleVer = async (_req, res, { id }, _url, user) => {
  const ws = wsId(user);
  const c = await contactoDe(ws, id);
  if (!c) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  try {
    json(res, 200, { ok: true, ...(await estado(ws, c)) });
  } catch (e) {
    supaErr(res, e);
  }
};

/** PUT /api/contacts/:id/cuenta { habilitada, limite } — el dueño o un admin. */
export const handleConfigurar = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const ws = wsId(user);
  if (await noIncluido(res, json, ws, 'cuenta_corriente')) return;
  const d = validar(res, z.object({ habilitada: z.boolean().optional(), limite: z.coerce.number().nonnegative().max(1e12).nullish() }), await readBody(req));
  if (!d) return;
  const c = await contactoDe(ws, id);
  if (!c) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  const cambio = {};
  if (d.habilitada !== undefined) cambio.cuenta_habilitada = d.habilitada;
  if (d.limite !== undefined) cambio.cuenta_limite = d.limite;
  const { data, error } = await supabase.from('contacts').update(cambio).eq('id', c.id).eq('workspace_id', ws).select('id, name, phone, cuenta_habilitada, cuenta_limite').single();
  if (error) return supaErr(res, error);
  try {
    json(res, 200, { ok: true, ...(await estado(ws, data)) });
  } catch (e) {
    supaErr(res, e);
  }
};

const esquemaPago = z.object({
  monto: z.coerce.number().positive().max(1e12),
  forma: z.enum(['efectivo', 'transferencia', 'tarjeta', 'otro']).optional(),
  nota: textoOpcional(300),
  // "Ajuste": corrige el saldo (suma o resta) con una nota; solo dueño o admin
  ajuste: z.enum(['suma', 'resta']).optional(),
  // Número de la operación (lo arma la app): un reintento no anota el pago dos veces
  operacion: z.string().trim().min(8).max(40),
});

/** POST /api/contacts/:id/cuenta/movimientos { monto, forma?, nota?, ajuste?, operacion } — un pago (o un ajuste). */
export const handleRegistrar = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const ws = wsId(user);
  if (await noIncluido(res, json, ws, 'cuenta_corriente')) return;
  const d = validar(res, esquemaPago, await readBody(req));
  if (!d) return;
  if (d.ajuste && !['owner', 'admin'].includes(user.role)) return json(res, 403, { ok: false, error: 'Los ajustes los hace el dueño o un administrador' });
  if (d.ajuste && !d.nota) return json(res, 400, { ok: false, error: 'Contá por qué es el ajuste' });
  const c = await contactoDe(ws, id);
  if (!c) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  const tipo = d.ajuste ? 'ajuste' : 'pago';
  const importe = d.ajuste === 'suma' ? d.monto : -d.monto;
  const { data, error } = await supabase.rpc('cuenta_registrar', {
    p_ws: ws,
    p_contact: c.id,
    p_tipo: tipo,
    p_importe: importe,
    p_forma: tipo === 'pago' ? (d.forma ?? null) : null,
    p_nota: d.nota ?? null,
    p_operacion: `${c.id}:${d.operacion}`,
    p_por: user.memberId ?? null,
  });
  if (error) return supaErr(res, error);
  try {
    json(res, 201, { ok: true, repetido: !!data?.repetido, ...(await estado(ws, c)) });
  } catch (e) {
    supaErr(res, e);
  }
};

/** POST /api/cuenta/movimientos/:id/anular — el dueño o un admin (queda tachado, no se borra). */
export const handleAnular = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const ws = wsId(user);
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'Movimiento no encontrado' });
  const { data, error } = await supabase.from('cuenta_movimientos').update({ anulado_at: new Date().toISOString() }).eq('id', id).eq('workspace_id', ws).is('anulado_at', null).select('contact_id').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Movimiento no encontrado' });
  const c = await contactoDe(ws, data.contact_id);
  try {
    json(res, 200, { ok: true, ...(await estado(ws, c)) });
  } catch (e) {
    supaErr(res, e);
  }
};

/** POST /api/contacts/:id/cuenta/enviar — el estado de cuenta por WhatsApp, desde nuestro número. */
export const handleEnviar = async (_req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const ws = wsId(user);
  if (await noIncluido(res, json, ws, 'cuenta_corriente')) return;
  const c = await contactoDe(ws, id);
  if (!c) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  try {
    const [{ data: w }, e] = await Promise.all([supabase.from('workspaces').select('id, name, commercial_name, config').eq('id', ws).single(), estado(ws, c)]);
    const texto = textoEstadoDeCuenta({ nombre: (c.name ?? '').split(' ')[0], negocio: w.commercial_name || w.name, movimientos: e.movimientos.filter((m) => !m.anulado_at), saldo: e.saldo, moneda: monedaPedidos(w) });
    const r = await avisarAlCliente({ ws, contactId: c.id, telefono: c.phone, texto, detalle: { tipo: 'estado_de_cuenta' }, idempotencia: `cuenta:${c.id}:${Date.now()}` });
    json(res, 200, { ok: true, enviado: r.enviado, explicacion: r.explicacion ?? null, texto });
  } catch (e) {
    supaErr(res, e);
  }
};

/**
 * GET /api/cuenta/deudores?limite= — los que más deben (con su nombre).
 * Quién: los roles que ven Proyectos, donde están los Pedidos. Lo frena el enrutador con
 * SECCIONES (services/accesos.js), la misma regla que "quién me debe" de Pipo. El teléfono
 * es un dato de Contactos: sale solo si el rol ve esa sección (auditoría 08/12, pista 2:
 * antes la lista entera le llegaba a cualquier persona del equipo).
 */
export const handleDeudores = async (_req, res, _p, url, user) => {
  const ws = wsId(user);
  const veContactos = (await accesosDe(user)).contactos !== 'no';
  const { data, error } = await supabase.rpc('cuenta_deudores', { p_ws: ws, p_limite: Number(url.searchParams.get('limite')) || 20 });
  if (error) return supaErr(res, error);
  const ids = (data ?? []).map((d) => d.contact_id);
  const { data: cs } = ids.length ? await supabase.from('contacts').select(`id, name, ${veContactos ? 'phone, ' : ''}cuenta_limite`).in('id', ids).eq('workspace_id', ws) : { data: [] };
  const porId = new Map((cs ?? []).map((c) => [c.id, c]));
  json(res, 200, {
    ok: true,
    deudores: (data ?? []).map((d) => ({ contacto: porId.get(d.contact_id) ?? { id: d.contact_id, name: null }, saldo: Number(d.saldo), ultimo_at: d.ultimo_at })),
  });
};

export const rutas = [
  ['GET', '/api/contacts/:id/cuenta', handleVer],
  ['PUT', '/api/contacts/:id/cuenta', handleConfigurar],
  ['POST', '/api/contacts/:id/cuenta/movimientos', handleRegistrar],
  ['POST', '/api/contacts/:id/cuenta/enviar', handleEnviar],
  ['POST', '/api/cuenta/movimientos/:id/anular', handleAnular],
  ['GET', '/api/cuenta/deudores', handleDeudores],
];
