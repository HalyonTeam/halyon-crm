// CV-171 (11/10, Maxi): tickets de ayuda en vez de solo el mail. El cliente
// carga el problema desde la app y ve en qué está (abierto, respondido o
// resuelto); Halyon lo atiende en Super Admin → Tickets, con aviso (y mail) de
// ticket nuevo. Cuando Halyon responde, a quien lo abrió le llega el aviso.
// Dueños y administradores ven todos los de su empresa; el resto, los suyos.
import { MARCA } from '../config.js';
import { requireSuperAdmin, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { dentroDelLimite } from '../lib/limite.js';
import { validar, z } from '../lib/validar.js';
import { auditar } from '../services/auditoria.js';
import { avisar, avisarAlSuperAdmin } from '../services/notificaciones.js';

const CAMPOS = 'id, numero, workspace_id, creado_por, creado_nombre, creado_email, asunto, pantalla, estado, resuelto_at, created_at, updated_at';
const gestion = (user) => ['owner', 'admin'].includes(user.role);

/** El ticket de la empresa, si esta persona lo puede ver. */
async function cargar(id, user) {
  const { data } = await supabase.from('tickets').select(CAMPOS).eq('id', id).eq('workspace_id', wsId(user)).maybeSingle();
  if (!data) return null;
  if (!gestion(user) && data.creado_por !== user.memberId) return null;
  return data;
}

async function mensajesDe(id) {
  const { data, error } = await supabase.from('ticket_mensajes').select('id, de, autor_nombre, texto, created_at').eq('ticket_id', id).order('created_at');
  if (error) throw error;
  return data ?? [];
}

// ─── El cliente ────────────────────────────────────────────────────────────

/** GET /api/ayuda/tickets */
export const handleMisTickets = async (_req, res, _params, _url, user) => {
  let q = supabase.from('tickets').select(CAMPOS).eq('workspace_id', wsId(user)).order('updated_at', { ascending: false }).limit(100);
  if (!gestion(user)) q = q.eq('creado_por', user.memberId ?? '00000000-0000-0000-0000-000000000000');
  const { data, error } = await q;
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, tickets: data ?? [] });
};

const esquemaNuevo = z.object({
  asunto: z.string().trim().min(3).max(140),
  texto: z.string().trim().min(3).max(5000),
  pantalla: z.string().trim().max(200).nullish(),
});

/** POST /api/ayuda/tickets — cualquiera del equipo (no Halyon entrando como soporte). */
export const handleNuevoTicket = async (req, res, _params, _url, user) => {
  if (user.soporte || !user.memberId) return json(res, 403, { ok: false, error: 'Los tickets los abre alguien del equipo de la empresa.' });
  if (!dentroDelLimite(`ticket:${user.memberId}`, 10, 60 * 60_000)) return json(res, 429, { ok: false, error: 'Abriste muchos tickets seguidos. Esperá un rato o sumá lo nuevo a uno abierto.' });
  const d = validar(res, esquemaNuevo, await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  const { data: t, error } = await supabase
    .from('tickets')
    .insert({ workspace_id: ws, creado_por: user.memberId, creado_nombre: user.memberName ?? null, creado_email: user.email ?? null, asunto: d.asunto, pantalla: d.pantalla ?? null })
    .select(CAMPOS)
    .single();
  if (error) return supaErr(res, error);
  const { error: e2 } = await supabase.from('ticket_mensajes').insert({ ticket_id: t.id, workspace_id: ws, de: 'cliente', autor_nombre: user.memberName ?? user.email ?? null, texto: d.texto });
  if (e2) return supaErr(res, e2);
  const { data: w } = await supabase.from('workspaces').select('name, commercial_name').eq('id', ws).maybeSingle();
  await avisarAlSuperAdmin({ tipo: 'ticket', titulo: `Ticket nuevo #${t.numero} de ${w?.commercial_name || w?.name || 'una empresa'}`, cuerpo: `${d.asunto}\n\n${d.texto.slice(0, 400)}`, link: `/super/tickets?ticket=${t.id}` }).catch((e) => console.warn('[tickets] aviso al Super Admin:', e.message));
  json(res, 201, { ok: true, ticket: t });
};

/** GET /api/ayuda/tickets/:id */
export const handleVerTicket = async (_req, res, { id }, _url, user) => {
  const t = await cargar(id, user);
  if (!t) return json(res, 404, { ok: false, error: 'Ticket no encontrado' });
  try {
    json(res, 200, { ok: true, ticket: t, mensajes: await mensajesDe(id) });
  } catch (e) {
    supaErr(res, e);
  }
};

/** POST /api/ayuda/tickets/:id/mensajes { texto } — el cliente suma algo (y el ticket vuelve a esperar a Halyon). */
export const handleResponderTicket = async (req, res, { id }, _url, user) => {
  if (user.soporte || !user.memberId) return json(res, 403, { ok: false, error: 'Responde alguien del equipo de la empresa.' });
  const d = validar(res, z.object({ texto: z.string().trim().min(1).max(5000) }), await readBody(req));
  if (!d) return;
  const t = await cargar(id, user);
  if (!t) return json(res, 404, { ok: false, error: 'Ticket no encontrado' });
  const { error } = await supabase.from('ticket_mensajes').insert({ ticket_id: id, workspace_id: t.workspace_id, de: 'cliente', autor_nombre: user.memberName ?? user.email ?? null, texto: d.texto });
  if (error) return supaErr(res, error);
  const { error: e2 } = await supabase.from('tickets').update({ estado: 'abierto', resuelto_at: null }).eq('id', id);
  if (e2) return supaErr(res, e2);
  if (t.estado !== 'abierto') {
    await avisarAlSuperAdmin({ tipo: 'ticket', titulo: `El ticket #${t.numero} tiene una respuesta del cliente`, cuerpo: d.texto.slice(0, 400), link: `/super/tickets?ticket=${id}` }).catch(() => {});
  }
  json(res, 200, { ok: true, mensajes: await mensajesDe(id), estado: 'abierto' });
};

/** POST /api/ayuda/tickets/:id/resuelto — el cliente lo da por resuelto. */
export const handleResolverTicket = async (_req, res, { id }, _url, user) => {
  const t = await cargar(id, user);
  if (!t) return json(res, 404, { ok: false, error: 'Ticket no encontrado' });
  const { error } = await supabase.from('tickets').update({ estado: 'resuelto', resuelto_at: new Date().toISOString() }).eq('id', id);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, estado: 'resuelto' });
};

// ─── Halyon (Super Admin) ──────────────────────────────────────────────────

/** GET /api/super/tickets?estado=abierto|respondido|resuelto */
export const handleTicketsSuper = async (_req, res, _params, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const estado = url.searchParams.get('estado');
  let q = supabase.from('tickets').select(`${CAMPOS}, empresa:workspaces(id, name, commercial_name)`).order('updated_at', { ascending: false }).limit(200);
  if (['abierto', 'respondido', 'resuelto'].includes(estado)) q = q.eq('estado', estado);
  const { data, error } = await q;
  if (error) return supaErr(res, error);
  const { count: abiertos } = await supabase.from('tickets').select('id', { count: 'exact', head: true }).eq('estado', 'abierto');
  json(res, 200, { ok: true, tickets: data ?? [], abiertos: abiertos ?? 0 });
};

/** GET /api/super/tickets/:id */
export const handleVerTicketSuper = async (_req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const { data: t } = await supabase.from('tickets').select(`${CAMPOS}, empresa:workspaces(id, name, commercial_name)`).eq('id', id).maybeSingle();
  if (!t) return json(res, 404, { ok: false, error: 'Ticket no encontrado' });
  json(res, 200, { ok: true, ticket: t, mensajes: await mensajesDe(id) });
};

/** POST /api/super/tickets/:id/mensajes { texto, resolver? } — Halyon responde (y puede darlo por resuelto). */
export const handleResponderTicketSuper = async (req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, z.object({ texto: z.string().trim().min(1).max(5000), resolver: z.boolean().optional() }), await readBody(req));
  if (!d) return;
  const { data: t } = await supabase.from('tickets').select(CAMPOS).eq('id', id).maybeSingle();
  if (!t) return json(res, 404, { ok: false, error: 'Ticket no encontrado' });
  const { error } = await supabase.from('ticket_mensajes').insert({ ticket_id: id, workspace_id: t.workspace_id, de: 'halyon', autor_nombre: `Equipo de ${MARCA.nombre}`, texto: d.texto });
  if (error) return supaErr(res, error);
  const estado = d.resolver ? 'resuelto' : 'respondido';
  const { error: e2 } = await supabase.from('tickets').update({ estado, resuelto_at: d.resolver ? new Date().toISOString() : null }).eq('id', id);
  if (e2) return supaErr(res, e2);
  await auditar({ user, workspaceId: t.workspace_id, accion: 'ticket_respondido', detalle: { numero: t.numero, estado }, req });
  if (t.creado_por) {
    await avisar({ workspaceId: t.workspace_id, para: t.creado_por, tipo: 'ticket', titulo: `Te respondimos el ticket #${t.numero}`, cuerpo: d.texto.slice(0, 300), link: `/crm/ajustes?seccion=ayuda&ticket=${id}`, mail: true }).catch((e) => console.warn('[tickets] aviso al cliente:', e.message));
  }
  json(res, 200, { ok: true, mensajes: await mensajesDe(id), estado });
};

/** PATCH /api/super/tickets/:id { estado } */
export const handleEstadoTicketSuper = async (req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, z.object({ estado: z.enum(['abierto', 'respondido', 'resuelto']) }), await readBody(req));
  if (!d) return;
  const { data, error } = await supabase.from('tickets').update({ estado: d.estado, resuelto_at: d.estado === 'resuelto' ? new Date().toISOString() : null }).eq('id', id).select('id').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Ticket no encontrado' });
  json(res, 200, { ok: true, estado: d.estado });
};

export const rutas = [
  ['GET', '/api/ayuda/tickets', handleMisTickets],
  ['POST', '/api/ayuda/tickets', handleNuevoTicket],
  ['GET', '/api/ayuda/tickets/:id', handleVerTicket],
  ['POST', '/api/ayuda/tickets/:id/mensajes', handleResponderTicket],
  ['POST', '/api/ayuda/tickets/:id/resuelto', handleResolverTicket],
  ['GET', '/api/super/tickets', handleTicketsSuper],
  ['GET', '/api/super/tickets/:id', handleVerTicketSuper],
  ['POST', '/api/super/tickets/:id/mensajes', handleResponderTicketSuper],
  ['PATCH', '/api/super/tickets/:id', handleEstadoTicketSuper],
];
