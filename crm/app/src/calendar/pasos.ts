/**
 * P1: un paso de la página pública se tilda cuando la persona eligió algo,
 * no porque la página lo preeligió (el primer día libre, "Me da igual" o "2
 * personas" se ven como sugerencia, sin tilde verde).
 */
export function pasoListo(valor: unknown, elegidoPorLaPersona: boolean): boolean {
  return elegidoPorLaPersona && valor !== null && valor !== undefined && valor !== '';
}

export type EstadoDiaPublico = 'pasado' | 'fuera' | 'cerrado' | 'completo' | 'libre' | 'cargando';

/**
 * P2: los cinco estados de un día en el calendario de la página: pasado, fuera
 * de lo que se puede reservar, cerrado (feriado, cierre, día sin horario o sin
 * clase), completo o libre. Antes, todo día sin lugar se pintaba igual.
 */
export function estadoDiaPublico(d: string, { hoy, tope, info, cargando }: { hoy: string; tope: string; info?: { libres: number; cerrado?: string } | null; cargando: boolean }): EstadoDiaPublico {
  if (d < hoy) return 'pasado';
  if (d > tope) return 'fuera';
  if (info?.cerrado) return 'cerrado';
  if (!info) return cargando ? 'cargando' : 'fuera';
  return info.libres > 0 ? 'libre' : 'completo';
}

/** La palabra chiquita debajo del número (solo cuando ayuda). */
export function etiquetaDiaPublico(estado: EstadoDiaPublico, cerrado?: string): string | null {
  if (estado === 'cerrado') return cerrado?.startsWith('Feriado') ? 'feriado' : cerrado === 'No hay clase ese día' ? 'sin clase' : 'cerrado';
  if (estado === 'completo') return 'completo';
  return null;
}
