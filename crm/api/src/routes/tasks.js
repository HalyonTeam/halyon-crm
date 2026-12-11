// Tareas: lo que hay que hacer, con fecha y responsable. Validadas campo por
// campo; el contacto, la oportunidad, el proyecto y el responsable tienen que
// ser de la misma empresa.
import { puedeEscribir, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { fecha, textoOpcional, uuid, validar, z } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { avisarAsignacion, cuandoVence, marcaDeAsignacion } from '../services/asignaciones.js';
import { filtroDeTareas, puedeCerrarTarea, tareaVisible, tareasQueVe, vinculoAjeno } from '../services/permisos.js';

const CAMPOS =
  'id, title, description, status, priority, due_date, contact_id, lead_id, project_id, assigned_to, created_by, completed_at, created_at, updated_at, contact:contacts(id, name, company), lead:leads(id, title)';

const campos = {
  title: z.string().trim().min(1).max(300),
  description: textoOpcional(5000),
  status: z.enum(['pendiente', 'en_progreso', 'hecho']),
  priority: z.enum(['baja', 'media', 'alta']).nullish(),
  due_date: fecha.nullish(),
  contact_id: uuid.nullish(),
  lead_id: uuid.nullish(),
  project_id: uuid.nullish(),
  assigned_to: uuid.nullish(),
};
const esquemaNueva = z.object({ ...campos, status: campos.status.default('pendiente'), priority: campos.priority.default('media') });
const esquemaCambio = z
  .object(campos)
  .partial()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['title'] });

/** Revisa que lo vinculado sea de la empresa. Devuelve el error o null. */
async function revisarVinculos(ws, d) {
  const pares = [
    ['contacts', d.contact_id, 'Contacto no encontrado'],
    ['leads', d.lead_id, 'Oportunidad no encontrada'],
    ['projects', d.project_id, 'Proyecto no encontrado'],
    ['team_members', d.assigned_to, 'Esa persona no es de tu equipo'],
  ];
  for (const [tabla, id, error] of pares) {
    if (!id) continue;
    const { data } = await supabase.from(tabla).select('id').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
    if (!data) return error;
  }
  return null;
}

export const handleGetTasks = async (_req, res, _params, url, user) => {
  const p = url.searchParams;
  let q = supabase
    .from('tasks')
    .select(CAMPOS)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .order('due_date', { ascending: true, nullsFirst: false })
    .limit(1000);
  if (p.get('status')) q = q.eq('status', p.get('status'));
  if (p.get('abiertas') === '1') q = q.neq('status', 'hecho');
  if (p.get('hechas_desde')) q = q.eq('status', 'hecho').gte('completed_at', p.get('hechas_desde'));
  if (p.get('lead_id')) q = q.eq('lead_id', p.get('lead_id'));
  if (p.get('contact_id')) q = q.eq('contact_id', p.get('contact_id'));
  if (p.get('project_id')) q = q.eq('project_id', p.get('project_id'));
  if (p.get('assigned_to')) q = q.eq('assigned_to', p.get('assigned_to'));
  // Por jerarquía: las de su nivel, las de abajo y las de nadie
  const filtro = filtroDeTareas(await tareasQueVe(user));
  if (filtro) q = q.or(filtro);
  const { data, error } = await q;
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, tasks: data });
};

export const handleCreateTask = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, esquemaNueva, await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const problema = await revisarVinculos(ws, datos);
  if (problema) return json(res, 404, { ok: false, error: problema });
  if (await vinculoAjeno(user, { lead_id: datos.lead_id })) return json(res, 404, { ok: false, error: 'Oportunidad no encontrada' });
  const para = datos.assigned_to === undefined ? user.memberId ?? null : datos.assigned_to;
  const { data, error } = await supabase
    .from('tasks')
    .insert({
      ...datos,
      workspace_id: ws,
      assigned_to: para,
      // Tanda 16: quién se la pasó (para el aviso y "Te asignaron" en Hoy)
      ...marcaDeAsignacion(para, user),
      created_by: user.memberId ?? null,
      completed_at: datos.status === 'hecho' ? new Date().toISOString() : null,
    })
    .select(CAMPOS)
    .single();
  if (error) return supaErr(res, error);
  if (data.contact_id || data.lead_id) {
    await registrarActividad({ workspaceId: ws, contactId: data.contact_id, leadId: data.lead_id, tipo: 'tarea', detalle: { id: data.id, titulo: data.title }, user });
  }
  // Tanda 16: a quien se la asignaron (si no es quien la creó) le llega el aviso
  if (data.status !== 'hecho') await avisarAsignacion({ ws, que: 'tarea', id: data.id, titulo: data.title, para: data.assigned_to, user, cuerpo: cuandoVence(data.due_date) });
  json(res, 201, { ok: true, task: data });
};

export const handleUpdateTask = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, esquemaCambio, await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const { data: antes } = await supabase.from('tasks').select('status, due_date, assigned_to').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  if (!antes || !tareaVisible(await tareasQueVe(user), antes.assigned_to)) return json(res, 404, { ok: false, error: 'Tarea no encontrada' });
  // A2: tildar o destildar la tarea de otra persona es de su responsable (o de quien administra)
  if (datos.status && datos.status !== antes.status && !puedeCerrarTarea(user, antes.assigned_to)) {
    return json(res, 403, { ok: false, error: 'Esta tarea es de otra persona: la marca hecha ella o quien administra.' });
  }
  // Auditoría 05/10 (medio 2): reasignar la tarea de otra persona (o dejarla sin nadie) también es de ella o de quien administra;
  // si no, alcanzaba con pasársela a uno mismo para después cerrarla o borrarla
  if (datos.assigned_to !== undefined && datos.assigned_to !== antes.assigned_to && !puedeCerrarTarea(user, antes.assigned_to)) {
    return json(res, 403, { ok: false, error: 'Esta tarea es de otra persona: la reasigna ella o quien administra.' });
  }
  const problema = await revisarVinculos(ws, datos);
  if (problema) return json(res, 404, { ok: false, error: problema });
  if (await vinculoAjeno(user, { lead_id: datos.lead_id })) return json(res, 404, { ok: false, error: 'Oportunidad no encontrada' });

  const cambio = { ...datos, updated_at: new Date().toISOString() };
  if (datos.status === 'hecho' && antes.status !== 'hecho') {
    cambio.completed_at = new Date().toISOString();
    cambio.completed_by = user.memberId ?? null;
  } else if (datos.status && datos.status !== 'hecho') {
    cambio.completed_at = null;
    cambio.completed_by = null;
  }
  // Nueva fecha: el recordatorio vuelve a salir
  if (datos.due_date !== undefined && datos.due_date !== antes.due_date) cambio.recordada_at = null;
  // Tanda 16: pasa a otra persona → quién se la pasó y cuándo
  const reasigna = datos.assigned_to !== undefined && datos.assigned_to !== antes.assigned_to;
  if (reasigna) Object.assign(cambio, marcaDeAsignacion(datos.assigned_to, user));

  const { data, error } = await supabase.from('tasks').update(cambio).eq('id', id).eq('workspace_id', ws).select(CAMPOS).maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Tarea no encontrada' });
  if (datos.status === 'hecho' && antes.status !== 'hecho' && (data.contact_id || data.lead_id)) {
    await registrarActividad({ workspaceId: ws, contactId: data.contact_id, leadId: data.lead_id, tipo: 'tarea', detalle: { id, titulo: data.title, hecha: true }, user });
  }
  if (reasigna && data.status !== 'hecho') await avisarAsignacion({ ws, que: 'tarea', id, titulo: data.title, para: data.assigned_to, antes: antes.assigned_to, user, cuerpo: cuandoVence(data.due_date) });
  json(res, 200, { ok: true, task: data });
};

export const handleDeleteTask = async (_req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const { data: t } = await supabase.from('tasks').select('assigned_to').eq('id', id).eq('workspace_id', wsId(user)).is('deleted_at', null).maybeSingle();
  if (!t || !tareaVisible(await tareasQueVe(user), t.assigned_to)) return json(res, 404, { ok: false, error: 'Tarea no encontrada' });
  if (!puedeCerrarTarea(user, t.assigned_to)) return json(res, 403, { ok: false, error: 'Esta tarea es de otra persona: la borra ella o quien administra.' });
  const { data, error } = await supabase
    .from('tasks')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select('id')
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Tarea no encontrada' });
  json(res, 200, { ok: true });
};

export const rutas = [
  ['GET', '/api/tasks', handleGetTasks],
  ['POST', '/api/tasks', handleCreateTask],
  ['PATCH', '/api/tasks/:id', handleUpdateTask],
  ['DELETE', '/api/tasks/:id', handleDeleteTask],
];
