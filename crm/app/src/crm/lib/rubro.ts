/**
 * Lo que cambia según el rubro de la empresa (plantilla Ventas, Inmobiliaria
 * o Turnos): cómo se llaman las cosas, qué puede necesitar una consulta y qué
 * campos extra tiene. Todo viene del servidor con el workspace.
 */
import { useMemo } from 'react';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import type { ApiWorkspace, CampoDef, NecesidadDef, TextosRubro } from '@/lib/crm-api';

export const TEXTOS_VENTAS: TextosRubro = {
  contacto: 'contacto',
  contactos: 'Contactos',
  oportunidad: 'oportunidad',
  oportunidades: 'Oportunidades',
  embudo: 'Embudo',
  proyecto: 'proyecto',
  proyectos: 'Proyectos',
  reunion: 'reunión',
  reuniones: 'Reuniones',
  venta: 'venta',
  ventas: 'Ventas',
};

export function textosDe(workspace: ApiWorkspace | null | undefined): TextosRubro {
  return { ...TEXTOS_VENTAS, ...(workspace?.textos ?? {}) };
}

/** Textos del rubro de la empresa actual. */
export function useTextos(): TextosRubro {
  const { workspace } = useWorkspace();
  return useMemo(() => textosDe(workspace), [workspace]);
}

export const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** I3: el vacío de las reuniones de una ficha, con la palabra del rubro ("Sin visitas" en la inmobiliaria). */
export function vacioDeReuniones(t: Pick<TextosRubro, 'reunion' | 'reuniones'>): string {
  const sin = `Sin ${t.reuniones.toLowerCase()}.`;
  return t.reunion === 'reunión' ? `${sin} Agendá una y se invita al contacto por mail.` : `${sin} Agendá una desde acá.`;
}

/** Qué puede necesitar una consulta en esta empresa. */
export function necesidadesDe(workspace: ApiWorkspace | null | undefined): NecesidadDef[] {
  return workspace?.embudo?.necesidades ?? [];
}

export function nombreNecesidad(id: string | null | undefined, workspace: ApiWorkspace | null | undefined): string | null {
  if (!id) return null;
  return necesidadesDe(workspace).find((n) => n.id === id)?.nombre ?? id;
}

/** Campos extra de las oportunidades (ej. Inmobiliaria: zona, presupuesto). */
export function camposDe(workspace: ApiWorkspace | null | undefined): CampoDef[] {
  return workspace?.embudo?.campos ?? [];
}

export function esInmobiliaria(workspace: ApiWorkspace | null | undefined): boolean {
  return workspace?.plantilla_principal === 'inmobiliaria';
}
