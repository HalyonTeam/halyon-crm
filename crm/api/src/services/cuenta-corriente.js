// CV-189 · Cuenta corriente de clientes (migración 0089, plan Pro). Las
// cuentas se hacen en la base (cuenta_cargar_pedido, cuenta_registrar): acá
// están los textos, el estado de cuenta para mandar y anular el cargo de un
// pedido cancelado.
import { formateador } from '../lib/hora.js';
import { supabase } from '../db.js';
import { textoPrecio } from '../lib/monedas.js';

export const MOTIVOS_CUENTA = {
  cuenta_sin_cliente: 'Para vender a cuenta hay que elegir el cliente.',
  cuenta_no_habilitada: 'Ese cliente no tiene cuenta corriente. Se habilita en su ficha → Cuenta.',
  cuenta_limite: 'Con esta compra pasa el límite de su cuenta.',
};

const motivoDe = (error) => Object.keys(MOTIVOS_CUENTA).find((m) => error?.message?.includes(m));

/** El saldo de un cliente (positivo: lo que debe). */
export async function saldoDe(ws, contactId) {
  const { data, error } = await supabase.rpc('cuenta_saldo', { p_ws: ws, p_contact: contactId });
  if (error) throw error;
  return Number(data ?? 0);
}

/** Carga a cuenta un pedido recién creado. { ok, saldo, limite } o { ok: false, motivo, error }. */
export async function cargarPedidoACuenta(ws, pedidoId, { forzar = false, por = null } = {}) {
  const { data, error } = await supabase.rpc('cuenta_cargar_pedido', { p_ws: ws, p_pedido: pedidoId, p_forzar: forzar, p_por: por });
  if (error) {
    const motivo = motivoDe(error);
    if (motivo) return { ok: false, motivo, error: MOTIVOS_CUENTA[motivo] };
    throw error;
  }
  return { ok: true, saldo: Number(data?.saldo ?? 0), limite: data?.limite == null ? null : Number(data.limite) };
}

/** Si el pedido se cancela o se borra, su cargo deja de contar. */
export async function anularCargoDelPedido(ws, pedidoId) {
  const { error } = await supabase.from('cuenta_movimientos').update({ anulado_at: new Date().toISOString() }).eq('workspace_id', ws).eq('pedido_id', pedidoId).eq('tipo', 'cargo').is('anulado_at', null);
  if (error) throw error;
}

const fecha = formateador('es-AR', { day: '2-digit', month: '2-digit' });

/** El estado de cuenta en texto, para mandarlo por WhatsApp (los últimos movimientos y el saldo). */
export function textoEstadoDeCuenta({ nombre, negocio, movimientos, saldo, moneda = 'ARS' }) {
  const lineas = movimientos
    .slice(0, 10)
    .reverse()
    .map((m) => `• ${fecha.format(new Date(m.created_at))} ${m.tipo === 'pago' ? 'Pago' : m.nota || (m.tipo === 'cargo' ? 'Compra' : 'Ajuste')}: ${m.importe < 0 ? '−' : ''}${textoPrecio(Math.abs(m.importe), moneda)}`);
  const cierre = saldo > 0 ? `Saldo a pagar: ${textoPrecio(saldo, moneda)}.` : saldo < 0 ? `Tenés ${textoPrecio(-saldo, moneda)} a favor.` : 'Tu cuenta está al día. ¡Gracias!';
  return [`Hola${nombre ? ` ${nombre}` : ''}, este es tu estado de cuenta en ${negocio}:`, '', ...lineas, '', cierre].join('\n');
}
