// CV-175 (12/10): un solo embudo. El dueño o un admin elige si cada consulta
// nueva (WhatsApp, Instagram o Facebook) entra sola a la primera etapa
// (services/embudo-entrada.js). Antes estaba el embudo de charlas (CV-129).
import { invalidateWsCache, requireRole, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { validar, z } from '../lib/validar.js';
import { guardarConfig } from '../services/config-empresa.js';

/** PUT /api/embudo/entrada { activo } */
export const handleEntradaAlEmbudo = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, z.object({ activo: z.boolean() }), await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const { data: w, error } = await supabase.from('workspaces').select('id, config').eq('id', ws).maybeSingle();
  if (error) return supaErr(res, error);
  const config = { ...(w?.config ?? {}), embudo_auto: { activo: datos.activo } };
  delete config.embudo_charlas;
  const { error: e2 } = await guardarConfig(ws, w?.config, config);
  if (e2) return supaErr(res, e2);
  invalidateWsCache();
  json(res, 200, { ok: true, embudo_auto: { activo: datos.activo } });
};

/** PUT /api/embudo/usar { usar } — CV-191: prender o apagar el Embudo (sale del menú; lo cargado queda). */
export const handleUsarEmbudo = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, z.object({ usar: z.boolean() }), await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const { data: w, error } = await supabase.from('workspaces').select('id, config').eq('id', ws).maybeSingle();
  if (error) return supaErr(res, error);
  const config = { ...(w?.config ?? {}), embudo_seccion: { usar: datos.usar } };
  const { error: e2 } = await guardarConfig(ws, w?.config, config);
  if (e2) return supaErr(res, e2);
  invalidateWsCache();
  json(res, 200, { ok: true, usar: datos.usar });
};

export const rutas = [
  ['PUT', '/api/embudo/entrada', handleEntradaAlEmbudo],
  ['PUT', '/api/embudo/usar', handleUsarEmbudo],
];
