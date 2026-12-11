// Super Admin → Sistema → Intentos (08/10, detección de abuso): los intentos
// sospechosos contra la API, agrupados por cuenta (o IP) y tipo, y "Marcar
// revisado". Solo lectura de metadatos; no suspende nada (eso se hace a mano
// desde la empresa, si hace falta).
import { requireSuperAdmin } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { uuid, validar, z } from '../lib/validar.js';
import { empresasDe, TIPOS } from '../services/vigia.js';

const FILAS_MAX = 1000;

/** Junta las filas del día en un grupo por tipo y cuenta (o IP). Exportada para las pruebas. */
export function agruparIntentos(filas) {
  const grupos = new Map();
  for (const f of filas) {
    const clave = `${f.tipo}|${f.uid ? `u:${f.uid}` : `ip:${f.ip}`}`;
    let g = grupos.get(clave);
    if (!g) {
      g = {
        clave,
        tipo: f.tipo,
        que: TIPOS[f.tipo]?.texto ?? f.tipo,
        rechaza: !TIPOS[f.tipo]?.noRechazado,
        uid: f.uid,
        email: f.email,
        workspace_id: f.workspace_id,
        ips: [],
        rutas: [],
        empresas_pedidas: 0,
        veces: 0,
        rechazados: 0,
        primera_at: f.primera_at,
        ultima_at: f.ultima_at,
        avisado_at: null,
        revisado_at: f.revisado_at,
        revisado_por: f.revisado_por,
        ids: [],
        _empresas: new Set(),
      };
      grupos.set(clave, g);
    }
    g.ids.push(f.id);
    g.veces += f.veces;
    g.rechazados += f.rechazados;
    if (f.email && !g.email) g.email = f.email;
    if (f.workspace_id && !g.workspace_id) g.workspace_id = f.workspace_id;
    if (f.ip && !g.ips.includes(f.ip) && g.ips.length < 5) g.ips.push(f.ip);
    const ruta = `${f.metodo ?? ''} ${f.ruta ?? ''}`.trim();
    if (ruta && !g.rutas.includes(ruta) && g.rutas.length < 5) g.rutas.push(ruta);
    if (f.empresa_pedida) g._empresas.add(f.empresa_pedida);
    if (f.primera_at < g.primera_at) g.primera_at = f.primera_at;
    if (f.ultima_at > g.ultima_at) g.ultima_at = f.ultima_at;
    if (f.avisado_at && (!g.avisado_at || f.avisado_at > g.avisado_at)) g.avisado_at = f.avisado_at;
    // El grupo está revisado si todas sus filas lo están
    if (!f.revisado_at) g.revisado_at = null;
  }
  return [...grupos.values()]
    .map(({ _empresas, ...g }) => ({ ...g, empresas_pedidas: _empresas.size }))
    .sort((a, b) => (a.ultima_at < b.ultima_at ? 1 : -1));
}

/** GET /api/super/seguridad?ver=pendientes|revisados&dias=30 */
export const handleIntentos = async (_req, res, _params, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const ver = url.searchParams.get('ver') === 'revisados' ? 'revisados' : 'pendientes';
  const dias = Math.min(90, Math.max(1, Number(url.searchParams.get('dias')) || 30));
  let q = supabase
    .from('seguridad_intentos')
    .select('id, tipo, uid, email, workspace_id, empresa_pedida, ip, metodo, ruta, codigo, veces, rechazados, primera_at, ultima_at, avisado_at, revisado_at, revisado_por')
    .gte('ultima_at', new Date(Date.now() - dias * 86_400_000).toISOString())
    .order('ultima_at', { ascending: false })
    .limit(FILAS_MAX);
  q = ver === 'revisados' ? q.not('revisado_at', 'is', null) : q.is('revisado_at', null);
  const { data, error } = await q;
  if (error) return supaErr(res, error);
  const grupos = agruparIntentos(data ?? []);
  // Quien pidió otra empresa se cortó antes de saber la suya: se busca por su cuenta
  const sinEmpresa = await empresasDe(grupos.filter((g) => !g.workspace_id && g.uid).map((g) => g.uid));
  for (const g of grupos) if (!g.workspace_id && g.uid) g.workspace_id = sinEmpresa.get(g.uid) ?? null;
  const ids = [...new Set(grupos.map((g) => g.workspace_id).filter(Boolean))];
  const nombres = new Map();
  if (ids.length) {
    const { data: ws } = await supabase.from('workspaces').select('id, name, commercial_name').in('id', ids);
    for (const w of ws ?? []) nombres.set(w.id, w.commercial_name || w.name);
  }
  // Cuántos sin revisar (para el numerito de la pestaña), aunque se estén mirando los revisados
  const { count } = await supabase.from('seguridad_intentos').select('id', { count: 'exact', head: true }).is('revisado_at', null);
  json(res, 200, {
    ok: true,
    ver,
    dias,
    sin_revisar: count ?? 0,
    intentos: grupos.map((g) => ({ ...g, empresa: g.workspace_id ? { id: g.workspace_id, nombre: nombres.get(g.workspace_id) ?? null } : null })),
  });
};

const esquemaRevisar = z.object({ ids: z.array(uuid).min(1).max(FILAS_MAX), revisado: z.boolean().default(true) });

/** POST /api/super/seguridad/revisar { ids, revisado } — marca (o desmarca) como revisado. */
export const handleRevisar = async (req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, esquemaRevisar, await readBody(req));
  if (!d) return;
  const cambios = d.revisado ? { revisado_at: new Date().toISOString(), revisado_por: user.email ?? user.uid } : { revisado_at: null, revisado_por: null };
  const { data, error } = await supabase.from('seguridad_intentos').update(cambios).in('id', d.ids).select('id');
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, cambiados: data?.length ?? 0 });
};

export const rutas = [
  ['GET', '/api/super/seguridad', handleIntentos],
  ['POST', '/api/super/seguridad/revisar', handleRevisar],
];
