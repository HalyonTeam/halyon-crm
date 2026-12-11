// El agente en una charla (CV-09): qué está pasando y los botones para que vuelva
// a responder. La app lo pide al abrir la charla y cuando llega un mensaje.
// Es liviano: lee la charla, la configuración y el último mensaje del equipo;
// no llama a la IA.
//
//   GET  /api/conversaciones/:id/bot                → { bot: { estado, texto, prendido, hasta, accion } }
//   POST /api/conversaciones/:id/bot { accion }     → hace la acción y devuelve el estado nuevo
//     prender      prende el agente de ese número (dueño o administrador)
//     reanudar     saca la pausa o la derivación (quien puede escribir en la charla)
//     reanudar_ya  levanta los 30 minutos de silencio después de que respondió
//                  alguien del equipo (quien puede escribir en la charla)
//
// "reanudar" y "reanudar_ya" dejan la marca `bot_reanudado_at` (0052): lo que
// el equipo respondió antes no calla al agente. Lo que responda después, sí.
import { admite } from '../canales/catalogo.js';
import { wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { validar, z } from '../lib/validar.js';
import { estadoDelBot } from '../services/bot.js';
import { puedeVerFila } from '../services/permisos.js';

const esUuid = (id) => /^[0-9a-f-]{36}$/i.test(String(id ?? ''));

/** La charla, si es de la empresa y quien pregunta la puede ver. */
async function charlaVisible(id, ws, user) {
  if (!esUuid(id)) return null;
  const { data } = await supabase.from('conversaciones').select('id, canal, cuenta, asignada_a, bot_pausado, derivada').eq('id', id).eq('workspace_id', ws).maybeSingle();
  if (!data || !(await puedeVerFila(user, data.asignada_a))) return null;
  return data;
}

/** Qué botones ve cada quien: prender el agente es de dueños y administradores; que vuelva a responder, de quien escribe. */
const permisos = (user) => ({
  prender: ['owner', 'admin'].includes(user?.role),
  reanudar: !!user && user.role !== 'viewer',
});

export const handleEstadoBot = async (_req, res, { id }, _url, user) => {
  const ws = wsId(user);
  if (!(await charlaVisible(id, ws, user))) return json(res, 404, { ok: false, error: 'Conversación no encontrada' });
  const bot = await estadoDelBot({ ws, conversacionId: id, puede: permisos(user) });
  if (!bot) return json(res, 404, { ok: false, error: 'Conversación no encontrada' });
  json(res, 200, { ok: true, bot });
};

const esquema = z.object({ accion: z.enum(['prender', 'reanudar', 'reanudar_ya']) });

export const handleAccionBot = async (req, res, { id }, _url, user) => {
  const d = validar(res, esquema, await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  const conv = await charlaVisible(id, ws, user);
  if (!conv) return json(res, 404, { ok: false, error: 'Conversación no encontrada' });
  const puede = permisos(user);
  const ahora = new Date().toISOString();

  if (d.accion === 'prender') {
    if (!puede.prender) return json(res, 403, { ok: false, code: 'sin_permiso', error: 'El agente lo prende el dueño o un administrador.' });
    if (!admite(conv.canal, 'bot')) return json(res, 409, { ok: false, code: 'solo_whatsapp', error: 'El agente no atiende este canal.' });
    const { data: cuenta } = await supabase.from('cuentas_canal').select('id, nombre, estado').eq('workspace_id', ws).eq('clave', conv.cuenta).maybeSingle();
    if (!cuenta) return json(res, 404, { ok: false, error: 'Esa cuenta no es de la empresa' });
    if (cuenta.estado !== 'conectada') return json(res, 409, { ok: false, error: `${cuenta.nombre} no está conectado: conectalo antes de prender el agente.` });
    const { data: cfg } = await supabase.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', ws).eq('module_key', 'sales').maybeSingle();
    const porClave = { ...(cfg?.auto_reply_per_waba ?? {}), [conv.cuenta]: true };
    const { error } = cfg
      ? await supabase.from('ai_settings').update({ auto_reply_per_waba: porClave }).eq('workspace_id', ws).eq('module_key', 'sales')
      : await supabase.from('ai_settings').insert({ workspace_id: ws, module_key: 'sales', whatsapp_system_prompt: '', internal_system_prompt: '', auto_reply_per_waba: porClave });
    if (error) return supaErr(res, error);
  } else {
    if (!puede.reanudar) return json(res, 403, { ok: false, error: 'Tu usuario es de solo lectura' });
    const cambio = { bot_reanudado_at: ahora, updated_at: ahora };
    if (d.accion === 'reanudar') Object.assign(cambio, { bot_pausado: false, bot_pausado_at: null, bot_pausado_por: null, derivada: false, derivada_motivo: null, derivada_at: null });
    const { error } = await supabase.from('conversaciones').update(cambio).eq('id', id).eq('workspace_id', ws);
    if (error) return supaErr(res, error);
  }
  json(res, 200, { ok: true, bot: await estadoDelBot({ ws, conversacionId: id, puede }) });
};

export const rutas = [
  ['GET', '/api/conversaciones/:id/bot', handleEstadoBot],
  ['POST', '/api/conversaciones/:id/bot', handleAccionBot],
];
