// CV-223 · "Ver como": desde la empresa con el plan Dueño se crea una sola
// empresa de pruebas; ahí el dueño elige rubro, funciones y plan, y la
// empresa real no se toca nunca.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let halyon;
let otra;
let maxi;
let pruebasId;
const en = (ws) => ({ 'x-halyon-empresa': ws });

before(async () => {
  halyon = await createWorkspace({ name: 'Halyon Prueba', members: [{ role: 'owner', name: 'Maxi' }, { role: 'admin' }], extra: { plantillas: ['ventas'], config: { plan: { id: 'dueno', ilimitado: true } } } });
  maxi = halyon.users[0];
  otra = await createWorkspace({ name: 'Cliente común', members: [{ role: 'owner' }], extra: { plantillas: ['ventas'], config: { plan: { id: 'negocio' } } } });
});

after(async () => {
  if (pruebasId) {
    await db.from('team_members').delete().eq('workspace_id', pruebasId);
    await db.from('workspaces').delete().eq('id', pruebasId);
  }
  await cleanup();
  await stopApi();
});

describe('Ver como (CV-223)', () => {
  it('solo la empresa con el plan Dueño la ve, y solo su dueño', async () => {
    const r = await call('GET', '/api/ver-como', { as: maxi });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.disponible, true);
    assert.equal(r.body.es_pruebas, false);
    assert.equal(r.body.empresa_pruebas, null);
    assert.equal((await call('GET', '/api/ver-como', { as: otra.users[0] })).body.disponible, false, 'un cliente común no');
    assert.equal((await call('GET', '/api/ver-como', { as: halyon.users[1] })).status, 403, 'un administrador no');
    assert.equal((await call('POST', '/api/ver-como/empresa', { as: otra.users[0] })).status, 403);
    assert.equal((await call('PUT', '/api/ver-como', { as: maxi, body: { rubro: 'turnos' } })).status, 403, 'en la empresa real no se cambia nada');
  });

  it('crea una sola empresa de pruebas, sin primer ingreso y con el plan Dueño', async () => {
    const r = await call('POST', '/api/ver-como/empresa', { as: maxi });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    pruebasId = r.body.empresa.id;
    assert.match(r.body.empresa.nombre, /· Pruebas$/);
    const otraVez = await call('POST', '/api/ver-como/empresa', { as: maxi });
    assert.equal(otraVez.status, 200);
    assert.equal(otraVez.body.empresa.id, pruebasId, 'no crea otra');
    const { data: w } = await db.from('workspaces').select('plantillas, config').eq('id', pruebasId).single();
    assert.equal(w.config.plan.id, 'dueno');
    assert.equal(w.config.primer_ingreso, 'hecho');
    assert.equal(w.config.pruebas.es, true);
    const est = await call('GET', '/api/ver-como', { as: maxi });
    assert.equal(est.body.empresa_pruebas.id, pruebasId);
  });

  it('en la de pruebas cambia el rubro con lo que trae (como en el alta)', async () => {
    let r = await call('GET', '/api/ver-como', { as: maxi, headers: en(pruebasId) });
    assert.equal(r.body.es_pruebas, true);
    assert.equal(r.body.rubro, 'comercio');
    assert.equal(r.body.funciones.pedidos, true);

    r = await call('PUT', '/api/ver-como', { as: maxi, headers: en(pruebasId), body: { rubro: 'restaurante' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.rubro, 'restaurante');
    assert.deepEqual({ pedidos: r.body.funciones.pedidos, pos: r.body.funciones.pos, cocina: r.body.funciones.cocina }, { pedidos: true, pos: true, cocina: true });
    let { data: w } = await db.from('workspaces').select('plantillas, appointments_enabled, config').eq('id', pruebasId).single();
    assert.deepEqual(w.plantillas, ['turnos']);
    assert.equal(w.appointments_enabled, true);
    assert.equal(w.config.turnos.tipo, 'gastronomia');

    r = await call('PUT', '/api/ver-como', { as: maxi, headers: en(pruebasId), body: { rubro: 'inmobiliaria' } });
    assert.equal(r.body.funciones.pedidos, false);
    ({ data: w } = await db.from('workspaces').select('plantillas, business_type, config').eq('id', pruebasId).single());
    assert.deepEqual(w.plantillas, ['inmobiliaria']);
    assert.equal(w.business_type, 'inmobiliaria');
    assert.ok(w.config.embudo.etapas.some((e) => e.id === 'visita'), 'el embudo de la inmobiliaria');

    // Lo que el rubro le hizo a la de pruebas no tocó Halyon
    const { data: h } = await db.from('workspaces').select('plantillas, config').eq('id', halyon.id).single();
    assert.deepEqual(h.plantillas, ['ventas']);
    assert.equal(h.config.pruebas, undefined);
  });

  it('prende y apaga funciones; la tienda, el POS y la cocina prenden Pedidos', async () => {
    let r = await call('PUT', '/api/ver-como', { as: maxi, headers: en(pruebasId), body: { rubro: 'clases', funciones: { pos: true, fidelidad: true } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.rubro, 'clases');
    assert.equal(r.body.funciones.pos, true);
    assert.equal(r.body.funciones.pedidos, true, 'el POS prende Pedidos');
    assert.equal(r.body.funciones.fidelidad, true);
    r = await call('PUT', '/api/ver-como', { as: maxi, headers: en(pruebasId), body: { funciones: { pedidos: false, proyectos: false } } });
    assert.equal(r.body.funciones.pedidos, false);
    assert.equal(r.body.funciones.proyectos, false);
    const ped = await call('GET', '/api/pedidos/ajustes', { as: maxi, headers: en(pruebasId) });
    assert.equal(ped.body.config?.usar ?? false, false);
  });

  it('mira con otro plan y vuelve al Dueño', async () => {
    let r = await call('PUT', '/api/ver-como', { as: maxi, headers: en(pruebasId), body: { plan: 'prueba' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.plan, 'prueba');
    // Con otro plan sigue siendo la de pruebas
    assert.equal((await call('GET', '/api/ver-como', { as: maxi, headers: en(pruebasId) })).body.es_pruebas, true);
    r = await call('PUT', '/api/ver-como', { as: maxi, headers: en(pruebasId), body: { plan: 'dueno' } });
    assert.equal(r.body.plan, 'dueno');
    assert.equal((await call('PUT', '/api/ver-como', { as: maxi, headers: en(pruebasId), body: { plan: 'a-medida' } })).status, 400);
    assert.equal((await call('PUT', '/api/ver-como', { as: maxi, headers: en(pruebasId), body: {} })).status, 400);
  });
});
