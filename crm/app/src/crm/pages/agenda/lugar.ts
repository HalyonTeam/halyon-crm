/**
 * Botón derecho en la Agenda (A1, Bloque 14): sobre un día y una hora se ve
 * lo que hay y se agrega ahí mismo (reunión, tarea o turno), con la fecha y la
 * hora ya puestas. En el celular, lo mismo tocando y manteniendo.
 */
import type { Accesos, TeamRole, TipoNegocio } from '@/lib/crm-api';
import { HORA_PX, mismoDia, type Evento, type TareaAgenda } from './eventos';

/** Día y hora de un lugar de la semana, a partir de la altura dentro de la columna del día (de a media hora). */
export function inicioDesdeY(dia: Date, y: number, horaPx = HORA_PX): Date {
  const media = Math.min(47, Math.max(0, Math.floor(y / (horaPx / 2))));
  const d = new Date(dia);
  d.setHours(0, media * 30, 0, 0);
  return d;
}

/**
 * La hora que se propone cuando se elige un día sin hora (la lista del
 * celular): hoy, la próxima media hora; otro día, las 9. Un día que ya pasó,
 * ninguna (no se agrega en el pasado).
 */
export function horaSugerida(dia: Date, ahora = new Date()): Date | null {
  if (mismoDia(dia, ahora)) {
    const d = new Date(ahora);
    d.setSeconds(0, 0);
    d.setMinutes(d.getMinutes() <= 30 ? 30 : 60);
    return mismoDia(d, ahora) ? d : null;
  }
  const d = new Date(dia);
  d.setHours(0, 0, 0, 0);
  if (d.getTime() < ahora.getTime()) return null;
  d.setHours(9, 0, 0, 0);
  return d;
}

/** ¿Ya pasó? (media hora de gracia, como tocar un hueco de la semana). */
export const yaPaso = (inicio: Date, ahora = new Date()) => inicio.getTime() < ahora.getTime() - 30 * 60_000;

/**
 * Lo que hay en ese lugar: con hora, lo que se pisa con esa hora (de ahí a una
 * hora); sin hora, todo el día. Más las tareas del día y cuántas cosas tiene
 * el día en total.
 */
export function loQueHay(eventos: Evento[], tareas: TareaAgenda[], inicio: Date, conHora: boolean) {
  const delDia = eventos.filter((e) => mismoDia(e.inicio, inicio)).sort((a, b) => a.inicio.getTime() - b.inicio.getTime());
  const fin = inicio.getTime() + 60 * 60_000;
  const enLaHora = conHora ? delDia.filter((e) => e.inicio.getTime() < fin && e.fin.getTime() > inicio.getTime()) : delDia;
  const tareasDelDia = tareas.filter((t) => t.due_date && mismoDia(new Date(t.due_date), inicio));
  return { eventos: enLaHora, tareas: tareasDelDia, totalDelDia: delDia.length + tareasDelDia.length };
}

export type QueAgregar = 'reunion' | 'tarea' | 'turno';

/**
 * Qué se puede agregar ahí, según el rol: reunión y tarea si puede cambiar la
 * Agenda y las Tareas; turno (o anotar a una clase, o una reserva) si la
 * empresa da turnos y el rol puede cambiar esa sección.
 */
export function queSePuedeAgregar(p: {
  role: TeamRole | null;
  accesos: Pick<Accesos, 'agenda' | 'tareas' | 'turnos'>;
  daTurnos: boolean;
}): QueAgregar[] {
  if (!p.role || p.role === 'viewer') return [];
  const lista: QueAgregar[] = [];
  if (p.accesos.agenda === 'editar') lista.push('reunion');
  if (p.accesos.tareas === 'editar') lista.push('tarea');
  if (p.daTurnos && p.accesos.turnos === 'editar') lista.push('turno');
  return lista;
}

/** Cómo se llama "turno" en el menú según el tipo de negocio. */
export function nombreTurno(tipo: TipoNegocio): string {
  return tipo === 'clases' ? 'Anotar a una clase' : tipo === 'gastronomia' ? 'Reserva' : 'Turno';
}

/** "10:30" de una fecha (para elegir el horario del turno). */
export const horaTexto = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
