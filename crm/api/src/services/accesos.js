// Roles por sección (FB-G3, FB-G4). Cada ruta de la API pertenece a una
// sección del CRM; cada rol tiene, por sección, "no" (no la ve), "ver" (solo
// mira) o "editar". Dueños y administradores tienen todo. Los roles de
// siempre (ventas, operación, solo lectura) arrancan con sus valores por
// defecto y el dueño los puede cambiar; además puede crear roles propios con
// nombre ("Cadete", "Recepción de la tarde"…) sobre la base de uno de esos.
//
// Se guarda en workspaces.config.equipo:
//   accesos: { vendedor: { embudo: 'ver', … }, operador: {…}, viewer: {…} }
//   roles_personalizados: [{ id, nombre, base, secciones: {…}, permisos: {…} }]
// y la persona con un rol propio tiene team_members.rol_personalizado = id.
// El router (app.js) lo cumple en cada pedido: no es solo la pantalla.
import { supabase } from '../db.js';

export const NIVELES = ['no', 'ver', 'editar'];

/** Secciones con sus rutas (prefijos). Lo que no está acá no depende de una sección. */
export const SECCIONES = {
  charlas: { nombre: 'Chats y Correo', rutas: ['/api/conversaciones', '/api/comentarios'] },
  contactos: { nombre: 'Contactos', rutas: ['/api/contacts'] },
  // "Para recuperar" son oportunidades del embudo, aunque se vea en Hoy
  embudo: { nombre: 'Embudo', rutas: ['/api/leads', '/api/embudo', '/api/hoy/recuperar'] },
  // CV-170: Pedidos va con Proyectos (lo que se entrega después de vender)
  // Auditoría 08/12 (pista 2): la lista de quién debe sale de los pedidos a cuenta. Va la ruta
  // exacta y no "/api/cuenta": con ese comienzo también están las de Mi cuenta → Seguridad.
  proyectos: { nombre: 'Proyectos', rutas: ['/api/projects', '/api/proyectos', '/api/pedidos', '/api/cuenta/deudores'] },
  agenda: { nombre: 'Agenda', rutas: ['/api/reuniones', '/api/calendar'] },
  tareas: { nombre: 'Tareas', rutas: ['/api/tasks'] },
  turnos: { nombre: 'Turnos', rutas: ['/api/turnos'] },
};
export const IDS_SECCIONES = Object.keys(SECCIONES);

/**
 * A21: las secciones que tiene el menú de la empresa según su rubro (la misma
 * regla que app/crm/config/nav.ts): Embudo y Proyectos para quien vende,
 * Turnos para quien da turnos, y Agenda para quien vende o no da turnos (en un
 * negocio de turnos su semana está en Turnos). Chats, Contactos y Tareas, todos.
 * perfil: el de perfilDe() (ventas, turnos).
 */
export function seccionesDelRubro(perfil) {
  const ventas = !!perfil?.ventas;
  const turnos = !!perfil?.turnos;
  const tiene = { charlas: true, contactos: true, embudo: ventas, proyectos: ventas, agenda: ventas || !turnos, tareas: true, turnos };
  return IDS_SECCIONES.filter((id) => tiene[id]);
}

/** Roles de siempre que se pueden ajustar (dueños y administradores tienen todo). */
export const ROLES_AJUSTABLES = ['vendedor', 'operador', 'viewer'];
const TODO = (nivel) => Object.fromEntries(IDS_SECCIONES.map((s) => [s, nivel]));
export const POR_DEFECTO = { vendedor: TODO('editar'), operador: TODO('editar'), viewer: TODO('ver') };

/** ¿A qué sección pertenece esta ruta (el patrón, p. ej. /api/leads/:id)? */
export function seccionDeRuta(patron) {
  for (const [id, s] of Object.entries(SECCIONES)) {
    if (s.rutas.some((r) => patron === r || patron.startsWith(`${r}/`))) return id;
  }
  return null;
}

const nivelValido = (v) => (NIVELES.includes(v) ? v : null);

/** Los accesos de un rol, con los valores por defecto donde no se eligió nada. */
export function accesosDeRol(config, rolId, base = null) {
  const equipo = config?.equipo ?? {};
  const propio = (equipo.roles_personalizados ?? []).find((r) => r.id === rolId);
  const baseId = propio ? propio.base : rolId;
  const defecto = POR_DEFECTO[baseId] ?? POR_DEFECTO[base] ?? TODO('ver');
  const elegidos = propio ? propio.secciones ?? {} : equipo.accesos?.[rolId] ?? {};
  // Solo lectura (o un rol propio armado sobre solo lectura) nunca edita: a lo sumo, ve
  const soloLee = baseId === 'viewer' || base === 'viewer';
  const tope = (nivel) => (soloLee && nivel === 'editar' ? 'ver' : nivel);
  return Object.fromEntries(IDS_SECCIONES.map((s) => [s, tope(nivelValido(elegidos[s]) ?? defecto[s])]));
}

const cache = new Map(); // workspace → { config, vence }

async function configDe(ws) {
  const c = cache.get(ws);
  if (c && c.vence > Date.now()) return c.config;
  const { data, error } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
  if (error || !data) return null;
  cache.set(ws, { config: data.config ?? {}, vence: Date.now() + 60_000 });
  return data.config ?? {};
}

export function olvidarAccesos(ws) {
  cache.delete(ws);
}

/** Los accesos de la persona en cada sección. Si no se puede leer, se cierra. */
export async function accesosDe(user) {
  if (['owner', 'admin'].includes(user?.role)) return TODO('editar');
  const config = await configDe(user.workspaceId);
  if (!config) return TODO('no');
  return accesosDeRol(config, user.rolPersonalizado || user.role, user.role);
}

/** ¿Puede esta persona usar esta ruta? GET necesita "ver"; el resto, "editar". */
export async function accesoARuta(user, patron, metodo) {
  const seccion = seccionDeRuta(patron);
  if (!seccion) return { ok: true };
  const nivel = (await accesosDe(user))[seccion];
  const necesita = metodo === 'GET' ? 'ver' : 'editar';
  const ok = NIVELES.indexOf(nivel) >= NIVELES.indexOf(necesita);
  return { ok, seccion, nivel };
}

/** El rol propio de la persona (si tiene uno), para mostrar su nombre y sus permisos. */
export function rolPersonalizadoDe(config, id) {
  return (config?.equipo?.roles_personalizados ?? []).find((r) => r.id === id) ?? null;
}
