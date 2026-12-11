// La agenda del CRM en el calendario del celular, sin Google (P6).
// Cada persona saca un link privado .ics y lo suscribe desde el iPhone,
// Outlook o Google Calendar. Trae sus reuniones y los turnos de la empresa
// (lo que ve en Agenda), de 30 días atrás a 90 adelante.
import { fijarEmpresa, zonaActual } from '../lib/pais.js';
import { randomBytes } from 'node:crypto';
import { json } from '../lib/http.js';
import { API_PUBLIC_URL, MARCA } from '../config.js';
import { supabase } from '../db.js';
import { dentroDelLimite } from '../lib/limite.js';
import { ajenosPara, esAjena, soloLoSuyo } from '../services/permisos.js';
import { accesosDeRol } from '../services/accesos.js';
import { ipParaLimite } from '../lib/ip.js';

const urlDe = (token) => `${API_PUBLIC_URL}/api/public/calendario/${token}.ics`;

async function miLugar(user, res) {
  if (!user.memberId) {
    json(res, 400, { ok: false, error: 'El link de calendario es personal: entrá con tu cuenta (no como soporte).' });
    return null;
  }
  const { data } = await supabase.from('team_members').select('id, calendario_token').eq('id', user.memberId).maybeSingle();
  return data;
}

/** Si la persona atiende clientes (su ficha en "Quiénes atienden"). */
// Auditoría 14/10: la misma ficha que usa la app (fichaQueRestringe), esté activa o
// en pausa. Antes, con la ficha en pausa, el calendario de "solo lo suyo" traía
// los turnos de todos los profesionales.
async function suFicha(memberId, workspaceId) {
  const { data } = await supabase.from('staff_members').select('id').eq('workspace_id', workspaceId).eq('team_member_id', memberId).is('deleted_at', null).limit(1).maybeSingle();
  return data?.id ?? null;
}

/** GET /api/me/calendario — el link actual (o null) y si atiende (CV-04: puede traer solo sus turnos). */
export const handleVerCalendario = async (_req, res, _params, _url, user) => {
  const m = await miLugar(user, res);
  if (!m) return;
  json(res, 200, { ok: true, url: m.calendario_token ? urlDe(m.calendario_token) : null, atiende: !!(await suFicha(m.id, user.workspaceId)) });
};

/** POST /api/me/calendario — saca un link nuevo (el anterior deja de andar). */
export const handleNuevoCalendario = async (_req, res, _params, _url, user) => {
  const m = await miLugar(user, res);
  if (!m) return;
  const token = randomBytes(24).toString('base64url');
  const { error } = await supabase.from('team_members').update({ calendario_token: token }).eq('id', m.id);
  if (error) return json(res, 500, { ok: false, error: 'No se pudo crear el link' });
  json(res, 200, { ok: true, url: urlDe(token) });
};

/** DELETE /api/me/calendario — corta el link. */
export const handleCortarCalendario = async (_req, res, _params, _url, user) => {
  const m = await miLugar(user, res);
  if (!m) return;
  await supabase.from('team_members').update({ calendario_token: null }).eq('id', m.id);
  json(res, 200, { ok: true });
};

// ─── Formato iCalendar (RFC 5545) ──────────────────────────────────────────

// Cualquier salto (\r\n, \n o un \r suelto) va escapado: si no, un nombre con \r
// podría agregar propiedades al evento. El resto de los caracteres de control, afuera.
const escapar = (t) =>
  String(t ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
const fechaIcs = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** Líneas de más de 75 bytes se parten (así lo pide el formato). */
function plegar(linea) {
  const partes = [];
  let resto = linea;
  while (Buffer.byteLength(resto) > 75) {
    let corte = 75;
    while (Buffer.byteLength(resto.slice(0, corte)) > 75) corte--;
    partes.push(resto.slice(0, corte));
    resto = ` ${resto.slice(corte)}`;
  }
  partes.push(resto);
  return partes.join('\r\n');
}

export function armarIcs(nombre, eventos, ahora = new Date()) {
  const lineas = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${MARCA.empresa}//${MARCA.nombre}//ES`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escapar(nombre)}`, `X-WR-TIMEZONE:${zonaActual()}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const e of eventos) {
    lineas.push('BEGIN:VEVENT', `UID:${e.uid}@${MARCA.dominio}`, `DTSTAMP:${fechaIcs(ahora)}`, `DTSTART:${fechaIcs(e.inicio)}`, `DTEND:${fechaIcs(e.fin)}`, `SUMMARY:${escapar(e.titulo)}`);
    if (e.descripcion) lineas.push(`DESCRIPTION:${escapar(e.descripcion)}`);
    if (e.url) lineas.push(`URL:${escapar(e.url)}`);
    if (e.cancelado) lineas.push('STATUS:CANCELLED');
    lineas.push('END:VEVENT');
  }
  lineas.push('END:VCALENDAR');
  return lineas.map(plegar).join('\r\n') + '\r\n';
}

/** GET /api/public/calendario/:token.ics — sin login: el token es el secreto. */
export const handlePublicoCalendario = async (req, res, { archivo }, url) => {
  const token = String(archivo || '').replace(/\.ics$/, '');
  if (!/^[A-Za-z0-9_-]{24,64}$/.test(token)) return json(res, 404, { ok: false, error: 'No existe' });
  // Auditoría 05/10 (medio 6): primero por IP (un token inventado ya no crea una entrada nueva en el limitador)
  if (!dentroDelLimite(`ics-ip:${ipParaLimite(req)}`, 120, 60 * 60_000)) return json(res, 429, { ok: false, error: 'Demasiados pedidos' });
  const { data: m } = await supabase
    .from('team_members')
    .select('id, workspace_id, role, rol_personalizado, status, deleted_at, workspace:workspaces(name, commercial_name, suspendida_at, appointments_enabled, config)')
    .eq('calendario_token', token)
    .maybeSingle();
  if (!m || m.deleted_at || m.status === 'inactivo' || m.workspace?.suspendida_at) return json(res, 404, { ok: false, error: 'No existe' });
  // 14/10: la hora de su empresa
  await fijarEmpresa({ id: m.workspace_id, config: m.workspace?.config ?? {} });
  // Y por calendario, recién con uno que existe
  if (!dentroDelLimite(`ics:${token}`, 60, 60 * 60_000)) return json(res, 429, { ok: false, error: 'Demasiados pedidos' });

  const desde = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const hasta = new Date(Date.now() + 90 * 86_400_000).toISOString();
  // CV-04: con ?solo=mios, quien atiende trae solo sus turnos (y sus reuniones).
  // Auditoría del 03/10 (punto 1): con "solo lo suyo" se filtra siempre, pida o no ?solo=mios
  const restringe = await soloLoSuyo({ role: m.role, workspaceId: m.workspace_id, memberId: m.id });
  const ficha = url?.searchParams?.get('solo') === 'mios' || restringe ? await suFicha(m.id, m.workspace_id) : null;
  // Auditoría 14/10: con "solo lo suyo", las reuniones de las que es responsable y las de nadie
  let qReuniones = supabase.from('reuniones').select('id, titulo, inicio, fin, meet_url, estado, lead_id').eq('workspace_id', m.workspace_id).is('deleted_at', null).gte('inicio', desde).lte('inicio', hasta).limit(2000);
  if (restringe) qReuniones = qReuniones.or(`responsable_id.eq.${m.id},responsable_id.is.null`);
  const [reuniones, turnos, ajenos] = await Promise.all([
    qReuniones,
    m.workspace?.appointments_enabled
      ? supabase.from('appointments').select('id, start_at, end_at, status, contact_name_snapshot, staff_member_id, service:services(name), staff:staff_members(name)').eq('workspace_id', m.workspace_id).is('deleted_at', null).gte('start_at', desde).lte('start_at', hasta).limit(3000)
      : { data: [] },
    ajenosPara({ role: m.role, memberId: m.id, workspaceId: m.workspace_id }),
  ]);
  // Lo mismo que ve adentro del CRM: sin Agenda no van las reuniones; sin Turnos, los turnos (FB-G4)
  const accesos = ['owner', 'admin'].includes(m.role) ? {} : accesosDeRol(m.workspace?.config ?? {}, m.rol_personalizado || m.role, m.role);
  if (accesos.agenda === 'no') reuniones.data = [];
  if (accesos.turnos === 'no') turnos.data = [];
  if (ficha) turnos.data = (turnos.data ?? []).filter((t) => t.staff_member_id === ficha || (restringe && !t.staff_member_id));
  const eventos = [
    ...(reuniones.data ?? [])
      .filter((r) => !esAjena(ajenos, r))
      .map((r) => ({ uid: `reunion-${r.id}`, inicio: r.inicio, fin: r.fin, titulo: r.titulo, descripcion: r.meet_url ? `Meet: ${r.meet_url}` : null, url: r.meet_url, cancelado: r.estado === 'cancelada' })),
    ...(turnos.data ?? []).map((t) => ({
      uid: `turno-${t.id}`,
      inicio: t.start_at,
      fin: t.end_at,
      titulo: `${t.service?.name ?? 'Turno'} · ${t.contact_name_snapshot ?? 'Cliente'}${t.staff?.name ? ` (${t.staff.name})` : ''}`,
      cancelado: t.status === 'cancelled',
    })),
  ];
  const ics = armarIcs(`${m.workspace?.commercial_name || m.workspace?.name || MARCA.nombreCorto} · ${MARCA.nombre}`, eventos);
  res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=300', 'content-disposition': 'inline; filename="agenda.ics"' });
  res.end(ics);
};

export const rutas = [
  ['GET', '/api/me/calendario', handleVerCalendario],
  ['POST', '/api/me/calendario', handleNuevoCalendario],
  ['DELETE', '/api/me/calendario', handleCortarCalendario],
];

export const rutasPublicas = [['GET', '/api/public/calendario/:archivo', handlePublicoCalendario]];
