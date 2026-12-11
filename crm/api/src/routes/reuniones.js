// Reuniones con contactos. Se guardan acá siempre; si la empresa conectó
// Google Calendar, además se crean allá con link de Meet (services/reuniones.js).
import { randomUUID } from 'node:crypto';
import { puedeEscribir, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { textoOpcional, uuid, validar, z } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { ajenosPara, esAjena, puedeVerFila, soloLoSuyo, vinculoAjeno } from '../services/permisos.js';
import { getGoogleIntegration } from '../lib/google-oauth.js';
import { guardarConfig } from '../services/config-empresa.js';
import { configReuniones, esquemaDias } from '../services/dias-reuniones.js';
import { libresOVacio, opcionesDeCita } from '../services/bot.js';
import { etapaConRol, etapaPorId, ordenEtapa, perfilDe } from '../services/plantillas.js';
import { AgendaDesconocida, CON_PROPIEDAD, conPropiedad, cambiarEnGoogle, crearEnGoogle, GoogleNoConectado, sincronizarConGoogle } from '../services/reuniones.js';

const CAMPOS = `id, contact_id, lead_id, project_id, responsable_id, titulo, descripcion, inicio, fin, meet_url, google_event_id, invitados, estado, origen, created_at, updated_at, contact:contacts(id, name, company, phone, email), ${CON_PROPIEDAD}`;

const esquemaNueva = z
  .object({
    titulo: z.string().trim().min(1).max(200),
    descripcion: textoOpcional(2000),
    inicio: z.string().datetime({ offset: true }),
    fin: z.string().datetime({ offset: true }),
    contact_id: uuid.nullish(),
    lead_id: uuid.nullish(),
    // I4: a qué propiedad es (o qué proyecto) y quién va
    project_id: uuid.nullish(),
    responsable_id: uuid.nullish(),
    invitados: z.array(z.string().email()).max(20).default([]),
    con_meet: z.boolean().default(true),
    origen: z.enum(['manual', 'charla', 'oportunidad']).default('manual'),
  })
  .refine((d) => new Date(d.fin) > new Date(d.inicio), { message: 'La reunión tiene que terminar después de empezar', path: ['fin'] });

const esquemaCambio = z
  .object({
    titulo: z.string().trim().min(1).max(200).optional(),
    descripcion: textoOpcional(2000).optional(),
    inicio: z.string().datetime({ offset: true }).optional(),
    fin: z.string().datetime({ offset: true }).optional(),
    estado: z.enum(['agendada', 'hecha', 'cancelada', 'no_vino']).optional(),
    project_id: uuid.nullable().optional(),
    responsable_id: uuid.nullable().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['titulo'] });

async function delaEmpresa(tabla, id, ws) {
  if (!id) return null;
  const { data } = await supabase.from(tabla).select('*').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  return data;
}

/**
 * I4: la propiedad y la persona tienen que ser de la empresa (la base también
 * lo frena, 0071). Devuelve el error para la respuesta, o null si está bien.
 */
async function revisarPropiedadYResponsable(d, ws) {
  if (d.project_id && !(await delaEmpresa('projects', d.project_id, ws))) return 'Esa propiedad no está en tu cartera.';
  if (d.responsable_id && !(await delaEmpresa('team_members', d.responsable_id, ws))) return 'Esa persona no está en tu equipo.';
  return null;
}

/**
 * I3: agendar una visita (o reunión) desde una oportunidad la pasa a la etapa
 * de la cita ("Visita agendada"), como hace el agente, si todavía estaba antes.
 * No la hace retroceder ni toca las cerradas.
 */
async function moverAEtapaDeCita({ ws, lead, user, reunion }) {
  if (!lead || lead.cerrada_at) return null;
  const { data: w } = await supabase.from('workspaces').select('id, plantillas, config').eq('id', ws).maybeSingle();
  const perfil = perfilDe(w);
  const cita = etapaConRol(perfil, 'reunion');
  const actual = etapaPorId(perfil, lead.stage);
  if (!cita || cita.id === lead.stage || actual?.tipo !== 'abierta') return null;
  if (ordenEtapa(perfil, lead.stage) > ordenEtapa(perfil, cita.id)) return null;
  const ahora = new Date().toISOString();
  const { error } = await supabase
    .from('leads')
    .update({ stage: cita.id, etapa_cambiada_at: ahora, proxima_accion: reunion.titulo, proxima_accion_at: reunion.inicio, updated_at: ahora })
    .eq('id', lead.id)
    .eq('workspace_id', ws);
  if (error) return null;
  await registrarActividad({ workspaceId: ws, contactId: lead.contact_id, leadId: lead.id, tipo: 'etapa', detalle: { de: lead.stage, a: cita.id }, user });
  return cita.id;
}

export const handleListarReuniones = async (_req, res, _params, url, user) => {
  const desde = url.searchParams.get('desde');
  const hasta = url.searchParams.get('hasta');
  const contactId = url.searchParams.get('contact_id');
  const leadId = url.searchParams.get('lead_id');
  const projectId = url.searchParams.get('project_id');
  let q = supabase
    .from('reuniones')
    .select(CAMPOS)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .order('inicio', { ascending: true })
    .limit(500);
  if (desde) q = q.gte('inicio', desde);
  if (hasta) q = q.lte('inicio', hasta);
  if (contactId) q = q.eq('contact_id', contactId);
  if (leadId) q = q.eq('lead_id', leadId);
  if (projectId) q = q.eq('project_id', projectId);
  // Auditoría 14/10: con "solo lo suyo", las reuniones de las que es responsable y las de nadie
  if (await soloLoSuyo(user)) q = q.or(`responsable_id.eq.${user.memberId ?? '00000000-0000-0000-0000-000000000000'},responsable_id.is.null`);
  const [{ data, error }, ajenos] = await Promise.all([q, ajenosPara(user)]);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, reuniones: data.filter((r) => !esAjena(ajenos, r)).map(conPropiedad) });
};

export const handleCrearReunion = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, esquemaNueva, await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const lead = await delaEmpresa('leads', datos.lead_id, ws);
  const contacto = await delaEmpresa('contacts', datos.contact_id ?? lead?.contact_id, ws);
  if ((datos.contact_id && !contacto) || (datos.lead_id && !lead) || (lead && (await vinculoAjeno(user, { lead_id: lead.id })))) {
    return json(res, 404, { ok: false, error: 'Contacto u oportunidad no encontrados' });
  }
  const malo = await revisarPropiedadYResponsable(datos, ws);
  if (malo) return json(res, 404, { ok: false, error: malo });
  const invitados = [...new Set([...(datos.invitados || []), ...(contacto?.email ? [contacto.email] : [])])];

  // Google Calendar + Meet (si está conectado). Si no, queda solo en el CRM.
  // El id se elige antes: el evento de Google lleva uno fijo sacado de él (sin duplicados al reintentar)
  const reunionId = randomUUID();
  const google = await crearEnGoogle({
    workspaceId: ws,
    moduleKey: user.primaryModule,
    reunionId,
    titulo: datos.titulo,
    descripcion: datos.descripcion,
    inicio: datos.inicio,
    fin: datos.fin,
    invitados,
    conMeet: datos.con_meet,
  });

  const { data, error } = await supabase
    .from('reuniones')
    .insert({
      id: reunionId,
      workspace_id: ws,
      contact_id: contacto?.id ?? null,
      lead_id: lead?.id ?? null,
      project_id: datos.project_id ?? null,
      // Quién va: el que se eligió; si no, quien la agenda
      responsable_id: datos.responsable_id ?? user.memberId ?? null,
      titulo: datos.titulo,
      descripcion: datos.descripcion,
      inicio: datos.inicio,
      fin: datos.fin,
      invitados,
      origen: datos.origen,
      meet_url: google.meetUrl,
      google_event_id: google.eventId,
      creada_por: user.memberId ?? null,
    })
    .select(CAMPOS)
    .single();
  if (error) return supaErr(res, error);

  await registrarActividad({
    workspaceId: ws,
    contactId: data.contact_id,
    leadId: data.lead_id,
    tipo: 'reunion',
    detalle: { id: data.id, titulo: data.titulo, inicio: data.inicio },
    user,
  });
  // I3: si la oportunidad estaba antes de "Visita agendada" (o "Reunión"), pasa a esa etapa
  const etapa = await moverAEtapaDeCita({ ws, lead, user, reunion: data });
  json(res, 201, { ok: true, reunion: conPropiedad(data), google: google.estado, ...(etapa ? { etapa } : {}) });
};

export const handleEditarReunion = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, esquemaCambio, await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const actual = await delaEmpresa('reuniones', id, ws);
  // Auditoría 05/10 (alto 4): con "solo lo suyo", la reunión de la oportunidad de otro no se toca.
  // 14/10: tampoco la que tiene a otra persona de responsable, ni se le pasa a otro.
  if (!actual || esAjena(await ajenosPara(user), actual) || !(await puedeVerFila(user, actual.responsable_id))) return json(res, 404, { ok: false, error: 'Reunión no encontrada' });
  if (datos.responsable_id && datos.responsable_id !== user.memberId && (await soloLoSuyo(user))) return json(res, 403, { ok: false, error: 'No podés pasarle la reunión a otra persona' });
  const malo = await revisarPropiedadYResponsable(datos, ws);
  if (malo) return json(res, 404, { ok: false, error: malo });
  const inicio = datos.inicio ?? actual.inicio;
  const fin = datos.fin ?? actual.fin;
  if (new Date(fin) <= new Date(inicio)) {
    return json(res, 400, { ok: false, error: 'La reunión tiene que terminar después de empezar' });
  }
  const { data, error } = await supabase
    .from('reuniones')
    .update({ ...datos, ...(datos.inicio && datos.inicio !== actual.inicio ? { recordada_at: null } : {}), updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', ws)
    .select(CAMPOS)
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Reunión no encontrada' });
  // Recién guardado, a Google (si falla, se reintenta solo con lo que quedó guardado)
  if (actual.google_event_id && (datos.estado === 'cancelada' || datos.inicio || datos.fin || datos.titulo)) await cambiarEnGoogle({ reunionId: id, moduleKey: user.primaryModule });
  if (datos.estado && datos.estado !== actual.estado) {
    await registrarActividad({ workspaceId: ws, contactId: data.contact_id, leadId: data.lead_id, tipo: 'reunion', detalle: { id, titulo: data.titulo, estado: datos.estado }, user });
  } else if (datos.inicio && datos.inicio !== actual.inicio) {
    await registrarActividad({ workspaceId: ws, contactId: data.contact_id, leadId: data.lead_id, tipo: 'reunion', detalle: { id, titulo: data.titulo, inicio: data.inicio, movida: true }, user });
  }
  json(res, 200, { ok: true, reunion: conPropiedad(data) });
};

export const handleBorrarReunion = async (_req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const ws = wsId(user);
  const actual = await delaEmpresa('reuniones', id, ws);
  // Auditoría 05/10 (alto 4) y 14/10: con "solo lo suyo", ni la de la oportunidad de otro ni la que tiene a otro de responsable
  if (!actual || esAjena(await ajenosPara(user), actual) || !(await puedeVerFila(user, actual.responsable_id))) return json(res, 404, { ok: false, error: 'Reunión no encontrada' });
  const { error } = await supabase
    .from('reuniones')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', ws);
  if (error) return supaErr(res, error);
  if (actual.google_event_id) await cambiarEnGoogle({ reunionId: id, moduleKey: user.primaryModule });
  json(res, 200, { ok: true });
};

/** POST /api/reuniones/sincronizar — el botón "Sincronizar con Google Calendar" (A9.2). */
export const handleSincronizarGoogle = async (_req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  try {
    const r = await sincronizarConGoogle({ workspaceId: wsId(user), moduleKey: user.primaryModule });
    json(res, 200, { ok: true, ...r });
  } catch (err) {
    if (err instanceof GoogleNoConectado || /vencida/.test(err?.message ?? '')) {
      return /vencida/.test(err.message)
        ? json(res, 409, { ok: false, code: 'google_vencido', error: 'Google Calendar se desconectó (Google corta la conexión cada tanto). Volvé a conectarlo en Configuración → Conexiones.' })
        : json(res, 409, { ok: false, code: 'google_not_connected', error: 'Conectá Google Calendar en Configuración → Conexiones.' });
    }
    if (err instanceof AgendaDesconocida) return json(res, 502, { ok: false, error: 'Google Calendar no respondió. Probá de nuevo en un rato.' });
    throw err;
  }
};

// ─── Días para reuniones (05/10): cuándo puede ofrecer reuniones el agente ──

async function disponibilidad(ws) {
  const [{ data: w }, google] = await Promise.all([
    supabase.from('workspaces').select('config, plantillas').eq('id', ws).maybeSingle(),
    getGoogleIntegration(supabase, ws, 'sales').catch(() => null),
  ]);
  const cfg = configReuniones(w?.config);
  // Lo que el agente ofrecería ahora, para mostrarlo en la pantalla: los primeros 6
  // (en una inmobiliaria ve más, repartidos en los próximos días hábiles: se cuentan)
  const todos = await libresOVacio(ws, opcionesDeCita(perfilDe(w ?? {}))).catch(() => []);
  return { ok: true, ...cfg, google: !!google?.ok, google_vencida: google?.error === 'vencida', google_email: google?.ok ? (google.config?.email ?? null) : null, proximos: todos.slice(0, 6), total_proximos: todos.length };
}

/** GET /api/reuniones/disponibilidad */
export const handleVerDisponibilidad = async (_req, res, _params, _url, user) => {
  json(res, 200, await disponibilidad(wsId(user)));
};

/** PUT /api/reuniones/disponibilidad { modo, dias } */
export const handleGuardarDisponibilidad = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const d = validar(res, esquemaDias, await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  const { data: w } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
  // Los días pasados no se guardan
  const limpio = configReuniones({ reuniones: d });
  const config = { ...(w?.config ?? {}), reuniones: { ...(w?.config?.reuniones ?? {}), modo: d.modo, dias: limpio.dias } };
  const { error } = await guardarConfig(ws, w?.config, config);
  if (error) return supaErr(res, error);
  json(res, 200, await disponibilidad(ws));
};

export const rutas = [
  ['GET', '/api/reuniones/disponibilidad', handleVerDisponibilidad],
  ['PUT', '/api/reuniones/disponibilidad', handleGuardarDisponibilidad],
  ['GET', '/api/reuniones', handleListarReuniones],
  ['POST', '/api/reuniones/sincronizar', handleSincronizarGoogle],
  ['POST', '/api/reuniones', handleCrearReunion],
  ['PATCH', '/api/reuniones/:id', handleEditarReunion],
  ['DELETE', '/api/reuniones/:id', handleBorrarReunion],
];
