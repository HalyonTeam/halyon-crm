/**
 * Los nombres de los roles, iguales en todas las pantallas (Bloque 17): el
 * menú de la persona, Equipo y permisos, Mis empresas, Super Admin y el
 * primer ingreso. Son los mismos que arma la API (`api/src/services/roles.js`):
 * los comunes y, para ventas y operación, los del rubro principal.
 */
export type RolId = 'owner' | 'admin' | 'vendedor' | 'operador' | 'viewer';

const COMUNES: Record<'owner' | 'admin' | 'viewer', { nombre: string; ayuda: string }> = {
  owner: { nombre: 'Dueño', ayuda: 'Todo, también el equipo, las conexiones y el plan' },
  admin: { nombre: 'Administración', ayuda: 'Todo menos tocar a los dueños' },
  viewer: { nombre: 'Solo lectura', ayuda: 'Puede ver, pero no cambiar nada' },
};

const POR_RUBRO: Record<'ventas' | 'inmobiliaria' | 'turnos', Record<'vendedor' | 'operador', { nombre: string; ayuda: string }>> = {
  ventas: { vendedor: { nombre: 'Ventas', ayuda: 'Charlas, contactos, embudo, agenda y tareas' }, operador: { nombre: 'Operación', ayuda: 'Proyectos, entregas y tareas del equipo' } },
  inmobiliaria: { vendedor: { nombre: 'Asesor comercial', ayuda: 'Consultas, clientes, visitas y charlas' }, operador: { nombre: 'Gestión de propiedades', ayuda: 'Cargar, publicar y mantener las propiedades' } },
  turnos: { vendedor: { nombre: 'Recepción', ayuda: 'Turnos, clientes y charlas' }, operador: { nombre: 'Profesional', ayuda: 'Atiende turnos y aparece en la agenda' } },
};

/** Nombres de siempre (sin rubro): los de Equipo y permisos. */
export const NOMBRE_ROL: Record<RolId, string> = { owner: 'Dueño', admin: 'Administración', vendedor: 'Ventas', operador: 'Operación', viewer: 'Solo lectura' };

/** El rubro principal, como lo elige la API: el primero que vende (ventas o inmobiliaria); si no, turnos. */
function rubroPrincipal(plantillas?: string[] | null): 'ventas' | 'inmobiliaria' | 'turnos' {
  const ps = plantillas?.length ? plantillas : ['ventas'];
  const vende = ps.find((p) => p === 'ventas' || p === 'inmobiliaria');
  if (vende) return vende as 'ventas' | 'inmobiliaria';
  return ps.includes('turnos') ? 'turnos' : 'ventas';
}

// CV-67: en turnos, según el tipo de negocio (igual que la API)
const POR_TIPO_TURNOS: Record<'clases' | 'gastronomia', Record<'vendedor' | 'operador', { nombre: string; ayuda: string }>> = {
  clases: { vendedor: { nombre: 'Recepción', ayuda: 'Clases, alumnos y charlas' }, operador: { nombre: 'Profe', ayuda: 'Da clases y ve a sus alumnos' } },
  gastronomia: { vendedor: { nombre: 'Recepción', ayuda: 'Reservas, clientes y charlas' }, operador: { nombre: 'Salón', ayuda: 'Ve las reservas del día y las mesas' } },
};

/** Nombre y ayuda de un rol en esta empresa. */
export function rolDe(rol: string, plantillas?: string[] | null, tipo?: string | null): { nombre: string; ayuda: string } {
  if (rol === 'owner' || rol === 'admin' || rol === 'viewer') return COMUNES[rol];
  if (rol === 'vendedor' || rol === 'operador') {
    const rubro = rubroPrincipal(plantillas);
    if (rubro === 'turnos' && (tipo === 'clases' || tipo === 'gastronomia')) return POR_TIPO_TURNOS[tipo][rol];
    return POR_RUBRO[rubro][rol];
  }
  return { nombre: rol, ayuda: '' };
}
