// CV-175: un solo embudo. Con "Cada consulta nueva entra sola" prendido, el
// primer mensaje de alguien crea su oportunidad en la primera etapa, con el
// canal y la charla; no se duplica; apagado no entra nada solo.
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const SECRETO = process.env.ZERNIO_WEBHOOK_SECRET;
const ACC = `acce${randomBytes(6).toString('hex')}`;
let ws;
let dueña;
let vendedor;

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

function recibido(telefono, texto = 'Hola, ¿precio?') {
  const conversacion = `zc${telefono.slice(-6)}`;
  return {
    id: `evt_${randomBytes(6).toString('hex')}`,
    event: 'message.received',
    message: {
      id: randomBytes(12).toString('hex'),
      conversationId: conversacion,
      platform: 'whatsapp',
      platformMessageId: `wamid.EMB${randomBytes(8).toString('hex')}`,
      direction: 'incoming',
      text: texto,
      attachments: [],
      sender: { id: telefono.replace('+', ''), name: 'Marta Ruiz', phoneNumber: telefono },
      sentAt: new Date().toISOString(),
      isRead: false,
    },
    conversation: { id: conversacion, participantId: telefono.replace('+', ''), participantName: 'Marta Ruiz' },
    account: { id: ACC, accountId: ACC, platform: 'whatsapp' },
    timestamp: new Date().toISOString(),
  };
}

const oportunidades = async () => (await db.from('leads').select('id, stage, channel, conversacion_id, contact_id, title').eq('workspace_id', ws.id).is('deleted_at', null)).data ?? [];

before(async () => {
  ws = await createWorkspace({ name: 'Embudo único', members: [{ role: 'owner' }, { role: 'vendedor' }] });
  [dueña, vendedor] = ws.users;
  const id = randomUUID();
  const { error } = await db.from('cuentas_canal').insert({ id, workspace_id: ws.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_cuenta_id: ACC, estado: 'conectada' });
  if (error) throw error;
  const { _simularZernio } = await import('../src/lib/zernio.js');
  _simularZernio();
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-175: un solo embudo', () => {
  it('viene prendido y la consulta nueva entra sola, con su canal y su charla', async () => {
    const w = await call('GET', '/api/workspace', { as: dueña });
    assert.equal((w.body.workspace ?? w.body).embudo_auto?.activo, true);
    assert.equal(await webhook(recibido('+5492494700001')), 200);
    const [o, ...resto] = await oportunidades();
    assert.equal(resto.length, 0);
    assert.equal(o.channel, 'whatsapp');
    assert.equal(o.stage, 'nuevo');
    assert.ok(o.conversacion_id, 'sabe de qué charla vino');
    assert.ok(o.contact_id);
    assert.match(o.title, /Consulta por WhatsApp/);
    const lista = await call('GET', '/api/leads', { as: dueña });
    assert.equal(lista.status, 200);
    const fila = (lista.body.leads ?? lista.body.data ?? []).find((x) => x.id === o.id);
    assert.equal(fila?.conversacion_id, o.conversacion_id, 'la lista trae la charla para "Ver chat"');
  });

  it('otro mensaje de la misma persona no crea otra oportunidad', async () => {
    assert.equal(await webhook(recibido('+5492494700001', '¿Y envíos?')), 200);
    assert.equal((await oportunidades()).length, 1);
  });

  it('solo el dueño o un admin lo apaga; apagado no entra nada solo', async () => {
    assert.equal((await call('PUT', '/api/embudo/entrada', { as: vendedor, body: { activo: false } })).status, 403);
    const r = await call('PUT', '/api/embudo/entrada', { as: dueña, body: { activo: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await webhook(recibido('+5492494700002')), 200);
    assert.equal((await oportunidades()).length, 1, 'no se creó otra');
    await call('PUT', '/api/embudo/entrada', { as: dueña, body: { activo: true } });
    assert.equal(await webhook(recibido('+5492494700003')), 200);
    assert.equal((await oportunidades()).length, 2, 'prendido de nuevo, entra');
  });
});

describe('CV-191: con Pedidos, el Embudo viene apagado', () => {
  it('con Pedidos no usa el Embudo ni entran consultas solas, y se puede prender', async () => {
    const otra = await createWorkspace({ name: 'Almacén CV-191', members: [{ role: 'owner' }] });
    const [d] = otra.users;
    const { data: w } = await db.from('workspaces').select('config').eq('id', otra.id).single();
    await db.from('workspaces').update({ config: { ...(w.config ?? {}), pedidos: { usar: true } } }).eq('id', otra.id);
    let r = await call('GET', '/api/workspace', { as: d });
    let ws2 = r.body.workspace ?? r.body;
    assert.equal(ws2.embudo_usar, false);
    assert.equal(ws2.embudo_auto?.activo, false);
    assert.equal((await call('PUT', '/api/embudo/usar', { as: d, body: { usar: true } })).status, 200);
    r = await call('GET', '/api/workspace', { as: d });
    ws2 = r.body.workspace ?? r.body;
    assert.equal(ws2.embudo_usar, true);
    assert.equal(ws2.embudo_auto?.activo, true);
  });

  it('los pedidos de un cliente se piden con límite y un id inválido no rompe', async () => {
    const otra = await createWorkspace({ name: 'Almacén lista', members: [{ role: 'owner' }] });
    const [d] = otra.users;
    const { data: w } = await db.from('workspaces').select('config').eq('id', otra.id).single();
    await db.from('workspaces').update({ config: { ...(w.config ?? {}), pedidos: { usar: true } } }).eq('id', otra.id);
    assert.equal((await call('GET', '/api/pedidos?contact_id=no-es-un-id', { as: d })).status, 400);
    const r = await call('GET', `/api/pedidos?contact_id=${randomUUID()}&limite=6`, { as: d });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.pedidos, []);
  });
});

