/**
 * Cuentas chicas de "Tu día" (CV-72), aparte para probarlas: dónde cae cada
 * hora en la franja, cómo se dice una duración y cuánto cambió un número
 * contra la semana anterior.
 */

/** Minutos del día (hora del navegador) de una fecha ISO. */
export function minutosDe(iso: string): number {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes();
}

/** "09:30" de los minutos del día. */
export function horaDeMinutos(m: number): string {
  const h = Math.floor(m / 60) % 24;
  return `${String(h).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Dónde cae ese minuto en la franja (0 a 100). */
export function porcentaje(m: number, rango: { desde: number; hasta: number }): number {
  const total = Math.max(1, rango.hasta - rango.desde);
  return Math.min(100, Math.max(0, ((m - rango.desde) / total) * 100));
}

/** "45 min", "2 h", "1 h 30". */
export function duracionCorta(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? `${h} h ${r}` : `${h} h`;
}

/**
 * Cómo viene un número contra la semana anterior: la diferencia, su signo y
 * el texto para leer en voz alta ("4 más que la semana pasada"). null si no
 * hay con qué comparar.
 */
export function comparar(actual: number, anterior: number | undefined | null): { diferencia: number; tendencia: 'sube' | 'baja' | 'igual'; texto: string } | null {
  if (anterior == null) return null;
  const diferencia = actual - anterior;
  if (diferencia === 0) return { diferencia, tendencia: 'igual', texto: 'igual que la semana pasada' };
  const n = Math.abs(diferencia);
  return { diferencia, tendencia: diferencia > 0 ? 'sube' : 'baja', texto: `${n} ${diferencia > 0 ? 'más' : 'menos'} que la semana pasada` };
}

/** Cambio en % contra la semana anterior (para la plata), o null si la anterior fue 0. */
export function cambioPorcentual(actual: number, anterior: number): number | null {
  if (!anterior) return null;
  return Math.round(((actual - anterior) / anterior) * 100);
}
