/**
 * CV-170 · Pedidos: nombres, el paso siguiente de cada estado y los textos
 * cortos de entrega y pago. Las reglas de verdad están en la API
 * (services/pedidos.js); esto es lo que necesita la pantalla.
 */
import type { ApiPedido, AvisoPedido, EntregaPedido, EstadoPedido, FormaDePago, OrigenPedido } from '@/lib/crm-api';

export const NOMBRE_ESTADO: Record<EstadoPedido, string> = {
  nuevo: 'Nuevo',
  confirmado: 'Confirmado',
  preparando: 'En preparación',
  listo: 'Listo',
  en_camino: 'En camino',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

export const TONO_ESTADO: Record<EstadoPedido, 'verde' | 'ambar' | 'rojo' | 'gris' | 'violeta'> = {
  nuevo: 'ambar',
  confirmado: 'violeta',
  preparando: 'violeta',
  listo: 'verde',
  en_camino: 'verde',
  entregado: 'gris',
  cancelado: 'rojo',
};

export const TERMINADO = (e: EstadoPedido) => e === 'entregado' || e === 'cancelado';

/** Qué aviso le corresponde al cliente en un estado (igual que en la API; "Listo" depende de cómo se entrega). */
export function avisoDelEstado(estado: EstadoPedido, entrega: EntregaPedido): AvisoPedido | null {
  if (estado === 'listo') return entrega === 'envio' ? 'listo_envio' : entrega === 'mesa' ? null : 'listo_retiro';
  return estado === 'nuevo' ? null : (estado as AvisoPedido);
}

/** Las columnas del tablero (sin "En camino" si la empresa no hace envíos y no hay ninguno en camino). */
export function columnas(conEnvios: boolean): EstadoPedido[] {
  return ['nuevo', 'confirmado', 'preparando', 'listo', ...(conEnvios ? (['en_camino'] as const) : []), 'entregado'];
}

/** "Listo para retirar", "Listo para salir" o "Listo para servir", según cómo se entrega. */
export function nombreEstadoDe(p: Pick<ApiPedido, 'estado' | 'entrega'>): string {
  if (p.estado !== 'listo') return NOMBRE_ESTADO[p.estado];
  return p.entrega === 'envio' ? 'Listo para salir' : p.entrega === 'mesa' ? 'Listo para servir' : 'Listo para retirar';
}

/** El paso que sigue (el botón de la tarjeta): null si ya terminó. */
export function siguiente(p: Pick<ApiPedido, 'estado' | 'entrega'>): { estado: EstadoPedido; accion: string } | null {
  switch (p.estado) {
    case 'nuevo':
      return { estado: 'confirmado', accion: 'Confirmar' };
    case 'confirmado':
      return { estado: 'preparando', accion: 'Preparar' };
    case 'preparando':
      return { estado: 'listo', accion: 'Está listo' };
    case 'listo':
      return p.entrega === 'envio' ? { estado: 'en_camino', accion: 'Salió' } : { estado: 'entregado', accion: 'Entregado' };
    case 'en_camino':
      return { estado: 'entregado', accion: 'Entregado' };
    default:
      return null;
  }
}

/** Los estados a los que se puede mover un pedido (para "Mover a"). */
export function estadosPara(entrega: EntregaPedido): EstadoPedido[] {
  return (['nuevo', 'confirmado', 'preparando', 'listo', 'en_camino', 'entregado', 'cancelado'] as EstadoPedido[]).filter((e) => e !== 'en_camino' || entrega === 'envio');
}

/**
 * CV-199 (Maxi, 12/10): el estado anterior, para "Volver a…" en la ficha (en
 * vez del desplegable "Mover a"). Cancelado se reabre como Nuevo.
 */
export function anterior(p: Pick<ApiPedido, 'estado' | 'entrega'>): EstadoPedido | null {
  if (p.estado === 'cancelado') return 'nuevo';
  const orden = estadosPara(p.entrega).filter((e) => e !== 'cancelado');
  const i = orden.indexOf(p.estado);
  return i > 0 ? orden[i - 1]! : null;
}

export const NOMBRE_ENTREGA: Record<EntregaPedido, string> = { retiro: 'Retira', envio: 'Envío', mesa: 'Mesa' };
export const NOMBRE_PAGO: Record<FormaDePago | 'cuenta', string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', otro: 'Otro', cuenta: 'A cuenta' };
export const NOMBRE_ORIGEN: Record<OrigenPedido, string> = { mostrador: 'Mostrador', whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook', web: 'Web', telefono: 'Teléfono', otro: 'Otro' };

/** "2 × Empanada de carne, 1 × Pizza" (lo que entra en una tarjeta). */
export function resumenItems(items: Pick<ApiPedido['items'][number], 'cantidad' | 'nombre'>[], max = 3): string {
  const partes = items.slice(0, max).map((i) => `${Number(i.cantidad).toLocaleString('es-AR')} × ${i.nombre}`);
  const resto = items.length - max;
  return resto > 0 ? `${partes.join(', ')} y ${resto} más` : partes.join(', ');
}

/** A nombre de quién está el pedido. */
export const clienteDe = (p: Pick<ApiPedido, 'contact' | 'cliente_nombre' | 'cliente_telefono'>) => p.contact?.name || p.cliente_nombre || p.cliente_telefono || 'Sin nombre';

/** Subtotal y total con lo que se está cargando (la API vuelve a calcularlo al guardar). */
export function totalesDe(items: { cantidad: number; precio: number | null }[], { entrega, costoEnvio = 0, descuento = 0 }: { entrega: EntregaPedido; costoEnvio?: number; descuento?: number }) {
  const subtotal = Math.round(items.reduce((s, i) => s + (Number(i.cantidad) || 0) * (Number(i.precio) || 0), 0) * 100) / 100;
  const envio = entrega === 'envio' ? Number(costoEnvio) || 0 : 0;
  return { subtotal, envio, total: Math.max(0, subtotal + envio - (Number(descuento) || 0)) };
}

/** ¿Está atrasado? (tenía hora y ya pasó sin entregarse) */
export const atrasado = (p: Pick<ApiPedido, 'para_cuando' | 'estado'>, ahora = Date.now()) => !!p.para_cuando && !TERMINADO(p.estado) && new Date(p.para_cuando).getTime() < ahora;
