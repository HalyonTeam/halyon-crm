/**
 * Etapas del embudo. Salen de la plantilla de la empresa (vienen con el
 * workspace); mientras no llegan, se usan las de la plantilla Ventas.
 */
import type { ApiWorkspace, Semaforo } from '@/lib/crm-api';

export type TipoEtapa = 'abierta' | 'ganada' | 'perdida';

export interface Etapa {
  id: string;
  nombre: string;
  tipo: TipoEtapa;
  /** Qué tiene que pasar para dar la etapa por cumplida (guía para quien vende). */
  terminadoCuando?: string;
  /** Días que una oportunidad puede quedarse quieta acá antes de enfriarse. */
  diasFrio?: number;
  /** Para qué sirve la etapa ("reunion" es la de la cita: "Visita agendada" en la inmobiliaria). */
  rol?: string;
}

export const ETAPAS_VENTAS: Etapa[] = [
  {
    id: 'nuevo',
    nombre: 'Nuevo',
    tipo: 'abierta',
    diasFrio: 1,
    terminadoCuando: 'Le escribiste o lo llamaste por primera vez.',
  },
  {
    id: 'contactado',
    nombre: 'Contactado',
    tipo: 'abierta',
    diasFrio: 3,
    terminadoCuando: 'Te respondió y sabés qué necesita.',
  },
  {
    id: 'interesado',
    nombre: 'Interesado',
    tipo: 'abierta',
    diasFrio: 2,
    terminadoCuando: 'Hay una necesidad clara y quiere avanzar.',
  },
  {
    id: 'reunion',
    nombre: 'Reunión',
    tipo: 'abierta',
    diasFrio: 3,
    terminadoCuando: 'La reunión se hizo.',
  },
  {
    id: 'seguimiento',
    nombre: 'Seguimiento',
    tipo: 'abierta',
    diasFrio: 7,
    terminadoCuando: 'Tiene fecha para volver a hablar.',
  },
  {
    id: 'propuesta',
    nombre: 'Propuesta',
    tipo: 'abierta',
    diasFrio: 5,
    terminadoCuando: 'Respondió la propuesta: sí o no.',
  },
  { id: 'ganado', nombre: 'Cerrado', tipo: 'ganada' },
  { id: 'descartado', nombre: 'Descartado', tipo: 'perdida' },
];

/** Etapas viejas (antes de las plantillas): solo para mostrarlas bien. */
const ETAPAS_VIEJAS: Record<string, Etapa> = {
  negociacion: { id: 'negociacion', nombre: 'En negociación', tipo: 'abierta' },
  cliente: { id: 'cliente', nombre: 'Cliente', tipo: 'ganada' },
  perdido: { id: 'perdido', nombre: 'Perdido', tipo: 'perdida' },
};

/** Etapas de la empresa (vienen con el workspace; si no, las de Ventas). */
export function etapasDe(workspace: ApiWorkspace | null | undefined): Etapa[] {
  const cfg = (workspace as { embudo?: { etapas?: Etapa[] } } | null)?.embudo
    ?.etapas;
  return cfg && cfg.length ? cfg : ETAPAS_VENTAS;
}

export function diasFrio(etapa: Etapa): number {
  return etapa.diasFrio ?? 5;
}

export function etapaPorId(
  id: string | null | undefined,
  etapas: Etapa[] = ETAPAS_VENTAS,
): Etapa {
  if (!id) return etapas[0]!;
  return (
    etapas.find((e) => e.id === id) ??
    ETAPAS_VIEJAS[id] ?? { id, nombre: id, tipo: 'abierta' }
  );
}

/**
 * Semáforo de interés. `corto` es lo que significa en palabras (EXP-13): el
 * color solo obliga a aprender una convención antes de usarlo.
 */
export const SEMAFORO: Record<
  Semaforo,
  { nombre: string; corto: string; ayuda: string; clase: string; punto: string }
> = {
  verde: {
    nombre: 'Verde',
    corto: 'Con interés',
    ayuda: 'Necesidad e interés: hay que avanzar.',
    clase: 'bg-verde-bg text-verde',
    punto: 'bg-verde',
  },
  amarillo: {
    nombre: 'Amarillo',
    corto: 'Más adelante',
    ayuda: 'Puede servir, pero no ahora: seguimiento con fecha.',
    clase: 'bg-ambar-bg text-ambar',
    punto: 'bg-amarillo',
  },
  rojo: {
    nombre: 'Rojo',
    corto: 'No encaja',
    ayuda: 'No le interesa o no encaja: cerrar amable y seguir.',
    clase: 'bg-rojo-bg text-rojo',
    punto: 'bg-rojo-punto',
  },
};

/**
 * A dónde se puede mover una oportunidad desde su tarjeta (P29): primero la
 * etapa que sigue, después las otras abiertas (en orden) y al final las de
 * cierre. Si ya está cerrada, todas las abiertas sirven para reabrirla.
 */
export function destinosDesde(
  actual: string,
  etapas: Etapa[],
): { siguiente: Etapa | null; abiertas: Etapa[]; cierres: Etapa[] } {
  const abiertas = etapas.filter((e) => e.tipo === 'abierta');
  const cierres = etapas.filter((e) => e.tipo !== 'abierta' && e.id !== actual);
  const i = abiertas.findIndex((e) => e.id === actual);
  const siguiente = i >= 0 ? (abiertas[i + 1] ?? null) : null;
  return {
    siguiente,
    abiertas: abiertas.filter((e) => e.id !== actual && e.id !== siguiente?.id),
    cierres,
  };
}

export const DOMINIO: Record<string, string> = {
  si: 'Tiene dominio',
  no: 'No tiene dominio',
  no_sabe: 'No sabe si tiene dominio',
};

/**
 * I3 (09/10): la etapa de la cita ("Visita agendada" en la inmobiliaria,
 * "Reunión" en ventas), o null si el embudo no tiene una.
 */
export function etapaDeCita(etapas: Etapa[]): Etapa | null {
  return etapas.find((e) => e.tipo === 'abierta' && e.rol === 'reunion') ?? etapas.find((e) => e.tipo === 'abierta' && e.id === 'visita') ?? null;
}

/** I3: ¿tiene una cita por venir? (si no, al pasar a "Visita agendada" se abre el formulario). */
export function tieneCitaPorVenir(reuniones: Array<{ inicio: string; estado: string }>, ahora = Date.now()) {
  return reuniones.some((r) => r.estado === 'agendada' && new Date(r.inicio).getTime() > ahora);
}
