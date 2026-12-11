/**
 * Instagram — cliente para enviar DMs y parsear webhooks entrantes.
 *
 * Usa el Page Access Token persistido en `integrations` (provider='instagram')
 * por meta-oauth.js. Hablamos directo contra Instagram Graph API
 * (https://graph.facebook.com/v21.0).
 *
 * Send DM:
 *   POST /{ig-user-id}/messages
 *   Body: { recipient: {id}, message: {text} }
 *
 * Webhook payload (subscribed to "messages" on page):
 *   {
 *     object: "instagram",
 *     entry: [{
 *       id: <ig-business-account-id>,
 *       time: <ts>,
 *       messaging: [{
 *         sender: {id: <PSID>},
 *         recipient: {id: <ig-business-account-id>},
 *         timestamp: <ms>,
 *         message: {
 *           mid: <message-id>,
 *           text: "Hola"
 *         }
 *       }]
 *     }]
 *   }
 */

import crypto from 'node:crypto';

const API_BASE = 'https://graph.facebook.com/v21.0';

/** INSTAGRAM_MODE=simulado (tests y esta compu): no se manda nada a Meta. */
export const igSimulado = () => process.env.INSTAGRAM_MODE === 'simulado';
if (igSimulado() && process.env.NODE_ENV === 'production') {
  console.error('[instagram] INSTAGRAM_MODE=simulado no se puede usar en producción');
  process.exit(1);
}

/** Instagram se prende cuando Meta aprueba la app de Halyon (INSTAGRAM_ACTIVO=si). */
export const instagramActivo = () => process.env.INSTAGRAM_ACTIVO === 'si';

/** Nombre y usuario de quien escribe (si Meta los da). */
export async function perfilDe(psid, pageAccessToken) {
  if (igSimulado()) return { name: null, username: `cliente_${String(psid).slice(-4)}` };
  try {
    const r = await fetch(`${API_BASE}/${encodeURIComponent(psid)}?fields=name,username&access_token=${encodeURIComponent(pageAccessToken)}`, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return {};
    const d = await r.json();
    return { name: d.name ?? null, username: d.username ?? null };
  } catch {
    return {};
  }
}

// ─── Send ───────────────────────────────────────────────────────────────────

/**
 * Manda un DM por Instagram. Si pasás `replyToMid`, el DM se envía como
 * respuesta al mensaje original (el destinatario lo ve citado).
 *
 * @param {object} args
 * @param {string} args.igUserId         ID de la business account de IG (el "from")
 * @param {string} args.pageAccessToken  Token de la page conectada a esa IG
 * @param {string} args.recipientId      PSID del destinatario (lo recibimos en webhooks)
 * @param {string} args.text             Texto a enviar
 * @param {string} [args.replyToMid]     mid del mensaje al que respondemos (quote)
 * @returns {Promise<{ok:boolean, messageId?:string, error?:string}>}
 */
export async function sendDm(args) {
  const { igUserId, pageAccessToken, recipientId, text, replyToMid } = args;
  if (!igUserId || !pageAccessToken || !recipientId || !text) {
    return { ok: false, error: 'Faltan args para sendDm' };
  }

  if (igSimulado()) return { ok: true, messageId: `sim-ig-${crypto.randomBytes(6).toString('hex')}` };

  const message = { text };
  if (replyToMid) {
    message.reply_to = { mid: replyToMid };
  }

  const r = await fetch(`${API_BASE}/${igUserId}/messages`, {
    method: 'POST',
    signal: AbortSignal.timeout(20_000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient:      { id: recipientId },
      message,
      messaging_type: 'RESPONSE',
      access_token:   pageAccessToken,
    }),
  });
  const data = await r.json();
  if (!r.ok) {
    return { ok: false, error: data?.error?.message || `HTTP ${r.status}` };
  }
  return { ok: true, messageId: data.message_id || data.mid || null };
}

// ─── Webhook signature ──────────────────────────────────────────────────────

/**
 * Verifica la firma X-Hub-Signature-256 de Meta usando APP_SECRET.
 * Meta firma con HMAC-SHA256 los bytes exactos del body.
 *
 * @returns {boolean}
 */
export function verifyWebhookSignature(rawBody, signature) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return false;
  if (!signature) return false;

  // Formato esperado: "sha256=<hex>"
  const provided = signature.replace(/^sha256=/, '');
  const computed = crypto
    .createHmac('sha256', secret)
    .update(rawBody, 'utf8')
    .digest('hex');

  // timingSafeEqual requiere mismo length
  if (provided.length !== computed.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(computed, 'hex'));
}

// ─── Webhook parsing ────────────────────────────────────────────────────────

/**
 * Toma un payload de webhook y devuelve la lista de mensajes parseados
 * (formato unificado, listo para guardar en `mensajes`).
 *
 * Soporta:
 *   - object: "instagram" (mensajes IG DM)
 *   - object: "page" + messaging[].message (también IG si la page está vinculada)
 *
 * @returns {Array<{
 *   provider:'instagram',
 *   mid: string,
 *   from_id: string,    // PSID del cliente
 *   to_id: string,      // IG business ID
 *   text: string,
 *   timestamp: number,  // ms
 *   isEcho: boolean,
 *   raw: object,
 * }>}
 */
export function parseWebhookPayload(payload) {
  const results = [];
  if (!payload || !Array.isArray(payload.entry)) return results;

  const objectType = payload.object;
  if (objectType !== 'instagram' && objectType !== 'page') return results;

  for (const entry of payload.entry) {
    const messaging = entry.messaging ?? [];
    for (const evt of messaging) {
      if (!evt.message) continue; // solo mensajes (no postbacks/reads)

      // Filtramos echos (mensajes que NOSOTROS mandamos, vienen de vuelta)
      const isEcho = Boolean(evt.message.is_echo);

      results.push({
        provider:  'instagram',
        mid:       evt.message.mid,
        from_id:   evt.sender?.id,
        to_id:     evt.recipient?.id,
        text:      evt.message.text || '',
        timestamp: evt.timestamp,
        isEcho,
        raw:       evt,
      });
    }
  }

  return results;
}
