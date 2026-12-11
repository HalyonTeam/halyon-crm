// Ayudante de pruebas: una cuenta de WhatsApp por Zernio (simulado) y un
// mensaje que entra por su webhook firmado, como lo manda Zernio.
// Antes estas pruebas usaban Kapso, el proveedor anterior.
process.env.ZERNIO_MODE = 'simulado';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { db, startApi } from './helpers.mjs';

/**
 * Conecta una cuenta de WhatsApp por Zernio a la empresa y, si se pide, le
 * prende el bot. Devuelve la fila de cuentas_canal (con su `clave`).
 */
export async function cuentaZernio(workspaceId, { bot = false } = {}) {
  const id = randomUUID();
  const cuentaId = `acc${randomBytes(6).toString('hex')}`;
  const { data, error } = await db
    .from('cuentas_canal')
    .insert({ id, workspace_id: workspaceId, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: `pf${randomBytes(6).toString('hex')}`, proveedor_cuenta_id: cuentaId, estado: 'conectada' })
    .select('*')
    .single();
  if (error) throw error;
  if (bot) {
    const { error: e2 } = await db.from('ai_settings').insert({ workspace_id: workspaceId, module_key: 'sales', auto_reply_per_waba: { [data.clave]: true }, preferred_provider: 'openai', provider_chain: ['openai'] });
    if (e2) throw e2;
  }
  const { _simularZernio } = await import('../src/lib/zernio.js');
  _simularZernio();
  return data;
}

/** Un mensaje de texto que entra por el webhook de Zernio. `from` va sin "+" (ej. 5492494111001). */
export async function mensajeZernio(cuenta, from, texto, { perfil = 'Cliente' } = {}) {
  const base = await startApi();
  const telefono = `+${String(from).replace(/^\+/, '')}`;
  const conversacion = `zconv${from}`;
  const ev = {
    id: `evt_${randomBytes(6).toString('hex')}`,
    event: 'message.received',
    message: {
      id: randomBytes(12).toString('hex'),
      conversationId: conversacion,
      platform: 'whatsapp',
      platformMessageId: `wamid.ZTEST${randomBytes(8).toString('hex')}`,
      direction: 'incoming',
      text: texto,
      attachments: [],
      sender: { id: telefono.slice(1), name: perfil, phoneNumber: telefono },
      sentAt: new Date().toISOString(),
      isRead: false,
    },
    conversation: { id: conversacion, participantId: telefono.slice(1), participantName: perfil },
    account: { id: cuenta.proveedor_cuenta_id, accountId: cuenta.proveedor_cuenta_id, profileId: cuenta.proveedor_perfil_id, platform: 'whatsapp' },
    timestamp: new Date().toISOString(),
  };
  const cuerpo = JSON.stringify(ev);
  const r = await fetch(`${base}/webhooks/zernio`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-zernio-event-id': ev.id, 'x-zernio-signature': createHmac('sha256', process.env.ZERNIO_WEBHOOK_SECRET).update(cuerpo).digest('hex') },
    body: cuerpo,
  });
  const { esperarWebhooksZernio } = await import('../src/routes/zernio.js');
  await esperarWebhooksZernio();
  return r.status;
}
