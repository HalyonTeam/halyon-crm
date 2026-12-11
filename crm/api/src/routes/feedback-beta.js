import { requireSuperAdmin } from '../auth.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { validar, z } from '../lib/validar.js';
import { auditar } from '../services/auditoria.js';
import { feedbackBetaActivo, guardarFeedbackBeta } from '../services/feedback-beta.js';

export async function handleFeedbackBeta(req, res) {
  // 10/10: público, con su límite por IP como las demás rutas sin login
  if (!dentroDelLimite(`feedback-beta:${ipParaLimite(req)}`, 120, 10 * 60_000)) return json(res, 429, { ok: false, error: 'Muchos pedidos seguidos. Esperá unos minutos.' });
  // Sólo un booleano público; también sirve para pedir ayuda desde el login.
  res.setHeader('Cache-Control', 'no-store');
  try {
    json(res, 200, { ok: true, activo: await feedbackBetaActivo() });
  } catch (err) {
    supaErr(res, err);
  }
}

export async function handleGuardarFeedbackBeta(req, res, _params, _url, user) {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, z.object({ activo: z.boolean() }).strict(), await readBody(req));
  if (!d) return;
  try {
    await guardarFeedbackBeta(d.activo, user);
    await auditar({ user, accion: 'feedback_beta', detalle: d, req });
    json(res, 200, { ok: true, activo: d.activo });
  } catch (err) {
    supaErr(res, err);
  }
}

export const rutasPublicas = [['GET', '/api/public/feedback-beta', handleFeedbackBeta]];
export const rutas = [['PATCH', '/api/super/feedback-beta', handleGuardarFeedbackBeta]];
