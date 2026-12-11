// CV-170 · etapa 2: la tienda o el menú web. Solo con la tienda prendida; el
// pedido entra a Pedidos con el control de siempre y el cliente queda en Contactos.
process.env.ZERNIO_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let apagada;
let pizza;
let agotada;

before(async () => {
  w = await createWorkspace({ name: 'Pizzería web CV170', extra: { plantillas: ['ventas'], config: { pedidos: { usar: true, web: true, entrega: { retiro: true, envio: true, costo_envio: 800 }, pagos: { alias: 'pizza.web' } } } } });
  apagada = await createWorkspace({ name: 'Sin tienda CV170', extra: { plantillas: ['ventas'], config: { pedidos: { usar: true } } } });
  const { data } = await db
    .from('products')
    .insert([
      { workspace_id: w.id, name: 'Pizza muzzarella', precio: 9000, moneda: 'ARS' },
      { workspace_id: w.id, name: 'Fainá', precio: 2000, moneda: 'ARS', stock: 0 },
      { workspace_id: w.id, name: 'Torta a pedido', precio: null, moneda: 'ARS' },
    ])
    .select('id, name');
  pizza = data.find((p) => p.name.startsWith('Pizza')).id;
  agotada = data.find((p) => p.name === 'Fainá').id;
});

after(async () => {
  await cleanup();
  await stopApi();
});

const slugDe = async (x) => (await db.from('workspaces').select('slug').eq('id', x.id).single()).data.slug;

describe('CV-170 · tienda web', () => {
  it('sin la tienda prendida no hay página; con ella, el catálogo con precio', async () => {
    assert.equal((await call('GET', `/api/public/tienda/${await slugDe(apagada)}`)).status, 404);
    const r = await call('GET', `/api/public/tienda/${await slugDe(w)}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.productos.length, 2, 'sin los "a consultar"');
    assert.equal(r.body.productos.find((p) => p.id === agotada).sin_stock, true);
    assert.equal(r.body.tienda.entrega.costo_envio, 800);
    assert.equal((await call('GET', `/api/public/negocio/${await slugDe(w)}`)).body.tipo, 'tienda');
  });

  it('el cliente manda un envío: entra confirmado, con el total y queda en Contactos', async () => {
    const r = await call('POST', `/api/public/tienda/${await slugDe(w)}/pedido`, { body: { nombre: 'Lucas Díaz', telefono: '2494 123456', entrega: 'envio', direccion: 'Pinto 800', pago: 'transferencia', nota: 'Tocar timbre 2', items: [{ product_id: pizza, cantidad: 2 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.pedido.confirmado, true);
    assert.equal(r.body.pedido.total, '$ 18.800');
    assert.equal(r.body.pedido.alias, 'pizza.web');
    const { data: p } = await db.from('pedidos').select('*, contact:contacts(name, phone)').eq('token', r.body.pedido.token).single();
    assert.equal(p.origen, 'web');
    assert.equal(p.tomado_por, 'web');
    assert.equal(p.contact.name, 'Lucas Díaz');
    assert.match(p.notas, /timbre/);
    assert.ok(p.avisos.confirmado, 'intentó avisarle por WhatsApp');
  });

  it('etapa 4: con zonas, el envío cuesta lo de su zona y la zona es obligatoria', async () => {
    const { data: ww } = await db.from('workspaces').select('config').eq('id', w.id).single();
    await db.from('workspaces').update({ config: { ...ww.config, pedidos: { ...ww.config.pedidos, entrega: { ...ww.config.pedidos.entrega, zonas: [{ nombre: 'Centro', costo: 500 }, { nombre: 'Afuera', costo: 2000 }] } } } }).eq('id', w.id);
    const slug = await slugDe(w);
    const r = await call('GET', `/api/public/tienda/${slug}`);
    assert.equal(r.body.tienda.entrega.zonas.length, 2);
    assert.equal((await call('POST', `/api/public/tienda/${slug}/pedido`, { body: { nombre: 'Zona Sin', telefono: '2494987654', entrega: 'envio', direccion: 'Calle 1', items: [{ product_id: pizza, cantidad: 1 }] } })).status, 400);
    const ok = await call('POST', `/api/public/tienda/${slug}/pedido`, { body: { nombre: 'Zona Con', telefono: '2494987654', entrega: 'envio', direccion: 'Calle 1', zona: 'afuera', items: [{ product_id: pizza, cantidad: 1 }] } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.pedido.total, '$ 11.000');
    const { data: p } = await db.from('pedidos').select('zona_envio, costo_envio').eq('token', ok.body.pedido.token).single();
    assert.equal(p.zona_envio, 'Afuera');
  });

  it('Tu tienda: el color propio se ve en la tienda; vacío vuelve al de la marca; uno mal escrito no entra (CV-208)', async () => {
    const { data: ww } = await db.from('workspaces').select('slug, brand_color').eq('id', w.id).single();
    const duena = w.users[0];
    const g = await call('PUT', '/api/propiedades/pagina', { as: duena, body: { color: '#1E6B52' } });
    assert.equal(g.status, 200, JSON.stringify(g.body));
    assert.equal(g.body.pagina.color, '#1E6B52');
    assert.equal((await call('GET', `/api/public/tienda/${ww.slug}`)).body.empresa.color, '#1E6B52');
    assert.equal((await call('PUT', '/api/propiedades/pagina', { as: duena, body: { color: 'rojo' } })).status, 400);
    await call('PUT', '/api/propiedades/pagina', { as: duena, body: { color: '' } });
    assert.equal((await call('GET', `/api/public/tienda/${ww.slug}`)).body.empresa.color, ww.brand_color);
  });

  it('valida: sin stock, sin dirección, teléfono corto, trampa para robots', async () => {
    const slug = await slugDe(w);
    assert.equal((await call('POST', `/api/public/tienda/${slug}/pedido`, { body: { nombre: 'Ana', telefono: '2494123456', entrega: 'retiro', items: [{ product_id: agotada, cantidad: 1 }] } })).status, 409);
    assert.equal((await call('POST', `/api/public/tienda/${slug}/pedido`, { body: { nombre: 'Ana', telefono: '2494123456', entrega: 'envio', items: [{ product_id: pizza, cantidad: 1 }] } })).status, 400);
    assert.equal((await call('POST', `/api/public/tienda/${slug}/pedido`, { body: { nombre: 'Ana', telefono: '123456', entrega: 'retiro', items: [{ product_id: pizza, cantidad: 1 }] } })).status, 400);
    const robot = await call('POST', `/api/public/tienda/${slug}/pedido`, { body: { nombre: 'Bot', telefono: '2494123456', entrega: 'retiro', sitio: 'x', items: [{ product_id: pizza, cantidad: 1 }] } });
    assert.equal(robot.body.pedido, null);
  });
});
