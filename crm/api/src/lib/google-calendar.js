/**
 * Google Calendar — lee/escribe eventos directo del calendario del usuario
 * conectado (no caché en Supabase, en vivo). Usa el access_token resuelto
 * por google-oauth.js (refresca solo si expiró).
 *
 * Endpoints REST de Calendar v3:
 *   GET    /calendar/v3/calendars/primary/events
 *   POST   /calendar/v3/calendars/primary/events
 *   PATCH  /calendar/v3/calendars/primary/events/:id
 *   DELETE /calendar/v3/calendars/primary/events/:id
 *
 * Mapeo Google Calendar Event ↔ CalendarEvent (UI):
 *   id          ← event.id
 *   title       ← event.summary
 *   description ← event.description
 *   start       ← event.start.dateTime || event.start.date (allDay)
 *   end         ← event.end.dateTime   || event.end.date
 *   allDay      ← !event.start.dateTime
 *   location    ← event.location
 *   color       ← mapeo de event.colorId → EventColor de la UI
 */

import { getAccessToken } from './google-oauth.js';

const API_BASE = 'https://www.googleapis.com/calendar/v3';
const CAL_ID   = 'primary'; // siempre el calendario principal del usuario por ahora

// Mapeo de colorId de Google (1-11) a las 6 EventColor de la UI.
// Google: 1=lavender, 2=sage, 3=grape, 4=flamingo, 5=banana, 6=tangerine,
//         7=peacock, 8=graphite, 9=blueberry, 10=basil, 11=tomato
const COLOR_MAP = {
  '1':  'violet',
  '2':  'emerald',
  '3':  'violet',
  '4':  'rose',
  '5':  'amber',
  '6':  'orange',
  '7':  'sky',
  '8':  'sky',
  '9':  'sky',
  '10': 'emerald',
  '11': 'rose',
};

// ─── Fetch helper ───────────────────────────────────────────────────────────

export async function gcalFetch(supabase, workspaceId, path, opts = {}, moduleKey = 'sales') {
  const token = await getAccessToken(supabase, workspaceId, moduleKey);
  const r = await fetch(`${API_BASE}${path}`, {
    ...opts,
    signal: AbortSignal.timeout(20_000),
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type':  'application/json',
      ...opts.headers,
    },
  });
  const text = await r.text();
  if (!r.ok) {
    let msg = `GCal ${r.status}`;
    try { msg = JSON.parse(text)?.error?.message || msg; } catch {}
    // status: para distinguir "ya existe" (409) o "ya no está" (404/410) de una falla
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return text ? JSON.parse(text) : null;
}

// ─── Mappers ────────────────────────────────────────────────────────────────

function mapToUiEvent(gcalEvent) {
  const allDay = !gcalEvent.start?.dateTime;
  return {
    id:          gcalEvent.id,
    title:       gcalEvent.summary || '(sin título)',
    description: gcalEvent.description,
    start:       gcalEvent.start?.dateTime || gcalEvent.start?.date,
    end:         gcalEvent.end?.dateTime   || gcalEvent.end?.date,
    allDay,
    color:       COLOR_MAP[gcalEvent.colorId] || 'sky',
    location:    gcalEvent.location,
    htmlLink:    gcalEvent.htmlLink,
    status:      gcalEvent.status,
  };
}

function mapFromUiEvent(uiEvent) {
  const out = {
    summary:     uiEvent.title,
    description: uiEvent.description,
    location:    uiEvent.location,
  };

  if (uiEvent.allDay) {
    // Google espera date-only strings (YYYY-MM-DD) para allDay
    out.start = { date: ymd(uiEvent.start) };
    out.end   = { date: ymd(uiEvent.end) };
  } else {
    out.start = { dateTime: new Date(uiEvent.start).toISOString() };
    out.end   = { dateTime: new Date(uiEvent.end).toISOString() };
  }
  return out;
}

function ymd(d) {
  const date = d instanceof Date ? d : new Date(d);
  return date.toISOString().slice(0, 10);
}

// ─── CRUD ───────────────────────────────────────────────────────────────────

/**
 * Lista eventos entre [timeMin, timeMax]. Acepta ISO strings o Date.
 * timeMin/timeMax son required para evitar traer años de historia.
 */
export async function listEvents(supabase, workspaceId, args = {}, moduleKey = 'sales') {
  const { timeMin, timeMax, maxResults = 2500, q } = args;
  if (!timeMin || !timeMax) {
    throw new Error('listEvents requiere timeMin y timeMax');
  }

  const params = new URLSearchParams({
    timeMin:      new Date(timeMin).toISOString(),
    timeMax:      new Date(timeMax).toISOString(),
    singleEvents: 'true',
    orderBy:      'startTime',
    maxResults:   String(maxResults),
  });
  if (q) params.set('q', q);

  const data = await gcalFetch(
    supabase,
    workspaceId,
    `/calendars/${CAL_ID}/events?${params}`,
    {},
    moduleKey,
  );
  return (data.items || []).map(mapToUiEvent);
}

export async function createEvent(supabase, workspaceId, uiEvent, moduleKey = 'sales') {
  const body = mapFromUiEvent(uiEvent);
  const data = await gcalFetch(
    supabase,
    workspaceId,
    `/calendars/${CAL_ID}/events`,
    { method: 'POST', body: JSON.stringify(body) },
    moduleKey,
  );
  return mapToUiEvent(data);
}

export async function updateEvent(supabase, workspaceId, eventId, uiEvent, moduleKey = 'sales') {
  const body = mapFromUiEvent(uiEvent);
  const data = await gcalFetch(
    supabase,
    workspaceId,
    `/calendars/${CAL_ID}/events/${encodeURIComponent(eventId)}`,
    { method: 'PATCH', body: JSON.stringify(body) },
    moduleKey,
  );
  return mapToUiEvent(data);
}

export async function deleteEvent(supabase, workspaceId, eventId, moduleKey = 'sales') {
  await gcalFetch(
    supabase,
    workspaceId,
    `/calendars/${CAL_ID}/events/${encodeURIComponent(eventId)}`,
    { method: 'DELETE' },
    moduleKey,
  );
  return { ok: true };
}
