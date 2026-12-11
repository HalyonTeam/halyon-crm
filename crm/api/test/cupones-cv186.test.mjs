// CV-186 · cupones de descuento: porcentaje o monto, mínimo, vencimiento,
// topes y clientes elegidos. El uso se marca en la base junto con el pedido:
// nunca se cuenta dos veces, ni con dos ventas al mismo tiempo.
process.env.ZERNIO_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let dueña;
let vendedor;
let ana;
let beto;
let pizza;

before(async () => {
  w = await createWorkspace({
    name: 'Almacén cupones',
    members: [{ role: 'owner' }, { role: 'vendedor' }],
    extra: { plantillas: ['ventas'], config: { pedidos: { usar: true, web: true, entrega: { retiro: true, envio: true, costo_envio: 1000 } } } },
  });
  [dueña, vendedor] = w.users;
  const { data: cs } = await db
    .from('contacts')
    .insert([
      { workspace_id: w.id, name: 'Ana', phone: '+5492494111001', module_key: 'sales' },
      { workspace_id: w.id, name: 'Beto', phone: '+5492494111002', module_key: 'sales' },
    ])
    .select('id, name');
  ana = cs.find((c) => c.name === 'Ana').id;
  beto = cs.find((c) => c.name === 'Beto').id;
  const { data: p } = await db.from('products').insert({ workspace_id: w.id, name: 'Pizza', precio: 10000, moneda: 'ARS' }).select('id').single();
  pizza = p.id;
});

after(async () => {
  await cleanup();
  await stopApi();
});

const venta = (extra = {}) => ({ entrega: 'retiro', origen: 'mostrador', estado: 'entregado', pagado: true, pago_forma: 'efectivo', avisar: false, items: [{ product_id: pizza, cantidad: 2 }], ...extra });
const cupon = async (id) => (await db.from('cupones').select('usos').eq('id', id).single()).data;
const pedidos = async () => (await db.from('pedidos').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).is('deleted_at', null)).count;

describe('CV-186 · cupones', () => {
  let diez;

  it('solo el dueño o un admin crea cupones; el código queda en mayúsculas y no se repite', async () => {
    assert.equal((await call('POST', '/api/cupones', { as: vendedor, body: { codigo: 'nope', tipo: 'monto', valor: 100 } })).status, 403);
    const r = await call('POST', '/api/cupones', { as: dueña, body: { codigo: 'promo10', tipo: 'porcentaje', valor: 10, minimo: 5000 } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.cupon.codigo, 'PROMO10');
    diez = r.body.cupon;
    assert.equal((await call('POST', '/api/cupones', { as: dueña, body: { codigo: 'PROMO10', tipo: 'monto', valor: 100 } })).status, 409);
    assert.equal((await call('POST', '/api/cupones', { as: dueña, body: { codigo: 'MAL', tipo: 'porcentaje', valor: 150 } })).status, 400, 'más de 100 %');
  });

  it('la vista previa dice cuánto descuenta, sin usarlo', async () => {
    const r = await call('GET', '/api/cupones/revisar?codigo=promo10&subtotal=20000', { as: vendedor });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.ok, r.body.descuento], [true, 2000]);
    const bajo = await call('GET', '/api/cupones/revisar?codigo=PROMO10&subtotal=1000', { as: vendedor });
    assert.equal(bajo.body.ok, false);
    assert.match(bajo.body.error, /llegar/);
    assert.equal((await cupon(diez.id)).usos, 0);
  });

  it('la venta con cupón descuenta en el pedido y anota el uso', async () => {
    const r = await call('POST', '/api/pedidos', { as: vendedor, body: venta({ cupon: 'promo10' }) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(Number(r.body.pedido.subtotal), 20000);
    assert.equal(Number(r.body.pedido.cupon_descuento), 2000);
    assert.equal(Number(r.body.pedido.total), 18000);
    assert.equal(r.body.pedido.cupon_codigo, 'PROMO10');
    assert.equal((await cupon(diez.id)).usos, 1);
  });

  it('un cupón que no vale no deja el pedido a medias', async () => {
    const antes = await pedidos();
    const r = await call('POST', '/api/pedidos', { as: vendedor, body: venta({ cupon: 'NOEXISTE' }) });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'cupon_no_existe');
    assert.equal(await pedidos(), antes);
  });

  it('tope por cliente y clientes elegidos', async () => {
    const r = await call('POST', '/api/cupones', { as: dueña, body: { codigo: 'SOLOANA', tipo: 'monto', valor: 3000, para: 'elegidos', clientes: [ana], tope_por_cliente: 1 } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.cupon.clientes.length, 1);
    const deBeto = await call('POST', '/api/pedidos', { as: vendedor, body: venta({ contact_id: beto, cupon: 'SOLOANA' }) });
    assert.equal(deBeto.body.code, 'cupon_no_es_para_vos');
    const sinCliente = await call('POST', '/api/pedidos', { as: vendedor, body: venta({ cupon: 'SOLOANA' }) });
    assert.equal(sinCliente.body.code, 'cupon_sin_cliente');
    const deAna = await call('POST', '/api/pedidos', { as: vendedor, body: venta({ contact_id: ana, cupon: 'SOLOANA' }) });
    assert.equal(deAna.status, 201, JSON.stringify(deAna.body));
    assert.equal(Number(deAna.body.pedido.total), 17000);
    const otraVez = await call('POST', '/api/pedidos', { as: vendedor, body: venta({ contact_id: ana, cupon: 'SOLOANA' }) });
    assert.equal(otraVez.body.code, 'cupon_ya_usado');
    // Si el pedido se cancela, el cupón vuelve a estar disponible
    const c = await call('POST', `/api/pedidos/${deAna.body.pedido.id}/estado`, { as: dueña, body: { estado: 'cancelado', avisar: false } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal((await cupon(r.body.cupon.id)).usos, 0);
    assert.equal((await call('POST', '/api/pedidos', { as: vendedor, body: venta({ contact_id: ana, cupon: 'SOLOANA' }) })).status, 201);
  });

  it('dos ventas al mismo tiempo con un cupón de un solo uso: solo una lo usa', async () => {
    const r = await call('POST', '/api/cupones', { as: dueña, body: { codigo: 'UNAVEZ', tipo: 'monto', valor: 500, tope_usos: 1 } });
    const [a, b] = await Promise.all([call('POST', '/api/pedidos', { as: vendedor, body: venta({ cupon: 'UNAVEZ' }) }), call('POST', '/api/pedidos', { as: vendedor, body: venta({ cupon: 'UNAVEZ' }) })]);
    assert.deepEqual([a.status, b.status].sort(), [201, 400]);
    assert.equal((await cupon(r.body.cupon.id)).usos, 1);
    const { count } = await db.from('cupon_usos').select('id', { count: 'exact', head: true }).eq('cupon_id', r.body.cupon.id);
    assert.equal(count, 1);
  });

  it('vencido o pausado no vale', async () => {
    const r = await call('POST', '/api/cupones', { as: dueña, body: { codigo: 'VIEJO', tipo: 'monto', valor: 500, vence_at: new Date(Date.now() - 86400000).toISOString() } });
    assert.equal((await call('POST', '/api/pedidos', { as: vendedor, body: venta({ cupon: 'VIEJO' }) })).body.code, 'cupon_vencido');
    await call('PATCH', `/api/cupones/${r.body.cupon.id}`, { as: dueña, body: { vence_at: null, activo: false } });
    assert.equal((await call('POST', '/api/pedidos', { as: vendedor, body: venta({ cupon: 'VIEJO' }) })).body.code, 'cupon_apagado');
  });

  it('en la tienda web: se ve el descuento y el pedido sale con el cupón (sobre los productos, no el envío)', async () => {
    const slug = (await db.from('workspaces').select('slug').eq('id', w.id).single()).data.slug;
    const pre = await call('POST', `/api/public/tienda/${slug}/cupon`, { body: { codigo: 'promo10', subtotal: 20000 } });
    assert.equal(pre.status, 200, JSON.stringify(pre.body));
    assert.equal(pre.body.descuento, 2000);
    const r = await call('POST', `/api/public/tienda/${slug}/pedido`, { body: { nombre: 'Cami Web', telefono: '2494 555666', entrega: 'envio', direccion: 'Rivadavia 100', cupon: 'PROMO10', items: [{ product_id: pizza, cantidad: 2 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const { data: p } = await db.from('pedidos').select('subtotal, costo_envio, cupon_descuento, total').eq('token', r.body.pedido.token).single();
    assert.deepEqual([Number(p.subtotal), Number(p.costo_envio), Number(p.cupon_descuento), Number(p.total)], [20000, 1000, 2000, 19000]);
    const mal = await call('POST', `/api/public/tienda/${slug}/pedido`, { body: { nombre: 'Cami Web', telefono: '2494 555666', entrega: 'retiro', cupon: 'NADA', items: [{ product_id: pizza, cantidad: 1 }] } });
    assert.equal(mal.status, 400);
    assert.match(mal.body.error, /no existe/);
  });

  it('en la tienda, "una vez por cliente": la vista previa no mira el teléfono (auditoría 14/10) y al pedir no lo usa quien ya lo usó', async () => {
    const slug = (await db.from('workspaces').select('slug').eq('id', w.id).single()).data.slug;
    await call('POST', '/api/cupones', { as: dueña, body: { codigo: 'UNOXCLIENTE', tipo: 'monto', valor: 1000, tope_por_cliente: 1 } });
    const nuevo = await call('POST', `/api/public/tienda/${slug}/cupon`, { body: { codigo: 'UNOXCLIENTE', subtotal: 10000, telefono: '2494 999000' } });
    assert.equal(nuevo.body.ok, true, JSON.stringify(nuevo.body));
    await call('POST', '/api/pedidos', { as: vendedor, body: venta({ contact_id: beto, cupon: 'UNOXCLIENTE' }) });
    const usado = await call('POST', `/api/public/tienda/${slug}/cupon`, { body: { codigo: 'UNOXCLIENTE', subtotal: 10000, telefono: '+5492494111002' } });
    assert.deepEqual(usado.body, nuevo.body, 'la vista previa no dice si ese teléfono ya lo usó');
  });
});

