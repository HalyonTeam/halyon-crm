/**
 * El precio de una propiedad con su período (09/10, pedido de Maxi): un
 * alquiler va "/ mes"; un alquiler temporario, "/ noche", "/ semana" o
 * "/ mes" (rubro_data.precio_por, por defecto mes); una venta, sin nada.
 * La misma regla que la API (services/precio-propiedad.js).
 */
export type PeriodoPrecio = 'noche' | 'semana' | 'mes';

export const PERIODOS_PRECIO: { value: PeriodoPrecio; label: string }[] = [
  { value: 'noche', label: 'Por noche' },
  { value: 'semana', label: 'Por semana' },
  { value: 'mes', label: 'Por mes' },
];

export function periodoDelPrecio(operacion: string | null | undefined, precioPor?: string | null): PeriodoPrecio | null {
  if (operacion === 'alquiler') return 'mes';
  if (operacion === 'alquiler_temporario') return precioPor === 'noche' || precioPor === 'semana' || precioPor === 'mes' ? precioPor : 'mes';
  return null;
}

/** "/ mes", "/ noche" o null. */
export const sufijoDelPeriodo = (periodo: PeriodoPrecio | null | undefined) => (periodo ? `/ ${periodo}` : null);
