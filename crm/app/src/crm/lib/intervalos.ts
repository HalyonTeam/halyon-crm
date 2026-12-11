/**
 * Cada cuánto se actualizan las pantallas mientras están a la vista (CV-29).
 * Turnos, reservas, clases, Hoy y Agenda cambian seguido (entran turnos por la
 * página o el agente): 15 s. Correo se usa poco: 2 minutos (y al entrar).
 * Cuando se prenda el "al instante" (CV-30), esto queda de respaldo.
 */
export const ACTUALIZAR_VIVO_MS = 15_000;
export const ACTUALIZAR_CORREO_MS = 120_000;
