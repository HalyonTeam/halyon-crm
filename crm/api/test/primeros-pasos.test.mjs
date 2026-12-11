// Primeros pasos de una empresa nueva en Hoy: según el rubro, solo para
// dueños y administradores, y no en empresas con más de 45 días.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let turnos;
let inmo;
let vieja;

before(async () => {
  turnos = await createWorkspace({ name: 'Turnos', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['turnos'] } });
  inmo = await createWorkspace({ name: 'Inmo', members: [{ role: 'owner' }], extra: { plantillas: ['inmobiliaria'] } });
  vieja = await createWorkspace({ name: 'Vieja', members: [{ role: 'owner' }], extra: { plantillas: ['ventas'], created_at: new Date(Date.now() - 100 * 86_400_000).toISOString() } });
  await db.from('services').insert({ workspace_id: turnos.id, name: 'Corte', slug: 'corte', duration_minutes: 30, price: 1000, currency: 'ARS', active: true });
});

after(async () => {
  await db.from('services').delete().eq('workspace_id', turnos.id);
  await cleanup();
  await stopApi();
});

describe('primeros pasos', () => {
  it('turnos: sus pasos, con lo hecho tildado', async () => {
    const r = await call('GET', '/api/hoy', { as: turnos.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = r.body.primeros_pasos;
    // CV-49 (paso 4): con la IA prendida, también probar y prender el agente
    assert.deepEqual(p.pasos.map((x) => x.id), ['whatsapp', 'horarios', 'logo', 'probar_agente', 'agente', 'servicios', 'personas', 'turno', 'equipo']);
    assert.equal(p.pasos.find((x) => x.id === 'agente').hecho, false);
    assert.match(p.pasos.find((x) => x.id === 'probar_agente').link, /seccion=laboratorio/);
    assert.equal(p.pasos.find((x) => x.id === 'servicios').hecho, true);
    assert.equal(p.pasos.find((x) => x.id === 'equipo').hecho, true, 'ya son dos');
    assert.equal(p.hechos, 2);
  });

  it('inmobiliaria: con propiedades y las palabras del rubro', async () => {
    const r = await call('GET', '/api/hoy', { as: inmo.users[0] });
    const ids = r.body.primeros_pasos.pasos.map((x) => x.id);
    assert.ok(ids.includes('propiedad'));
    assert.match(r.body.primeros_pasos.pasos.find((x) => x.id === 'oportunidad').titulo, /primera consulta/);
  });

  it('CV-67: un restaurante carga mesas y una escuela de yoga, clases (sin "quiénes atienden")', async () => {
    const resto = await createWorkspace({ name: 'Resto pasos', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], config: { turnos: { tipo: 'gastronomia' } } } });
    const yoga = await createWorkspace({ name: 'Yoga pasos', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], config: { turnos: { tipo: 'clases' } } } });
    const r = (await call('GET', '/api/hoy', { as: resto.users[0] })).body.primeros_pasos.pasos;
    assert.equal(r.find((x) => x.id === 'servicios').titulo, 'Cargá tus mesas');
    assert.match(r.find((x) => x.id === 'turno').titulo, /primera reserva/);
    assert.ok(!r.some((x) => x.id === 'personas'));
    const y = (await call('GET', '/api/hoy', { as: yoga.users[0] })).body.primeros_pasos.pasos;
    assert.equal(y.find((x) => x.id === 'servicios').titulo, 'Cargá tus clases');
    assert.match(y.find((x) => x.id === 'turno').titulo, /primer alumno/);
    assert.ok(!y.some((x) => x.id === 'personas'));
  });

  it('no para vendedores ni empresas viejas', async () => {
    const v = await call('GET', '/api/hoy', { as: turnos.users[1] });
    assert.equal(v.body.primeros_pasos, null);
    const w = await call('GET', '/api/hoy', { as: vieja.users[0] });
    assert.equal(w.body.primeros_pasos, null);
  });
});
