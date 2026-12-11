// Qué le gusta a cada cliente (T5, Bloque 12): lo que sugiere el historial
// de turnos y reservas, lo que la persona confirma y quiénes hace rato que no
// vienen. Cuelga de /api/turnos/…, así el permiso de la sección Turnos vale
// también acá.
import { puedeEscribir, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { textoOpcional, uuid, validar, z } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { esDeLaEmpresa } from '../services/permisos.js';
import { perfilDe } from '../services/plantillas.js';
import { paraVolver, preferenciasDe } from '../services/preferencias.js';

async function conTurnos(res, user) {
  const { data: w } = await supabase.from('workspaces').select('id, config, plantillas').eq('id', wsId(user)).maybeSingle();
  if (!w || !perfilDe(w).turnos) {
    json(res, 403, { ok: false, error: 'Tu empresa no tiene turnos. Se prende desde el Super Admin.' });
    return null;
  }
  return w;
}

async function contactoDe(ws, id) {
  if (!uuid.safeParse(id).success) return null;
  const { data } = await supabase.from('contacts').select('id, name, phone, preferencias').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  return data;
}

/** GET /api/turnos/clientes/:id/preferencias */
export const handleVer = async (_req, res, { id }, _url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  const contacto = await contactoDe(w.id, id);
  if (!contacto) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  json(res, 200, { ok: true, ...(await preferenciasDe(w.id, contacto)) });
};

const esquema = z
  .object({
    profesional_id: uuid.nullish(),
    servicio_id: uuid.nullish(),
    mesa_id: uuid.nullish(),
    nota: textoOpcional(300).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para guardar', path: ['profesional_id'] });

/**
 * PUT /api/turnos/clientes/:id/preferencias — confirma (o saca, con null) lo
 * que le gusta al cliente. Solo cambia lo que viene en el pedido.
 */
export const handleGuardar = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquema, await readBody(req));
  if (!d) return;
  const contacto = await contactoDe(w.id, id);
  if (!contacto) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  // Nada de otra empresa: cada dato tiene que ser del equipo, los servicios o las mesas propias
  if (!(await esDeLaEmpresa('staff_members', d.profesional_id, w.id))) return json(res, 404, { ok: false, error: 'Esa persona no está en el equipo' });
  if (!(await esDeLaEmpresa('services', d.servicio_id, w.id))) return json(res, 404, { ok: false, error: 'Servicio no encontrado' });
  if (!(await esDeLaEmpresa('resources', d.mesa_id, w.id))) return json(res, 404, { ok: false, error: 'Mesa no encontrada' });
  const preferencias = { ...(contacto.preferencias ?? {}) };
  for (const k of ['profesional_id', 'servicio_id', 'mesa_id', 'nota']) {
    if (d[k] === undefined) continue;
    if (d[k] === null) delete preferencias[k];
    else preferencias[k] = d[k];
  }
  preferencias.confirmada_at = new Date().toISOString();
  preferencias.confirmada_por = user.memberId ?? null;
  const { error } = await supabase.from('contacts').update({ preferencias }).eq('id', contacto.id).eq('workspace_id', w.id);
  if (error) return supaErr(res, error);
  await registrarActividad({ workspaceId: w.id, contactId: contacto.id, tipo: 'preferencias', detalle: { cambios: Object.keys(d) }, user });
  json(res, 200, { ok: true, ...(await preferenciasDe(w.id, { ...contacto, preferencias })) });
};

/** GET /api/turnos/para-volver — clientes que hace rato que no vienen. */
export const handleParaVolver = async (_req, res, _params, url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  // 14/10: ?todos=1 trae hasta 200 (el "Ver todos" de la tarjeta, con la misma regla)
  json(res, 200, { ok: true, ...(await paraVolver(w.id, { limite: url?.searchParams?.get('todos') === '1' ? 200 : 50 })) });
};

export const rutas = [
  ['GET', '/api/turnos/para-volver', handleParaVolver],
  ['GET', '/api/turnos/clientes/:id/preferencias', handleVer],
  ['PUT', '/api/turnos/clientes/:id/preferencias', handleGuardar],
];
