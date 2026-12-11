// CV-190 · variantes del producto (talle, tamaño): cada una con su precio,
// stock y código; se eligen en el pedido, la tienda y el agente, y el stock se
// descuenta por variante.
process.env.ZERNIO_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let dueña;
let remera;
let s;
let m;

before(async () => {
  w = await createWorkspace({
    name: 'Tienda variantes',
    members: [{ role: 'owner' }],
    extra: { plantillas: ['ventas'], config: { pedidos: { usar: true, web: true, entrega: { retiro: true } } } },
  });
  [dueña] = w.users;
});

after(async () => {
  await cleanup();
  await stopApi();
});

const variante = async (id) => (await db.from('product_variantes').select('stock, deleted_at').eq('id', id).single()).data;

describe('CV-190 · variantes', () => {
  it('se cargan con el producto, con su precio, stock y código', async () => {
    const r = await call('POST', '/api/products', {
      as: dueña,
      body: { name: 'Remera lisa', precio: 15000, variantes_titulo: 'Talle', variantes: [{ nombre: 'S', stock: 2, sku: 'REM-S' }, { nombre: 'M', stock: 5, sku: 'REM-M' }, { nombre: 'XL', precio: 17000, stock: 1, sku: 'REM-XL' }] },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    remera = r.body.product;
    assert.equal(remera.variantes.length, 3);
    assert.equal(remera.variantes_titulo, 'Talle');
    [s, m] = remera.variantes;
    assert.equal(remera.variantes[2].precio, 17000);
  });

  it('dos variantes con el mismo nombre no pasan; cambiar la lista saca las que faltan', async () => {
    assert.equal((await call('PATCH', `/api/products/${remera.id}`, { as: dueña, body: { variantes: [{ nombre: 'S' }, { nombre: 's' }] } })).status, 400);
    const r = await call('PATCH', `/api/products/${remera.id}`, { as: dueña, body: { variantes: [{ id: s.id, nombre: 'S', stock: 2, sku: 'REM-S' }, { id: m.id, nombre: 'M', stock: 5, sku: 'REM-M' }, { nombre: 'L', stock: 0, sku: 'REM-L' }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.product.variantes.map((v) => v.nombre), ['S', 'M', 'L']);
    assert.ok((await db.from('product_variantes').select('deleted_at').eq('sku', 'REM-XL').maybeSingle()).data === null, 'la XL se sacó (y liberó su código)');
  });

  it('el pedido pide elegir la variante, y con ella usa su nombre, precio y descuenta su stock', async () => {
    const sin = await call('POST', '/api/pedidos', { as: dueña, body: { entrega: 'retiro', avisar: false, items: [{ product_id: remera.id, cantidad: 1 }] } });
    assert.equal(sin.status, 400);
    assert.match(sin.body.error, /Elegí el talle de "Remera lisa"/);
    const r = await call('POST', '/api/pedidos', { as: dueña, body: { entrega: 'retiro', avisar: false, items: [{ product_id: remera.id, variante_id: m.id, cantidad: 2 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.pedido.items[0].nombre, 'Remera lisa (M)');
    assert.equal(r.body.pedido.items[0].variante_id, m.id);
    assert.equal(Number(r.body.pedido.total), 30000);
    assert.equal((await variante(m.id)).stock, 3, 'entró confirmado: descontó 2 de la M');
    const c = await call('POST', `/api/pedidos/${r.body.pedido.id}/estado`, { as: dueña, body: { estado: 'cancelado', avisar: false } });
    assert.equal(c.status, 200);
    assert.equal((await variante(m.id)).stock, 5, 'cancelado: volvió');
  });

  it('la tienda muestra las variantes y no deja pedir la que no tiene stock', async () => {
    const slug = (await db.from('workspaces').select('slug').eq('id', w.id).single()).data.slug;
    const t = await call('GET', `/api/public/tienda/${slug}`);
    const p = t.body.productos.find((x) => x.id === remera.id);
    assert.equal(p.variantes_titulo, 'Talle');
    assert.deepEqual(p.variantes.map((v) => [v.nombre, v.sin_stock]), [['S', false], ['M', false], ['L', true]]);
    const l = p.variantes.find((v) => v.nombre === 'L');
    const mal = await call('POST', `/api/public/tienda/${slug}/pedido`, { body: { nombre: 'Ana', telefono: '2494 333111', entrega: 'retiro', items: [{ product_id: remera.id, variante_id: l.id, cantidad: 1 }] } });
    assert.equal(mal.status, 409);
    assert.match(mal.body.error, /\(L\) se quedó sin stock/);
    const ok = await call('POST', `/api/public/tienda/${slug}/pedido`, { body: { nombre: 'Ana', telefono: '2494 333111', entrega: 'retiro', items: [{ product_id: remera.id, variante_id: s.id, cantidad: 1 }] } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
  });

  it('el agente ve las variantes en el catálogo y las usa al tomar el pedido', async () => {
    const { ejecutarPedidos } = await import('../src/services/pedidos-agente.js');
    const { data: ws } = await db.from('workspaces').select('*').eq('id', w.id).single();
    const cat = await ejecutarPedidos('ver_catalogo', {}, { ws: w.id, w: ws });
    const p = cat.productos.find((x) => x.id === remera.id);
    assert.equal(p.variantes.que_se_elige, 'Talle');
    assert.ok(p.variantes.opciones.find((v) => v.nombre === 'L').sin_stock);
    const { data: contacto } = await db.from('contacts').insert({ workspace_id: w.id, name: 'Beto', phone: '+5492494333222', module_key: 'sales' }).select('id, name, phone').single();
    const sinElegir = await ejecutarPedidos('tomar_pedido', { items: [{ producto_id: remera.id, cantidad: 1 }], entrega: 'retiro' }, { ws: w.id, w: ws, conv: null, contacto });
    assert.equal(sinElegir.ok, false);
    assert.match(sinElegir.error, /Elegí el talle/);
    const r = await ejecutarPedidos('tomar_pedido', { items: [{ producto_id: remera.id, variante_id: m.id, cantidad: 1 }], entrega: 'retiro' }, { ws: w.id, w: ws, conv: null, contacto });
    assert.equal(r.ok, true, JSON.stringify(r));
  });
});
