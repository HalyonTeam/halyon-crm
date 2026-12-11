// Super Admin → Equipo de Halyon (CV-19): quién es "Soporte de Halyon".
//
// Solo el Super Admin da, cambia o saca el rol (una persona soporte no puede,
// ni a sí misma). Todo queda en la auditoría. "Solo demos" viene prendido;
// dejar entrar a empresas reales pide `confirmar_reales: true` (la app lo
// manda después del segundo "¿Seguro?").
import { requireSuperAdmin } from '../auth.js';
import { esSuperAdmin, MARCA, SUPER_ADMIN_EMAILS } from '../config.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { uuid, validar, z } from '../lib/validar.js';
import { auditar } from '../services/auditoria.js';
import { olvidarSoporteHalyon } from '../services/soporte-halyon.js';

const CAMPOS = 'id, email, nombre, firebase_uid, solo_demos, creado_por, created_at, updated_at';

const PIDE_CONFIRMAR_REALES = {
  ok: false,
  code: 'confirmar_reales',
  error: 'Para dejarla entrar a empresas reales hay que confirmarlo: va a poder ver y cambiar datos de clientes de verdad.',
};

const fila = (s) => ({
  id: s.id,
  email: s.email,
  nombre: s.nombre,
  solo_demos: s.solo_demos !== false,
  // Ya entró alguna vez con ese mail (quedó su cuenta)
  entro: !!s.firebase_uid,
  creado_por: s.creado_por,
  created_at: s.created_at,
});

/** GET /api/super/equipo-halyon — el equipo de soporte. */
export const handleLista = async (_req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const { data, error } = await supabase.from('soporte_halyon').select(CAMPOS).order('created_at');
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, equipo: (data ?? []).map(fila), super_admins: SUPER_ADMIN_EMAILS });
};

const esquemaSumar = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  nombre: z.string().trim().max(120).optional(),
  solo_demos: z.boolean().optional(),
  confirmar_reales: z.boolean().optional(),
});

/** POST /api/super/equipo-halyon { email, nombre?, solo_demos? = true, confirmar_reales? } */
export const handleSumar = async (req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, esquemaSumar, await readBody(req));
  if (!d) return;
  if (SUPER_ADMIN_EMAILS.includes(d.email) || esSuperAdmin({ email: d.email, email_verified: true })) {
    return json(res, 409, { ok: false, code: 'ya_es_super', error: 'Ese mail ya es Super Admin: tiene todo.' });
  }
  const soloDemos = d.solo_demos !== false;
  if (!soloDemos && d.confirmar_reales !== true) return json(res, 409, PIDE_CONFIRMAR_REALES);
  const { data: ya } = await supabase.from('soporte_halyon').select('id').eq('email', d.email).maybeSingle();
  if (ya) return json(res, 409, { ok: false, code: 'ya_es_soporte', error: `Esa persona ya es Soporte de ${MARCA.nombreCorto}.` });
  const { data, error } = await supabase
    .from('soporte_halyon')
    .insert({ email: d.email, nombre: d.nombre || null, solo_demos: soloDemos, creado_por: user.email ?? null })
    .select(CAMPOS)
    .single();
  if (error) return supaErr(res, error);
  olvidarSoporteHalyon();
  await auditar({ user, workspaceId: null, accion: 'soporte_rol_dado', detalle: { email: d.email, solo_demos: soloDemos }, req });
  json(res, 201, { ok: true, persona: fila(data) });
};

const esquemaCambio = z.object({ solo_demos: z.boolean(), confirmar_reales: z.boolean().optional() });

/** PATCH /api/super/equipo-halyon/:id { solo_demos, confirmar_reales? } */
export const handleCambiar = async (req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'No está en el equipo' });
  const d = validar(res, esquemaCambio, await readBody(req));
  if (!d) return;
  if (!d.solo_demos && d.confirmar_reales !== true) return json(res, 409, PIDE_CONFIRMAR_REALES);
  const { data, error } = await supabase.from('soporte_halyon').update({ solo_demos: d.solo_demos, updated_at: new Date().toISOString() }).eq('id', id).select(CAMPOS).maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'No está en el equipo' });
  olvidarSoporteHalyon();
  await auditar({ user, workspaceId: null, accion: 'soporte_rol_cambiado', detalle: { email: data.email, solo_demos: d.solo_demos }, req });
  json(res, 200, { ok: true, persona: fila(data) });
};

/** DELETE /api/super/equipo-halyon/:id — le saca el rol (el acceso se corta enseguida). */
export const handleQuitar = async (req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'No está en el equipo' });
  const { data, error } = await supabase.from('soporte_halyon').delete().eq('id', id).select('email').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'No está en el equipo' });
  olvidarSoporteHalyon();
  await auditar({ user, workspaceId: null, accion: 'soporte_rol_quitado', detalle: { email: data.email }, req });
  json(res, 200, { ok: true });
};

export const rutas = [
  ['GET', '/api/super/equipo-halyon', handleLista],
  ['POST', '/api/super/equipo-halyon', handleSumar],
  ['PATCH', '/api/super/equipo-halyon/:id', handleCambiar],
  ['DELETE', '/api/super/equipo-halyon/:id', handleQuitar],
];
