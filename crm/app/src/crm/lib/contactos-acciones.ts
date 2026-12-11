/**
 * Menú de tres puntos de cada contacto (CT1, Bloque 14): "Ver rápido" (sin
 * salir de la lista), "Editar rápido" (los datos principales en un panel) e
 * "Ir a la ficha completa". Editar solo aparece si el rol puede cambiar Contactos; la
 * API igual lo cumple (solo lectura o "Solo mira" en Contactos no guardan).
 */
import { TEXTOS } from '@/crm/lib/textos';
import type { Accesos, TeamRole } from '@/lib/crm-api';

export type AccionContacto = 'ver' | 'editar' | 'ficha';

export const NOMBRE_ACCION: Record<AccionContacto, string> = {
  ver: 'Ver rápido',
  editar: 'Editar rápido',
  ficha: TEXTOS.fichaCompleta,
};

/** ¿Puede cambiar los datos de un contacto? */
export function puedeEditarContactos(role: TeamRole | null, accesos: Pick<Accesos, 'contactos'>): boolean {
  if (!role || role === 'viewer') return false;
  return accesos.contactos === 'editar';
}

/** Las opciones del menú, en orden, según lo que puede hacer la persona. */
export function accionesDeContacto(role: TeamRole | null, accesos: Pick<Accesos, 'contactos'>): AccionContacto[] {
  return puedeEditarContactos(role, accesos) ? ['ver', 'editar', 'ficha'] : ['ver', 'ficha'];
}
