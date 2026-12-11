// CV-170 · Pedidos, etapa 1: el pedido con renglones, total que se calcula
// solo, entrega, forma de pago anotada, estados y ajustes.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let sin;
let otra;
let empanada;
let pizza;
let id;

before(async () => {
  w = await createWorkspace({ name: 'Rotisería CV170', members: [{ role: 'owner' }, { role: 'vendedor' }, { role: 'viewer' }], extra: { plantillas: ['ventas'], config: { pedidos: { usar: true, entrega: { envio: true, costo_envio: 1500 } } } } });
  sin = await createWorkspace({ name: 'Sin pedidos CV170', extra: { plantillas: ['ventas'] } });
  otra = await createWorkspace({ name: 'Otra CV170', extra: { plantillas: ['ventas'], config: { pedidos: { usar: true } } } });
  const { data } = await db
    .from('products')
    .insert([
      { workspace_id: w.id, name: 'Empanada de carne', precio: 1200, moneda: 'ARS' },
      { workspace_id: w.id, name: 'Pizza muzzarella', precio: 9000, moneda: 'ARS' },
    ])
    .select('id, name');
  empanada = data.find((p) => p.name.startsWith('Empanada')).id;
  pizza = data.find((p) => p.name.startsWith('Pizza')).id;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-170 · Pedidos', () => {
  it('sin Pedidos prendido no anda', async () => {
    assert.equal((await call('GET', '/api/pedidos', { as: sin.users[0] })).status, 403);
    const ws = (await call('GET', '/api/workspace', { as: sin.users[0] })).body.workspace;
    assert.equal(ws.pedidos.usar, false);
  });

  it('un vendedor carga un envío: precios del catálogo, total con el envío y el cliente queda en Contactos', async () => {
    const r = await call('POST', '/api/pedidos', {
      as: w.users[1],
      body: {
        cliente_nombre: 'Juan Pérez',
        cliente_telefono: '2494 555-123',
        origen: 'whatsapp',
        entrega: 'envio',
        direccion: 'San Martín 450',
        pago_forma: 'efectivo',
        items: [
          { product_id: empanada, cantidad: 12 },
          { product_id: pizza, cantidad: 1, nota: 'bien cocida' },
        ],
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const p = r.body.pedido;
    id = p.id;
    assert.equal(p.numero, 1);
    assert.equal(p.estado, 'confirmado', 'lo carga una persona: entra confirmado');
    assert.equal(p.subtotal, 12 * 1200 + 9000);
    assert.equal(p.costo_envio, 1500);
    assert.equal(p.total, 12 * 1200 + 9000 + 1500);
    assert.equal(p.items.length, 2);
    assert.equal(p.items[0].nombre, 'Empanada de carne');
    assert.equal(p.items[1].nota, 'bien cocida');
    assert.ok(p.contact_id, 'quedó vinculado a un contacto');
    assert.equal(p.cliente_telefono, '+5492494555123');
    assert.ok(p.token.length >= 20);
  });

  it('el número sigue dentro de cada empresa', async () => {
    const r = await call('POST', '/api/pedidos', { as: w.users[0], body: { items: [{ nombre: 'Gaseosa', cantidad: 2, precio: 2000 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.pedido.numero, 2);
    assert.equal(r.body.pedido.total, 4000);
    assert.equal(r.body.pedido.entrega, 'retiro');
    const o = await call('POST', '/api/pedidos', { as: otra.users[0], body: { items: [{ nombre: 'Algo', cantidad: 1, precio: 10 }] } });
    assert.equal(o.body.pedido.numero, 1);
  });

  it('valida: sin productos, envío sin dirección, producto de otra empresa, sin precio', async () => {
    assert.equal((await call('POST', '/api/pedidos', { as: w.users[0], body: { items: [] } })).status, 400);
    assert.equal((await call('POST', '/api/pedidos', { as: w.users[0], body: { entrega: 'envio', items: [{ product_id: pizza, cantidad: 1 }] } })).status, 400);
    assert.equal((await call('POST', '/api/pedidos', { as: otra.users[0], body: { items: [{ product_id: pizza, cantidad: 1 }] } })).status, 400);
    assert.equal((await call('POST', '/api/pedidos', { as: w.users[0], body: { items: [{ nombre: 'Sin precio', cantidad: 1 }] } })).status, 400);
    assert.equal((await call('POST', '/api/pedidos', { as: w.users[2], body: { items: [{ product_id: pizza, cantidad: 1 }] } })).status, 403, 'solo lectura no carga');
  });

  it('cambiar los renglones recalcula el total; pasar a retiro saca el envío', async () => {
    const r = await call('PATCH', `/api/pedidos/${id}`, { as: w.users[1], body: { entrega: 'retiro', items: [{ product_id: pizza, cantidad: 2 }], descuento: 1000 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.pedido.total, 2 * 9000 - 1000);
    assert.equal(r.body.pedido.costo_envio, 0);
    assert.equal(r.body.pedido.direccion, null);
    assert.equal(r.body.pedido.items.length, 1);
  });

  it('estados: "En camino" solo con envío; entregado no deja cambiar los productos', async () => {
    assert.equal((await call('POST', `/api/pedidos/${id}/estado`, { as: w.users[1], body: { estado: 'en_camino' } })).status, 400);
    const r = await call('POST', `/api/pedidos/${id}/estado`, { as: w.users[1], body: { estado: 'preparando' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.pedido.estado, 'preparando');
    const e = await call('POST', `/api/pedidos/${id}/estado`, { as: w.users[1], body: { estado: 'entregado' } });
    assert.ok(e.body.pedido.entregado_at);
    assert.equal((await call('PATCH', `/api/pedidos/${id}`, { as: w.users[1], body: { items: [{ product_id: pizza, cantidad: 1 }] } })).status, 409);
    // Lo pagado sí se puede marcar después
    assert.equal((await call('PATCH', `/api/pedidos/${id}`, { as: w.users[1], body: { pagado: true } })).body.pedido.pagado, true);
  });

  it('otra empresa no lo ve; la lista trae los estados y la configuración', async () => {
    assert.equal((await call('GET', `/api/pedidos/${id}`, { as: otra.users[0] })).status, 404);
    const l = await call('GET', '/api/pedidos', { as: w.users[2] });
    assert.equal(l.status, 200);
    assert.equal(l.body.pedidos.length, 2);
    assert.ok(l.body.estados.some((e) => e.id === 'en_camino'));
    assert.equal(l.body.config.entrega.costo_envio, 1500);
  });

  it('ajustes: el dueño los cambia; un vendedor solo puede pausar', async () => {
    assert.equal((await call('PUT', '/api/pedidos/ajustes', { as: w.users[1], body: { confirmar_solos: false } })).status, 403);
    const p = await call('PUT', '/api/pedidos/ajustes', { as: w.users[1], body: { pausados: true } });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.config.pausados, true);
    const r = await call('PUT', '/api/pedidos/ajustes', { as: w.users[0], body: { tope: 50000, pagos: { alias: 'rotiseria.mp' } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.config.tope, 50000);
    assert.equal(r.body.config.pagos.alias, 'rotiseria.mp');
    assert.equal(r.body.config.entrega.costo_envio, 1500, 'lo que no se manda queda como estaba');
    assert.equal((await call('PUT', '/api/pedidos/ajustes', { as: w.users[0], body: { entrega: { retiro: false, envio: false } } })).status, 400);
  });

  it('avisos: al avanzar se intenta avisar (sin WhatsApp conectado no sale y se explica); volver atrás no avisa', async () => {
    const c = await call('POST', '/api/pedidos', { as: w.users[0], body: { cliente_nombre: 'Ana', cliente_telefono: '2494111222', origen: 'whatsapp', notas: 'secreto del equipo', items: [{ product_id: pizza, cantidad: 1 }] } });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.equal(c.body.aviso?.enviado, false, 'entró confirmado por WhatsApp: intentó avisar');
    assert.equal(c.body.aviso.motivo, 'sin_whatsapp');
    assert.ok(c.body.pedido.avisos.confirmado);
    const otro = c.body.pedido;
    const l = await call('POST', `/api/pedidos/${otro.id}/estado`, { as: w.users[0], body: { estado: 'listo' } });
    assert.ok(l.body.aviso, 'listo para retirar avisa');
    const atras = await call('POST', `/api/pedidos/${otro.id}/estado`, { as: w.users[0], body: { estado: 'preparando' } });
    assert.equal(atras.body.aviso, null);
    const m = await call('POST', '/api/pedidos', { as: w.users[0], body: { items: [{ product_id: pizza, cantidad: 1 }] } });
    assert.equal(m.body.aviso, null, 'en el mostrador no se avisa');

    // El link del cliente: sin notas del equipo ni teléfonos
    const pub = await call('GET', `/api/public/pedido/${otro.token}`);
    assert.equal(pub.status, 200, JSON.stringify(pub.body));
    assert.equal(pub.body.pedido.numero, otro.numero);
    assert.equal(pub.body.pedido.nombre, 'Ana');
    assert.ok(pub.body.pedido.pasos.some((x) => x.nombre === 'Listo para retirar'));
    assert.ok(!JSON.stringify(pub.body).includes('secreto'));
    assert.ok(!JSON.stringify(pub.body).includes('2494111222'));
    assert.equal((await call('GET', '/api/public/pedido/noexiste1234567890')).status, 404);
  });

  it('los textos de los avisos se cambian y vuelven al de siempre con un texto vacío', async () => {
    const r = await call('PUT', '/api/pedidos/ajustes', { as: w.users[0], body: { avisos: { preparando: { activo: true, texto: 'Ya va, {nombre}!' } } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.config.avisos.preparando.activo, true);
    assert.equal(r.body.config.avisos.preparando.texto, 'Ya va, {nombre}!');
    const v = await call('PUT', '/api/pedidos/ajustes', { as: w.users[0], body: { avisos: { preparando: { texto: '' } } } });
    assert.ok(v.body.config.avisos.preparando.texto.startsWith('Hola {nombre}'));
    assert.equal(v.body.config.avisos.preparando.activo, true);
  });

  it('borrar: solo dueños y administradores', async () => {
    assert.equal((await call('DELETE', `/api/pedidos/${id}`, { as: w.users[1] })).status, 403);
    assert.equal((await call('DELETE', `/api/pedidos/${id}`, { as: w.users[0] })).status, 200);
    assert.equal((await call('GET', `/api/pedidos/${id}`, { as: w.users[0] })).status, 404);
  });
});

describe('CV-170 · etapa 4: opciones del producto', () => {
  let pizzaCon;
  it('el producto guarda sus opciones limpias y rechaza las mal armadas', async () => {
    const mal = await call('POST', '/api/products', { as: w.users[0], body: { name: 'Mala', precio: 100, opciones: [{ nombre: 'Tamaño', opciones: [] }] } });
    assert.equal(mal.status, 400);
    const r = await call('POST', '/api/products', {
      as: w.users[0],
      body: {
        name: 'Pizza con opciones',
        precio: 8000,
        opciones: [
          { nombre: 'Tamaño', tipo: 'una', obligatoria: true, opciones: [{ nombre: 'Chica', precio: 0 }, { nombre: 'Grande', precio: 3000 }] },
          { nombre: 'Agregados', tipo: 'varias', max: 2, opciones: [{ nombre: 'Huevo', precio: 500 }, { nombre: 'Jamón', precio: 900 }, { nombre: 'Aceitunas', precio: 0 }] },
        ],
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    pizzaCon = r.body.product.id;
    assert.equal(r.body.product.opciones.length, 2);
  });

  it('el precio suma las opciones; falta la obligatoria o se pasa del máximo: no', async () => {
    const r = await call('POST', '/api/pedidos', { as: w.users[0], body: { items: [{ product_id: pizzaCon, cantidad: 2, opciones: [{ grupo: 'tamaño', opcion: 'grande' }, { grupo: 'Agregados', opcion: 'Huevo' }] }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.pedido.items[0].precio, 11500);
    assert.equal(r.body.pedido.total, 23000);
    assert.deepEqual(r.body.pedido.items[0].opciones.map((o) => o.opcion), ['Grande', 'Huevo']);
    assert.equal((await call('POST', '/api/pedidos', { as: w.users[0], body: { items: [{ product_id: pizzaCon, cantidad: 1 }] } })).status, 400, 'falta el tamaño');
    const tres = [{ grupo: 'Tamaño', opcion: 'Chica' }, { grupo: 'Agregados', opcion: 'Huevo' }, { grupo: 'Agregados', opcion: 'Jamón' }, { grupo: 'Agregados', opcion: 'Aceitunas' }];
    assert.equal((await call('POST', '/api/pedidos', { as: w.users[0], body: { items: [{ product_id: pizzaCon, cantidad: 1, opciones: tres }] } })).status, 400, 'más de 2 agregados');
  });
});
