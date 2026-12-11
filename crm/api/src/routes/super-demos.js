// Super Admin → Demos (05/10, Maxi): las empresas demo para mostrar a
// clientes. Desde acá se crean y se vuelven a cero antes de cada reunión
// (src/demo/). Solo el Super Admin.
import { invalidateWsCache, requireSuperAdmin } from '../auth.js';
import { supabase } from '../db.js';
import { json } from '../lib/http.js';
import { armarDemo, resumenDemos } from '../demo/index.js';
import { auditar } from '../services/auditoria.js';
import { linkDePropiedades } from './propiedades-pagina.js';

/** Un demo a la vez: volver a cero tarda unos segundos y no se pisan dos. */
const armando = new Set();

/** GET /api/super/demos — los demos, si ya están armados y cuándo se armaron por última vez. */
export const handleListarDemos = async (_req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const demos = resumenDemos();
  const { data } = await supabase.from('workspaces').select('id, slug, created_at, config').in('id', demos.map((d) => d.id));
  const { data: armados } = await supabase.from('auditoria').select('workspace_id, created_at').in('workspace_id', demos.map((d) => d.id)).eq('accion', 'alta').eq('actor_uid', 'demo').order('created_at', { ascending: false });
  // Las demo de antes (empresas-demo.mjs): no salen en Empresas, así que se ven acá para entrar, archivarlas o eliminarlas
  const { data: viejas } = await supabase.from('workspaces').select('id, name, commercial_name, archivada_at').eq('config->>demo', 'true').not('id', 'in', `(${demos.map((d) => d.id).join(',')})`).order('created_at');
  json(res, 200, {
    ok: true,
    con_contrasena: !!process.env.DEMO_CLAVE,
    otras: (viejas ?? []).map((w) => ({ id: w.id, nombre: w.commercial_name || w.name, archivada: !!w.archivada_at })),
    demos: demos.map((d) => {
      const w = (data ?? []).find((x) => x.id === d.id);
      return {
        ...d,
        armado: !!w && w.config?.demo === true,
        armado_at: (armados ?? []).find((a) => a.workspace_id === d.id)?.created_at ?? null,
        pagina: d.clave === 'inmobiliaria' ? linkDePropiedades(d.slug) : null,
        armando: armando.has(d.clave),
      };
    }),
  });
};

/** POST /api/super/demos/:clave — lo crea o lo vuelve a cero. */
export const handleArmarDemo = async (req, res, { clave }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  if (armando.has(clave)) return json(res, 409, { ok: false, error: 'Ese demo ya se está armando: esperá unos segundos.' });
  armando.add(clave);
  try {
    const r = await armarDemo(clave);
    invalidateWsCache();
    await auditar({ user, workspaceId: r.id, accion: 'demo_a_cero', detalle: { demo: clave, nombre: r.nombre }, req });
    json(res, 200, { ok: true, demo: r });
  } catch (err) {
    console.error('[demo]', clave, err.message);
    json(res, err.status ?? 500, { ok: false, error: err.status ? err.message : 'No se pudo armar el demo. Probá de nuevo.' });
  } finally {
    armando.delete(clave);
  }
};

export const rutas = [
  ['GET', '/api/super/demos', handleListarDemos],
  ['POST', '/api/super/demos/:clave', handleArmarDemo],
];
