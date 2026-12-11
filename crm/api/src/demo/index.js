// Demos para mostrar Halyon a clientes (05/10, Maxi): una empresa por rubro,
// marcada demo, con datos realistas y fechas relativas a hoy.
//
// armarDemo(clave) la crea o la VUELVE A CERO: borra la empresa con todo lo
// que se tocó en la reunión (charlas nuevas, usuarios agregados, cambios de
// configuración) y la arma de nuevo igual, con los mismos ids, la misma
// dirección y los mismos links. Solo toca empresas con su id fijo y marcadas
// demo: si en ese id hubiera una empresa que no es demo, no hace nada.
//
// Las personas del equipo del demo entran con mail y contraseña: si está
// DEMO_CLAVE, se crean (o se actualizan) en el login con esa contraseña.
import { getAuth } from 'firebase-admin/auth';
import { supabase } from '../db.js';
import { promptPorDefecto } from '../services/bot.js';
import { borrarMediosDeEmpresa } from '../services/medios.js';
import { cambioDeRubro, perfilDe } from '../services/plantillas.js';
import { cuentasDePrueba, haceDias, idDemo, insertar, logoDataUrl, subir } from './comun.js';
import * as almacen from './almacen.js';
import * as clases from './clases.js';
import * as estetica from './estetica.js';
import { MARCA } from '../config.js';
import * as inmobiliaria from './inmobiliaria.js';

/** Los demos que hay, por clave. */
export const DEMOS = { inmobiliaria, estetica, clases, almacen };

/** Lo que se muestra en Super Admin de cada demo. */
export const resumenDemos = () =>
  Object.values(DEMOS).map((d) => ({ clave: d.EMPRESA.clave, id: idDemo(d.EMPRESA.n), nombre: d.EMPRESA.nombre, rubro: d.EMPRESA.rubro, slug: d.EMPRESA.slug, equipo: d.EQUIPO.map(([, nombre, email, rol, para]) => ({ nombre, email, rol, para })) }));

// El plan del demo: todo incluido, con un tope de IA bajo (USD 3 por mes)
const PLAN_DEMO = { id: 'demo', nombre: 'Demo', precio_ars: 0, precio_usd: null, usuarios: 10, cuentas_por_canal: 3, ia_usd_mes: 3, extras: { usuarios: 0, cuentas: 0 } };

/** Borra la empresa demo con todo lo suyo (solo si está marcada demo). */
async function borrar(ws) {
  const { data: w } = await supabase.from('workspaces').select('id, config').eq('id', ws).maybeSingle();
  if (!w) return;
  if (w.config?.demo !== true) throw Object.assign(new Error('En ese lugar hay una empresa que no es demo: no se toca.'), { status: 409 });
  await borrarMediosDeEmpresa(ws);
  for (const t of ['appointments', 'reservations', 'reuniones', 'trabajos', 'mensajes', 'conversaciones']) {
    const { error } = await supabase.from(t).delete().eq('workspace_id', ws);
    if (error) throw new Error(`Demo, borrar ${t}: ${error.message}`);
  }
  await supabase.from('workspaces').update({ archivada_at: new Date().toISOString() }).eq('id', ws);
  const { error } = await supabase.rpc('halyon_eliminar_empresa', { p_ws: ws });
  if (error) throw new Error(`Demo, eliminar: ${error.message}`);
}

/** La marca de las cuentas de demo que creó Halyon (Alto 7). */
const MARCA_DEMO = { halyon_demo: true };

/**
 * El usuario de login de cada persona del demo. Con DEMO_CLAVE se crea (o se
 * le pone esa contraseña); sin ella, se usa el que ya exista. null si no hay.
 */
async function usuarioDeLogin(email, nombre) {
  const clave = process.env.DEMO_CLAVE;
  const auth = getAuth();
  let u = await auth.getUserByEmail(email).catch(() => null);
  if (!clave) return u?.uid ?? null;
  if (!u) {
    u = await auth.createUser({ email, password: clave, emailVerified: true, displayName: nombre });
    await auth.setCustomUserClaims(u.uid, { ...MARCA_DEMO });
    return u.uid;
  }
  // Alto 7 (auditoría del 05/10): una cuenta con el mail del demo que no creó
  // Halyon no se adopta tal cual. Con la marca, es nuestra: no se le cambia la
  // contraseña (cambiarla cierra la sesión abierta, y volver a cero antes de una
  // reunión no tiene que sacar a nadie). Sin la marca: solo si es de mail y
  // contraseña, y se toma una vez con la contraseña de los demos, cerrando
  // cualquier sesión que tuviera (si alguien se adelantó a registrarla, queda afuera).
  if (u.customClaims?.halyon_demo === true) {
    await auth.updateUser(u.uid, { emailVerified: true, disabled: false, displayName: nombre });
    return u.uid;
  }
  const proveedores = (u.providerData ?? []).map((p) => p.providerId);
  if (proveedores.some((p) => p !== 'password')) {
    throw Object.assign(new Error(`La cuenta ${email} ya existe con otra forma de entrar y no la creó ${MARCA.nombre}: no se usa para el demo.`), { status: 409 });
  }
  await auth.updateUser(u.uid, { password: clave, emailVerified: true, disabled: false, displayName: nombre });
  await auth.revokeRefreshTokens(u.uid);
  await auth.setCustomUserClaims(u.uid, { ...(u.customClaims ?? {}), ...MARCA_DEMO });
  return u.uid;
}

/** Crea (o vuelve a cero) el demo `clave`. Devuelve un resumen de lo que quedó. */
export async function armarDemo(clave) {
  const demo = DEMOS[clave];
  if (!demo) throw Object.assign(new Error(`No hay un demo "${clave}"`), { status: 404 });
  const { EMPRESA: e, EQUIPO } = demo;
  const ws = idDemo(e.n);

  // La dirección tiene que estar libre (o ser de este mismo demo)
  const { data: otra } = await supabase.from('workspaces').select('id').eq('slug', e.slug).neq('id', ws).maybeSingle();
  if (otra) throw Object.assign(new Error(`La dirección ${e.slug} ya la usa otra empresa.`), { status: 409 });

  await borrar(ws);

  // La empresa, con las banderas de su rubro (como el alta de Super Admin) y el embudo completo de la plantilla
  const config = { ...demo.config(), demo: true, primer_ingreso: 'hecho', plan: PLAN_DEMO, ia: { tope_usd_mes: PLAN_DEMO.ia_usd_mes } };
  const { data: fila, error: ew } = await supabase.from('workspaces').insert({
    id: ws,
    name: e.nombre,
    commercial_name: e.nombre,
    slug: e.slug,
    brand_color: e.color,
    logo_url: await logoDataUrl(e.logo),
    ai_features_enabled: true,
    onboarding_at: haceDias(45),
    created_at: haceDias(45),
    config,
    ...cambioDeRubro(e.plantillas),
  }).select('*').single();
  if (ew) throw new Error(`Demo, empresa: ${ew.message}`);
  const rubro = cambioDeRubro(e.plantillas);
  await insertar('tenant_modules', [rubro.sales_enabled && { workspace_id: ws, module_key: 'sales', enabled: true }, rubro.appointments_enabled && { workspace_id: ws, module_key: 'appointments', enabled: true }].filter(Boolean));

  // El equipo, con su login si hay contraseña de demo
  const equipo = [];
  for (const [k, name, email, role] of EQUIPO) {
    const uid = await usuarioDeLogin(email, name);
    equipo.push({ id: idDemo(e.n, k), workspace_id: ws, email, name, role, roles: [role], status: uid ? 'activo' : 'pendiente', firebase_uid: uid, invited_by: 'demo', invited_at: haceDias(45), accepted_at: uid ? haceDias(44) : null });
  }
  await insertar('team_members', equipo);

  // Las cuentas de prueba y el agente prendido en las dos
  const cuentas = cuentasDePrueba(e.n, ws, { nombre: e.nombre, numero: demo.config().pagina?.whatsapp ?? 'Número de prueba', usuarioIg: demo.config().pagina?.instagram ?? e.slug });
  await insertar('cuentas_canal', Object.values(cuentas));
  // Las instrucciones del agente: las de siempre del rubro más lo que sabe de este negocio
  const instrucciones = demo.INFO ? `${promptPorDefecto(perfilDe(fila), fila)}\n\n${demo.INFO}` : '';
  await insertar('ai_settings', [{ workspace_id: ws, module_key: 'sales', whatsapp_system_prompt: instrucciones, internal_system_prompt: '', auto_reply_per_waba: Object.fromEntries(Object.values(cuentas).map((c) => [c.clave, true])) }]);

  // Los datos del rubro, tabla por tabla en el orden en que vienen
  const f = demo.filas(ws, { cuentas });
  for (const [tabla, lista] of Object.entries(f.tablas)) if (lista?.length) await insertar(tabla, lista);

  // Charlas: a quién están asignadas, y las ya respondidas sin "no leídos"
  for (const { ref, cuenta, quien } of f.asignaciones ?? []) {
    const { data: conv } = await supabase.from('conversaciones').select('id, ultimo_mensaje_direccion').eq('workspace_id', ws).eq('cuenta', cuenta).eq('contacto_ref', ref).maybeSingle();
    if (!conv) continue;
    await supabase.from('conversaciones').update({ asignada_a: quien, ...(conv.ultimo_mensaje_direccion === 'outbound' ? { no_leidos: 0 } : {}) }).eq('id', conv.id);
  }

  // Las fotos de las propiedades
  for (const p of demo.PROPIEDADES ?? []) {
    const id = demo.ID_PROPIEDAD(p.k);
    const rutas = [];
    for (const [i, local] of demo.fotosDe(p).entries()) rutas.push(await subir(local, `${ws}/propiedades/${id}/demo-${i + 1}.jpg`));
    const { data: actual } = await supabase.from('projects').select('rubro_data').eq('id', id).single();
    await supabase.from('projects').update({ rubro_data: { ...actual.rubro_data, fotos: rutas } }).eq('id', id);
  }

  await supabase.from('auditoria').insert({ workspace_id: ws, actor_uid: 'demo', actor_email: null, accion: 'alta', detalle: { nombre: e.nombre, demo: true, armado: 'demo/index.js' } });
  if (f.despues) await f.despues(supabase);
  return { id: ws, nombre: e.nombre, slug: e.slug, equipo: equipo.map((m) => ({ email: m.email, rol: m.role, puede_entrar: !!m.firebase_uid })), conteo: Object.fromEntries(Object.entries(f.tablas).map(([k, v]) => [k, v.length])) };
}
// Para las pruebas (test/demo-cuentas-alto7.test.mjs)
export { usuarioDeLogin as _usuarioDeLogin };
