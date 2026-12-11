// CV-219 · el menú de la empresa: qué secciones se ocultan y cuáles dos van en
// la barra del celular. Lo guarda el dueño (o un administrador) y lo ve todo el equipo.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';

let w;
before(async () => {
  w = await createWorkspace({ name: 'Almacén menú', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['ventas'] } });
});
after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-219 · Tu menú', () => {
  it('de entrada: nada oculto, la barra de siempre y lo que incluye el plan', async () => {
    const r = await call('GET', '/api/workspace', { as: w.users[0] });
    assert.deepEqual(r.body.workspace.menu, { ocultos: [], barra: null, elegido: false });
    assert.equal(typeof r.body.workspace.plan_incluye.fidelizacion, 'boolean');
  });

  it('el vendedor no lo cambia; el dueño sí, y lo ve todo el equipo', async () => {
    assert.equal((await call('PUT', '/api/workspace/menu', { as: w.users[1], body: { ocultos: ['contactos'], barra: null } })).status, 403);
    const r = await call('PUT', '/api/workspace/menu', { as: w.users[0], body: { ocultos: ['contactos', 'tareas'], barra: ['pedidos', 'contactos'] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.menu, { ocultos: ['contactos', 'tareas'], barra: ['pedidos'], elegido: true }, 'lo oculto no queda en la barra');
    const v = await call('GET', '/api/workspace', { as: w.users[1] });
    assert.deepEqual(v.body.workspace.menu.ocultos, ['contactos', 'tareas']);
  });

  it('no acepta secciones que no existen ni más de dos en la barra', async () => {
    assert.equal((await call('PUT', '/api/workspace/menu', { as: w.users[0], body: { ocultos: ['hackeo'], barra: null } })).status, 400);
    assert.equal((await call('PUT', '/api/workspace/menu', { as: w.users[0], body: { ocultos: [], barra: ['pos', 'cocina', 'pedidos'] } })).status, 400);
  });
});

describe('CV-220 · cupones para todos los que tienen Fidelización', () => {
  it('una peluquería (turnos, sin Pedidos) crea y lista cupones; una empresa solo de ventas sin Pedidos, no', async () => {
    const pelu = await createWorkspace({ name: 'Peluquería cupones', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], appointments_enabled: true } });
    const r = await call('POST', '/api/cupones', { as: pelu.users[0], body: { codigo: 'PELU10', tipo: 'porcentaje', valor: 10 } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await call('GET', '/api/cupones', { as: pelu.users[0] })).body.cupones.length, 1);
    assert.equal((await call('GET', '/api/cupones', { as: w.users[0] })).status, 403);
  });
});

