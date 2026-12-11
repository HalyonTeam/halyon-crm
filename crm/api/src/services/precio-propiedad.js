// El precio de una propiedad con su período (09/10, pedido de Maxi): un
// alquiler se cobra por mes; un alquiler temporario, por noche, por semana o
// por mes (rubro_data.precio_por, por defecto "mes"); una venta, sin período.
// Una sola regla para la página pública, el CRM y lo que dice el agente.

export const PERIODOS = Object.freeze(['noche', 'semana', 'mes']);

/** 'mes' | 'noche' | 'semana' | null (venta, o sin operación). */
export function periodoDelPrecio(r = {}) {
  if (r?.operacion === 'alquiler') return 'mes';
  if (r?.operacion === 'alquiler_temporario') return PERIODOS.includes(r.precio_por) ? r.precio_por : 'mes';
  return null;
}

/** "ARS 95.000 por noche" o "USD 118.000" (para el agente y Pipo). */
export function textoDelPrecio(precio, moneda, periodo) {
  const n = Number(precio);
  if (!Number.isFinite(n) || n <= 0) return null;
  return `${moneda === 'ARS' ? 'ARS' : 'USD'} ${n.toLocaleString('es-AR')}${periodo ? ` por ${periodo}` : ''}`;
}
