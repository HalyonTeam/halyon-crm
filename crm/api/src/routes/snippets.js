import { puedeEscribir, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { validar, z } from '../lib/validar.js';


// ─── Snippets (plantillas de respuesta rápida) ───────────────────────────────

export function normalizeShortcut(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')        // quitar slash inicial si lo trajeron
    .replace(/[^a-z0-9-_]/g, '-') // solo alfanumérico, guión y underscore
    .slice(0, 40);
}


export const handleGetSnippets = async (_req, res, _params, _url, user) => {
  const { data, error } = await supabase
    .from('snippets')
    .select('id, shortcut, label, body, created_at, updated_at')
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .order('shortcut', { ascending: true });

  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, snippets: data });
};


const esquemaSnippet = z.object({
  shortcut: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(4000),
});

export const handleCreateSnippet = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const body = validar(res, esquemaSnippet, await readBody(req));
  if (!body) return;
  const shortcut = normalizeShortcut(body.shortcut);
  if (!shortcut) return json(res, 400, { ok: false, error: 'El atajo tiene que tener letras o números (ej: precios)' });

  const { data, error } = await supabase
    .from('snippets')
    .insert({
      workspace_id: wsId(user),
      shortcut,
      label: body.label.trim(),
      body:  body.body.trim(),
    })
    .select()
    .single();

  if (error) {
    if (error.code === '23505') {
      return json(res, 409, { ok: false, error: `Ya existe una plantilla con el atajo "/${shortcut}"` });
    }
    return supaErr(res, error);
  }
  json(res, 201, { ok: true, snippet: data });
};


export const handleUpdateSnippet = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const body = validar(res, esquemaSnippet.partial(), await readBody(req));
  if (!body) return;
  const update = {};
  if (body.shortcut !== undefined) update.shortcut = normalizeShortcut(body.shortcut);
  if (body.label !== undefined)    update.label    = body.label;
  if (body.body !== undefined)     update.body     = body.body;
  if (update.shortcut === '') return json(res, 400, { ok: false, error: 'El atajo tiene que tener letras o números' });

  if (Object.keys(update).length === 0) {
    return json(res, 400, { ok: false, error: 'Nada para actualizar' });
  }

  const { data, error } = await supabase
    .from('snippets')
    .update(update)
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select()
    .maybeSingle();

  if (error) {
    if (error.code === '23505') {
      return json(res, 409, { ok: false, error: `Ya existe una plantilla con el atajo "/${update.shortcut}"` });
    }
    return supaErr(res, error);
  }
  if (!data) return json(res, 404, { ok: false, error: 'Plantilla no encontrada' });
  json(res, 200, { ok: true, snippet: data });
};


export const handleDeleteSnippet = async (_req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const { data, error } = await supabase
    .from('snippets')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select('id')
    .maybeSingle();

  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Respuesta no encontrada' });
  json(res, 200, { ok: true });
};


export const rutas = [
  ['GET', '/api/snippets', handleGetSnippets],
  ['POST', '/api/snippets', handleCreateSnippet],
  ['PATCH', '/api/snippets/:id', handleUpdateSnippet],
  ['DELETE', '/api/snippets/:id', handleDeleteSnippet],
];
