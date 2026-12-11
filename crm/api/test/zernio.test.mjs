// WhatsApp por Zernio de punta a punta (fase 1 del plan de Zernio), con el
// Zernio simulado: webhooks firmados como los manda Zernio, respuestas desde el
// CRM, estados, cuentas que se cortan y un número que pasa de Kapso a Zernio
// sin perder la charla. No sale nada real.
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const SECRETO = process.env.ZERNIO_WEBHOOK_SECRET;
let ws;
let dueña;
let cuenta; // fila de cuentas_canal
const ACC = `acc${randomBytes(6).toString('hex')}`;
const PERFIL = `pf${randomBytes(6).toString('hex')}`;

async function webhook(evento, { firma = true } = {}) {
  const base = await startApi();
  const cuerpo = JSON.stringify(evento);
  const r = await fetch(`${base}/webhooks/zernio`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-zernio-event-id': evento.id,
      ...(firma ? { 'x-zernio-signature': createHmac('sha256', SECRETO).update(cuerpo).digest('hex') } : {}),
    },
    body: cuerpo,
  });
  const { esperarWebhooksZernio } = await import('../src/routes/zernio.js');
  await esperarWebhooksZernio();
  return r.status;
}

const wamid = () => `wamid.ZTEST${randomBytes(8).toString('hex')}`;

function recibido({ telefono = '+5492494111222', texto = 'Hola, ¿tienen turnos?', conversacion = 'zconv1', accountId = ACC, id = wamid(), extra = {} } = {}) {
  return {
    id: `evt_${randomBytes(6).toString('hex')}`,
    event: 'message.received',
    message: {
      id: randomBytes(12).toString('hex'),
      conversationId: conversacion,
      platform: 'whatsapp',
      platformMessageId: id,
      direction: 'incoming',
      text: texto,
      attachments: [],
      sender: { id: telefono.replace('+', ''), name: 'Carla Gómez', phoneNumber: telefono },
      sentAt: new Date().toISOString(),
      isRead: false,
      ...extra,
    },
    conversation: { id: conversacion, participantId: telefono.replace('+', ''), participantName: 'Carla Gómez' },
    account: { id: accountId, accountId, profileId: PERFIL, platform: 'whatsapp' },
    timestamp: new Date().toISOString(),
  };
}

async function charla(telefono = '+5492494111222') {
  const { data } = await db.from('conversaciones').select('*').eq('workspace_id', ws.id).eq('cuenta', cuenta.clave).eq('contacto_ref', telefono).maybeSingle();
  return data;
}

before(async () => {
  ws = await createWorkspace({ name: 'Zernio' });
  [dueña] = ws.users;
  const id = randomUUID();
  const { data, error } = await db
    .from('cuentas_canal')
    .insert({ id, workspace_id: ws.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: PERFIL, proveedor_cuenta_id: ACC, estado: 'conectada' })
    .select('*')
    .single();
  if (error) throw error;
  cuenta = data;
  const { _simularZernio } = await import('../src/lib/zernio.js');
  _simularZernio();
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('WhatsApp por Zernio', () => {
  it('sin firma válida no entra nada', async () => {
    assert.equal(await webhook(recibido(), { firma: false }), 401);
    const ev = recibido();
    const base = await startApi();
    const r = await fetch(`${base}/webhooks/zernio`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-zernio-signature': 'ab'.repeat(32) }, body: JSON.stringify(ev) });
    assert.equal(r.status, 401);
  });

  it('un mensaje entra a la charla de su cuenta, crea el contacto y guarda la conversación de Zernio', async () => {
    const ev = recibido();
    assert.equal(await webhook(ev), 200);
    const c = await charla();
    assert.ok(c, 'se armó la charla');
    assert.equal(c.externa_id, 'zconv1');
    assert.equal(c.ultimo_mensaje_texto, 'Hola, ¿tienen turnos?');
    const { data: m } = await db.from('mensajes').select('direction, waba_phone, external_id, status').eq('conversacion_id', c.id).single();
    assert.deepEqual(m, { direction: 'inbound', waba_phone: cuenta.clave, external_id: ev.message.platformMessageId, status: 'received' });
    const { data: contacto } = await db.from('contacts').select('name, phone').eq('workspace_id', ws.id).eq('phone', '+5492494111222').single();
    assert.equal(contacto.name, 'Carla Gómez');
    // El mismo evento otra vez (reintento de Zernio): no se duplica
    assert.equal(await webhook(ev), 200);
    const { count } = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', c.id);
    assert.equal(count, 1);
  });

  it('la respuesta desde el CRM sale por Zernio en esa conversación y queda su estado', async () => {
    const c = await charla();
    const r = await call('POST', `/api/conversaciones/${c.id}/mensajes`, { as: dueña, body: { texto: 'Sí, ¿qué día te queda bien?' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const { _enviadosSimulados } = await import('../src/lib/zernio.js');
    const enviado = _enviadosSimulados().at(-1);
    assert.equal(enviado.conversationId, 'zconv1');
    assert.equal(enviado.accountId, ACC);
    assert.equal(enviado.message, 'Sí, ¿qué día te queda bien?');
    const { data: salio } = await db.from('mensajes').select('external_id, status').eq('conversacion_id', c.id).eq('direction', 'outbound').single();
    assert.match(salio.external_id, /^wamid\./);

    // Zernio avisa que se leyó
    const estado = { id: `evt_${randomBytes(6).toString('hex')}`, event: 'message.read', message: { platformMessageId: salio.external_id, platform: 'whatsapp' }, account: { accountId: ACC, profileId: PERFIL }, statusAt: new Date().toISOString() };
    assert.equal(await webhook(estado), 200);
    const { data: leido } = await db.from('mensajes').select('status').eq('external_id', salio.external_id).single();
    assert.equal(leido.status, 'read');
  });

  it('lo que se contesta desde el celular (coexistencia) también queda en la charla', async () => {
    const ev = recibido({ id: wamid(), texto: 'Te escribo desde el celu' });
    ev.event = 'message.sent';
    ev.message.direction = 'outgoing';
    ev.message.source = 'whatsapp_business_app';
    ev.message.sender = { id: ACC, name: 'Mi negocio' };
    assert.equal(await webhook(ev), 200);
    const c = await charla();
    const { data: m } = await db.from('mensajes').select('direction, sent_by, contact_phone').eq('external_id', ev.message.platformMessageId).single();
    assert.deepEqual(m, { direction: 'outbound', sent_by: 'app', contact_phone: '+5492494111222' });
    assert.equal(c.ultimo_mensaje_texto, 'Te escribo desde el celu');
  });

  it('si la cuenta se corta sin querer, queda para reconectar y no se intenta mandar', async () => {
    const ev = { id: `evt_${randomBytes(6).toString('hex')}`, event: 'account.disconnected', account: { accountId: ACC, profileId: PERFIL, platform: 'whatsapp', username: '+5492494000000', disconnectionType: 'unintentional', reason: 'Token vencido' } };
    assert.equal(await webhook(ev), 200);
    const { data: fila } = await db.from('cuentas_canal').select('estado, datos').eq('id', cuenta.id).single();
    assert.equal(fila.estado, 'vencida');
    assert.equal(fila.datos.ultimo_error, 'Token vencido');
    // Y cuando vuelve a conectarse, sigue la misma cuenta
    const vuelve = { id: `evt_${randomBytes(6).toString('hex')}`, event: 'account.connected', account: { accountId: ACC, profileId: PERFIL, platform: 'whatsapp', username: '+5492494000000' } };
    assert.equal(await webhook(vuelve), 200);
    const { data: otra } = await db.from('cuentas_canal').select('estado').eq('id', cuenta.id).single();
    assert.equal(otra.estado, 'conectada');
  });
});
