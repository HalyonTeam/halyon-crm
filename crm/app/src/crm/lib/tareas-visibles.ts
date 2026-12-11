/**
 * Tanda 1 (A1 y A2): una sola regla de qué tareas ve cada uno y cuáles puede
 * tildar. La usan Tareas, la Agenda, el número rojo del menú y la campana
 * (Hoy hace lo mismo en la API).
 *
 * - Por defecto, "Mías": las de la persona y las que no tienen a nadie.
 * - "Todo el equipo" solo si le llega lo del equipo (dueños, administración
 *   y ventas si la empresa eligió "ven todo") y el equipo es de más de uno.
 * - Tildar o borrar la tarea de otra persona es de su responsable o de quien
 *   administra (la API también lo cumple).
 */

interface ConResponsable {
  assigned_to?: string | null;
}

/** ¿Es mía o de nadie? Sin saber quién soy, cuenta todo (como antes). */
export function esMiaODeNadie(t: ConResponsable, yo: string | null | undefined): boolean {
  return !yo || !t.assigned_to || t.assigned_to === yo;
}

/** Las tareas que se ven: las mías y las de nadie, o todas con "Todo el equipo". */
export function tareasVisibles<T extends ConResponsable>(tareas: T[], { yo, equipoEntero }: { yo: string | null | undefined; equipoEntero: boolean }): T[] {
  return equipoEntero ? tareas : tareas.filter((t) => esMiaODeNadie(t, yo));
}

/** ¿Se ofrece "Todo el equipo"? Solo si le llega lo del equipo y hay más de una persona. */
export function ofrecerTodoElEquipo({ veEquipo, personas }: { veEquipo: boolean; personas: number }): boolean {
  return veEquipo && personas > 1;
}

/** ¿Puede tildar (o borrar) esta tarea? Dueños y administración, cualquiera; el resto, las suyas y las de nadie. */
export function puedeTildar(t: ConResponsable, { yo, gestion }: { yo: string | null | undefined; gestion: boolean }): boolean {
  return gestion || esMiaODeNadie(t, yo);
}
