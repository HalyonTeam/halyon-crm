// Roles del equipo con los nombres de cada rubro (P24). Los permisos son
// siempre los mismos cinco (dueño, administración, ventas, operación y solo
// lectura); lo que cambia es cómo se llaman y qué hacen en cada negocio. Una
// persona puede tener más de uno: le valen los permisos del más alto.
import { perfilDe } from './plantillas.js';

export const ORDEN_ROLES = ['owner', 'admin', 'vendedor', 'operador', 'viewer'];

const COMUNES = {
  owner: { nombre: 'Dueño', ayuda: 'Todo, también el equipo, las conexiones y el plan.' },
  admin: { nombre: 'Administración', ayuda: 'Todo menos tocar a los dueños: reportes, configuración y equipo.' },
  viewer: { nombre: 'Solo lectura', ayuda: 'Puede ver, pero no cambiar nada.' },
};

const POR_RUBRO = {
  ventas: {
    vendedor: { nombre: 'Ventas', ayuda: 'Charlas, contactos, embudo, agenda y tareas.' },
    operador: { nombre: 'Operación', ayuda: 'Proyectos, entregas y tareas del equipo.' },
  },
  inmobiliaria: {
    vendedor: { nombre: 'Asesor comercial', ayuda: 'Consultas, clientes, visitas y charlas.' },
    operador: { nombre: 'Gestión de propiedades', ayuda: 'Cargar, publicar y mantener al día las propiedades.' },
  },
  turnos: {
    vendedor: { nombre: 'Recepción', ayuda: 'Turnos, clientes y charlas: da y mueve turnos de todos.' },
    operador: { nombre: 'Profesional', ayuda: 'Atiende turnos: aparece en la agenda para que le saquen turno.' },
  },
};

// CV-67: en turnos, según el tipo de negocio (clases y restaurantes no tienen "profesionales")
const POR_TIPO_TURNOS = {
  clases: {
    vendedor: { nombre: 'Recepción', ayuda: 'Clases, alumnos y charlas: anota y mueve a los alumnos.' },
    operador: { nombre: 'Profe', ayuda: 'Da clases: ve las suyas y a sus alumnos.' },
  },
  gastronomia: {
    vendedor: { nombre: 'Recepción', ayuda: 'Reservas, clientes y charlas: toma y mueve las reservas.' },
    operador: { nombre: 'Salón', ayuda: 'Atiende el salón: ve las reservas del día y las mesas.' },
  },
};

/** Roles de una empresa según su rubro, en orden, con nombre y ayuda. */
export function rolesDe(workspace) {
  const perfil = perfilDe(workspace);
  const rubro = (perfil.principal === 'turnos' && POR_TIPO_TURNOS[perfil.tipoNegocio]) || POR_RUBRO[perfil.principal] || POR_RUBRO.ventas;
  return ORDEN_ROLES.map((id) => ({ id, ...(COMUNES[id] ?? rubro[id]) }));
}

/** El rol principal (el de más permisos) de un conjunto. */
export const rolPrincipal = (roles) => ORDEN_ROLES.find((r) => roles.includes(r)) ?? 'viewer';

/** Roles válidos, sin repetir y en orden. */
export const ordenarRoles = (roles) => ORDEN_ROLES.filter((r) => roles.includes(r));
