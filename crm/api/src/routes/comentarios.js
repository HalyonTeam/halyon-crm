// ─── Comentarios de Instagram y Facebook ────────────────────────────────────
// Entran por el webhook de Zernio (services/zernio-entrada.js) y se ven en
// Chats → Comentarios, aparte de los mensajes directos (C2 de la etapa 3).
// Se responden en público (queda debajo del comentario) o por privado (un
// mensaje directo; Meta deja uno solo por comentario y la charla aparece en
// Chats cuando Zernio avisa el envío).
import { puedeEscribir, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { randomUUID } from 'node:crypto';
import { meGustaComentario, ocultarComentario, respuestaPrivada, responderComentario } from '../lib/zernio.js';
import { publicarRespuesta } from '../services/comentarios-agente.js';
import { uuid, validar, z } from '../lib/validar.js';

const EJEMPLO_COMENTARIO = 'Es un comentario de ejemplo: no se puede responder ni ocultar de verdad. Probá con uno real de tu cuenta.';

const CAMPOS =
  'id, cuenta_id, plataforma, externo_id, post_externo_id, post_texto, post_imagen, post_link, padre_externo_id, autor_usuario, autor_nombre, autor_foto, propio, texto, estado, respuesta_privada_at, me_gusta_at, anuncio, contact_id, escrito_at, respondido_por, agente_estado, agente_texto, agente_motivo, agente_privado, agente_at';

/**
 * GET /api/comentarios?estado=pendientes|todos|ocultos&cuenta=<id>
 * Los comentarios de la gente (con nuestras respuestas adentro), los más
 * nuevos primero.
 */
export const handleListarComentarios = async (_req, res, _params, url, user) => {
  const ws = wsId(user);
  const estado = url.searchParams.get('estado') || 'pendientes';
  const cuenta = url.searchParams.get('cuenta');
  let q = supabase.from('comentarios').select(CAMPOS).eq('workspace_id', ws).eq('propio', false).order('escrito_at', { ascending: false }).limit(300);
  if (estado === 'pendientes') q = q.in('estado', ['nuevo', 'visto']);
  else if (estado === 'ocultos') q = q.eq('estado', 'oculto');
  else q = q.neq('estado', 'oculto');
  if (cuenta && uuid.safeParse(cuenta).success) q = q.eq('cuenta_id', cuenta);
  const { data, error } = await q;
  if (error) return supaErr(res, error);
  const lista = data ?? [];
  // Nuestras respuestas públicas, para mostrarlas debajo de cada comentario
  const ids = lista.map((c) => c.externo_id);
  const { data: respuestas } = ids.length
    ? await supabase.from('comentarios').select('padre_externo_id, texto, escrito_at, respondido_por, por_agente').eq('workspace_id', ws).eq('propio', true).in('padre_externo_id', ids).order('escrito_at')
    : { data: [] };
  const porPadre = new Map();
  for (const r of respuestas ?? []) porPadre.set(r.padre_externo_id, [...(porPadre.get(r.padre_externo_id) ?? []), r]);
  json(res, 200, { ok: true, comentarios: lista.map((c) => ({ ...c, respuestas: porPadre.get(c.externo_id) ?? [] })) });
};

async function cargar(id, ws) {
  const { data } = await supabase
    .from('comentarios')
    .select(`${CAMPOS}, cuenta:cuentas_canal(id, proveedor, proveedor_cuenta_id, estado)`)
    .eq('id', id)
    .eq('workspace_id', ws)
    .maybeSingle();
  return data;
}

/** POST /api/comentarios/:id/responder { texto, privado } */
export const handleResponderComentario = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, z.object({ texto: z.string().trim().min(1).max(2000), privado: z.boolean().default(false) }), await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const c = await cargar(id, ws);
  if (!c || c.propio) return json(res, 404, { ok: false, error: 'Comentario no encontrado' });
  if (c.cuenta?.proveedor === 'simulado') return json(res, 400, { ok: false, code: 'ejemplo', error: EJEMPLO_COMENTARIO });
  if (c.cuenta?.proveedor !== 'zernio' || c.cuenta?.estado === 'desconectada' || !c.cuenta?.proveedor_cuenta_id) {
    return json(res, 400, { ok: false, error: 'La cuenta de este comentario ya no está conectada' });
  }
  if (datos.privado && c.respuesta_privada_at) {
    return json(res, 409, { ok: false, code: 'privado_usado', error: 'A este comentario ya se le mandó un mensaje privado (Meta deja uno solo). Seguí por Chats.' });
  }
  const base = { postId: c.post_externo_id, commentId: c.externo_id, accountId: c.cuenta.proveedor_cuenta_id, texto: datos.texto };
  const ahora = new Date().toISOString();
  try {
    if (datos.privado) {
      await respuestaPrivada(base);
      await supabase.from('comentarios').update({ estado: 'respondido', respuesta_privada_at: ahora, respondido_por: user.memberId ?? null }).eq('id', c.id);
    } else {
      const r = await responderComentario(base);
      // Queda anotada ya (el aviso de Zernio con nuestra respuesta llega después y no se duplica)
      await supabase.from('comentarios').upsert(
        {
          workspace_id: ws,
          cuenta_id: c.cuenta_id,
          plataforma: c.plataforma,
          externo_id: r?.commentId || `propio:${randomUUID()}`,
          post_externo_id: c.post_externo_id,
          padre_externo_id: c.externo_id,
          propio: true,
          texto: datos.texto,
          estado: 'respondido',
          respondido_por: user.memberId ?? null,
          escrito_at: ahora,
        },
        { onConflict: 'workspace_id,plataforma,externo_id', ignoreDuplicates: true },
      );
      await supabase.from('comentarios').update({ estado: 'respondido', respondido_por: user.memberId ?? null }).eq('id', c.id);
    }
    // Tanda 16: si Pipo había dejado un borrador, ya no hace falta
    if (c.agente_estado === 'borrador') await supabase.from('comentarios').update({ agente_estado: 'descartado' }).eq('id', c.id).eq('agente_estado', 'borrador');
  } catch (err) {
    console.error('[comentarios] responder', err.message);
    const usado = err.body?.details?.privateReplyConsumed;
    if (usado) await supabase.from('comentarios').update({ respuesta_privada_at: ahora }).eq('id', c.id);
    return json(res, usado ? 409 : 502, { ok: false, error: usado ? 'A este comentario ya se le mandó un mensaje privado. Seguí por Chats.' : `${c.plataforma === 'instagram' ? 'Instagram' : 'Facebook'} no aceptó la respuesta. Probá de nuevo en un rato.` });
  }
  json(res, 200, { ok: true, comentario: await cargar(c.id, ws) });
};

/** POST /api/comentarios/:id/ocultar { ocultar } — solo lo ven quien lo escribió y la cuenta. */
export const handleOcultarComentario = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, z.object({ ocultar: z.boolean().default(true) }), await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const c = await cargar(id, ws);
  if (!c || c.propio) return json(res, 404, { ok: false, error: 'Comentario no encontrado' });
  if (c.cuenta?.proveedor === 'simulado') return json(res, 400, { ok: false, code: 'ejemplo', error: EJEMPLO_COMENTARIO });
  if (c.cuenta?.proveedor !== 'zernio' || !c.cuenta?.proveedor_cuenta_id) return json(res, 400, { ok: false, error: 'La cuenta de este comentario ya no está conectada' });
  try {
    await ocultarComentario({ postId: c.post_externo_id, commentId: c.externo_id, accountId: c.cuenta.proveedor_cuenta_id, ocultar: datos.ocultar });
  } catch (err) {
    console.error('[comentarios] ocultar', err.message);
    return json(res, 502, { ok: false, error: 'No se pudo ocultar. Probá de nuevo en un rato.' });
  }
  await supabase.from('comentarios').update({ estado: datos.ocultar ? 'oculto' : 'visto' }).eq('id', c.id);
  json(res, 200, { ok: true });
};

/** POST /api/comentarios/:id/me-gusta { gusta } — CV-184: el corazón de la empresa en el comentario. */
export const handleMeGustaComentario = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, z.object({ gusta: z.boolean().default(true) }), await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const c = await cargar(id, ws);
  if (!c || c.propio) return json(res, 404, { ok: false, error: 'Comentario no encontrado' });
  if (c.cuenta?.proveedor === 'simulado') return json(res, 400, { ok: false, code: 'ejemplo', error: EJEMPLO_COMENTARIO });
  if (c.cuenta?.proveedor !== 'zernio' || !c.cuenta?.proveedor_cuenta_id) return json(res, 400, { ok: false, error: 'La cuenta de este comentario ya no está conectada' });
  try {
    await meGustaComentario({ postId: c.post_externo_id, commentId: c.externo_id, accountId: c.cuenta.proveedor_cuenta_id, gusta: datos.gusta });
  } catch (err) {
    console.error('[comentarios] me gusta', err.message);
    // Instagram: Meta todavía no deja poner "Me gusta" desde afuera a todas las cuentas
    const limitado = err.status === 403 || err.status === 400;
    return json(res, limitado ? 400 : 502, {
      ok: false,
      error: limitado && c.plataforma === 'instagram' ? 'Instagram todavía no deja poner "Me gusta" desde afuera de la app en esta cuenta.' : 'No se pudo poner el "Me gusta". Probá de nuevo en un rato.',
    });
  }
  const me_gusta_at = datos.gusta ? new Date().toISOString() : null;
  await supabase.from('comentarios').update({ me_gusta_at }).eq('id', c.id).eq('workspace_id', ws);
  json(res, 200, { ok: true, me_gusta_at });
};

/** PATCH /api/comentarios/:id { estado: 'visto' | 'nuevo' | 'respondido' } — marcarlo a mano. */
export const handleCambiarComentario = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, z.object({ estado: z.enum(['nuevo', 'visto', 'respondido']) }), await readBody(req));
  if (!datos) return;
  const { data, error } = await supabase.from('comentarios').update({ estado: datos.estado }).eq('id', id).eq('workspace_id', wsId(user)).eq('propio', false).neq('estado', 'oculto').select('id').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Comentario no encontrado' });
  json(res, 200, { ok: true });
};

// ─── Borradores de Pipo (tanda 16) ──────────────────────────────────────────

/**
 * POST /api/comentarios/:id/borrador/publicar { texto? } — publica el
 * borrador del agente, tal cual o editado. Queda como respuesta de quien lo
 * publicó.
 */
export const handlePublicarBorrador = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, z.object({ texto: z.string().trim().min(1).max(2000).optional() }), await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const c = await cargar(id, ws);
  if (!c || c.propio) return json(res, 404, { ok: false, error: 'Comentario no encontrado' });
  if (c.agente_estado !== 'borrador' || !c.agente_texto) return json(res, 409, { ok: false, code: 'sin_borrador', error: 'Este comentario ya no tiene un borrador de Pipo.' });
  if (c.estado === 'respondido' || c.estado === 'oculto') return json(res, 409, { ok: false, code: 'ya_respondido', error: 'Este comentario ya está respondido.' });
  if (c.cuenta?.proveedor === 'simulado') return json(res, 400, { ok: false, code: 'ejemplo', error: EJEMPLO_COMENTARIO });
  if (c.cuenta?.proveedor !== 'zernio' || c.cuenta?.estado === 'desconectada' || !c.cuenta?.proveedor_cuenta_id) {
    return json(res, 400, { ok: false, error: 'La cuenta de este comentario ya no está conectada' });
  }
  const texto = datos.texto ?? c.agente_texto;
  // Primero queda tomado (así dos personas no lo publican dos veces)
  const { data: tomado } = await supabase.from('comentarios').update({ agente_estado: 'publicado', agente_texto: texto }).eq('id', c.id).eq('workspace_id', ws).eq('agente_estado', 'borrador').select('id').maybeSingle();
  if (!tomado) return json(res, 409, { ok: false, code: 'sin_borrador', error: 'Otra persona ya lo publicó o lo descartó.' });
  try {
    await publicarRespuesta({ ...c, workspace_id: ws }, texto, { memberId: user.memberId ?? null });
  } catch (err) {
    console.error('[comentarios] publicar borrador', err.message);
    await supabase.from('comentarios').update({ agente_estado: 'borrador' }).eq('id', c.id).eq('agente_estado', 'publicado');
    return json(res, 502, { ok: false, error: `${c.plataforma === 'instagram' ? 'Instagram' : 'Facebook'} no aceptó la respuesta. Probá de nuevo en un rato.` });
  }
  json(res, 200, { ok: true, comentario: await cargar(c.id, ws) });
};

/** POST /api/comentarios/:id/borrador/descartar — el borrador de Pipo no se usa. */
export const handleDescartarBorrador = async (_req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const ws = wsId(user);
  const { data, error } = await supabase.from('comentarios').update({ agente_estado: 'descartado' }).eq('id', id).eq('workspace_id', ws).eq('propio', false).in('agente_estado', ['borrador', 'para_persona']).select('id').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 409, { ok: false, code: 'sin_borrador', error: 'Este comentario ya no tiene un borrador de Pipo.' });
  json(res, 200, { ok: true, comentario: await cargar(id, ws) });
};

export const rutas = [
  ['GET', '/api/comentarios', handleListarComentarios],
  ['POST', '/api/comentarios/:id/responder', handleResponderComentario],
  ['POST', '/api/comentarios/:id/ocultar', handleOcultarComentario],
  ['POST', '/api/comentarios/:id/me-gusta', handleMeGustaComentario],
  ['PATCH', '/api/comentarios/:id', handleCambiarComentario],
  ['POST', '/api/comentarios/:id/borrador/publicar', handlePublicarBorrador],
  ['POST', '/api/comentarios/:id/borrador/descartar', handleDescartarBorrador],
];
