// CV-186 · la fidelidad y las gift cards en un comercio con Pedidos (se usan
// en el POS). Sin Pedidos ni Turnos, siguen cerradas.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let sin;
let cliente;

before(async () => {
  w = await createWorkspace({ name: 'Almacén CV186', extra: { plantillas: ['ventas'], config: { pedidos: { usar: true, caja: true }, fidelidad: { activa: true, tipo: 'sellos', meta: 5, premio: 'Un frasco de miel' } } } });
  sin = await createWorkspace({ name: 'Agencia CV186', extra: { plantillas: ['ventas'], config: { fidelidad: { activa: true } } } });
  const { data } = await db.from('contacts').insert({ workspace_id: w.id, name: 'Rosa', phone: '+5492494000999' }).select('id').single();
  cliente = data.id;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-186 · fidelidad en el POS de un comercio', () => {
  it('al cobrar se suma un sello a la tarjeta del cliente', async () => {
    const r = await call('POST', `/api/turnos/fidelidad/cliente/${cliente}/sumar`, { as: w.users[0], body: { sin_turno: true, motivo: 'Compra #1' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.tarjeta.saldo, 1);
    assert.equal(r.body.tarjeta.faltan, 4);
  });
  it('una gift card nueva se encuentra por su código y se descuenta', async () => {
    const g = await call('POST', '/api/turnos/fidelidad/gift-cards', { as: w.users[0], body: { monto: 10000 } });
    assert.equal(g.status, 201, JSON.stringify(g.body));
    const b = await call('GET', `/api/turnos/fidelidad/gift-cards/buscar?codigo=${encodeURIComponent(g.body.gift_card.codigo)}`, { as: w.users[0] });
    assert.equal(b.status, 200, JSON.stringify(b.body));
    const u = await call('POST', `/api/turnos/fidelidad/gift-cards/${g.body.gift_card.id}/usar`, { as: w.users[0], body: { monto: 4000, operacion: crypto.randomUUID() } });
    assert.equal(u.status, 200, JSON.stringify(u.body));
    assert.equal(Number(u.body.gift_card.saldo), 6000);
  });
  it('sin Pedidos ni Turnos sigue cerrada', async () => {
    assert.equal((await call('GET', '/api/turnos/fidelidad', { as: sin.users[0] })).status, 403);
  });
});
