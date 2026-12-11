// Panel de soporte (CV-19): lo que usa una persona "Soporte de Halyon" (y
// también el Super Admin) para entrar a las empresas como soporte.
//
// Solo lista empresas y deja entrar o salir: nada de planes, altas, roles ni
// configuración (eso sigue en /api/super/*, solo del Super Admin). Con "Solo
// demos", la lista trae solo las empresas demo y entrar a una real da 403; la
// API lo vuelve a revisar en cada pedido de soporte (auth.js).
import { lugaresDe } from '../auth.js';
import { supabase } from '../db.js';
import { json, supaErr } from '../lib/http.js';
import { uuid } from '../lib/validar.js';
import { auditar } from '../services/auditoria.js';
import { puedeEntrarA, rolDePlataforma } from '../services/soporte-halyon.js';

const SIN_ACCESO = { ok: false, code: 'soporte_no_permitido', error: 'Esto es solo para el equipo de soporte.' };
const SOLO_DEMOS = { ok: false, code: 'soporte_solo_demos', error: 'Como soporte podés entrar solo a las empresas demo.' };

/** GET /api/soporte/yo — si la persona es del equipo (y cómo). Para cualquiera con login. */
export const handleYo = async (_req, res, _params, _url, user) => {
  const p = await rolDePlataforma(user);
  let tieneEmpresa = !!user.workspaceId && !user.soporte;
  if (user.soporte) tieneEmpresa = (await lugaresDe(user.uid, user.email || null, user.email_verified === true)).some((m) => m.status !== 'inactivo');
  json(res, 200, { ok: true, rol: p?.rol ?? null, solo_demos: p ? p.soloDemos : null, tiene_empresa: tieneEmpresa, email: user.email ?? null });
};

/** GET /api/soporte/empresas — a cuáles puede entrar (solo las demo, si es "Solo demos"). */
export const handleEmpresas = async (_req, res, _params, _url, user) => {
  const p = await rolDePlataforma(user);
  if (!p) return json(res, 403, SIN_ACCESO);
  let q = supabase
    .from('workspaces')
    .select('id, name, commercial_name, logo_url, brand_color, plantillas, suspendida_at, archivada_at, ciudad:config->negocio->>ciudad, demo:config->demo')
    .is('archivada_at', null)
    .order('created_at', { ascending: false });
  if (p.soloDemos) q = q.eq('config->>demo', 'true');
  const { data, error } = await q;
  if (error) return supaErr(res, error);
  const empresas = (data ?? [])
    .filter((w) => puedeEntrarA(p, w))
    .map((w) => ({
      id: w.id,
      nombre: w.commercial_name || w.name,
      logo_url: w.logo_url,
      color: w.brand_color,
      plantillas: w.plantillas ?? ['ventas'],
      ciudad: w.ciudad ?? null,
      demo: w.demo === true,
      suspendida: !!w.suspendida_at,
    }));
  json(res, 200, { ok: true, rol: p.rol, solo_demos: p.soloDemos, empresas });
};

async function empresaPara(id, user, res) {
  const p = await rolDePlataforma(user);
  if (!p) {
    json(res, 403, SIN_ACCESO);
    return null;
  }
  if (!uuid.safeParse(id).success) {
    json(res, 404, { ok: false, error: 'Empresa no encontrada' });
    return null;
  }
  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name, archivada_at, demo:config->demo').eq('id', id).maybeSingle();
  if (!w) {
    json(res, 404, { ok: false, error: 'Empresa no encontrada' });
    return null;
  }
  if (!puedeEntrarA(p, w)) {
    json(res, 403, SOLO_DEMOS);
    return null;
  }
  return { w, p };
}

/** POST /api/soporte/empresas/:id/entrar — queda en la auditoría quién, a cuál y cuándo. */
export const handleEntrar = async (req, res, { id }, _url, user) => {
  const r = await empresaPara(id, user, res);
  if (!r) return;
  const nombre = r.w.commercial_name || r.w.name;
  await auditar({ user, workspaceId: id, accion: 'soporte_entrada', detalle: { empresa: nombre, como: r.p.rol, demo: r.w.demo === true }, req });
  json(res, 200, { ok: true, empresa: { id: r.w.id, nombre, demo: r.w.demo === true } });
};

/** POST /api/soporte/empresas/:id/salir — sale del modo soporte (queda en la auditoría). */
export const handleSalir = async (req, res, { id }, _url, user) => {
  if (!(await rolDePlataforma(user))) return json(res, 403, SIN_ACCESO);
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name').eq('id', id).maybeSingle();
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  await auditar({ user, workspaceId: id, accion: 'soporte_salida', detalle: { empresa: w.commercial_name || w.name }, req });
  json(res, 200, { ok: true });
};

export const rutas = [
  ['GET', '/api/soporte/yo', handleYo],
  ['GET', '/api/soporte/empresas', handleEmpresas],
  ['POST', '/api/soporte/empresas/:id/entrar', handleEntrar],
  ['POST', '/api/soporte/empresas/:id/salir', handleSalir],
];
