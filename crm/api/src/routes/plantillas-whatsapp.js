// Plantillas de WhatsApp: estado de las recomendadas del rubro y de las
// propias, mandar a aprobar las que faltan y pedir una nueva (guiado).
import { requireRole, wsId } from '../auth.js';
import { json, readBody } from '../lib/http.js';
import { dentroDelLimite } from '../lib/limite.js';
import { validar, z } from '../lib/validar.js';
import { enviarRecomendadas, estadoPlantillas, pedirPlantilla } from '../services/plantillas-whatsapp.js';

function fallo(res, err, que) {
  // El cliente nunca ve el nombre del proveedor (FB-G13)
  if (err.status && err.status < 500) return json(res, err.status, { ok: false, error: /kapso|zernio/i.test(err.message) ? 'WhatsApp rechazó el pedido. Revisá los datos y probá de nuevo.' : err.message });
  console.error(`[plantillas] ${que}:`, err.message, err.body ?? '');
  json(res, 502, { ok: false, error: 'WhatsApp no respondió. Probá de nuevo en un rato.' });
}

const cuentaDe = (url) => url?.searchParams.get('cuenta') || null;

/** GET /api/whatsapp/plantillas/estado?cuenta=<id> (sin cuenta: el WhatsApp principal) */
export const handleEstado = async (_req, res, _params, url, user) => {
  try {
    json(res, 200, { ok: true, ...(await estadoPlantillas(wsId(user), { cuenta: cuentaDe(url) })) });
  } catch (err) {
    fallo(res, err, 'estado');
  }
};

/** POST /api/whatsapp/plantillas/enviar { nombres? } — manda a aprobar las recomendadas que faltan. */
export const handleEnviar = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, z.object({ nombres: z.array(z.string().max(80)).max(20).optional(), cuenta: z.string().max(80).optional() }), await readBody(req));
  if (!d) return;
  try {
    const r = await enviarRecomendadas(wsId(user), d.nombres ?? null, { cuenta: d.cuenta ?? null });
    json(res, 200, { ok: true, ...r, ...(await estadoPlantillas(wsId(user), { cuenta: d.cuenta ?? null })) });
  } catch (err) {
    fallo(res, err, 'enviar');
  }
};

const esquemaPedido = z.object({
  titulo: z.string().trim().min(3).max(60),
  tipo: z.enum(['aviso', 'promocion']),
  texto: z.string().trim().min(10).max(1024),
  ejemplos: z.array(z.string().trim().max(200)).max(10).default([]),
  cuenta: z.string().max(80).optional(),
});

/** POST /api/whatsapp/plantillas/pedir — una plantilla nueva, a revisión de Meta. */
export const handlePedir = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, esquemaPedido, await readBody(req));
  if (!d) return;
  if (!dentroDelLimite(`plantilla:${wsId(user)}`, 10, 60 * 60_000)) return json(res, 429, { ok: false, error: 'Pediste muchas plantillas seguidas. Probá en un rato.' });
  try {
    const r = await pedirPlantilla(wsId(user), d);
    json(res, 201, { ok: true, ...r, ...(await estadoPlantillas(wsId(user), { cuenta: d.cuenta ?? null })) });
  } catch (err) {
    fallo(res, err, 'pedir');
  }
};

export const rutas = [
  ['GET', '/api/whatsapp/plantillas/estado', handleEstado],
  ['POST', '/api/whatsapp/plantillas/enviar', handleEnviar],
  ['POST', '/api/whatsapp/plantillas/pedir', handlePedir],
];
