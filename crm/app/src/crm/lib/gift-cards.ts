/**
 * Gift cards en el mostrador (T8): qué pasa al usarla, dicho antes de tocar
 * el botón, y por qué una no se puede usar. La API es la que garantiza que no
 * se use dos veces (bloquea la fila); esto es para que quede claro.
 */
import type { GiftCard } from '@/lib/crm-api';
import { diaRelativo, monto } from '@/lib/formato';

type Gift = Pick<GiftCard, 'monto' | 'saldo' | 'moneda' | 'estado' | 'usada_at' | 'concepto'>;

/** Lo que va a pasar al confirmar (null si el monto no sirve). */
export function despuesDeUsar(g: Gift, usa: number | null): { texto: string; boton: string; termina: boolean } | null {
  if (g.monto === null) return { texto: 'Queda usada: no se puede volver a usar.', boton: 'Usar y dar por usada', termina: true };
  const saldo = g.saldo ?? 0;
  if (usa === null || !Number.isFinite(usa) || usa <= 0 || usa > saldo) return null;
  if (usa === saldo) return { texto: 'Se usa todo el saldo: queda usada y no se puede volver a usar.', boton: `Usar ${monto(usa, g.moneda)} y dar por usada`, termina: true };
  return { texto: `Le quedan ${monto(saldo - usa, g.moneda)} para otra vez.`, boton: `Descontar ${monto(usa, g.moneda)}`, termina: false };
}

/** Por qué no se puede usar (null si está activa). */
export function motivoNoSeUsa(g: Gift): string | null {
  if (g.estado === 'activa') return null;
  if (g.estado === 'usada') return `Esta gift card ya se usó${g.usada_at ? ` ${diaRelativo(g.usada_at)}` : ''}: no se puede volver a usar.`;
  if (g.estado === 'vencida') return 'Esta gift card venció: ya no se puede usar.';
  return 'Esta gift card está anulada: no se puede usar.';
}

/**
 * ¿Se ofrece crear la primera gift card? (AU-63). Las gift cards no dependen
 * de la tarjeta de sellos: con la tarjeta apagada igual se puede emitir una,
 * si están prendidas y la persona puede cargar.
 */
export function ofrecerCrearGift(config: { gift_cards: boolean }, soloLectura: boolean): boolean {
  return config.gift_cards && !soloLectura;
}
