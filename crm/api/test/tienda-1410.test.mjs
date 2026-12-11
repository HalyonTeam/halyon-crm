// Auditoría de seguridad del 14/10, tienda web (sin login ni pago):
//  - un pedido grande sobre productos con stock no se lleva el stock solo: lo
//    confirma una persona;
//  - la vista previa del cupón no dice nada de la persona del teléfono;
//  - la página del pedido muestra el nombre que escribió quien pidió, no el
//    que el negocio tiene guardado para ese teléfono.
process.env.ZERNIO_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let slug;
let vela;
let mate;
let victima;

before(async () => {
  w = await createWorkspace({ name: 'Tienda 14-10', extra: { plantillas: ['ventas'], config: { pedidos: { usar: true, web: true, entrega: { retiro: true } } } } });
  slug = (await db.from('workspaces').select('slug').eq('id', w.id).single()).data.slug;
  const { data } = await db
    .from('products')
    .insert([
      { workspace_id: w.id, name: 'Vela', precio: 1000, moneda: 'ARS', stock: 30 },
      { workspace_id: w.id, name: 'Mate', precio: 5000, moneda: 'ARS', stock: 8 },
    ])
    .select('id, name');
  vela = data.find((p) => p.name === 'Vela').id;
  mate = data.find((p) => p.name === 'Mate').id;
  ({ data: victima } = await db.from('contacts').insert({ workspace_id: w.id, name: 'Valentina Víctima', phone: '+5492494111111' }).select('id').single());
  const { data: c } = await db.from('cupones').insert({ workspace_id: w.id, codigo: 'VIP10', tipo: 'porcentaje', valor: 10, para: 'elegidos' }).select('id').single();
  await db.from('cupon_clientes').insert({ cupon_id: c.id, contact_id: victima.id, workspace_id: w.id });
});

after(async () => {
  await cleanup();
  await stopApi();
});

const pedir = (items, extra = {}) => call('POST', `/api/public/tienda/${slug}/pedido`, { body: { nombre: 'Comprador Web', telefono: '2494 222333', entrega: 'retiro', items, ...extra }, headers: { 'x-forwarded-for': `10.14.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` } });
const stock = async (id) => (await db.from('products').select('stock').eq('id', id).single()).data.stock;

describe('pedidos web grandes', () => {
  it('uno chico se confirma solo, como siempre', async () => {
    const r = await pedir([{ product_id: vela, cantidad: 2 }]);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.pedido.confirmado, true);
    assert.equal(await stock(vela), 28);
  });

  it('más de 10 de un producto con stock: espera a una persona y no toca el stock', async () => {
    const r = await pedir([{ product_id: vela, cantidad: 11 }]);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.pedido.confirmado, false);
    assert.equal(await stock(vela), 28);
  });

  it('muchos pedidos chicos del mismo teléfono en el día: desde el cuarto, los revisa una persona', async () => {
    const telefono = '2494 777888';
    for (let i = 0; i < 3; i++) assert.equal((await pedir([{ product_id: vela, cantidad: 1 }], { telefono })).body.pedido.confirmado, true, `el ${i + 1}°`);
    const cuarto = await pedir([{ product_id: vela, cantidad: 1 }], { telefono });
    assert.equal(cuarto.status, 201, JSON.stringify(cuarto.body));
    assert.equal(cuarto.body.pedido.confirmado, false);
  });

  it('más de la mitad de lo que queda, también', async () => {
    const r = await pedir([{ product_id: mate, cantidad: 5 }]);
    assert.equal(r.body.pedido.confirmado, false);
    assert.equal(await stock(mate), 8);
  });
});

describe('cupón y página del pedido', () => {
  it('la vista previa del cupón contesta lo mismo con cualquier teléfono', async () => {
    const respuestas = [];
    for (const telefono of [null, '2494 999888', '2494 11-1111']) {
      const r = await call('POST', `/api/public/tienda/${slug}/cupon`, { body: { codigo: 'VIP10', subtotal: 10000, telefono }, headers: { 'x-forwarded-for': '10.14.1.1' } });
      assert.equal(r.status, 200);
      respuestas.push(JSON.stringify(r.body));
    }
    assert.equal(new Set(respuestas).size, 1, respuestas.join(' | '));
  });

  it('con el teléfono de otra persona, la página muestra el nombre que escribió quien pidió', async () => {
    const r = await pedir([{ product_id: vela, cantidad: 1 }], { nombre: 'Atacante Anónimo', telefono: '2494 11-1111' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const p = await call('GET', `/api/public/pedido/${r.body.pedido.token}`);
    assert.equal(p.status, 200);
    assert.equal(p.body.pedido.nombre, 'Atacante');
    assert.ok(!JSON.stringify(p.body).includes('Valentina'));
  });
});
