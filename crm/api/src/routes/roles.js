// Configuración → Roles (FB-G3, FB-G4): por cada rol, qué ve y qué puede
// hacer en cada sección, y los roles propios con nombre. Solo dueños y
// administradores. La API los cumple en cada pedido (services/accesos.js).
import { randomBytes } from 'node:crypto';
import { invalidateWsCache, requireRole, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { validar, z } from '../lib/validar.js';
import { accesosDeRol, IDS_SECCIONES, NIVELES, olvidarAccesos, ROLES_AJUSTABLES, SECCIONES, seccionesDelRubro } from '../services/accesos.js';
import { olvidarPermisos, PERMISOS, permisosDe } from '../services/permisos.js';
import { rolesDe } from '../services/roles.js';
import { perfilDe } from '../services/plantillas.js';
import { guardarConfig } from '../services/config-empresa.js';

const esquemaSecciones = z.partialRecord(z.enum(IDS_SECCIONES), z.enum(NIVELES));
const esquemaPermisos = z.partialRecord(z.enum(Object.keys(PERMISOS)), z.boolean());

async function empresa(ws) {
  const { data, error } = await supabase.from('workspaces').select('id, plantillas, config').eq('id', ws).maybeSingle();
  if (error) throw error;
  return data;
}

async function guardarEquipo(ws, config, equipo) {
  const { error } = await guardarConfig(ws, config, { ...(config ?? {}), equipo });
  if (error) throw error;
  olvidarAccesos(ws);
  olvidarPermisos(ws);
}

/** GET /api/roles — secciones, los roles de siempre y los propios, con sus accesos y cuántos los usan. */
export const handleRoles = async (_req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const ws = wsId(user);
  try {
    const [w, permisos, { data: equipo }] = await Promise.all([
      empresa(ws),
      permisosDe(ws),
      supabase.from('team_members').select('role, rol_personalizado').eq('workspace_id', ws).is('deleted_at', null).neq('status', 'inactivo'),
    ]);
    const cuantos = (id, propio) => (equipo ?? []).filter((m) => (propio ? m.rol_personalizado === id : m.role === id && !m.rol_personalizado)).length;
    const deSiempre = rolesDe(w).map((r) => ({
      id: r.id,
      nombre: r.nombre,
      ayuda: r.ayuda,
      propio: false,
      ajustable: ROLES_AJUSTABLES.includes(r.id),
      secciones: ROLES_AJUSTABLES.includes(r.id) ? accesosDeRol(w.config, r.id) : Object.fromEntries(IDS_SECCIONES.map((s) => [s, 'editar'])),
      permisos: ROLES_AJUSTABLES.includes(r.id) ? permisos[r.id] : Object.fromEntries(Object.keys(PERMISOS).map((k) => [k, true])),
      personas: cuantos(r.id, false),
    }));
    const propios = (w.config?.equipo?.roles_personalizados ?? []).map((r) => ({
      id: r.id,
      nombre: r.nombre,
      ayuda: `Basado en ${rolesDe(w).find((x) => x.id === r.base)?.nombre ?? r.base}`,
      base: r.base,
      propio: true,
      ajustable: true,
      secciones: accesosDeRol(w.config, r.id),
      permisos: { ...permisos[r.base], ...(r.permisos ?? {}) },
      personas: cuantos(r.id, true),
    }));
    json(res, 200, {
      ok: true,
      // A21: solo las secciones que tiene el menú de este rubro (una peluquería no ve Embudo ni Proyectos)
      secciones: seccionesDelRubro(perfilDe(w)).map((id) => ({ id, nombre: SECCIONES[id].nombre })),
      permisos: Object.entries(PERMISOS).map(([id, p]) => ({ id, nombre: p.nombre, ayuda: p.ayuda })),
      roles: [...deSiempre, ...propios],
      vendedor_ve: w.config?.equipo?.vendedor_ve === 'lo_suyo' ? 'lo_suyo' : 'todo',
    });
  } catch (err) {
    supaErr(res, err);
  }
};

const esquemaNuevo = z.object({
  nombre: z.string().trim().min(2).max(40),
  base: z.enum(ROLES_AJUSTABLES),
  secciones: esquemaSecciones.optional(),
  permisos: esquemaPermisos.optional(),
});

/** POST /api/roles — un rol propio con nombre, sobre la base de uno de siempre. */
export const handleCrearRol = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, esquemaNuevo, await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  try {
    const w = await empresa(ws);
    const equipo = { ...(w.config?.equipo ?? {}) };
    const propios = [...(equipo.roles_personalizados ?? [])];
    if (propios.length >= 20) return json(res, 400, { ok: false, error: 'Como mucho 20 roles propios.' });
    if (propios.some((r) => r.nombre.toLowerCase() === d.nombre.toLowerCase())) return json(res, 409, { ok: false, error: 'Ya hay un rol con ese nombre.' });
    const rol = { id: `r-${randomBytes(4).toString('hex')}`, nombre: d.nombre, base: d.base, secciones: d.secciones ?? {}, permisos: d.permisos ?? {} };
    propios.push(rol);
    await guardarEquipo(ws, w.config, { ...equipo, roles_personalizados: propios });
    json(res, 201, { ok: true, rol: { ...rol, secciones: accesosDeRol({ equipo: { roles_personalizados: propios } }, rol.id) } });
  } catch (err) {
    supaErr(res, err);
  }
};

const esquemaCambio = z
  .object({ nombre: z.string().trim().min(2).max(40).optional(), secciones: esquemaSecciones.optional(), permisos: esquemaPermisos.optional() })
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['nombre'] });

/** PUT /api/roles/:id — qué ve y qué hace un rol (de siempre o propio). Dueños y administradores no se tocan. */
export const handleCambiarRol = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, esquemaCambio, await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  try {
    const w = await empresa(ws);
    const equipo = { ...(w.config?.equipo ?? {}) };
    if (ROLES_AJUSTABLES.includes(id)) {
      if (d.nombre) return json(res, 400, { ok: false, error: 'Los roles de siempre no se renombran: creá uno propio.' });
      if (d.secciones) equipo.accesos = { ...(equipo.accesos ?? {}), [id]: { ...(equipo.accesos?.[id] ?? {}), ...d.secciones } };
      if (d.permisos) equipo.permisos = { ...(equipo.permisos ?? {}), [id]: { ...(equipo.permisos?.[id] ?? {}), ...d.permisos } };
    } else {
      const propios = [...(equipo.roles_personalizados ?? [])];
      const i = propios.findIndex((r) => r.id === id);
      if (i < 0) return json(res, id === 'owner' || id === 'admin' ? 400 : 404, { ok: false, error: id === 'owner' || id === 'admin' ? 'Dueños y administradores ven todo.' : 'Rol no encontrado' });
      if (d.nombre && propios.some((r, j) => j !== i && r.nombre.toLowerCase() === d.nombre.toLowerCase())) return json(res, 409, { ok: false, error: 'Ya hay un rol con ese nombre.' });
      propios[i] = {
        ...propios[i],
        ...(d.nombre ? { nombre: d.nombre } : {}),
        ...(d.secciones ? { secciones: { ...(propios[i].secciones ?? {}), ...d.secciones } } : {}),
        ...(d.permisos ? { permisos: { ...(propios[i].permisos ?? {}), ...d.permisos } } : {}),
      };
      equipo.roles_personalizados = propios;
    }
    await guardarEquipo(ws, w.config, equipo);
    // Los cambios valen desde el próximo pedido de cada persona
    invalidateWsCache();
    return handleRoles(req, res, {}, null, user);
  } catch (err) {
    supaErr(res, err);
  }
};

/** DELETE /api/roles/:id — borra un rol propio: quienes lo tenían vuelven a su rol de base. */
export const handleBorrarRol = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const ws = wsId(user);
  try {
    const w = await empresa(ws);
    const equipo = { ...(w.config?.equipo ?? {}) };
    const propios = equipo.roles_personalizados ?? [];
    if (!propios.some((r) => r.id === id)) return json(res, 404, { ok: false, error: 'Rol no encontrado' });
    equipo.roles_personalizados = propios.filter((r) => r.id !== id);
    await guardarEquipo(ws, w.config, equipo);
    const { error } = await supabase.from('team_members').update({ rol_personalizado: null }).eq('workspace_id', ws).eq('rol_personalizado', id);
    if (error) throw error;
    invalidateWsCache();
    json(res, 200, { ok: true });
  } catch (err) {
    supaErr(res, err);
  }
};

export const rutas = [
  ['GET', '/api/roles', handleRoles],
  ['POST', '/api/roles', handleCrearRol],
  ['PUT', '/api/roles/:id', handleCambiarRol],
  ['DELETE', '/api/roles/:id', handleBorrarRol],
];
