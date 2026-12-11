import { json } from '../lib/http.js';
import { buscarCiudades, puntoValido, traerClima } from '../services/clima.js';

export const rutas = [
  ['GET', '/api/clima/ciudades', async (_req, res, _params, url) => {
    const nombre = (url.searchParams.get('nombre') || '').trim();
    if (nombre.length < 2 || nombre.length > 100) return json(res, 400, { ok: false, error: 'Escribí una ciudad de entre 2 y 100 caracteres' });
    try { json(res, 200, { ok: true, ciudades: await buscarCiudades(nombre) }); }
    catch { json(res, 503, { ok: false, error: 'No pudimos buscar la ciudad. Probá de nuevo en un rato.' }); }
  }],
  ['GET', '/api/clima', async (_req, res, _params, url) => {
    const lat = url.searchParams.get('lat');
    const lon = url.searchParams.get('lon');
    if (!lat?.trim() || !lon?.trim() || !puntoValido(Number(lat), Number(lon))) return json(res, 400, { ok: false, error: 'Elegí una ciudad válida' });
    try { json(res, 200, { ok: true, clima: await traerClima(Number(lat), Number(lon)) }); }
    catch { json(res, 503, { ok: false, error: 'El clima no está disponible ahora' }); }
  }],
];
