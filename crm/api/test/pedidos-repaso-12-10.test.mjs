// Repaso de Pedidos (12/10 a la noche): lo que encontró la revisión del código.
// El stock se mueve una sola vez (aunque lleguen dos cambios juntos) y vuelve
// al borrar; reabrir un cancelado vuelve a contar el cupón y la cuenta
// corriente; un cupón no pierde un uso si la venta a cuenta no pasa; cambiar
// los productos recalcula el cupón; el agente no carga productos pausados ni
// cantidades con coma; los avisos no se repiten; Pipo usa zonas y variantes.
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let dueña;
let ana;
let queso;
let talleM;

const stock = async (id) => Number((await db.from('products').select('stock').eq('id', id).single()).data.stock);
const pedir = (body) => call('POST', '/api/pedidos', { as: dueña, body: { entrega: 'retiro', avisar: false, ...body } });
const mover = (id, estado) => call('POST', `/api/pedidos/${id}/estado`, { as: dueña, body: { estado, avisar: false } });
const usos = async (codigo) => Number((await db.from('cupones').select('usos').eq('workspace_id', w.id).eq('codigo', codigo).single()).data.usos);

before(async () => {
  w = await createWorkspace({
    name: 'Almacén repaso',
    members: [{ role: 'owner' }],
    extra: { plantillas: ['ventas'], sales_enabled: true, ai_features_enabled: true, config: { pedidos: { usar: true, web: true, entrega: { retiro: true, envio: true, zonas: [{ nombre: 'Centro', costo: 1500 }, { nombre: 'Afuera', costo: 3000 }] } } } },
  });
  [dueña] = w.users;
  const { data: c } = await db.from('contacts').insert({ workspace_id: w.id, name: 'Ana', phone: '+5492494222001', module_key: 'sales' }).select('id').single();
  ana = c.id;
  const { data: p } = await db.from('products').insert({ workspace_id: w.id, name: 'Queso', precio: 10000, moneda: 'ARS', stock: 20 }).select('id').single();
  queso = p.id;
  const r = await call('POST', '/api/products', { as: dueña, body: { name: 'Remera', precio: 15000, variantes_titulo: 'Talle', variantes: [{ nombre: 'S' }, { nombre: 'M', precio: 16000 }] } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  talleM = r.body.product.variantes.find((v) => v.nombre === 'M').id;
  assert.equal((await call('POST', '/api/cupones', { as: dueña, body: { codigo: 'REPASO10', tipo: 'porcentaje', valor: 10 } })).status, 201);
  assert.equal((await call('POST', '/api/cupones', { as: dueña, body: { codigo: 'MIN15', tipo: 'monto', valor: 1000, minimo: 15000 } })).status, 201);
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Repaso de Pedidos (12/10)', () => {
  it('dos cambios de estado al mismo tiempo descuentan el stock una sola vez', async () => {
    const r = await pedir({ estado: 'nuevo', items: [{ product_id: queso, cantidad: 2 }] });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(await stock(queso), 20, 'en Nuevo no toma stock');
    const [a, b] = await Promise.all([mover(r.body.pedido.id, 'confirmado'), mover(r.body.pedido.id, 'preparando')]);
    assert.ok([a.status, b.status].includes(200), `${a.status} ${b.status}`);
    assert.equal(await stock(queso), 18, 'descontó 2, no 4');
    // Lo que no llegó primero avisa que el pedido cambió recién (o, si llegó después, lo movió)
    for (const x of [a, b]) assert.ok(x.status === 200 || x.body.code === 'cambio_recien', JSON.stringify(x.body));
  });

  it('borrar un pedido confirmado devuelve su stock', async () => {
    const r = await pedir({ items: [{ product_id: queso, cantidad: 3 }] });
    assert.equal(await stock(queso), 15);
    assert.equal((await call('DELETE', `/api/pedidos/${r.body.pedido.id}`, { as: dueña })).status, 200);
    assert.equal(await stock(queso), 18);
  });

  it('reabrir uno cancelado vuelve a contar el cupón y la cuenta corriente', async () => {
    assert.equal((await call('PUT', `/api/contacts/${ana}/cuenta`, { as: dueña, body: { habilitada: true } })).status, 200);
    const r = await pedir({ contact_id: ana, a_cuenta: true, cupon: 'repaso10', items: [{ product_id: queso, cantidad: 1 }] });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(Number(r.body.pedido.total), 9000);
    assert.equal(await usos('REPASO10'), 1);
    const saldo = async () => Number((await call('GET', `/api/contacts/${ana}/cuenta`, { as: dueña })).body.saldo);
    assert.equal(await saldo(), 9000);
    assert.equal((await mover(r.body.pedido.id, 'cancelado')).status, 200);
    assert.equal(await usos('REPASO10'), 0);
    assert.equal(await saldo(), 0);
    const re = await mover(r.body.pedido.id, 'confirmado');
    assert.equal(re.status, 200, JSON.stringify(re.body));
    assert.equal(re.body.cupon, undefined, 'el cupón todavía vale');
    assert.equal(Number(re.body.pedido.total), 9000, 'con el mismo descuento');
    assert.equal(re.body.pedido.cupon_codigo, 'REPASO10');
    assert.equal(await usos('REPASO10'), 1, 'el cupón vuelve a contar');
    assert.equal(await saldo(), 9000, 'la cuenta vuelve a deber el pedido');
  });

  it('si la venta a cuenta no pasa (límite), el cupón no pierde un uso', async () => {
    assert.equal((await call('PUT', `/api/contacts/${ana}/cuenta`, { as: dueña, body: { limite: 10000 } })).status, 200);
    const antes = await usos('REPASO10');
    const r = await pedir({ contact_id: ana, a_cuenta: true, cupon: 'repaso10', items: [{ product_id: queso, cantidad: 1 }] });
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.equal(await usos('REPASO10'), antes);
  });

  it('cambiar los productos de un pedido con cupón lo vuelve a calcular (y avisa si ya no vale)', async () => {
    const r = await pedir({ cupon: 'repaso10', items: [{ product_id: queso, cantidad: 2 }] });
    assert.equal(Number(r.body.pedido.total), 18000);
    const c = await call('PATCH', `/api/pedidos/${r.body.pedido.id}`, { as: dueña, body: { items: [{ product_id: queso, cantidad: 1 }] } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(Number(c.body.pedido.descuento), 1000, 'el 10 % de lo nuevo, no lo de antes');
    assert.equal(Number(c.body.pedido.total), 9000);
    const m = await pedir({ cupon: 'min15', items: [{ product_id: queso, cantidad: 2 }] });
    assert.equal(Number(m.body.pedido.total), 19000);
    const baja = await call('PATCH', `/api/pedidos/${m.body.pedido.id}`, { as: dueña, body: { items: [{ product_id: queso, cantidad: 1 }] } });
    assert.equal(baja.status, 200);
    assert.match(baja.body.cupon?.error ?? '', /MIN15 ya no vale/);
    assert.equal(Number(baja.body.pedido.total), 10000, 'sin el descuento que ya no corresponde');
    assert.equal(await usos('MIN15'), 0);
  });

  it('el agente no carga productos pausados ni cantidades con coma', async () => {
    const { ejecutarPedidos } = await import('../src/services/pedidos-agente.js');
    const { data: ws } = await db.from('workspaces').select('*').eq('id', w.id).single();
    const { data: pausado } = await db.from('products').insert({ workspace_id: w.id, name: 'Salame pausado', precio: 5000, moneda: 'ARS', active: false }).select('id').single();
    const contacto = { id: ana, name: 'Ana', phone: '+5492494222001' };
    const r = await ejecutarPedidos('tomar_pedido', { items: [{ producto_id: pausado.id, cantidad: 1 }], entrega: 'retiro' }, { ws: w.id, w: ws, conv: null, contacto });
    assert.equal(r.ok, false);
    assert.match(r.error, /no está disponible/);
    const coma = await ejecutarPedidos('tomar_pedido', { items: [{ producto_id: queso, cantidad: 0.5 }], entrega: 'retiro' }, { ws: w.id, w: ws, conv: null, contacto });
    assert.equal(coma.ok, false);
  });

  it('un aviso que ya salió no se repite solo', async () => {
    const { avisarEstado } = await import('../src/services/pedidos.js');
    const { data: ws } = await db.from('workspaces').select('*').eq('id', w.id).single();
    const pedido = { id: randomUUID(), numero: 1, entrega: 'retiro', contact_id: ana, cliente_telefono: '+5492494222001', avisos: { confirmado: { at: new Date().toISOString(), enviado: true } } };
    assert.equal(await avisarEstado(ws, pedido, 'confirmado'), null);
  });

  it('Pipo pide la zona del envío y el talle, y usa sus precios', async () => {
    const { proponerAccion } = await import('../src/services/pipo-acciones.js');
    const { perfilDe } = await import('../src/services/plantillas.js');
    const { data: ws } = await db.from('workspaces').select('*').eq('id', w.id).single();
    const ctx = { ws: w.id, w: ws, user: { role: 'owner' }, accesos: null, perfil: perfilDe(ws), conv: null };
    const sinZona = await proponerAccion('proponer_pedido', { productos: [{ nombre: 'Queso', cantidad: 1 }], entrega: 'envio', direccion: 'San Martín 100', nombre: 'Pedro' }, ctx);
    assert.match(sinZona.error ?? '', /falta la zona \(Centro, Afuera\)/);
    const sinTalle = await proponerAccion('proponer_pedido', { productos: [{ nombre: 'Remera', cantidad: 1 }], nombre: 'Pedro' }, ctx);
    assert.match(sinTalle.error ?? '', /se elige por talle: S, M/);
    const { propuesta: ok } = await proponerAccion('proponer_pedido', { productos: [{ nombre: 'Remera', cantidad: 1, variante: 'm' }], entrega: 'envio', direccion: 'San Martín 100', zona: 'centro', nombre: 'Pedro' }, ctx);
    assert.equal(ok.datos.items[0].variante_id, talleM);
    assert.equal(ok.datos.items[0].precio, 16000);
    assert.equal(ok.datos.items[0].nombre, 'Remera (M)');
    assert.equal(ok.datos.zona_envio, 'Centro');
    assert.equal(ok.extra.total, 17500);
    // Y la propuesta se carga tal cual
    const r = await pedir({ ...ok.datos, avisar: false });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(Number(r.body.pedido.total), 17500);
    assert.equal(r.body.pedido.items[0].variante_id, talleM);
  });
});
