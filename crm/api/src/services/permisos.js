// Qué ve cada rol (docs/crm-handoff.md, 4.3). Dueños y administradores ven
// todo. Vendedores y operadores ven todo o "lo suyo" (lo asignado a ellos y
// lo que no tiene a nadie), según lo que elija la empresa en
// workspaces.config.equipo.vendedor_ve ('todo' | 'lo_suyo').
import { supabase } from '../db.js';
import { todas } from '../lib/consultas.js';

const cache = new Map(); // workspace → { valor, vence }
const NADIE = '00000000-0000-0000-0000-000000000000';

export async function vendedorVe(ws) {
  const c = cache.get(ws);
  if (c && c.vence > Date.now()) return c.valor;
  const { data, error } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
  // Si no se puede leer la regla, se cierra (no se guarda: se vuelve a probar)
  if (error || !data) return 'lo_suyo';
  const valor = data.config?.equipo?.vendedor_ve === 'lo_suyo' ? 'lo_suyo' : 'todo';
  cache.set(ws, { valor, vence: Date.now() + 60_000 });
  return valor;
}

export function olvidarVisibilidad(ws) {
  cache.delete(ws);
}

/** true si esta persona solo puede ver lo suyo. */
export async function soloLoSuyo(user) {
  if (!['vendedor', 'operador'].includes(user?.role)) return false;
  return (await vendedorVe(user.workspaceId)) === 'lo_suyo';
}

/**
 * Tanda 1 (A1): ¿le llega lo de todo el equipo? Es la regla del botón "Todo el
 * equipo" en Tareas, Agenda y Hoy: dueños y administración siempre; ventas y
 * operación si la empresa eligió "ven todo". Por defecto, cada pantalla
 * muestra lo de la persona y lo que no tiene a nadie.
 */
export async function veElEquipo(user) {
  return !(await soloLoSuyo(user));
}

/**
 * Tareas por jerarquía (05/10, Maxi): cada uno ve las tareas de su nivel y de
 * los de abajo, nunca las de arriba. Dueño > administración > el resto
 * (ventas, operación y solo mirar, al mismo nivel). Las que no tienen a nadie
 * las ven todos. Con "solo lo suyo", además, ventas y operación ven solo las suyas.
 */
const NIVEL_ROL = { owner: 3, admin: 2 };
export const nivelDeRol = (rol) => NIVEL_ROL[rol] ?? 1;

/** De quién son las tareas que ve esta persona: null = todas; si no, { ids } de esas personas. */
export async function tareasQueVe(user) {
  const yo = user?.memberId ?? NADIE;
  if (await soloLoSuyo(user)) return { ids: new Set([yo]) };
  const mio = nivelDeRol(user?.role);
  if (mio >= NIVEL_ROL.owner) return null;
  // Con los que ya no están: sus tareas siguen siendo de su nivel
  const { data, error } = await supabase.from('team_members').select('id, role').eq('workspace_id', user.workspaceId);
  // Si no se puede leer el equipo, se cierra: solo las suyas
  if (error || !data) return { ids: new Set([yo]) };
  return { ids: new Set([yo, ...data.filter((m) => nivelDeRol(m.role) <= mio).map((m) => m.id)]) };
}

/** El filtro de una consulta de tareas (para .or), o null si ve todas. */
export const filtroDeTareas = (ve) => (ve ? `assigned_to.is.null,assigned_to.in.(${[...ve.ids].join(',')})` : null);

/** ¿Ve esta tarea, según su responsable? */
export const tareaVisible = (ve, responsable) => !ve || !responsable || ve.ids.has(responsable);

/**
 * Tanda 1 (A2): marcar hecha (o borrar) una tarea de otra persona queda para su
 * responsable, el dueño y administración. Las de nadie las puede cerrar cualquiera.
 */
export function puedeCerrarTarea(user, responsable) {
  if (['owner', 'admin'].includes(user?.role)) return true;
  return !responsable || responsable === user?.memberId;
}

/**
 * Filtra una consulta a lo suyo (si corresponde). col: columna del responsable.
 * Ojo: es async y la consulta de supabase es "thenable", así que al esperarla
 * la consulta YA SE EJECUTA y lo que vuelve es { data, error }. Orden, límite y
 * demás van antes de llamarla; después no se puede encadenar nada.
 */
export async function filtrarLoSuyo(q, user, col) {
  if (!(await soloLoSuyo(user))) return q;
  return q.or(`${col}.eq.${user.memberId ?? NADIE},${col}.is.null`);
}

/**
 * Turnos con "solo lo suyo" (auditoría del 03/10, punto 1): quien atiende
 * clientes ve sus turnos y los que no tienen a nadie, nunca los de otro
 * profesional. Devuelve su ficha (staff_members.id) si hay que filtrar, o
 * null si ve toda la agenda (dueños, administración, Recepción, que no atiende).
 */
export async function fichaQueRestringe(user) {
  if (!(await soloLoSuyo(user))) return null;
  const { data } = await supabase.from('staff_members').select('id').eq('workspace_id', user.workspaceId).eq('team_member_id', user.memberId ?? NADIE).is('deleted_at', null).limit(1).maybeSingle();
  return data?.id ?? null;
}

/** ¿Ese turno lo puede ver (y tocar) quien tiene esa ficha? */
export const turnoVisible = (ficha, turno) => !ficha || !turno?.staff_member_id || turno.staff_member_id === ficha;

/** ¿Puede ver esta fila? (su responsable es la persona o nadie). */
export async function puedeVerFila(user, responsable) {
  if (!(await soloLoSuyo(user))) return true;
  return !responsable || responsable === user.memberId;
}

/**
 * Lo que es de otras personas, para quien ve solo lo suyo: ids de
 * oportunidades y de charlas asignadas a alguien más. null = ve todo.
 * Si no se puede leer, se cierra (no se muestra nada que cuelgue de ellas).
 */
export async function ajenosPara(user) {
  if (!(await soloLoSuyo(user))) return null;
  const yo = user.memberId ?? NADIE;
  // 05/10: de a 1.000 (con .limit Supabase cortaba en 1.000 y lo ajeno de más se veía)
  const [leads, charlas] = await Promise.all([
    todas(() => supabase.from('leads').select('id').eq('workspace_id', user.workspaceId).not('assigned_to', 'is', null).neq('assigned_to', yo).order('id'), { tope: 20000 }),
    todas(() => supabase.from('conversaciones').select('id').eq('workspace_id', user.workspaceId).not('asignada_a', 'is', null).neq('asignada_a', yo).order('id'), { tope: 20000 }),
  ]);
  if (leads.error || charlas.error) return { leads: new Set(), charlas: new Set(), todo: true };
  return { leads: new Set(leads.data.map((l) => l.id)), charlas: new Set(charlas.data.map((c) => c.id)), todo: false };
}

/**
 * Auditoría 14/10: con "solo lo suyo", ¿lo que se quiere vincular (una
 * oportunidad o una charla) es de otra persona? Las rutas que crean una
 * reunión, una tarea, un proyecto o una nota lo revisan igual que las de la
 * oportunidad: si es ajeno, "no encontrado".
 */
export async function vinculoAjeno(user, { lead_id = null, conversacion = null } = {}) {
  if (!lead_id && !conversacion) return false;
  return esAjena(await ajenosPara(user), { lead_id, conversacion });
}

/** ¿Esta fila (nota, reunión, tarea…) cuelga de algo ajeno? */
export function esAjena(ajenos, fila) {
  if (!ajenos) return false;
  if (ajenos.todo) return !!(fila.lead_id || fila.conversacion || fila.conversacion_id);
  return (fila.lead_id && ajenos.leads.has(fila.lead_id)) || (fila.conversacion && ajenos.charlas.has(fila.conversacion)) || (fila.conversacion_id && ajenos.charlas.has(fila.conversacion_id));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ¿Ese id es de esta empresa? Sirve para no vincular datos de otra empresa
 * aunque alguien conozca un id válido. Sin id (null) no hay nada que revisar.
 */
export async function esDeLaEmpresa(tabla, id, ws) {
  if (id === null || id === undefined || id === '') return true;
  if (!UUID.test(String(id))) return false;
  const { data } = await supabase.from(tabla).select('id').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  return !!data;
}

// ─── Permisos por rol que elige el dueño (P49) ─────────────────────────────
// Dueños y administradores tienen todo. Para ventas, operación y solo lectura
// el dueño prende o apaga cada permiso en Configuración → Equipo. Se guardan
// en workspaces.config.equipo.permisos = { vendedor: { montos: true, … }, … }.
// La API los cumple (no solo la pantalla).

export const PERMISOS = {
  montos: {
    nombre: 'Ver montos y ventas',
    ayuda: 'Montos de las oportunidades, ventas del mes y lo cobrado. Sin esto, los montos no le llegan.',
    por_defecto: { vendedor: true, operador: true, viewer: true },
  },
  reportes: {
    nombre: 'Ver reportes',
    ayuda: 'Los reportes de toda la empresa (ventas, embudo, equipo, turnos).',
    por_defecto: { vendedor: false, operador: false, viewer: false },
  },
  importar: {
    nombre: 'Importar y exportar contactos',
    ayuda: 'Cargar una planilla de contactos o bajar la lista completa.',
    por_defecto: { vendedor: false, operador: false, viewer: false },
  },
  asistente: {
    nombre: 'Usar el asistente de IA',
    ayuda: 'El asistente del equipo, las respuestas sugeridas y la práctica.',
    por_defecto: { vendedor: true, operador: true, viewer: true },
  },
};
export const ROLES_CON_PERMISOS = ['vendedor', 'operador', 'viewer'];
const CERRADO = Object.fromEntries(ROLES_CON_PERMISOS.map((r) => [r, Object.fromEntries(Object.keys(PERMISOS).map((k) => [k, false]))]));

const cachePermisos = new Map(); // workspace → { valor, vence }

/** Permisos de cada rol de la empresa (con los valores por defecto donde no se eligió). */
export async function permisosDe(ws) {
  const c = cachePermisos.get(ws);
  if (c && c.vence > Date.now()) return c.valor;
  const { data, error } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
  // Si no se puede leer, se cierra (y no se guarda: se vuelve a probar)
  if (error || !data) return CERRADO;
  const guardados = data.config?.equipo?.permisos ?? {};
  const valor = Object.fromEntries(
    ROLES_CON_PERMISOS.map((rol) => [
      rol,
      Object.fromEntries(Object.entries(PERMISOS).map(([k, p]) => [k, typeof guardados[rol]?.[k] === 'boolean' ? guardados[rol][k] : p.por_defecto[rol]])),
    ]),
  );
  cachePermisos.set(ws, { valor, vence: Date.now() + 60_000 });
  return valor;
}

export function olvidarPermisos(ws) {
  cachePermisos.delete(ws);
}

/** ¿Esta persona tiene este permiso? Con un rol propio, valen los que eligió el dueño para ese rol. */
export async function puede(user, clave) {
  if (['owner', 'admin'].includes(user?.role)) return true;
  if (user?.rolPersonalizado) {
    const { data } = await supabase.from('workspaces').select('config').eq('id', user.workspaceId).maybeSingle();
    const propio = (data?.config?.equipo?.roles_personalizados ?? []).find((r) => r.id === user.rolPersonalizado);
    if (propio && typeof propio.permisos?.[clave] === 'boolean') return propio.permisos[clave];
  }
  const p = await permisosDe(user.workspaceId);
  return !!p[user.role]?.[clave];
}

/** Los permisos de la persona, para que la app muestre u oculte cosas. */
export async function misPermisos(user) {
  const claves = Object.keys(PERMISOS);
  const valores = await Promise.all(claves.map((k) => puede(user, k)));
  return Object.fromEntries(claves.map((k, i) => [k, valores[i]]));
}

// También la plata del reporte de turnos (facturado, ticket promedio y lo que no entró por ausencias)
const CLAVES_MONTO = new Set(['monto', 'monto_usd', 'monto_otras', 'facturado_usd', 'cobrado', 'monto_ganado', 'monto_ganado_mes', 'monto_total', 'total_monto', 'facturado', 'ticket_promedio', 'perdido_por_ausencias']);

/** Copia sin montos (para quien no tiene el permiso). */
export function quitarMontos(v) {
  if (Array.isArray(v)) return v.map(quitarMontos);
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    return Object.fromEntries(Object.entries(v).filter(([k]) => !CLAVES_MONTO.has(k)).map(([k, x]) => [k, quitarMontos(x)]));
  }
  return v;
}

/** Devuelve los datos tal cual, o sin montos si la persona no los puede ver. */
export async function sinMontosSi(user, datos) {
  return (await puede(user, 'montos')) ? datos : quitarMontos(datos);
}
