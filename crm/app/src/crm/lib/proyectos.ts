/**
 * Etapas de los proyectos (vienen con el workspace; si no, las de Ventas) y el
 * avance, que sale de los entregables hechos.
 */
import type { ApiWorkspace, EtapaProyecto } from '@/lib/crm-api';

export const ETAPAS_PROYECTO: EtapaProyecto[] = [
  {
    id: 'material',
    nombre: 'Juntando material',
    tipo: 'activa',
    ayuda: 'Logo, fotos, textos y accesos del cliente.',
  },
  {
    id: 'diseno',
    nombre: 'Diseño',
    tipo: 'activa',
    ayuda: 'Propuesta visual para que el cliente apruebe.',
  },
  {
    id: 'desarrollo',
    nombre: 'Desarrollo',
    tipo: 'activa',
    ayuda: 'Armado de la web con el contenido real.',
  },
  {
    id: 'revision',
    nombre: 'Revisión del cliente',
    tipo: 'activa',
    ayuda: 'El cliente la mira y pide cambios.',
  },
  {
    id: 'publicado',
    nombre: 'Publicado',
    tipo: 'terminada',
    ayuda: 'Online y entregado.',
  },
];

/**
 * Estados de una propiedad (PP4, parche hasta la Fase 0). Son internos: no se
 * ven en lo publicado. Los mismos que la plantilla inmobiliaria de la API.
 */
export const ETAPAS_PROPIEDAD: EtapaProyecto[] = [
  { id: 'captacion', nombre: 'En captación', tipo: 'activa', ayuda: 'Fotos, datos y documentación.' },
  { id: 'tasacion', nombre: 'Tasación', tipo: 'activa', ayuda: 'Definiendo el valor con el propietario.' },
  { id: 'publicada', nombre: 'Publicada', tipo: 'activa', ayuda: 'En los portales y en la web.' },
  { id: 'reservada', nombre: 'Reservada', tipo: 'activa', ayuda: 'Con seña o reserva.' },
  { id: 'cerrada', nombre: 'Vendida o alquilada', tipo: 'terminada', ayuda: 'Operación terminada.' },
  { id: 'pausada', nombre: 'Pausada', tipo: 'terminada', ayuda: 'Retirada por ahora: no se ofrece.' },
];

const IDS_AGENCIA = new Set(ETAPAS_PROYECTO.map((e) => e.id));

export function etapasProyectoDe(
  workspace: ApiWorkspace | null | undefined,
): EtapaProyecto[] {
  const cfg = (workspace as { proyectos?: { etapas?: EtapaProyecto[] } } | null)
    ?.proyectos?.etapas;
  // Una inmobiliaria nunca ve las etapas de agencia web (Juntando material, Diseño…)
  if (workspace?.plantilla_principal === 'inmobiliaria') {
    const deAgencia = !!cfg?.length && cfg.every((e) => IDS_AGENCIA.has(e.id));
    return cfg && cfg.length && !deAgencia ? cfg : ETAPAS_PROPIEDAD;
  }
  return cfg && cfg.length ? cfg : ETAPAS_PROYECTO;
}

export function etapaProyecto(
  id: string,
  etapas: EtapaProyecto[],
): EtapaProyecto {
  return etapas.find((e) => e.id === id) ?? { id, nombre: id, tipo: 'activa' };
}

/** 0 a 100 según los entregables hechos (null si no tiene entregables). */
export function avance(
  entregables: { hecho: boolean }[] | null | undefined,
): number | null {
  if (!entregables?.length) return null;
  return Math.round(
    (entregables.filter((e) => e.hecho).length / entregables.length) * 100,
  );
}

/** Nombre de lo que se vendió: de las necesidades de la plantilla o uno conocido. */
export function nombreServicio(
  id: string,
  workspace: ApiWorkspace | null | undefined,
): string {
  const n = workspace?.embudo?.necesidades?.find((x) => x.id === id);
  return n?.titulo ?? n?.nombre ?? SERVICIO[id] ?? id;
}

export const SERVICIO: Record<string, string> = {
  presencia: 'Web de presencia',
  catalogo: 'Catálogo',
  tienda: 'Tienda online',
  especial: 'A medida',
  otro: 'Otro',
};
