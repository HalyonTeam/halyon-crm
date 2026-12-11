// CV-170 · etapa 3: la caja. Venta de mostrador cobrada en el momento, mesas
// con su cuenta abierta, cobrar la cuenta y el cierre del día por forma de pago.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let otra;
let pizza;
let mesa1;

before(async () => {
  w = await createWorkspace({ name: 'Resto caja CV170', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['ventas'], config: { pedidos: { usar: true, caja: true, entrega: { retiro: true, mesa: true } } } } });
  otra = await createWorkspace({ name: 'Otra caja CV170', extra: { plantillas: ['ventas'], config: { pedidos: { usar: true } } } });
  const { data } = await db.from('products').insert({ workspace_id: w.id, name: 'Pizza', precio: 10000, moneda: 'ARS' }).select('id').single();
  pizza = data.id;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-170 · caja', () => {
  it('cuántas mesas: el dueño las arma; un vendedor no', async () => {
    assert.equal((await call('PUT', '/api/pedidos/mesas', { as: w.users[1], body: { cantidad: 4 } })).status, 403);
    const r = await call('PUT', '/api/pedidos/mesas', { as: w.users[0], body: { cantidad: 4 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.mesas.map((m) => m.nombre), ['Mesa 1', 'Mesa 2', 'Mesa 3', 'Mesa 4']);
    mesa1 = r.body.mesas[0].id;
  });

  it('una venta de mostrador entra entregada y cobrada', async () => {
    const r = await call('POST', '/api/pedidos', { as: w.users[1], body: { estado: 'entregado', pagado: true, pago_forma: 'efectivo', items: [{ product_id: pizza, cantidad: 1 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.pedido.estado, 'entregado');
    assert.ok(r.body.pedido.pagado_at);
  });

  it('la cuenta de una mesa: abierta, suma y se cobra', async () => {
    const a = await call('POST', '/api/pedidos', { as: w.users[1], body: { entrega: 'mesa', mesa_id: mesa1, items: [{ product_id: pizza, cantidad: 2 }] } });
    assert.equal(a.status, 201, JSON.stringify(a.body));
    assert.equal(a.body.pedido.mesa.name, 'Mesa 1');
    const m = await call('GET', '/api/pedidos/mesas', { as: w.users[1] });
    assert.equal(m.body.mesas[0].total, 20000);
    assert.equal((await call('PUT', '/api/pedidos/mesas', { as: w.users[0], body: { cantidad: 0 } })).status, 409, 'con la cuenta abierta no se saca');
    const c = await call('POST', `/api/pedidos/${a.body.pedido.id}/cobrar`, { as: w.users[1], body: { pago_forma: 'tarjeta' } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.pedido.estado, 'entregado');
    assert.equal(c.body.pedido.pagado, true);
    assert.equal((await call('GET', '/api/pedidos/mesas', { as: w.users[1] })).body.mesas[0].total, 0);
  });

  it('una mesa de otra empresa no vale', async () => {
    assert.equal((await call('POST', '/api/pedidos', { as: otra.users[0], body: { entrega: 'mesa', mesa_id: mesa1, items: [{ nombre: 'X', cantidad: 1, precio: 1 }] } })).status, 404);
  });

  it('etapa 4: el stock se descuenta al confirmar, sigue los cambios y vuelve al cancelar', async () => {
    const { data: q } = await db.from('products').insert({ workspace_id: w.id, name: 'Queso', precio: 1000, moneda: 'ARS', stock: 10 }).select('id').single();
    const stock = async () => (await db.from('products').select('stock').eq('id', q.id).single()).data.stock;
    const nuevo = await call('POST', '/api/pedidos', { as: w.users[0], body: { estado: 'nuevo', items: [{ product_id: q.id, cantidad: 3 }] } });
    assert.equal(await stock(), 10, 'en Nuevo todavía no se descuenta');
    await call('POST', `/api/pedidos/${nuevo.body.pedido.id}/estado`, { as: w.users[0], body: { estado: 'confirmado' } });
    assert.equal(await stock(), 7);
    await call('POST', `/api/pedidos/${nuevo.body.pedido.id}/estado`, { as: w.users[0], body: { estado: 'preparando' } });
    assert.equal(await stock(), 7, 'no se descuenta dos veces');
    await call('PATCH', `/api/pedidos/${nuevo.body.pedido.id}`, { as: w.users[0], body: { items: [{ product_id: q.id, cantidad: 5 }] } });
    assert.equal(await stock(), 5, 'cambiar la cantidad mueve el stock');
    await call('POST', `/api/pedidos/${nuevo.body.pedido.id}/estado`, { as: w.users[0], body: { estado: 'cancelado' } });
    assert.equal(await stock(), 10, 'al cancelar vuelve');
    // Lo vendido en la caja también descuenta
    await call('POST', '/api/pedidos', { as: w.users[0], body: { estado: 'entregado', pagado: true, pago_forma: 'efectivo', items: [{ product_id: q.id, cantidad: 2 }] } });
    assert.equal(await stock(), 8);
  });

  it('el cierre del día suma lo cobrado por forma de pago', async () => {
    const r = await call('GET', '/api/pedidos/cierre', { as: w.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.cobrado, 32000);
    assert.equal(r.body.por_forma.efectivo, 12000);
    assert.equal(r.body.por_forma.tarjeta, 20000);
    assert.equal(r.body.ventas, 3);
  });
});
