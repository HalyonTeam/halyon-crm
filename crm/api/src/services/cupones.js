// CV-186 · Cupones de descuento (migración 0088). El descuento se calcula y el
// uso se marca en la base, en la misma transacción (cupones_aplicar): un
// pedido usa un cupón una sola vez y un cupón nunca se cuenta dos veces. Acá
// están la vista previa (para mostrar el descuento antes de cobrar) y los
// textos de cada motivo.
import { supabase } from '../db.js';

/** Por qué no vale un cupón, en palabras para el que lo usa. */
export const MOTIVOS = {
  cupon_no_existe: 'Ese cupón no existe. Revisá cómo está escrito.',
  cupon_apagado: 'Ese cupón está pausado.',
  cupon_vencido: 'Ese cupón ya venció.',
  cupon_minimo: 'La compra no llega al monto mínimo del cupón.',
  cupon_agotado: 'Ese cupón ya se usó todas las veces que se podía.',
  cupon_no_es_para_vos: 'Ese cupón es para otros clientes.',
  cupon_ya_usado: 'Este cliente ya usó ese cupón.',
  cupon_sin_cliente: 'Para usar ese cupón hay que elegir el cliente.',
  pedido_con_cupon: 'Este pedido ya tiene un cupón.',
  // CV-220: en turnos y clases
  turno_con_cupon: 'Este turno ya tiene un cupón.',
  turno_sin_precio: 'Este turno no tiene precio: el cupón se descuenta del precio del servicio.',
  turno_no_existe: 'No encontramos ese turno.',
};

export const normalizarCodigo = (c) => String(c ?? '').trim().toUpperCase();

/** Lo que descuenta un cupón sobre el subtotal de los productos (sin el envío). */
export function descuentoDe(cupon, subtotal) {
  const base = Math.max(0, Number(subtotal) || 0);
  const d = cupon.tipo === 'porcentaje' ? Math.round(base * Number(cupon.valor)) / 100 : Math.min(Number(cupon.valor), base);
  return Math.round(d * 100) / 100;
}

/**
 * Revisa un cupón sin usarlo (la vista previa del POS y la tienda). Devuelve
 * { ok, cupon, descuento } o { ok: false, motivo, error }. La regla de verdad
 * es la de la base al aplicarlo: esto puede quedar viejo un segundo después.
 */
export async function revisarCupon(ws, { codigo, subtotal, contactId = null, clienteNuevo = false }) {
  const cod = normalizarCodigo(codigo);
  const mal = (motivo) => ({ ok: false, motivo, error: MOTIVOS[motivo] });
  if (!/^[A-Z0-9_-]{3,30}$/.test(cod)) return mal('cupon_no_existe');
  const { data: c, error } = await supabase
    .from('cupones')
    .select('id, codigo, tipo, valor, minimo, vence_at, tope_usos, tope_por_cliente, para, activo, usos')
    .eq('workspace_id', ws)
    .eq('codigo', cod)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw error;
  if (!c) return mal('cupon_no_existe');
  if (!c.activo) return mal('cupon_apagado');
  if (c.vence_at && Date.parse(c.vence_at) < Date.now()) return mal('cupon_vencido');
  if (c.minimo != null && Number(subtotal) < Number(c.minimo)) return { ...mal('cupon_minimo'), error: `La compra tiene que llegar a ${Number(c.minimo).toLocaleString('es-AR')} para usar ese cupón.` };
  if (c.tope_usos != null && c.usos >= c.tope_usos) return mal('cupon_agotado');
  // Un cliente nuevo (la tienda, con un WhatsApp que todavía no es contacto) no lo usó nunca
  if (c.para !== 'elegidos' && c.tope_por_cliente != null && !contactId && clienteNuevo) return { ok: true, cupon: { id: c.id, codigo: c.codigo, tipo: c.tipo, valor: Number(c.valor) }, descuento: descuentoDe(c, subtotal) };
  if (c.para === 'elegidos' || c.tope_por_cliente != null) {
    if (!contactId) return mal('cupon_sin_cliente');
    if (c.para === 'elegidos') {
      const { data: x } = await supabase.from('cupon_clientes').select('contact_id').eq('cupon_id', c.id).eq('contact_id', contactId).maybeSingle();
      if (!x) return mal('cupon_no_es_para_vos');
    }
    if (c.tope_por_cliente != null) {
      const { count } = await supabase.from('cupon_usos').select('id', { count: 'exact', head: true }).eq('cupon_id', c.id).eq('contact_id', contactId);
      if ((count ?? 0) >= c.tope_por_cliente) return mal('cupon_ya_usado');
    }
  }
  return { ok: true, cupon: { id: c.id, codigo: c.codigo, tipo: c.tipo, valor: Number(c.valor) }, descuento: descuentoDe(c, subtotal) };
}

/**
 * Aplica el cupón a un pedido recién creado (en la base, todo junto). Devuelve
 * { ok, descuento } o { ok: false, motivo, error } (y el pedido queda sin cupón).
 */
export async function aplicarCupon(ws, pedidoId, codigo) {
  const { data, error } = await supabase.rpc('cupones_aplicar', { p_ws: ws, p_pedido: pedidoId, p_codigo: normalizarCodigo(codigo) });
  if (error) {
    const motivo = Object.keys(MOTIVOS).find((m) => error.message?.includes(m));
    if (motivo) return { ok: false, motivo, error: MOTIVOS[motivo] };
    throw error;
  }
  return { ok: true, descuento: Number(data?.descuento ?? 0), codigo: data?.codigo ?? normalizarCodigo(codigo) };
}

/**
 * Lo que vuelve el pedido a como estaba antes del cupón (para cambiar sus
 * productos o reabrirlo, y después volver a aplicarlo): sin el cupón y con su
 * descuento devuelto al total. El uso, si estaba, se libera.
 */
export function sinElCupon(pedido) {
  const desc = Number(pedido.cupon_descuento ?? 0);
  return { cupon_id: null, cupon_codigo: null, cupon_descuento: 0, descuento: Math.max(0, Number(pedido.descuento ?? 0) - desc), total: Number(pedido.total ?? 0) + desc };
}

/** Si el pedido se cancela, el cupón vuelve a estar disponible. */
export async function liberarCupon(ws, pedidoId) {
  const { error } = await supabase.rpc('cupones_liberar', { p_ws: ws, p_pedido: pedidoId });
  if (error) throw error;
}

/**
 * CV-220: aplica un cupón a un turno o una clase (en la base, junto con su
 * uso). Devuelve { ok, descuento, codigo, precio } o { ok: false, motivo, error }.
 */
export async function aplicarCuponTurno(ws, turnoId, codigo) {
  const { data, error } = await supabase.rpc('cupones_aplicar_turno', { p_ws: ws, p_turno: turnoId, p_codigo: normalizarCodigo(codigo) });
  if (error) {
    const motivo = Object.keys(MOTIVOS).find((m) => error.message?.includes(m));
    if (motivo) return { ok: false, motivo, error: MOTIVOS[motivo] };
    throw error;
  }
  return { ok: true, descuento: Number(data?.descuento ?? 0), codigo: data?.codigo ?? normalizarCodigo(codigo), precio: Number(data?.precio ?? 0) };
}

/** CV-220: saca el cupón de un turno (el cupón vuelve a estar disponible). */
export async function liberarCuponTurno(ws, turnoId) {
  const { data, error } = await supabase.rpc('cupones_liberar_turno', { p_ws: ws, p_turno: turnoId });
  if (error) throw error;
  return data === true;
}

/**
 * Auditoría 14/10: los motivos que dependen de la persona. Afuera (sin login)
 * no se dicen: con un teléfono cualquiera se averiguaba si era cliente, si el
 * cupón era suyo o si ya lo había usado. Se revisan al reservar o pedir.
 */
export const CUPON_POR_PERSONA = ['cupon_sin_cliente', 'cupon_no_es_para_vos', 'cupon_ya_usado'];
