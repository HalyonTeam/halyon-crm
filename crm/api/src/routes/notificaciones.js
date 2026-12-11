// Avisos de la campana: los de la persona y los de todo el equipo.
import { wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { uuid, validar, z } from '../lib/validar.js';
import { accesosDe } from '../services/accesos.js';
import { fichaQueRestringe, soloLoSuyo } from '../services/permisos.js';
import { TIPOS_AVISO, tipoDeAviso } from '../services/avisos-push.js';
import { TIPOS_SUPER_ADMIN } from '../services/notificaciones.js';

const NADIE = '00000000-0000-0000-0000-000000000000';

function paraMi(q, user) {
  return q.or(`para.is.null,para.eq.${user.memberId ?? NADIE}`);
}

/**
 * Los avisos que esta persona puede ver, con la misma regla que el aviso al
 * celular y el mail (puedeVerAviso): la sección de su rol (FB-G4), lo que es
 * solo para dueños y administradores y, si ve "solo lo suyo", nada de lo que
 * es de otra persona (AU-05). Vale también para los avisos personales: si su
 * rol ya no ve esa sección, no los ve.
 */
export async function avisosQueVe(user, avisos) {
  if (['owner', 'admin'].includes(user.role)) return avisos;
  const accesos = await accesosDe(user);
  const loSuyo = await soloLoSuyo(user);
  // Auditoría 14/10: con "solo lo suyo", los avisos de turnos de otro profesional tampoco
  const ficha = loSuyo ? await fichaQueRestringe(user) : null;
  return avisos.filter((a) => {
    const { tipo, seccion } = tipoDeAviso(a.tipo);
    const def = TIPOS_AVISO[tipo] ?? TIPOS_AVISO.sistema;
    if (def.soloAdmin) return false;
    const s = seccion ?? def.seccion ?? null;
    if (s && accesos[s] === 'no') return false;
    const responsable = a.responsable ?? a.para ?? null;
    if (loSuyo && responsable && responsable !== user.memberId) return false;
    if (ficha && a.staff_member_id && a.staff_member_id !== ficha) return false;
    return true;
  });
}

/**
 * Los avisos que ve la persona (los últimos 90 de la empresa, filtrados, sin
 * los del Super Admin).
 * AU-52: "leído" es de cada persona (notificaciones_leidas). Un aviso viejo
 * que ya estaba marcado para todos (leida_at) sigue leído.
 */
async function avisosDe(user) {
  const { data, error } = await paraMi(
    supabase
      .from('notificaciones')
      .select('id, tipo, titulo, cuerpo, link, leida_at, created_at, para, responsable, staff_member_id')
      .eq('workspace_id', wsId(user))
      // A8: los avisos del Super Admin van a su bandeja (Super Admin → Inicio), no a la campana del negocio
      .not('tipo', 'in', `(${TIPOS_SUPER_ADMIN.join(',')})`)
      .order('created_at', { ascending: false })
      .limit(90),
    user,
  );
  if (error) return { error };
  const avisos = await avisosQueVe(user, data ?? []);
  if (!user.memberId || !avisos.length) return { avisos };
  const ids = avisos.map((a) => a.id);
  const leer = (campos) => supabase.from('notificaciones_leidas').select(campos).eq('member_id', user.memberId).in('notificacion_id', ids);
  let { data: leidas, error: e2 } = await leer('notificacion_id, leida_at, limpiada_at');
  // Sin la migración 0053 todavía: la campana anda igual, sin "Limpiar"
  if (e2?.code === '42703') ({ data: leidas, error: e2 } = await leer('notificacion_id, leida_at'));
  if (e2) return { error: e2 };
  const mias = new Map((leidas ?? []).map((l) => [l.notificacion_id, l]));
  return {
    avisos: avisos
      .filter((a) => !mias.get(a.id)?.limpiada_at)
      .map((a) => ({ ...a, leida_at: a.leida_at ?? mias.get(a.id)?.leida_at ?? null })),
  };
}

export const handleListarAvisos = async (_req, res, _params, _url, user) => {
  const { avisos: todos, error } = await avisosDe(user);
  if (error) return supaErr(res, error);
  const avisos = todos.slice(0, 30).map(({ para: _para, responsable: _r, staff_member_id: _f, ...a }) => a);
  json(res, 200, { ok: true, avisos, sin_leer: avisos.filter((a) => !a.leida_at).length });
};

export const handleMarcarAvisos = async (req, res, _params, _url, user) => {
  const datos = validar(res, z.object({ ids: z.array(uuid).max(100).optional() }), await readBody(req));
  if (!datos) return;
  // Solo se marcan los que esta persona ve (AU-05): "marcar todo" no toca los avisos que no le tocan
  const { avisos, error: e1 } = await avisosDe(user);
  if (e1) return supaErr(res, e1);
  const visibles = new Set(avisos.filter((a) => !a.leida_at).map((a) => a.id));
  const ids = datos.ids?.length ? datos.ids.filter((id) => visibles.has(id)) : [...visibles];
  if (!ids.length) return json(res, 200, { ok: true });
  // AU-52: se marcan leídos solo para esta persona (el resto del equipo los sigue viendo sin leer)
  if (!user.memberId) return json(res, 200, { ok: true });
  const ahora = new Date().toISOString();
  const { error } = await supabase
    .from('notificaciones_leidas')
    .upsert(ids.map((id) => ({ notificacion_id: id, member_id: user.memberId, workspace_id: wsId(user), leida_at: ahora })), { onConflict: 'notificacion_id,member_id', ignoreDuplicates: true });
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true });
};

/**
 * CV-34: "Limpiar" saca de la campana los avisos que la persona ya vio (solo
 * para ella). Los que todavía no vio quedan.
 */
export const handleLimpiarAvisos = async (_req, res, _params, _url, user) => {
  const { avisos, error: e1 } = await avisosDe(user);
  if (e1) return supaErr(res, e1);
  if (!user.memberId) return json(res, 200, { ok: true, limpiados: 0 });
  const vistos = avisos.filter((a) => a.leida_at);
  if (!vistos.length) return json(res, 200, { ok: true, limpiados: 0 });
  const ahora = new Date().toISOString();
  const { error } = await supabase
    .from('notificaciones_leidas')
    .upsert(vistos.map((a) => ({ notificacion_id: a.id, member_id: user.memberId, workspace_id: wsId(user), leida_at: a.leida_at, limpiada_at: ahora })), { onConflict: 'notificacion_id,member_id' });
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, limpiados: vistos.length });
};

export const rutas = [
  ['GET', '/api/notificaciones', handleListarAvisos],
  ['POST', '/api/notificaciones/leidas', handleMarcarAvisos],
  ['POST', '/api/notificaciones/limpiar', handleLimpiarAvisos],
];
