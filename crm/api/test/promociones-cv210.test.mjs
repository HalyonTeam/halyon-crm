// CV-210 (13/10) · Promos automáticas: se aplican solas en el POS, la tienda y
// los pedidos. Porcentaje, "lleva X paga Y" y precio especial; para todo,
// productos o categorías; con días, horario y fechas. A cada producto, la que
// más le conviene al cliente (no se suman). La cuenta la hace la API.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { calcularPromos, promoVigente, momentoArgentina, canalDelPedido } = await import('../src/services/promociones.js');

let w;
let sin;
let duena;
let vende;
let empanada;
let pizza;
let gaseosa;
let bebidas;

before(async () => {
  w = await createWorkspace({ name: 'Rotiseria Promos', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['ventas'], config: { pedidos: { usar: true, web: true, caja: true } } } });
  [duena, vende] = w.users;
  sin = await createWorkspace({ name: 'Sin pedidos Promos', extra: { plantillas: ['ventas'] } });
  const { data: cat } = await db.from('product_categories').insert({ workspace_id: w.id, name: 'Bebidas' }).select('id').single();
  bebidas = cat.id;
  const { data } = await db
    .from('products')
    .insert([
      { workspace_id: w.id, name: 'Empanada', precio: 1000, moneda: 'ARS' },
      { workspace_id: w.id, name: 'Pizza', precio: 9000, moneda: 'ARS' },
      { workspace_id: w.id, name: 'Gaseosa', precio: 2000, moneda: 'ARS', category_id: bebidas },
    ])
    .select('id, name');
  empanada = data.find((p) => p.name === 'Empanada').id;
  pizza = data.find((p) => p.name === 'Pizza').id;
  gaseosa = data.find((p) => p.name === 'Gaseosa').id;
});

after(async () => {
  await db.from('promociones').delete().eq('workspace_id', w.id);
  await cleanup();
  await stopApi();
});

describe('CV-210 · la cuenta', () => {
  const r = (product_id, cantidad, precio) => ({ product_id, cantidad, precio });

  it('2x1, porcentaje y precio especial; a cada producto, la que más descuenta', () => {
    const promos = [
      { id: 'a', nombre: '2x1 empanadas', tipo: 'nxm', lleva: 2, paga: 1, alcance: 'productos', product_ids: ['e'] },
      { id: 'b', nombre: '10% en todo', tipo: 'porcentaje', valor: 10, alcance: 'todo' },
      { id: 'c', nombre: 'Pizza a 7000', tipo: 'precio', valor: 7000, alcance: 'productos', product_ids: ['p'] },
    ];
    const x = calcularPromos([r('e', 5, 1000), r('p', 1, 9000), r('g', 1, 2000)], promos);
    // Empanadas: 2x1 de 5 = 2 gratis (2000) gana al 10 % (500); pizza: 2000 gana al 900; gaseosa: 10 % = 200
    assert.equal(x.descuento, 4200);
    assert.deepEqual(x.detalle.map((d) => [d.id, d.descuento]).sort(), [['a', 2000], ['b', 200], ['c', 2000]]);
  });

  it('el 2x1 regala las unidades más baratas (variantes con precios distintos)', () => {
    const promos = [{ id: 'a', nombre: '3x2', tipo: 'nxm', lleva: 3, paga: 2, alcance: 'todo' }];
    assert.equal(calcularPromos([r('e', 2, 1500), r('e', 1, 1000)], promos).descuento, 1000);
  });

  it('por categoría', () => {
    const promos = [{ id: 'b', nombre: '20% bebidas', tipo: 'porcentaje', valor: 20, alcance: 'categorias', category_ids: ['beb'] }];
    const cats = new Map([['g', 'beb']]);
    assert.equal(calcularPromos([r('g', 2, 2000), r('p', 1, 9000)], promos, cats).descuento, 800);
  });

  it('días, horario (también el que pasa la medianoche) y fechas, en la hora de Argentina', () => {
    // Martes 13/10/2026 19:30 en Argentina = 22:30 UTC
    const martes = new Date('2026-10-13T22:30:00Z');
    assert.deepEqual(momentoArgentina(martes), { dia: 2, fecha: '2026-10-13', hora: '19:30' });
    const happy = { activa: true, hora_desde: '18:00', hora_hasta: '20:00' };
    assert.equal(promoVigente(happy, { ahora: martes }), true);
    assert.equal(promoVigente({ ...happy, hora_desde: '20:00', hora_hasta: '23:00' }, { ahora: martes }), false);
    assert.equal(promoVigente({ activa: true, hora_desde: '19:00', hora_hasta: '02:00' }, { ahora: martes }), true, 'pasa la medianoche');
    assert.equal(promoVigente({ activa: true, dias: [5, 6] }, { ahora: martes }), false, 'solo viernes y sábado');
    assert.equal(promoVigente({ activa: true, hasta: '2026-10-12' }, { ahora: martes }), false, 'ya terminó');
    assert.equal(promoVigente({ activa: true, canales: ['tienda'] }, { ahora: martes, canal: 'pos' }), false, 'solo en la tienda');
    assert.equal(promoVigente({ activa: false }, { ahora: martes }), false);
  });

  it('el canal sale del pedido', () => {
    assert.equal(canalDelPedido({ origen: 'web' }), 'tienda');
    assert.equal(canalDelPedido({ origen: 'mostrador' }), 'pos');
    assert.equal(canalDelPedido({ origen: 'whatsapp', entrega: 'mesa' }), 'pos');
    assert.equal(canalDelPedido({ origen: 'whatsapp' }), 'pedidos');
  });
});

describe('CV-210 · en la API', () => {
  it('solo con Pedidos; la arma el dueño (no un vendedor); valida lo que no tiene sentido', async () => {
    assert.equal((await call('GET', '/api/promociones', { as: sin.users[0] })).status, 403);
    assert.equal((await call('POST', '/api/promociones', { as: vende, body: { nombre: '2x1', tipo: 'nxm', lleva: 2, paga: 1 } })).status, 403);
    assert.equal((await call('POST', '/api/promociones', { as: duena, body: { nombre: 'Mal', tipo: 'nxm', lleva: 2, paga: 2 } })).status, 400);
    assert.equal((await call('POST', '/api/promociones', { as: duena, body: { nombre: 'Mal', tipo: 'porcentaje', valor: 150 } })).status, 400);
    assert.equal((await call('POST', '/api/promociones', { as: duena, body: { nombre: 'Mal', tipo: 'porcentaje', valor: 10, alcance: 'productos' } })).status, 400, 'sin productos');
    const otra = await createWorkspace({ name: 'Ajena Promos', extra: { plantillas: ['ventas'], config: { pedidos: { usar: true } } } });
    const { data: ajeno } = await db.from('products').insert({ workspace_id: otra.id, name: 'Ajeno', precio: 1 }).select('id').single();
    assert.equal((await call('POST', '/api/promociones', { as: duena, body: { nombre: 'Ajena', tipo: 'porcentaje', valor: 10, alcance: 'productos', product_ids: [ajeno.id] } })).status, 400, 'un producto de otra empresa');
  });

  it('el POS cobra con el 2x1 aplicado solo y el pedido guarda la promo', async () => {
    const c = await call('POST', '/api/promociones', { as: duena, body: { nombre: '2x1 en empanadas', tipo: 'nxm', lleva: 2, paga: 1, alcance: 'productos', product_ids: [empanada] } });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.equal(c.body.promocion.etiqueta, '2x1');
    const v = await call('POST', '/api/promociones/calcular', { as: vende, body: { items: [{ product_id: empanada, cantidad: 4 }, { product_id: pizza, cantidad: 1 }] } });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.equal(v.body.descuento, 2000);
    const r = await call('POST', '/api/pedidos', { as: vende, body: { origen: 'mostrador', entrega: 'retiro', estado: 'entregado', pagado: true, pago_forma: 'efectivo', items: [{ product_id: empanada, cantidad: 4 }, { product_id: pizza, cantidad: 1 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const { data: p } = await db.from('pedidos').select('subtotal, descuento, total, promo_descuento, promos').eq('id', r.body.pedido.id).single();
    assert.equal(Number(p.subtotal), 13000);
    assert.equal(Number(p.promo_descuento), 2000);
    assert.equal(Number(p.descuento), 2000);
    assert.equal(Number(p.total), 11000);
    assert.equal(p.promos[0].nombre, '2x1 en empanadas');
  });

  it('al cambiar los productos del pedido, la promo se vuelve a calcular (y la gift card de la caja se respeta)', async () => {
    const r = await call('POST', '/api/pedidos', { as: vende, body: { origen: 'mostrador', entrega: 'retiro', descuento: 500, items: [{ product_id: empanada, cantidad: 2 }] } });
    const id = r.body.pedido.id;
    let { data: p } = await db.from('pedidos').select('descuento, total, promo_descuento').eq('id', id).single();
    assert.deepEqual([Number(p.promo_descuento), Number(p.descuento), Number(p.total)], [1000, 1500, 500], '1000 de la promo + 500 de la gift card');
    const e = await call('PATCH', `/api/pedidos/${id}`, { as: vende, body: { items: [{ product_id: empanada, cantidad: 6 }] } });
    assert.equal(e.status, 200, JSON.stringify(e.body));
    ({ data: p } = await db.from('pedidos').select('descuento, total, promo_descuento').eq('id', id).single());
    assert.deepEqual([Number(p.promo_descuento), Number(p.descuento), Number(p.total)], [3000, 3500, 2500]);
  });

  it('una promo solo para la tienda no vale en la caja; la tienda la calcula sin login', async () => {
    await call('POST', '/api/promociones', { as: duena, body: { nombre: '20% en bebidas', tipo: 'porcentaje', valor: 20, alcance: 'categorias', category_ids: [bebidas], canales: ['tienda'] } });
    const pos = await call('POST', '/api/promociones/calcular', { as: vende, body: { items: [{ product_id: gaseosa, cantidad: 2 }] } });
    assert.equal(pos.body.descuento, 0);
    const { data: ws } = await db.from('workspaces').select('slug').eq('id', w.id).single();
    const web = await call('POST', `/api/public/tienda/${ws.slug}/promos`, { body: { items: [{ product_id: gaseosa, cantidad: 2 }] } });
    assert.equal(web.status, 200, JSON.stringify(web.body));
    assert.equal(web.body.descuento, 800);
    // La tienda muestra la etiqueta de la promo en cada producto que alcanza
    const tienda = await call('GET', `/api/public/tienda/${ws.slug}`);
    assert.equal(tienda.status, 200, JSON.stringify(tienda.body));
    assert.equal(tienda.body.productos.find((x) => x.id === gaseosa).promo, '20% off');
    assert.equal((await call('POST', '/api/public/tienda/no-existe-promo/promos', { body: { items: [{ product_id: gaseosa, cantidad: 1 }] } })).status, 404);
  });

  it('pausada o borrada, no se aplica; la lista dice si vale ahora', async () => {
    const l = await call('GET', '/api/promociones', { as: duena });
    const dosx1 = l.body.promociones.find((p) => p.nombre === '2x1 en empanadas');
    assert.equal(dosx1.vale_ahora, true);
    assert.equal((await call('PATCH', `/api/promociones/${dosx1.id}`, { as: duena, body: { activa: false } })).status, 200);
    assert.equal((await call('POST', '/api/promociones/calcular', { as: vende, body: { items: [{ product_id: empanada, cantidad: 4 }] } })).body.descuento, 0);
    assert.equal((await call('DELETE', `/api/promociones/${dosx1.id}`, { as: duena })).status, 200);
    assert.ok(!(await call('GET', '/api/promociones', { as: duena })).body.promociones.some((p) => p.id === dosx1.id));
  });
});
