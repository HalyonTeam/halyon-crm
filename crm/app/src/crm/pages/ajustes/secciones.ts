/**
 * Qué sección de Configuración abre un link (los nombres viejos siguen
 * andando). CF1 (Bloque 14): Equipo y Roles pasaron a ser una sola sección,
 * "Equipo y permisos", con dos pestañas; la dirección vieja de Roles
 * (?seccion=roles o ?seccion=permisos) lleva a la pestaña de roles.
 */

export type PestanaEquipo = 'personas' | 'roles';

// Nombres viejos de las secciones (links guardados)
export const ALIAS: Record<string, string> = {
  integraciones: 'conexiones',
  ia: 'automatizaciones',
  whatsapp: 'automatizaciones',
  bot: 'automatizaciones',
  branding: 'empresa',
  modulos: 'cuenta',
  notificaciones: 'cuenta',
  avisos: 'cuenta',
  // Bloque 16: lo de practicar y afinar el agente vive en el Laboratorio de Pipo
  'laboratorio-pipo': 'laboratorio',
  practicar: 'laboratorio',
};

/** Dónde está el plan (10/10: pasó de Empresa a Mi cuenta, solo el dueño). */
export const LINK_PLAN = '/crm/ajustes?seccion=cuenta&pestana=plan';

/** Lo viejo de Roles y Permisos: van a Equipo y permisos → Roles y permisos. */
const A_ROLES = new Set(['roles', 'permisos']);

/** Link nuevo para un pedido viejo de Roles, o null si no hay que redirigir. */
export function redireccionRoles(pedida: string | null): string | null {
  return pedida && A_ROLES.has(pedida) ? '/crm/ajustes?seccion=equipo&pestana=roles' : null;
}

/** El id de la sección pedida (con los nombres viejos). */
export function idDeSeccion(pedida: string | null): string | null {
  if (!pedida) return null;
  if (A_ROLES.has(pedida)) return 'equipo';
  return ALIAS[pedida] ?? pedida;
}

/** La pestaña de "Equipo y permisos" que se abre (personas si no dice nada). */
export const pestanaEquipo = (v: string | null): PestanaEquipo => (v === 'roles' ? 'roles' : 'personas');
