import type { ApiProduct } from '@/lib/crm-api';

/**
 * El precio de un producto como se muestra en toda la app (V1, Bloque 11):
 * "$ 18.500" en pesos, "USD 120" en dólares y "A consultar" si no tiene.
 * Sale de `precio` y `moneda`; `price_usd` es del catálogo viejo y solo se
 * usa si el producto todavía no tiene el precio nuevo.
 */
export function precioDeProducto(p: Pick<ApiProduct, 'precio' | 'moneda'> & { price_usd?: number | null }): string {
  const viejo = p.precio == null && Number(p.price_usd) > 0;
  const valor = viejo ? Number(p.price_usd) : p.precio == null ? null : Number(p.precio);
  if (valor === null || !Number.isFinite(valor) || valor <= 0) return 'A consultar';
  const n = valor.toLocaleString('es-AR', { maximumFractionDigits: 2 });
  // CV-162: en pesos argentinos "$"; en las demás, el código (USD, EUR, UYU…)
  const m = viejo ? 'USD' : p.moneda || 'ARS';
  return m === 'ARS' ? `$\u00a0${n}` : `${m}\u00a0${n}`;
}

export type VistaProductos = 'list' | 'grid';

/**
 * En el celular la lista en tabla no entra (el precio quedaba fuera de la
 * pantalla): ahí siempre se ven las tarjetas, elija lo que elija la persona
 * en la compu.
 */
export const vistaSegunPantalla = (elegida: VistaProductos, esCompu: boolean): VistaProductos => (esCompu ? elegida : 'grid');

/**
 * Mandar un producto desde Productos (PR1): a qué charlas se le puede mandar
 * (las de mensajes, no el correo) y si sale directo o hay que abrir la charla
 * (en WhatsApp, pasadas 24 h desde su último mensaje, primero va una plantilla).
 */
type CharlaParaMandar = { canal: string; ventana_abierta: boolean; ultimo_mensaje_at: string | null };

export function charlasParaMandar<T extends CharlaParaMandar>(charlas: T[]): T[] {
  return charlas
    .filter((c) => c.canal !== 'email')
    .sort((a, b) => (b.ultimo_mensaje_at ?? '').localeCompare(a.ultimo_mensaje_at ?? ''));
}

export function comoMandar(c: CharlaParaMandar): 'directo' | 'plantilla' {
  return c.canal === 'whatsapp' && !c.ventana_abierta ? 'plantilla' : 'directo';
}
