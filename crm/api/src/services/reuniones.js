// Reuniones en Google Calendar con link de Meet.
// - Si la empresa conectó Google: crea el evento en su calendario, con Meet e invitados.
// - Si no está conectado: la reunión queda solo en el CRM (estado 'sin_google').
// - GOOGLE_MODE=simulado (solo local): inventa el evento y un link de Meet de prueba.
import { instanteLocal } from '../lib/hora.js';
import { randomBytes } from 'node:crypto';
import { supabase } from '../db.js';
import { gcalFetch } from '../lib/google-calendar.js';
import { getGoogleIntegration } from '../lib/google-oauth.js';
import { encolar, registrarManejador } from './trabajos.js';

/**
 * I4 (09/10): la propiedad (o el proyecto) de la reunión y quién va, para
 * pedirlos junto con la reunión. Hay dos claves a team_members (creada_por y
 * responsable_id): por eso se nombra cuál.
 */
export const CON_PROPIEDAD = 'propiedad:projects(id, name, rubro_data), responsable:team_members!reuniones_responsable_id_fkey(id, name)';

/** Lo que va de la propiedad en la reunión: el nombre y la dirección (no todo rubro_data). */
export function conPropiedad(r) {
  if (!r) return r;
  const p = r.propiedad;
  return { ...r, propiedad: p ? { id: p.id, nombre: p.name, direccion: p.rubro_data?.direccion ?? null } : null };
}

const SIMULADO = process.env.GOOGLE_MODE === 'simulado';
if (SIMULADO && process.env.NODE_ENV === 'production') {
  console.error('[google] GOOGLE_MODE=simulado no se puede usar en producción');
  process.exit(1);
}

async function conectado(workspaceId, moduleKey) {
  const r = await getGoogleIntegration(supabase, workspaceId, moduleKey || 'sales');
  return r.ok;
}

let _ocupadoSimulado = [];
/** Solo pruebas: qué está ocupado en el Google Calendar simulado ({ error: true } = Google falla). */
export function _simularOcupadoEnGoogle(lista) {
  _ocupadoSimulado = lista;
}

/** No se pudo leer el calendario conectado (token vencido, Google caído…). */
export class AgendaDesconocida extends Error {
  constructor(detalle) {
    super('No pudimos revisar el Google Calendar conectado.');
    this.code = 'AGENDA_DESCONOCIDA';
    this.detalle = detalle;
  }
}

/**
 * Junta los eventos de todas las páginas que devuelve Google (SA-11: antes
 * se leía una sola). leerPagina(pageToken) → { items, nextPageToken }.
 */
export async function leerTodasLasPaginas(leerPagina, maxPaginas = 20) {
  const items = [];
  let token;
  for (let i = 0; i < maxPaginas; i++) {
    const pagina = await leerPagina(token);
    items.push(...(pagina?.items ?? []));
    token = pagina?.nextPageToken;
    if (!token) return items;
  }
  throw new AgendaDesconocida('El calendario tiene demasiados eventos para revisarlo');
}

/**
 * Horarios ocupados en el Google Calendar conectado entre dos fechas:
 * [{ inicio, fin }]. No cuenta lo marcado como "libre", lo cancelado ni lo que
 * la persona rechazó. Sin Google conectado devuelve []. Si Google está
 * conectado pero no se puede leer, tira AgendaDesconocida: nunca se toma
 * como "todo libre" (SA-11).
 */
export async function ocupadoEnGoogle({ workspaceId, moduleKey = 'sales', desde, hasta }) {
  const pisa = (o) => new Date(o.inicio) < hasta && new Date(o.fin) > desde;
  if (SIMULADO) {
    if (!Array.isArray(_ocupadoSimulado)) throw new AgendaDesconocida('falla simulada');
    return _ocupadoSimulado.filter(pisa);
  }
  // Auditoría 05/10 (operativo 1): sin conectar, nada ocupado; conectado pero vencido (o sin poder leer la
  // conexión), la agenda es desconocida, igual que si Google estuviera caído (antes quedaba "todo libre")
  const conexion = await getGoogleIntegration(supabase, workspaceId, moduleKey || 'sales');
  if (!conexion.ok) {
    if (conexion.error === 'not_connected' || conexion.error === 'invalid_state') return [];
    throw new AgendaDesconocida(`Google ${conexion.error}`);
  }
  let eventos;
  try {
    eventos = await leerTodasLasPaginas((pageToken) => {
      const params = new URLSearchParams({
        timeMin: desde.toISOString(),
        timeMax: hasta.toISOString(),
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: '250',
        fields: 'nextPageToken,items(status,transparency,start,end,attendees(self,responseStatus))',
        ...(pageToken ? { pageToken } : {}),
      });
      return gcalFetch(supabase, workspaceId, `/calendars/primary/events?${params}`, {}, moduleKey);
    });
  } catch (err) {
    console.warn('[reuniones] no se pudo leer la agenda de Google:', err.message);
    throw err instanceof AgendaDesconocida ? err : new AgendaDesconocida(err.message);
  }
  return eventos
    .filter((e) => e.status !== 'cancelled' && e.transparency !== 'transparent')
    .filter((e) => !(e.attendees ?? []).some((a) => a.self && a.responseStatus === 'declined'))
    .map((e) => ({
      inicio: e.start?.dateTime ?? instanteLocal(e.start?.date, 0).toISOString(),
      fin: e.end?.dateTime ?? instanteLocal(e.end?.date, 0).toISOString(),
    }))
    .filter(pisa);
}

/**
 * Auditoría del 05/10 (operativos): el evento de Google lleva un id fijo sacado
 * de la reunión (base32hex: 0-9 y a-v), así un reintento o una respuesta
 * perdida no crea otro igual: Google contesta "ya existe" y se usa ese.
 */
export const idDeEvento = (reunionId) => (reunionId ? `hal${String(reunionId).replace(/-/g, '').toLowerCase()}` : null);

const meetDe = (ev) => ev?.hangoutLink || ev?.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri || null;

export async function crearEnGoogle({ workspaceId, moduleKey, reunionId = null, titulo, descripcion, inicio, fin, invitados = [], conMeet = true }) {
  if (SIMULADO) {
    const id = randomBytes(5).toString('hex');
    return { estado: 'simulado', eventId: `sim-${id}`, meetUrl: conMeet ? `https://meet.google.com/sim-${id.slice(0, 3)}-${id.slice(3, 7)}` : null };
  }
  if (!(await conectado(workspaceId, moduleKey))) return { estado: 'sin_google', eventId: null, meetUrl: null };
  const idFijo = idDeEvento(reunionId);
  try {
    const cuerpo = {
      ...(idFijo ? { id: idFijo } : {}),
      summary: titulo,
      description: descripcion || undefined,
      start: { dateTime: new Date(inicio).toISOString() },
      end: { dateTime: new Date(fin).toISOString() },
      attendees: invitados.map((email) => ({ email })),
      reminders: { useDefault: true },
      ...(conMeet
        ? { conferenceData: { createRequest: { requestId: idFijo ?? randomBytes(12).toString('hex'), conferenceSolutionKey: { type: 'hangoutsMeet' } } } }
        : {}),
    };
    const ev = await gcalFetch(
      supabase,
      workspaceId,
      `/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all`,
      { method: 'POST', body: JSON.stringify(cuerpo) },
      moduleKey || 'sales',
    );
    return { estado: 'google', eventId: ev?.id ?? null, meetUrl: meetDe(ev) };
  } catch (err) {
    // Ya estaba creado (un intento anterior llegó a Google): se usa ese
    if (err.status === 409 && idFijo) {
      try {
        const ev = await gcalFetch(supabase, workspaceId, `/calendars/primary/events/${idFijo}`, {}, moduleKey || 'sales');
        if (ev && ev.status !== 'cancelled') return { estado: 'google', eventId: ev.id, meetUrl: meetDe(ev) };
      } catch (e) {
        console.warn('[reuniones] no se pudo leer el evento que ya existía:', e.message);
      }
    }
    console.warn('[reuniones] no se pudo crear en Google:', err.message);
    return { estado: 'error_google', eventId: null, meetUrl: null };
  }
}

/**
 * Pone el evento de Google igual a la reunión como está guardada: la mueve o
 * le cambia el título, o la borra si se canceló o se eliminó. Tira si Google
 * falla (para reintentar). Lee la reunión de la base, así un reintento viejo
 * nunca pisa un cambio más nuevo.
 */
async function ponerAlDiaEnGoogle(reunionId, moduleKey = 'sales') {
  const { data: r, error } = await supabase.from('reuniones').select('id, workspace_id, titulo, inicio, fin, estado, deleted_at, google_event_id').eq('id', reunionId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!r?.google_event_id || r.google_event_id.startsWith('sim-') || SIMULADO) return;
  const ruta = `/calendars/primary/events/${encodeURIComponent(r.google_event_id)}?sendUpdates=all`;
  if (r.deleted_at || r.estado === 'cancelada') {
    try {
      await gcalFetch(supabase, r.workspace_id, ruta, { method: 'DELETE' }, moduleKey);
    } catch (err) {
      if (err.status !== 404 && err.status !== 410) throw err; // ya no estaba: listo
    }
    return;
  }
  await gcalFetch(
    supabase,
    r.workspace_id,
    ruta,
    { method: 'PATCH', body: JSON.stringify({ summary: r.titulo, start: { dateTime: new Date(r.inicio).toISOString() }, end: { dateTime: new Date(r.fin).toISOString() } }) },
    moduleKey,
  );
}

const TRABAJO_GOOGLE = 'google_reunion';
registrarManejador(TRABAJO_GOOGLE, (t) => ponerAlDiaEnGoogle(t.datos.reunion_id, t.datos.module_key || 'sales'));

/**
 * Después de guardar un cambio de la reunión (mover, renombrar, cancelar o
 * borrar): lo lleva a Google. Si Google falla, queda en la bandeja de
 * trabajos y se reintenta solo (30 s, 2 min, 8 min, 30 min, 2 h), en vez de
 * perderse con la agenda distinta en los dos lados.
 */
export async function cambiarEnGoogle({ reunionId, moduleKey = 'sales' }) {
  try {
    await ponerAlDiaEnGoogle(reunionId, moduleKey || 'sales');
    return true;
  } catch (err) {
    console.warn('[reuniones] Google no tomó el cambio, se reintenta:', err.message);
    const { data } = await supabase.from('reuniones').select('workspace_id').eq('id', reunionId).maybeSingle();
    await encolar({ tipo: TRABAJO_GOOGLE, clave: `google_reunion:${reunionId}:${Date.now()}`, workspaceId: data?.workspace_id ?? null, datos: { reunion_id: reunionId, module_key: moduleKey || 'sales' } }).catch((e) =>
      console.error('[reuniones] no se pudo dejar el reintento:', e.message),
    );
    return false;
  }
}

export class GoogleNoConectado extends Error {}

/**
 * "Sincronizar con Google Calendar" (A9.2): pone al día las reuniones que
 * vienen con el calendario conectado.
 *  - Las que quedaron solo en el CRM (se agendaron sin Google o Google falló)
 *    se crean allá, con Meet.
 *  - Las que se movieron en Google, se mueven acá; las que se borraron o
 *    cancelaron allá, quedan canceladas acá.
 * Devuelve { revisadas, subidas, movidas, canceladas }.
 */
export async function sincronizarConGoogle({ workspaceId, moduleKey = 'sales' }) {
  const integracion = await getGoogleIntegration(supabase, workspaceId, moduleKey || 'sales');
  // vencida: Google cortó la conexión (Bloque 17: se dice distinto que "no conectado", también en local)
  if (integracion.error === 'vencida') throw new GoogleNoConectado('Google no conectado: vencida');
  if (!SIMULADO && !integracion.ok) throw new GoogleNoConectado('Google no conectado');
  const { data: reuniones, error } = await supabase
    .from('reuniones')
    .select('id, titulo, descripcion, inicio, fin, invitados, meet_url, google_event_id')
    .eq('workspace_id', workspaceId)
    .eq('estado', 'agendada')
    .is('deleted_at', null)
    .gte('fin', new Date().toISOString())
    .order('inicio')
    .limit(200);
  if (error) throw new Error(error.message);
  const r = { revisadas: reuniones.length, subidas: 0, movidas: 0, canceladas: 0 };
  for (const x of reuniones) {
    if (!x.google_event_id) {
      const g = await crearEnGoogle({ workspaceId, moduleKey, reunionId: x.id, titulo: x.titulo, descripcion: x.descripcion, inicio: x.inicio, fin: x.fin, invitados: x.invitados ?? [], conMeet: !x.meet_url });
      if (g.eventId) {
        await supabase.from('reuniones').update({ google_event_id: g.eventId, meet_url: x.meet_url ?? g.meetUrl, updated_at: new Date().toISOString() }).eq('id', x.id);
        r.subidas++;
      }
      continue;
    }
    if (SIMULADO || x.google_event_id.startsWith('sim-')) continue;
    let ev;
    try {
      ev = await gcalFetch(supabase, workspaceId, `/calendars/primary/events/${encodeURIComponent(x.google_event_id)}`, {}, moduleKey);
    } catch (err) {
      // Borrado en Google: allá ya no existe
      if (/\b(404|410)\b/.test(String(err?.message))) ev = { status: 'cancelled' };
      else throw new AgendaDesconocida(err.message);
    }
    if (ev?.status === 'cancelled') {
      await supabase.from('reuniones').update({ estado: 'cancelada', updated_at: new Date().toISOString() }).eq('id', x.id);
      r.canceladas++;
      continue;
    }
    const inicio = ev?.start?.dateTime;
    const fin = ev?.end?.dateTime;
    if (inicio && fin && (new Date(inicio).getTime() !== new Date(x.inicio).getTime() || new Date(fin).getTime() !== new Date(x.fin).getTime())) {
      await supabase.from('reuniones').update({ inicio: new Date(inicio).toISOString(), fin: new Date(fin).toISOString(), updated_at: new Date().toISOString() }).eq('id', x.id);
      r.movidas++;
    }
  }
  return r;
}
