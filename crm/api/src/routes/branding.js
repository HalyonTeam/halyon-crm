import { requireRole, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { validar, z } from '../lib/validar.js';
import { renombrarPerfilDeEmpresa } from '../services/zernio-perfil.js';
import { esDeNuestroAlmacenamiento } from './vista-previa.js';


// ─── Branding (logo, nombre comercial, color de marca) ──────────────────────

export const handleGetBranding = async (_req, res, _params, _url, user) => {
  const { data, error } = await supabase
    .from('workspaces')
    .select('id, name, commercial_name, logo_url, brand_color')
    .eq('id', wsId(user))
    .maybeSingle();
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, branding: data });
};


export const handleUpdateBranding = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const body = validar(
    res,
    z.object({
      commercial_name: z.string().max(80).nullish(),
      logo_url: z.string().max(300_000).nullish(),
      brand_color: z.string().max(7).nullish(),
    }),
    await readBody(req),
  );
  if (!body) return;
  const update = {};
  if (body.commercial_name !== undefined) update.commercial_name = String(body.commercial_name || '').trim() || null;
  if (body.logo_url !== undefined)        update.logo_url        = String(body.logo_url || '').trim() || null;
  if (body.brand_color !== undefined) {
    const c = String(body.brand_color || '').trim();
    if (c && !/^#[0-9a-f]{6}$/i.test(c)) {
      return json(res, 400, { ok: false, error: 'brand_color debe ser hex (#RRGGBB)' });
    }
    update.brand_color = c || null;
  }

  // Cap del logo: 300KB en el data URL (la base64 infla ~33%, 300KB ≈ 225KB de imagen original)
  // Solo imágenes: data URL de png/jpg/webp o un link https
  // 14/10 (auditoría): un link https solo de nuestro almacenamiento (si no, el logo público redirigía a cualquier sitio)
  if (update.logo_url && !(/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(update.logo_url) || (/^https:\/\/\S+$/.test(update.logo_url) && esDeNuestroAlmacenamiento(update.logo_url)))) {
    return json(res, 400, { ok: false, error: 'El logo tiene que ser una imagen PNG, JPG o WebP.' });
  }
  if (update.commercial_name && update.commercial_name.length > 80) {
    return json(res, 400, { ok: false, error: 'El nombre es muy largo (máximo 80 letras).' });
  }
  if (update.logo_url && update.logo_url.length > 300_000) {
    return json(res, 400, { ok: false, error: 'El logo es muy grande. Máx ~225KB (imagen) / 300KB (data URL).' });
  }

  if (Object.keys(update).length === 0) {
    return json(res, 400, { ok: false, error: 'Nada para actualizar' });
  }

  const { data, error } = await supabase
    .from('workspaces')
    .update(update)
    .eq('id', wsId(user))
    .select('id, name, commercial_name, logo_url, brand_color')
    .maybeSingle();
  if (error) return supaErr(res, error);
  // El perfil de Zernio se llama como la empresa (sin esperar: no frena el guardado)
  if (update.commercial_name !== undefined) renombrarPerfilDeEmpresa(wsId(user));
  json(res, 200, { ok: true, branding: data });
};


export const rutas = [
  ['GET', '/api/branding', handleGetBranding],
  ['PUT', '/api/branding', handleUpdateBranding],
];
