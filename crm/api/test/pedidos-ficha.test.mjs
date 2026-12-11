// Ficha del pedido (Maxi, 12/10): confirmar el horario (le avisa al cliente),
// reenviar el aviso del estado, mandar el comprobante y el historial. Otra
// empresa no puede tocar ni leer nada de esto.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { textoComprobante, cuandoParaElCliente } = await import('../src/services/pedidos.js');

let w;
let otra;
let pedido;

before(async () => {
  w = await createWorkspace({ name: 'Roti ficha', members: [{ role: 'owner' }, { role: 'viewer' }], extra: { plantillas: ['ventas'], config: { pedidos: { usar: true, entrega: { retiro: true, envio: true } } } } });
  otra = await createWorkspace({ name: 'Otra ficha', extra: { plantillas: ['ventas'], config: { pedidos: { usar: true } } } });
  const { data } = await db.from('products').insert({ workspace_id: w.id, name: 'Empanada', precio: 1500, moneda: 'ARS' }).select('id').single();
  const r = await call('POST', '/api/pedidos', { as: w.users[0], body: { cliente_nombre: 'Ana Paz', items: [{ product_id: data.id, cantidad: 12 }] } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  pedido = r.body.pedido;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Ficha del pedido · horario, avisos e historial', () => {
  it('confirmar el horario lo guarda, deja el historial y responde por el aviso', async () => {
    const para = new Date(Date.now() + 45 * 60_000).toISOString();
    const r = await call('POST', `/api/pedidos/${pedido.id}/horario`, { as: w.users[0], body: { para_cuando: para } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(new Date(r.body.pedido.para_cuando).getTime(), new Date(para).getTime());
    // Sin teléfono no sale, pero se dice por qué y queda anotado en el pedido
    assert.equal(r.body.aviso.enviado, false);
    assert.equal(r.body.aviso.motivo, 'sin_telefono');
    assert.equal(r.body.pedido.avisos.horario.para, para);
  });

  it('el comprobante se puede mandar; el aviso solo si el estado tiene uno', async () => {
    const c = await call('POST', `/api/pedidos/${pedido.id}/avisar`, { as: w.users[0], body: { que: 'comprobante' } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.ok(c.body.pedido.avisos.comprobante);
    // Entró confirmado solo: "Reenviar aviso" manda el de "Confirmado" aunque ya haya salido
    assert.equal(pedido.estado, 'confirmado');
    const a = await call('POST', `/api/pedidos/${pedido.id}/avisar`, { as: w.users[0], body: { que: 'estado' } });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.ok(a.body.pedido.avisos.confirmado);
    // "Nuevo" no tiene aviso para el cliente
    const { data } = await db.from('products').select('id').eq('workspace_id', w.id).limit(1).single();
    const nuevo = await call('POST', '/api/pedidos', { as: w.users[0], body: { estado: 'nuevo', items: [{ product_id: data.id, cantidad: 1 }] } });
    assert.equal(nuevo.body.pedido.estado, 'nuevo', JSON.stringify(nuevo.body));
    assert.equal((await call('POST', `/api/pedidos/${nuevo.body.pedido.id}/avisar`, { as: w.users[0], body: { que: 'estado' } })).status, 409);
  });

  it('el historial trae el horario y el aviso, con quién lo hizo', async () => {
    const r = await call('GET', `/api/pedidos/${pedido.id}/historial`, { as: w.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const tipos = r.body.eventos.map((e) => e.tipo);
    assert.ok(tipos.includes('pedido') && tipos.includes('pedido_horario') && tipos.includes('pedido_aviso'), tipos.join(','));
  });

  it('quien solo mira no puede cambiar el horario ni mandar avisos', async () => {
    assert.equal((await call('POST', `/api/pedidos/${pedido.id}/horario`, { as: w.users[1], body: { para_cuando: new Date().toISOString() } })).status, 403);
    assert.equal((await call('POST', `/api/pedidos/${pedido.id}/avisar`, { as: w.users[1], body: { que: 'comprobante' } })).status, 403);
  });

  it('otra empresa no ve ni toca el pedido', async () => {
    assert.equal((await call('POST', `/api/pedidos/${pedido.id}/horario`, { as: otra.users[0], body: { para_cuando: new Date().toISOString() } })).status, 404);
    assert.equal((await call('POST', `/api/pedidos/${pedido.id}/avisar`, { as: otra.users[0], body: { que: 'comprobante' } })).status, 404);
    assert.equal((await call('GET', `/api/pedidos/${pedido.id}/historial`, { as: otra.users[0] })).status, 404);
  });

  it('el comprobante dice qué lleva, el total y que no es factura', () => {
    const t = textoComprobante({ numero: 7, moneda: 'ARS', total: 18000, costo_envio: 0, descuento: 0, pago_forma: 'efectivo', pagado: false, token: 'abc', items: [{ cantidad: 12, nombre: 'Empanada', precio: 1500 }] }, 'Roti');
    assert.match(t, /Roti · Pedido #7/);
    assert.match(t, /12 × Empanada/);
    assert.match(t, /Paga con efectivo/);
    assert.match(t, /no es una factura/);
  });

  it('el horario para el cliente dice hoy o mañana con la hora', () => {
    const ahora = new Date('2026-10-12T15:00:00-03:00');
    assert.equal(cuandoParaElCliente('2026-10-12T21:30:00-03:00', ahora), 'hoy a las 21:30');
    assert.equal(cuandoParaElCliente('2026-10-13T13:00:00-03:00', ahora), 'mañana a las 13:00');
  });
});
