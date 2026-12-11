// Notas internas: de un contacto, de una oportunidad o de una charla.
import { puedeEscribir, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { uuid, validar, z } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { ajenosPara, esAjena, vinculoAjeno } from '../services/permisos.js';
import { accesosDe, SECCIONES } from '../services/accesos.js';

const esquemaNota = z
  .object({
    texto: z.string().trim().min(1).max(5000),
    contact_id: uuid.nullish(),
    lead_id: uuid.nullish(),
    conversacion: z.string().max(300).nullish(),
  })
  .refine((d) => d.contact_id || d.lead_id || d.conversacion, {
    message: 'La nota tiene que ser de un contacto, una oportunidad o una charla',
    path: ['contact_id'],
  });

/** Verifica que un id pertenezca a la empresa (evita colgar notas en datos ajenos). */
async function perteneceA(tabla, id, workspaceId) {
  if (!id) return true;
  const { data } = await supabase.from(tabla).select('id').eq('id', id).eq('workspace_id', workspaceId).maybeSingle();
  return !!data;
}

export const handleListarNotas = async (_req, res, _params, url, user) => {
  const contactId = url.searchParams.get('contact_id');
  const leadId = url.searchParams.get('lead_id');
  const conversacion = url.searchParams.get('conversacion');
  if (!contactId && !leadId && !conversacion) {
    return json(res, 400, { ok: false, error: 'Indicá contact_id, lead_id o conversacion' });
  }
  // Las notas son de la sección de donde cuelgan (FB-G4): sin Contactos no se leen las de un contacto, y así
  const accesos = await accesosDe(user);
  const sin = [contactId && 'contactos', leadId && 'embudo', conversacion && 'charlas'].filter(Boolean).find((s) => accesos[s] === 'no');
  if (sin) return json(res, 403, { ok: false, code: 'sin_acceso', error: `Tu rol no tiene acceso a ${SECCIONES[sin].nombre}.` });
  let q = supabase
    .from('notas')
    .select('id, texto, contact_id, lead_id, conversacion, autor_id, autor_nombre, created_at, updated_at')
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(200);
  if (contactId) q = q.eq('contact_id', contactId);
  if (leadId) q = q.eq('lead_id', leadId);
  if (conversacion) q = q.eq('conversacion', conversacion);
  const [{ data, error }, ajenos] = await Promise.all([q, ajenosPara(user)]);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, notas: data.filter((n) => !esAjena(ajenos, n)) });
};

export const handleCrearNota = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, esquemaNota, await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  // Bloque 17: escribir una nota es cambiar la sección de donde cuelga (igual que las demás rutas y que Pipo)
  const accesos = await accesosDe(user);
  const sinEditar = [datos.contact_id && 'contactos', datos.lead_id && 'embudo', datos.conversacion && 'charlas'].filter(Boolean).find((x) => accesos[x] !== 'editar');
  if (sinEditar) {
    return json(res, 403, { ok: false, code: 'sin_acceso', error: accesos[sinEditar] === 'ver' ? `Tu rol puede ver ${SECCIONES[sinEditar].nombre}, pero no cambiar nada.` : `Tu rol no tiene acceso a ${SECCIONES[sinEditar].nombre}.` });
  }
  if (!(await perteneceA('contacts', datos.contact_id, ws)) || !(await perteneceA('leads', datos.lead_id, ws)) || (await vinculoAjeno(user, { lead_id: datos.lead_id, conversacion: datos.conversacion }))) {
    return json(res, 404, { ok: false, error: 'Contacto u oportunidad no encontrados' });
  }
  const { data, error } = await supabase
    .from('notas')
    .insert({
      workspace_id: ws,
      texto: datos.texto,
      contact_id: datos.contact_id ?? null,
      lead_id: datos.lead_id ?? null,
      conversacion: datos.conversacion ?? null,
      autor_id: user.memberId ?? null,
      autor_nombre: user.memberName ?? null,
    })
    .select()
    .single();
  if (error) return supaErr(res, error);
  if (datos.contact_id || datos.lead_id) {
    await registrarActividad({
      workspaceId: ws,
      contactId: datos.contact_id ?? null,
      leadId: datos.lead_id ?? null,
      tipo: 'nota',
      detalle: { id: data.id },
      user,
    });
  }
  json(res, 201, { ok: true, nota: data });
};

/**
 * Una nota la cambia o la borra quien la escribió, o un dueño o administrador.
 * Auditoría del 03/10 (punto 2): además, como al crearla, quien la toca tiene
 * que poder editar la sección de lo que cuelga (Contactos, Embudo, Chats) y,
 * con "solo lo suyo", que eso no sea de otra persona. Si le sacaron el
 * permiso, ya no la puede cambiar aunque la haya escrito.
 */
async function puedeTocarNota(user, res, id) {
  if (!puedeEscribir(user, res)) return false;
  const { data } = await supabase.from('notas').select('autor_id, contact_id, lead_id, conversacion').eq('id', id).eq('workspace_id', wsId(user)).is('deleted_at', null).maybeSingle();
  if (!data || esAjena(await ajenosPara(user), data)) {
    json(res, 404, { ok: false, error: 'Nota no encontrada' });
    return false;
  }
  const accesos = await accesosDe(user);
  const sinEditar = [data.contact_id && 'contactos', data.lead_id && 'embudo', data.conversacion && 'charlas'].filter(Boolean).find((x) => accesos[x] !== 'editar');
  if (sinEditar) {
    json(res, 403, { ok: false, code: 'sin_acceso', error: accesos[sinEditar] === 'ver' ? `Tu rol puede ver ${SECCIONES[sinEditar].nombre}, pero no cambiar nada.` : `Tu rol no tiene acceso a ${SECCIONES[sinEditar].nombre}.` });
    return false;
  }
  if (data.autor_id && data.autor_id !== user.memberId && !['owner', 'admin'].includes(user.role)) {
    json(res, 403, { ok: false, error: 'Solo quien escribió la nota la puede cambiar' });
    return false;
  }
  return true;
}

export const handleEditarNota = async (req, res, { id }, _url, user) => {
  if (!(await puedeTocarNota(user, res, id))) return;
  const datos = validar(res, z.object({ texto: z.string().trim().min(1).max(5000) }), await readBody(req));
  if (!datos) return;
  const { data, error } = await supabase
    .from('notas')
    .update({ texto: datos.texto, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select()
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Nota no encontrada' });
  json(res, 200, { ok: true, nota: data });
};

export const handleBorrarNota = async (_req, res, { id }, _url, user) => {
  if (!(await puedeTocarNota(user, res, id))) return;
  const { data, error } = await supabase
    .from('notas')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select('id')
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Nota no encontrada' });
  json(res, 200, { ok: true });
};

export const rutas = [
  ['GET', '/api/notas', handleListarNotas],
  ['POST', '/api/notas', handleCrearNota],
  ['PATCH', '/api/notas/:id', handleEditarNota],
  ['DELETE', '/api/notas/:id', handleBorrarNota],
];
