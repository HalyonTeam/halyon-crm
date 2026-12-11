// CV-184: la empresa reacciona a un mensaje (corazón, OK, las clásicas) y la
// reacción sale de verdad por el canal (Zernio simulado: no sale nada real).
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const SECRETO = process.env.ZERNIO_WEBHOOK_SECRET;
const ACC = `accr${randomBytes(6).toString('hex')}`;
const TEL = '+5492494333444';
let ws;
let dueña;
let cuenta;
let conv;
let mensaje;
const wamid = `wamid.REAC${randomBytes(8).toString('hex')}`;

async function webhook(evento) {
  const base = await startApi();
  const cuerpo = JSON.stringify(evento);
  const r = await fetch(`${base}/webhooks/zernio`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-zernio-event-id': evento.id, 'x-zernio-signature': createHmac('sha256', SECRETO).update(cuerpo).digest('hex') },
    body: cuerpo,
  });
  const { esperarWebhooksZernio } = await import('../src/routes/zernio.js');
  await esperarWebhooksZernio();
  return r.status;
}

before(async () => {
  ws = await createWorkspace({ name: 'Reacciones' });
  [dueña] = ws.users;
  const id = randomUUID();
  const { data, error } = await db
    .from('cuentas_canal')
    .insert({ id, workspace_id: ws.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_cuenta_id: ACC, estado: 'conectada' })
    .select('*')
    .single();
  if (error) throw error;
  cuenta = data;
  const { _simularZernio } = await import('../src/lib/zernio.js');
  _simularZernio();
  assert.equal(
    await webhook({
      id: `evt_${randomBytes(6).toString('hex')}`,
      event: 'message.received',
      message: {
        id: randomBytes(12).toString('hex'),
        conversationId: 'zconvreac',
        platform: 'whatsapp',
        platformMessageId: wamid,
        direction: 'incoming',
        text: '¡Gracias por todo!',
        attachments: [],
        sender: { id: TEL.replace('+', ''), name: 'Carla', phoneNumber: TEL },
        sentAt: new Date().toISOString(),
        isRead: false,
      },
      conversation: { id: 'zconvreac', participantId: TEL.replace('+', ''), participantName: 'Carla' },
      account: { id: ACC, accountId: ACC, platform: 'whatsapp' },
      timestamp: new Date().toISOString(),
    }),
    200,
  );
  ({ data: conv } = await db.from('conversaciones').select('id').eq('workspace_id', ws.id).eq('cuenta', cuenta.clave).single());
  ({ data: mensaje } = await db.from('mensajes').select('id').eq('conversacion_id', conv.id).single());
});

after(async () => {
  await cleanup();
  await stopApi();
});

const reaccionesEnviadas = async () => {
  const { _enviadosSimulados } = await import('../src/lib/zernio.js');
  return _enviadosSimulados().filter((e) => e.reaccion);
};

describe('CV-184: reacciones', () => {
  it('reaccionar manda el emoji por Zernio y queda en el mensaje', async () => {
    const r = await call('POST', `/api/conversaciones/${conv.id}/mensajes/${mensaje.id}/reaccion`, { as: dueña, body: { emoji: '❤️' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const enviadas = await reaccionesEnviadas();
    assert.deepEqual(enviadas.at(-1), { reaccion: true, conversationId: 'zconvreac', messageId: wamid, emoji: '❤️', accountId: ACC });
    const { data } = await db.from('mensajes').select('reacciones').eq('id', mensaje.id).single();
    assert.deepEqual(data.reacciones, [{ de: 'outbound', emoji: '❤️' }]);
  });

  it('otra reacción reemplaza a la anterior, y sin emoji se saca', async () => {
    await call('POST', `/api/conversaciones/${conv.id}/mensajes/${mensaje.id}/reaccion`, { as: dueña, body: { emoji: '👍' } });
    let { data } = await db.from('mensajes').select('reacciones').eq('id', mensaje.id).single();
    assert.deepEqual(data.reacciones, [{ de: 'outbound', emoji: '👍' }]);
    const r = await call('POST', `/api/conversaciones/${conv.id}/mensajes/${mensaje.id}/reaccion`, { as: dueña, body: { emoji: null } });
    assert.equal(r.status, 200);
    assert.equal((await reaccionesEnviadas()).at(-1).emoji, null, 'se sacó en Zernio');
    ({ data } = await db.from('mensajes').select('reacciones').eq('id', mensaje.id).single());
    assert.deepEqual(data.reacciones, []);
  });

  it('la reacción del cliente se respeta al reaccionar la empresa', async () => {
    await db.from('mensajes').update({ reacciones: [{ de: 'inbound', emoji: '😂' }] }).eq('id', mensaje.id);
    await call('POST', `/api/conversaciones/${conv.id}/mensajes/${mensaje.id}/reaccion`, { as: dueña, body: { emoji: '🙏' } });
    const { data } = await db.from('mensajes').select('reacciones').eq('id', mensaje.id).single();
    assert.deepEqual(data.reacciones, [{ de: 'inbound', emoji: '😂' }, { de: 'outbound', emoji: '🙏' }]);
  });

  it('otra empresa no puede reaccionar a un mensaje ajeno', async () => {
    const otra = await createWorkspace({ name: 'Ajena' });
    const r = await call('POST', `/api/conversaciones/${conv.id}/mensajes/${mensaje.id}/reaccion`, { as: otra.users[0], body: { emoji: '❤️' } });
    assert.equal(r.status, 404);
  });

  it('un emoji vacío o demasiado largo no pasa', async () => {
    const r = await call('POST', `/api/conversaciones/${conv.id}/mensajes/${mensaje.id}/reaccion`, { as: dueña, body: { emoji: 'x'.repeat(40) } });
    assert.equal(r.status, 400);
  });

  it('en un comentario de Facebook, "Me gusta" sale por Zernio y se puede sacar', async () => {
    const id = randomUUID();
    const { error } = await db.from('cuentas_canal').insert({ id, workspace_id: ws.id, canal: 'facebook', nombre: 'Facebook', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_cuenta_id: `${ACC}fb`, estado: 'conectada' });
    if (error) throw error;
    const { data: c, error: e2 } = await db
      .from('comentarios')
      .insert({ workspace_id: ws.id, cuenta_id: id, plataforma: 'facebook', externo_id: `cm${randomBytes(5).toString('hex')}`, post_externo_id: 'post9', texto: '¡Qué lindo!' })
      .select('id, externo_id')
      .single();
    if (e2) throw e2;
    const r = await call('POST', `/api/comentarios/${c.id}/me-gusta`, { as: dueña, body: { gusta: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { _enviadosSimulados } = await import('../src/lib/zernio.js');
    assert.ok(_enviadosSimulados().some((e) => e.comentario && e.ruta === `/inbox/comments/post9/${c.externo_id}/like`), 'salió el me gusta');
    let { data } = await db.from('comentarios').select('me_gusta_at').eq('id', c.id).single();
    assert.ok(data.me_gusta_at);
    assert.equal((await call('POST', `/api/comentarios/${c.id}/me-gusta`, { as: dueña, body: { gusta: false } })).status, 200);
    ({ data } = await db.from('comentarios').select('me_gusta_at').eq('id', c.id).single());
    assert.equal(data.me_gusta_at, null);
  });
});
