// Mi cuenta → Notificaciones (A5.3): qué avisos recibe la persona, en qué
// dispositivos, con sonido o no, su horario de silencio y "solo lo mío".
// Cada persona ve y cambia solo lo suyo.
import { randomUUID } from 'node:crypto';
import { wsId } from '../auth.js';
import { supabase } from '../db.js';
import { clavePublicaPush, endpointValido, MAX_DISPOSITIVOS, modoPush, pushDisponible } from '../lib/push.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { validar, z } from '../lib/validar.js';
import { mailDelSistemaListo } from '../lib/email.js';
import { enviarAviso, esperarAvisos, quienRecibe, TIPOS_AVISO } from '../services/avisos-push.js';

const IDS = Object.keys(TIPOS_AVISO);
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const tipoAviso = z.enum(IDS);

const esquemaPrefs = z.object({
  tipos: z.partialRecord(tipoAviso, z.boolean()).optional(),
  sonido: z.boolean().optional(),
  silencio: z.object({ desde: hora, hasta: hora }).nullable().optional(),
  solo_mio: z.boolean().optional(),
  // CV-160: los mails programados (el día de la semana: 0 = domingo) y los consejos y novedades
  mail_diario: z.object({ activo: z.boolean(), hora: hora.optional() }).optional(),
  mail_semanal: z.object({ activo: z.boolean(), dia: z.number().int().min(0).max(6).optional(), hora: hora.optional() }).optional(),
  novedades: z.boolean().optional(),
});

/** Los tipos que esta persona puede recibir (según su rol): no se le ofrecen los demás. */
async function tiposPara(user) {
  const [{ data: w }, { count: redes }] = await Promise.all([
    supabase.from('workspaces').select('config').eq('id', wsId(user)).maybeSingle(),
    // A12: sin Instagram ni Facebook conectados no hay comentarios que avisar
    supabase.from('cuentas_canal').select('id', { count: 'exact', head: true }).eq('workspace_id', wsId(user)).in('canal', ['instagram', 'facebook']).neq('estado', 'desconectada'),
  ]);
  const yo = { id: user.memberId, role: user.role, rol_personalizado: user.rolPersonalizado ?? null, avisos: {} };
  return IDS.filter((tipo) => (tipo !== 'comentario' || (redes ?? 0) > 0) && quienRecibe([yo], w?.config ?? {}, { tipo, para: user.memberId, responsable: user.memberId }).length > 0);
}

async function misDatos(user) {
  const [{ data: yo }, { data: dispositivos, error }, tipos] = await Promise.all([
    supabase.from('team_members').select('avisos').eq('id', user.memberId).maybeSingle(),
    supabase.from('dispositivos_push').select('id, nombre, apagados, ultimo_aviso_at, created_at, endpoint').eq('member_id', user.memberId).order('created_at'),
    tiposPara(user),
  ]);
  if (error) throw error;
  return {
    push: { disponible: pushDisponible(), clave_publica: clavePublicaPush(), simulado: modoPush() === 'simulado' },
    tipos: tipos.map((id) => ({ id, nombre: TIPOS_AVISO[id].nombre, ayuda: TIPOS_AVISO[id].ayuda })),
    preferencias: {
      tipos: {},
      sonido: true,
      silencio: null,
      solo_mio: false,
      ...(yo?.avisos ?? {}),
      // CV-160: apagados hasta que la persona los prenda (las novedades, prendidas)
      mail_diario: { activo: false, hora: '08:00', ...(yo?.avisos?.mail_diario ?? {}) },
      mail_semanal: { activo: false, dia: 1, hora: '08:00', ...(yo?.avisos?.mail_semanal ?? {}) },
      novedades: yo?.avisos?.novedades !== false,
    },
    mails: mailDelSistemaListo(),
    // El endpoint no se muestra entero: solo su huella, para reconocer este navegador
    dispositivos: (dispositivos ?? []).map(({ endpoint, ...d }) => ({ ...d, huella: huella(endpoint) })),
  };
}

const huella = (endpoint) => String(endpoint).slice(-16);

export const handleVerAvisos = async (_req, res, _p, _u, user) => {
  if (!user.memberId) return json(res, 403, { ok: false, error: 'Sin equipo' });
  try {
    json(res, 200, { ok: true, ...(await misDatos(user)) });
  } catch (e) {
    supaErr(res, e);
  }
};

export const handleCambiarAvisos = async (req, res, _p, _u, user) => {
  if (!user.memberId) return json(res, 403, { ok: false, error: 'Sin equipo' });
  const datos = validar(res, esquemaPrefs, await readBody(req));
  if (!datos) return;
  const { data: yo } = await supabase.from('team_members').select('avisos').eq('id', user.memberId).maybeSingle();
  const antes = yo?.avisos ?? {};
  const avisos = {
    ...antes,
    ...datos,
    tipos: { ...(antes.tipos ?? {}), ...(datos.tipos ?? {}) },
    // CV-160: al cambiar el horario se conserva lo ya mandado (no sale dos veces el mismo día)
    ...(datos.mail_diario ? { mail_diario: { ...(antes.mail_diario ?? {}), ...datos.mail_diario } } : {}),
    ...(datos.mail_semanal ? { mail_semanal: { ...(antes.mail_semanal ?? {}), ...datos.mail_semanal } } : {}),
  };
  const { error } = await supabase.from('team_members').update({ avisos }).eq('id', user.memberId).eq('workspace_id', wsId(user));
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, ...(await misDatos(user)) });
};

const esquemaDispositivo = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
  nombre: z.string().trim().max(60).optional(),
});

/** Este navegador prendió los avisos. Si ya estaba anotado (otra persona en la misma compu), pasa a ser de quien entró. */
export const handleAnotarDispositivo = async (req, res, _p, _u, user) => {
  if (!user.memberId) return json(res, 403, { ok: false, error: 'Sin equipo' });
  if (!pushDisponible()) return json(res, 409, { ok: false, code: 'avisos_apagados', error: 'Los avisos todavía no están disponibles.' });
  const datos = validar(res, esquemaDispositivo, await readBody(req));
  if (!datos) return;
  if (!endpointValido(datos.endpoint)) return json(res, 400, { ok: false, error: 'Dirección de avisos inválida' });
  // Tope por persona: si ya tiene muchos, se va el que hace más que no se usa
  const { data: mios } = await supabase.from('dispositivos_push').select('id, endpoint, updated_at').eq('member_id', user.memberId).order('updated_at', { ascending: true });
  const otros = (mios ?? []).filter((d) => d.endpoint !== datos.endpoint);
  if (otros.length >= MAX_DISPOSITIVOS) await supabase.from('dispositivos_push').delete().in('id', otros.slice(0, otros.length - MAX_DISPOSITIVOS + 1).map((d) => d.id));
  const { data, error } = await supabase
    .from('dispositivos_push')
    .upsert(
      { workspace_id: wsId(user), member_id: user.memberId, endpoint: datos.endpoint, p256dh: datos.keys.p256dh, auth: datos.keys.auth, nombre: datos.nombre || 'Navegador', fallos: 0, updated_at: new Date().toISOString() },
      { onConflict: 'endpoint' },
    )
    .select('id, nombre, apagados, ultimo_aviso_at, created_at')
    .single();
  if (error) return supaErr(res, error);
  json(res, 201, { ok: true, dispositivo: { ...data, huella: huella(datos.endpoint) } });
};

async function miDispositivo(res, id, user) {
  const { data } = await supabase.from('dispositivos_push').select('id').eq('id', id).eq('member_id', user.memberId ?? randomUUID()).maybeSingle();
  if (!data) json(res, 404, { ok: false, error: 'Dispositivo no encontrado' });
  return data;
}

export const handleCambiarDispositivo = async (req, res, { id }, _u, user) => {
  const datos = validar(res, z.object({ apagados: z.array(tipoAviso).max(IDS.length).optional(), nombre: z.string().trim().min(1).max(60).optional() }), await readBody(req));
  if (!datos) return;
  if (!(await miDispositivo(res, id, user))) return;
  const { error } = await supabase.from('dispositivos_push').update({ ...datos, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, ...(await misDatos(user)) });
};

export const handleQuitarDispositivo = async (_req, res, { id }, _u, user) => {
  if (!(await miDispositivo(res, id, user))) return;
  const { error } = await supabase.from('dispositivos_push').delete().eq('id', id);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true });
};

/**
 * Al cerrar sesión, este navegador deja de recibir avisos: en una compu
 * compartida no le tienen que seguir llegando a quien se siente después.
 * Borra el dispositivo de esa dirección si es de esta persona (en cualquiera
 * de sus empresas). Nunca el de otra.
 */
export const handleSalirDeAvisos = async (req, res, _p, _u, user) => {
  const datos = validar(res, z.object({ endpoint: z.string().min(10).max(2000) }), await readBody(req));
  if (!datos) return;
  const { data: mios } = await supabase.from('team_members').select('id').eq('firebase_uid', user.uid);
  const ids = [...new Set([...(mios ?? []).map((m) => m.id), user.memberId].filter(Boolean))];
  if (!ids.length) return json(res, 200, { ok: true, quitados: 0 });
  const { data, error } = await supabase.from('dispositivos_push').delete().eq('endpoint', datos.endpoint).in('member_id', ids).select('id');
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, quitados: data?.length ?? 0 });
};

/** "Probar": un aviso a mis dispositivos, para ver que llega. */
export const handleProbarAviso = async (_req, res, _p, _u, user) => {
  if (!user.memberId) return json(res, 403, { ok: false, error: 'Sin equipo' });
  const { count } = await supabase.from('dispositivos_push').select('id', { count: 'exact', head: true }).eq('member_id', user.memberId);
  if (!count) return json(res, 409, { ok: false, error: 'Primero prendé los avisos en este dispositivo.' });
  enviarAviso({
    workspaceId: wsId(user),
    tipo: 'sistema',
    para: user.memberId,
    clave: `prueba:${randomUUID()}`,
    titulo: 'Así te van a llegar los avisos',
    cuerpo: 'Cuando entre un mensaje nuevo, lo vas a ver acá aunque la app esté cerrada.',
    link: '/crm/ajustes?seccion=cuenta&pestana=avisos',
    // La prueba llega aunque la persona haya apagado "avisos de la empresa" o esté en silencio
    forzar: true,
  });
  await esperarAvisos();
  json(res, 200, { ok: true, dispositivos: count });
};

export const rutas = [
  ['GET', '/api/yo/avisos', handleVerAvisos],
  ['PUT', '/api/yo/avisos', handleCambiarAvisos],
  ['POST', '/api/yo/avisos/dispositivos', handleAnotarDispositivo],
  ['POST', '/api/yo/avisos/salir', handleSalirDeAvisos],
  ['PATCH', '/api/yo/avisos/dispositivos/:id', handleCambiarDispositivo],
  ['DELETE', '/api/yo/avisos/dispositivos/:id', handleQuitarDispositivo],
  ['POST', '/api/yo/avisos/prueba', handleProbarAviso],
];
