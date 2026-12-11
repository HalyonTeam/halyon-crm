/**
 * Tipos de negocio de turnos (T1, Bloque 12): turnos de a uno (peluquería,
 * estética), clases con cupo o gastronomía (reserva de mesas). De acá sale
 * cómo se llama la sección y cada cosa en la pantalla.
 */
import { CalendarClock, GraduationCap, UtensilsCrossed, type LucideIcon } from '@/components/iconos';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import type { ApiTurno, ApiWorkspace, ClaseDelDia, TipoNegocio } from '@/lib/crm-api';

export interface TextosTipo {
  /** Nombre de la sección en el menú. */
  seccion: string;
  /** "turno", "clase", "reserva". */
  uno: string;
  varios: string;
  /** El botón principal: "Turno", "Anotar", "Reserva". */
  nuevo: string;
  /** Para elegir el tipo en la configuración. */
  titulo: string;
  ayuda: string;
  ejemplos: string;
  icono: LucideIcon;
}

export const TIPOS: Record<TipoNegocio, TextosTipo> = {
  servicios: {
    seccion: 'Turnos',
    uno: 'turno',
    varios: 'turnos',
    nuevo: 'Turno',
    titulo: 'Turnos de a uno',
    ayuda: 'Cada turno es de una persona, con quien atiende.',
    ejemplos: 'Peluquerías, barberías, estética, uñas, masajes',
    icono: CalendarClock,
  },
  clases: {
    seccion: 'Clases',
    uno: 'clase',
    varios: 'clases',
    nuevo: 'Anotar',
    titulo: 'Clases con cupo',
    ayuda: 'A cada clase se anotan varias personas, hasta llenar el cupo.',
    ejemplos: 'Yoga, pilates, gimnasios, talleres, academias',
    icono: GraduationCap,
  },
  gastronomia: {
    seccion: 'Reservas',
    uno: 'reserva',
    varios: 'reservas',
    nuevo: 'Reserva',
    titulo: 'Reserva de mesas',
    ayuda: 'Se reserva una mesa para un horario y una cantidad de personas.',
    ejemplos: 'Restaurantes, bares, cafés, cervecerías',
    icono: UtensilsCrossed,
  },
};

export const ORDEN_TIPOS: TipoNegocio[] = ['servicios', 'clases', 'gastronomia'];

/** El tipo de negocio de la empresa (turnos de a uno si no eligió otro). */
export function tipoDe(workspace: ApiWorkspace | null | undefined): TipoNegocio {
  const t = workspace?.tipo_negocio;
  return t && t in TIPOS ? t : 'servicios';
}

export function useTipoNegocio(): { tipo: TipoNegocio; textos: TextosTipo } {
  const { workspace } = useWorkspace();
  const tipo = tipoDe(workspace);
  return { tipo, textos: TIPOS[tipo] };
}

/**
 * Si a esa clase todavía se puede anotar gente desde el panel: mientras no
 * haya terminado (el que llegó sobre la hora) y le quede lugar. El sobrecupo
 * a propósito se hace desde "Anotar" → "Otro horario".
 */
export function seAnotaEn(clase: Pick<ClaseDelDia, 'fin' | 'lugares'>, ahora: number = Date.now()): boolean {
  return clase.lugares > 0 && new Date(clase.fin).getTime() >= ahora;
}

/**
 * Cuántos anotados a clases hay en una lista de turnos: los que tienen lugar
 * en una clase y no faltaron. Los turnos de una persona (una clase particular)
 * no cuentan. La tira de la semana y el resumen del día usan la misma cuenta.
 */
export function anotadosAClases(turnos: Pick<ApiTurno, 'status' | 'service'>[]): number {
  return turnos.filter((t) => (t.service?.cupo ?? 0) > 1 && t.status !== 'cancelled' && t.status !== 'no_show').length;
}

/**
 * Cómo se nombra el negocio en el ejemplo del saludo del agente: que a un
 * restaurante no le diga "la peluquería".
 */
export function negocioDeEjemplo(rubro: string | null | undefined, tipo: TipoNegocio): string {
  if (rubro !== 'turnos') return 'la empresa';
  if (tipo === 'clases') return 'el estudio';
  return tipo === 'gastronomia' ? 'el restaurante' : 'la peluquería';
}
