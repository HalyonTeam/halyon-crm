// Rutas de "IA para todos los rubros" (Bloque 10): oportunidades para
// recuperar (PR-1), ponerme al día (PR-2), audios (PR-3), el CRM que se
// completa solo (PR-4) y los adjuntos de Pipo. Todas con permiso de
// asistente, límite por persona y el cupo de IA de la empresa.
import { puedeEscribir, wsId } from '../auth.js';
import { json, leerCrudo, readBody } from '../lib/http.js';
import { limitePersonaIA } from '../ia/proteccion.js';
import { uuid, validar, z } from '../lib/validar.js';
import { accionesDeAudio, descartarDetectados, detectarDatos, guardarDetectados, leerAdjuntoParaPipo, MAX_CHARLAS_OPORTUNIDADES, oportunidadesParaRecuperar, ponermeAlDia, prepararSeguimientos, proponerOportunidades } from '../services/ia-todos.js';
import { puede } from '../services/permisos.js';
import { supabase } from '../db.js';
import { calcularHoy, recortarHoy } from './hoy.js';
import { accesosDe } from '../services/accesos.js';
import { paraVolver } from '../services/preferencias.js';
import { hechosDeHoy, pipoDeLaManana } from '../services/pipo-manana.js';

async function conIA(res, user, fn, { gasta = true } = {}) {
  if (!(await puede(user, 'asistente'))) return json(res, 403, { ok: false, code: 'sin_permiso', error: 'El asistente de IA no está habilitado para tu rol. Lo habilita el dueño en Configuración → Equipo y permisos.' });
  // B6: un tope por minuto y otro cada 10 minutos por persona, con un aviso amable
  const pasado = gasta ? limitePersonaIA(user) : null;
  if (pasado) {
    res.setHeader('Retry-After', String(pasado.reintentar));
    return json(res, pasado.status, { ok: false, code: pasado.code, error: pasado.error });
  }
  try {
    const r = await fn();
    if (!r.ok) return json(res, r.status ?? 400, { ok: false, error: r.error });
    json(res, 200, r);
  } catch (err) {
    if (err.code === 'IA_SIN_CUPO') return json(res, 402, { ok: false, code: 'ia_sin_cupo', error: err.message });
    if (err.code === 'IA_CUPO_DESCONOCIDO') return json(res, 503, { ok: false, code: 'ia_cupo_desconocido', error: err.message });
    // Lo demás que frena la capa de IA (vueltas, archivos, proveedor): con su motivo, en simple
    if (err.code?.startsWith('IA_') && err.status) return json(res, err.status, { ok: false, code: err.code.toLowerCase(), error: err.message });
    console.error('[ia para todos]', err.message);
    json(res, 502, { ok: false, error: 'La IA no respondió. Probá de nuevo en un rato.' });
  }
}

/** GET /api/hoy/pipo — P6: Pipo a la mañana, dos o tres líneas con lo de hoy (una vez por día y por persona). */
export const handlePipoManana = async (_req, res, _params, _url, user) => {
  const ws = wsId(user);
  const { data: w } = await supabase.from('workspaces').select('ai_features_enabled').eq('id', ws).maybeSingle();
  // Con la IA apagada no hay Pipo a la mañana (Hoy ya muestra los números)
  if (w?.ai_features_enabled === false) return json(res, 200, { ok: true, texto: null });
  // Lo del día se calcula solo si hoy todavía no se armó (abrir Hoy no recalcula todo cada vez)
  const armar = async () => {
    // Auditoría 14/10: con lo mismo que ve en Hoy (sin las secciones que su rol no ve)
    const [crudo, accesos, volver] = await Promise.all([calcularHoy(ws, user, false, { conTuDia: true }), accesosDe(user), paraVolver(ws, { limite: 1 }).catch(() => null)]);
    const h = recortarHoy(crudo, accesos);
    // Solo en los negocios de turnos hay "hace rato que no viene" (y si su rol ve Turnos)
    const c = h.perfil?.turnos && accesos?.turnos !== 'no' ? volver?.clientes?.[0] : null;
    const primero = c?.nombre ? { nombre: c.nombre.split(' ')[0], aviso: c.aviso ?? null } : null;
    const { data: yo } = user.memberId ? await supabase.from('team_members').select('name').eq('id', user.memberId).maybeSingle() : { data: null };
    return { hechos: hechosDeHoy(h, primero), nombre: yo?.name?.split(' ')[0] ?? null };
  };
  await conIA(res, user, () => pipoDeLaManana({ ws, user, armar }), { gasta: false });
};

/** GET /api/hoy/recuperar?todo=1 — oportunidades para recuperar, con monto si el rol lo ve (no gasta IA). */
export const handleRecuperar = async (_req, res, _params, url, user) => {
  const todo = url.searchParams.get('todo') === '1' && ['owner', 'admin'].includes(user.role);
  try {
    json(res, 200, await oportunidadesParaRecuperar(wsId(user), user, todo));
  } catch (err) {
    console.error('[recuperar]', err.message);
    json(res, 500, { ok: false, error: 'No pudimos calcular las oportunidades para recuperar.' });
  }
};

/** POST /api/hoy/recuperar/preparar { ids } — borradores de seguimiento con IA (hasta 5), nunca se mandan solos. */
export const handlePrepararSeguimientos = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const d = validar(res, z.object({ ids: z.array(uuid).min(1).max(5) }), await readBody(req));
  if (!d) return;
  await conIA(res, user, () => prepararSeguimientos({ ws: wsId(user), user, ids: d.ids }));
};

/** POST /api/ia/oportunidades-de-charlas { ids?, comentarios? } — CV-166: Pipo propone una oportunidad por charla o comentario (no guarda nada). */
export const handleOportunidadesDeCharlas = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const esquema = z
    .object({ ids: z.array(uuid).max(MAX_CHARLAS_OPORTUNIDADES).default([]), comentarios: z.array(uuid).max(MAX_CHARLAS_OPORTUNIDADES).default([]) })
    .refine((x) => x.ids.length + x.comentarios.length > 0, { message: 'Elegí al menos una charla', path: ['ids'] })
    .refine((x) => x.ids.length + x.comentarios.length <= MAX_CHARLAS_OPORTUNIDADES, { message: `Hasta ${MAX_CHARLAS_OPORTUNIDADES} por vez`, path: ['ids'] });
  const d = validar(res, esquema, await readBody(req));
  if (!d) return;
  await conIA(res, user, () => proponerOportunidades({ ws: wsId(user), user, ids: d.ids, comentarios: d.comentarios }));
};

/** POST /api/conversaciones/:id/ponerme-al-dia { forzar? } */
export const handlePonermeAlDia = async (req, res, { id }, _url, user) => {
  const d = validar(res, z.object({ forzar: z.boolean().optional() }), await readBody(req));
  if (!d) return;
  await conIA(res, user, () => ponermeAlDia({ ws: wsId(user), conversacionId: id, user, forzar: !!d.forzar }));
};

/** POST /api/conversaciones/:id/detectar { forzar? } — "Encontré información nueva". */
export const handleDetectar = async (req, res, { id }, _url, user) => {
  const d = validar(res, z.object({ forzar: z.boolean().optional() }), await readBody(req));
  if (!d) return;
  // La app lo pide sola al abrir cada charla y solo gasta IA si el cliente escribió algo nuevo:
  // no cuenta para el límite por persona (B6), salvo "releer todo" (forzar)
  await conIA(res, user, () => detectarDatos({ ws: wsId(user), conversacionId: id, user, forzar: !!d.forzar }), { gasta: !!d.forzar });
};

/** POST /api/conversaciones/:id/detectados/guardar { datos } — "Guardar todo" (no gasta IA). */
export const handleGuardarDetectados = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const d = validar(res, z.object({ datos: z.record(z.string().regex(/^[a-z_0-9]{1,40}$/), z.string().max(200)) }), await readBody(req));
  if (!d) return;
  await conIA(res, user, () => guardarDetectados({ ws: wsId(user), conversacionId: id, user, datos: d.datos }), { gasta: false });
};

/** POST /api/conversaciones/:id/detectados/descartar { campos } — "No es así" (DN): deja de proponerlos (no gasta IA). */
export const handleDescartarDetectados = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const d = validar(res, z.object({ campos: z.array(z.string().regex(/^[a-z_0-9]{1,40}$/)).min(1).max(30) }), await readBody(req));
  if (!d) return;
  await conIA(res, user, () => descartarDetectados({ ws: wsId(user), conversacionId: id, user, campos: d.campos }), { gasta: false });
};

/** POST /api/conversaciones/:id/mensajes/:mensaje/audio — qué dijo el audio, datos y acciones sugeridas. */
export const handleAudio = async (_req, res, { mensaje }, _url, user) => {
  await conIA(res, user, () => accionesDeAudio({ ws: wsId(user), mensajeId: mensaje, user }));
};

/** POST /api/asistente/adjunto (el cuerpo es el archivo; X-Nombre: su nombre) — Pipo lee un audio, una imagen o un texto. */
export const handleAdjuntoPipo = async (req, res, _params, _url, user) => {
  const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  let nombre = 'archivo';
  try {
    nombre = decodeURIComponent(String(req.headers['x-nombre'] || 'archivo')).slice(0, 200);
  } catch {
    /* nombre raro: queda "archivo" */
  }
  if (!mime) return json(res, 415, { ok: false, error: 'No se reconoció el tipo de archivo' });
  const buffer = await leerCrudo(req, 10 * 1024 * 1024 + 1024);
  if (!buffer.length) return json(res, 400, { ok: false, error: 'El archivo está vacío' });
  await conIA(res, user, () => leerAdjuntoParaPipo({ ws: wsId(user), buffer, mime, nombre }));
};

export const rutas = [
  ['GET', '/api/hoy/recuperar', handleRecuperar],
  ['GET', '/api/hoy/pipo', handlePipoManana],
  ['POST', '/api/hoy/recuperar/preparar', handlePrepararSeguimientos],
  ['POST', '/api/ia/oportunidades-de-charlas', handleOportunidadesDeCharlas],
  ['POST', '/api/conversaciones/:id/ponerme-al-dia', handlePonermeAlDia],
  ['POST', '/api/conversaciones/:id/detectar', handleDetectar],
  ['POST', '/api/conversaciones/:id/detectados/guardar', handleGuardarDetectados],
  ['POST', '/api/conversaciones/:id/detectados/descartar', handleDescartarDetectados],
  ['POST', '/api/conversaciones/:id/mensajes/:mensaje/audio', handleAudio],
  ['POST', '/api/asistente/adjunto', handleAdjuntoPipo],
];
