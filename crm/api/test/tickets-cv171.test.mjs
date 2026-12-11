// CV-171 · tickets de ayuda: el cliente abre uno y ve en qué está; Halyon lo
// responde desde Super Admin y a quien lo abrió le llega el aviso.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.RECORDATORIOS = 'off';
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
let w;
let otra;
let id;

before(async () => {
  w = await createWorkspace({ name: 'Tickets CV171', members: [{ role: 'owner' }, { role: 'vendedor' }, { role: 'vendedor' }] });
  otra = await createWorkspace({ name: 'Otra CV171', members: [{ role: 'owner' }] });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-171 · tickets de ayuda', () => {
  it('un vendedor abre un ticket y lo ve; otro vendedor no, el dueño sí', async () => {
    const r = await call('POST', '/api/ayuda/tickets', { as: w.users[1], body: { asunto: 'No me llegan los mensajes', texto: 'Desde ayer no entra nada de WhatsApp', pantalla: '/crm/chats' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    id = r.body.ticket.id;
    assert.equal(r.body.ticket.estado, 'abierto');
    assert.equal((await call('GET', `/api/ayuda/tickets/${id}`, { as: w.users[1] })).body.mensajes.length, 1);
    assert.equal((await call('GET', `/api/ayuda/tickets/${id}`, { as: w.users[2] })).status, 404);
    assert.equal((await call('GET', '/api/ayuda/tickets', { as: w.users[0] })).body.tickets.length, 1);
    assert.equal((await call('GET', `/api/ayuda/tickets/${id}`, { as: otra.users[0] })).status, 404, 'otra empresa no lo ve');
  });

  it('Halyon lo ve en Super Admin, responde y al cliente le llega el aviso', async () => {
    assert.equal((await call('GET', '/api/super/tickets', { as: w.users[0] })).status, 403);
    const lista = await call('GET', '/api/super/tickets?estado=abierto', { as: maxi });
    assert.equal(lista.status, 200, JSON.stringify(lista.body));
    assert.ok(lista.body.tickets.some((t) => t.id === id));
    const r = await call('POST', `/api/super/tickets/${id}/mensajes`, { as: maxi, body: { texto: 'Ya lo revisamos: reconectá el número desde Canales.' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.estado, 'respondido');
    const { data: avisos } = await db.from('notificaciones').select('tipo, para').eq('workspace_id', w.id).eq('tipo', 'ticket');
    assert.equal(avisos[0].para, w.users[1].memberId);
  });

  it('el cliente responde (vuelve a abierto) y lo da por resuelto', async () => {
    const r = await call('POST', `/api/ayuda/tickets/${id}/mensajes`, { as: w.users[1], body: { texto: 'Sigue igual' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.estado, 'abierto');
    assert.equal(r.body.mensajes.length, 3);
    assert.equal((await call('POST', `/api/ayuda/tickets/${id}/resuelto`, { as: w.users[1] })).body.estado, 'resuelto');
  });
});
