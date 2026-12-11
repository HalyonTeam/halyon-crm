// POST /api/super/preguntar (CV-74): Pipo dentro del Super Admin. Solo el
// Super Admin; contesta con las consultas de solo lectura (super-consultas.js).
import { requireSuperAdmin } from '../auth.js';
import { json, readBody } from '../lib/http.js';
import { dentroDelLimite } from '../lib/limite.js';
import { validar, z } from '../lib/validar.js';
import { preguntarAPipoSuper } from '../services/super-pipo.js';

const MINUTO = 60_000;
const DIA = 86_400_000;

const esquema = z.object({
  pregunta: z.string().trim().min(1).max(2000),
  historial: z
    .array(z.object({ rol: z.enum(['usuario', 'pipo']), texto: z.string().max(8000) }))
    .max(40)
    .optional(),
});

export const handlePreguntar = async (req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, esquema, await readBody(req, { limite: 200_000 }));
  if (!d) return;
  // Cuida el gasto: 20 por minuto y 400 por día por persona
  if (!dentroDelLimite(`super-pipo:min:${user.uid}`, 20, MINUTO) || !dentroDelLimite(`super-pipo:dia:${user.uid}`, 400, DIA)) {
    return json(res, 429, { ok: false, code: 'muchas_preguntas', error: 'Muchas preguntas seguidas. Esperá un minuto y probá de nuevo.' });
  }
  try {
    const r = await preguntarAPipoSuper({ pregunta: d.pregunta, historial: d.historial ?? [], user });
    json(res, 200, { ok: true, ...r });
  } catch (err) {
    // Los de la IA (sin cupo, tope general, demasiadas vueltas) traen su motivo
    if (err.status && err.status < 600 && err.code) return json(res, err.status, { ok: false, code: err.code, error: err.message });
    console.error('[super pipo]', err.message);
    json(res, 502, { ok: false, error: 'Pipo no pudo contestar ahora. Probá de nuevo en un momento.' });
  }
};

export const rutas = [['POST', '/api/super/preguntar', handlePreguntar]];
