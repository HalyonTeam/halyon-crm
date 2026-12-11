// CV-207: GET /api/lugares/direcciones?q=…&sesion=… — direcciones de Google
// para el envío (solo el equipo de la empresa, con un límite por persona).
import { wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json } from '../lib/http.js';
import { dentroDelLimite } from '../lib/limite.js';
import { sugerirDirecciones } from '../services/lugares.js';
import { hayGoogle } from '../services/ubicacion-propiedad.js';

export const handleDirecciones = async (_req, res, _params, url, user) => {
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200);
  const sesion = (url.searchParams.get('sesion') ?? '').replace(/[^\w-]/g, '').slice(0, 64) || null;
  if (!hayGoogle() || q.length < 4) return json(res, 200, { ok: true, direcciones: [], google: hayGoogle() });
  // Cuida la plata: 120 búsquedas cada 10 minutos por persona (escribir una dirección son 5 o 6)
  if (!dentroDelLimite(`lugares:${user.uid}`, 120, 10 * 60_000)) return json(res, 429, { ok: false, error: 'Muchas búsquedas seguidas: escribila a mano o probá en un rato.' });
  try {
    const { data: w } = await supabase.from('workspaces').select('config').eq('id', wsId(user)).single();
    const direcciones = await sugerirDirecciones(q, { ciudad: w?.config?.negocio?.ciudad ?? null, sesion });
    json(res, 200, { ok: true, direcciones, google: true });
  } catch (e) {
    console.warn('[lugares]', e.message);
    // Si Google falla, se sigue escribiendo a mano
    json(res, 200, { ok: true, direcciones: [], google: true, error: 'Google no respondió' });
  }
};

export const rutas = [['GET', '/api/lugares/direcciones', handleDirecciones]];
