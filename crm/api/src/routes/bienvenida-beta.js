// CV-108 · La bienvenida a la beta: la app la muestra si el GET /api/workspace
// dice bienvenida_beta y, al cerrarla, la marca como vista (una vez por persona).
import { json, supaErr } from '../lib/http.js';
import { marcarVisto } from '../services/bienvenida-beta.js';

/** POST /api/bienvenida-beta/vista */
export const handleBienvenidaVista = async (_req, res, _params, _url, user) => {
  // Halyon como soporte no la ve ni la marca por el dueño
  if (user.soporte) return json(res, 200, { ok: true, vista: false });
  try {
    await marcarVisto(user);
    json(res, 200, { ok: true, vista: true });
  } catch (err) {
    supaErr(res, err);
  }
};

export const rutas = [['POST', '/api/bienvenida-beta/vista', handleBienvenidaVista]];
