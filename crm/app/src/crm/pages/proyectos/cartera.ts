/**
 * I2: el encabezado de Propiedades y el filtro "Todas" cuentan lo mismo. Las
 * activas van "en cartera" y las cerradas (vendidas, alquiladas, retiradas)
 * se dicen aparte: "6 en cartera · 1 cerrada" al lado de "Todas 7".
 */
export function resumenCartera(total: number, activas: number): string {
  const cerradas = Math.max(0, total - activas);
  return `${activas} en cartera${cerradas ? ` · ${cerradas === 1 ? '1 cerrada' : `${cerradas} cerradas`}` : ''}`;
}
