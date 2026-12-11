// Crear una empresa: la fila, sus módulos y la configuración del agente. Lo
// usan el alta de Super Admin y un dueño que suma otra empresa (FB-G2).
import { WORKSPACE_ID } from '../config.js';
import { supabase } from '../db.js';
import { esNombreReservado, problemaDeDireccion } from '../lib/nombres-reservados.js';
import { banderasDe, embudoInicial } from './plantillas.js';

const CAMPOS = 'id, name, commercial_name, slug, logo_url, brand_color, plantillas, ai_features_enabled, suspendida_at, suspendida_motivo, archivada_at, created_at, config';

export const slugDe = (t) =>
  String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'empresa';

/**
 * La dirección de la página de un negocio nuevo, sin guiones (decisión de
 * Maxi, 03/10): "Peluquería Las Rosas" → "peluquerialasrosas". Las que ya
 * existen no cambian. La persona la puede cambiar (con guiones, si quiere).
 */
export const direccionDe = (nombre) => slugDe(nombre).replace(/-/g, '') || 'empresa';

export async function slugLibre(base) {
  let slug = base;
  const sinGuiones = !base.includes('-');
  for (let n = 2; n < 100; n++) {
    // Los nombres reservados (rutas del producto como entrar o registro, y los
    // subdominios de Halyon) no sirven como dirección del negocio (P32, ON6)
    const { data } = esNombreReservado(slug) || slug.length < 2 ? { data: true } : await supabase.from('workspaces').select('id').eq('slug', slug).maybeSingle();
    // Auditoría 14/10: tampoco una dirección que otro negocio usaba antes (CV-68:
    // sigue llevando a ese negocio). Si no, una empresa nueva con el mismo nombre
    // se quedaba con los links viejos de turnos, tienda y propiedades del otro.
    if (!data && !(await usadaAntesPorOtro(slug))) return slug;
    slug = sinGuiones ? `${base}${n}` : `${base}-${n}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

/**
 * Revisa una dirección nueva para una empresa (ON6): formato, reservados y
 * que no la use otra. Devuelve { slug } o { error, status }.
 */
export async function revisarDireccion(texto, workspaceId = null) {
  const slug = String(texto ?? '').trim().toLowerCase();
  const problema = problemaDeDireccion(slug);
  if (problema) return { error: problema, status: 400 };
  let q = supabase.from('workspaces').select('id').eq('slug', slug);
  if (workspaceId) q = q.neq('id', workspaceId);
  const { data } = await q.maybeSingle();
  if (data) return { error: `La dirección "${slug}" ya la usa otro negocio. Elegí otra.`, status: 409 };
  // CV-68: tampoco una que otro negocio usaba antes (sigue llevando a ese negocio)
  if (await usadaAntesPorOtro(slug, workspaceId)) return { error: `La dirección "${slug}" ya la usa otro negocio. Elegí otra.`, status: 409 };
  return { slug };
}

/** CV-68: ¿otro negocio usaba esta dirección antes? (sigue llevando a ese negocio) */
async function usadaAntesPorOtro(slug, workspaceId = null) {
  let v = supabase.from('workspaces').select('id').filter('config->direcciones_anteriores', 'cs', JSON.stringify([slug])).limit(1);
  if (workspaceId) v = v.neq('id', workspaceId);
  const { data } = await v.maybeSingle();
  return !!data;
}

/**
 * CV-68: cambia la dirección de la página de una empresa. La anterior queda
 * guardada (hasta 5) y sigue llevando a la nueva, así no se rompen los links
 * que el negocio ya compartió. Devuelve { slug } o { error, status }.
 */
export async function cambiarDireccion(workspaceId, nueva) {
  const { data: w } = await supabase.from('workspaces').select('id, slug, config').eq('id', workspaceId).maybeSingle();
  if (!w) return { error: 'No encontramos la empresa.', status: 404 };
  const r = await revisarDireccion(String(nueva ?? '').trim().toLowerCase(), workspaceId);
  if (r.error) return r;
  if (r.slug === w.slug) return { slug: w.slug };
  const anteriores = [w.slug, ...(w.config?.direcciones_anteriores ?? [])].filter((x) => x && x !== r.slug);
  const config = { ...(w.config ?? {}), direcciones_anteriores: [...new Set(anteriores)].slice(0, 5) };
  const { error } = await supabase.from('workspaces').update({ slug: r.slug, config }).eq('id', w.id);
  if (error) return { error: error.message, status: 500 };
  return { slug: r.slug, anterior: w.slug };
}

/**
 * CV-68: la empresa de una dirección pública, aunque sea una que usaba antes
 * (en ese caso, la fila trae su dirección nueva en `slug` y la app redirige).
 */
export async function empresaPorDireccion(slug, campos) {
  if (!/^[a-z0-9-]{1,80}$/i.test(slug || '')) return null;
  const { data } = await supabase.from('workspaces').select(campos).eq('slug', slug).maybeSingle();
  if (data) return data;
  const { data: vieja } = await supabase.from('workspaces').select(campos).filter('config->direcciones_anteriores', 'cs', JSON.stringify([String(slug).toLowerCase()])).limit(1).maybeSingle();
  return vieja ?? null;
}

/**
 * La empresa de quien opera la instalación (WORKSPACE_ID): a su nombre se
 * guardan los pedidos de acceso y los avisos del Super Admin, y es la que lee
 * la casilla del sistema. En una instalación nueva todavía no existe.
 */
export async function existeLaEmpresaDeLaInstalacion() {
  const { data, error } = await supabase.from('workspaces').select('id').eq('id', WORKSPACE_ID).maybeSingle();
  if (error) throw error;
  return !!data;
}

/**
 * El id para un alta hecha por el Super Admin: la primera empresa que crea es
 * la de la instalación y nace con WORKSPACE_ID; las demás, con un id nuevo (null).
 * Sin esto, en una base nueva los pedidos de acceso y los avisos del Super Admin
 * no se guardaban (apuntan a una empresa que no existía). Dos altas a la vez:
 * la segunda choca con el id repetido y devuelve error; se reintenta.
 */
export const idDelAltaDelSuperAdmin = async () => ((await existeLaEmpresaDeLaInstalacion()) ? null : WORKSPACE_ID);

/** Crea la empresa con su plantilla. Devuelve la fila (campos de Super Admin). `id`: solo para la empresa de la instalación. */
export async function crearEmpresa({ nombre, plantillas, config = {}, ia = true, logo_url = null, brand_color = null, direccion = null, id = null }) {
  // CV-68: la dirección que eligió en el alta (ya revisada); si no, la del nombre
  const slug = direccion ?? (await slugLibre(direccionDe(nombre)));
  // CV-52: arranca con las etapas más comunes (si no trae las suyas)
  const etapas = config?.embudo?.etapas?.length ? null : embudoInicial(plantillas);
  if (etapas) config = { ...config, embudo: { ...(config?.embudo ?? {}), etapas } };
  const { data: w, error } = await supabase
    .from('workspaces')
    .insert({ ...(id ? { id } : {}), name: nombre, commercial_name: nombre, slug, plantillas, ai_features_enabled: ia, config, logo_url, brand_color, ...banderasDe(plantillas) })
    .select(CAMPOS)
    .single();
  if (error) throw error;
  const perfil = banderasDe(plantillas);
  await Promise.all([
    supabase.from('tenant_modules').insert([
      ...(perfil.sales_enabled ? [{ workspace_id: w.id, module_key: 'sales', enabled: true }] : []),
      ...(perfil.appointments_enabled ? [{ workspace_id: w.id, module_key: 'appointments', enabled: true }] : []),
    ]),
    supabase.from('ai_settings').insert({ workspace_id: w.id, module_key: 'sales', whatsapp_system_prompt: '', internal_system_prompt: '' }),
  ]);
  return w;
}
