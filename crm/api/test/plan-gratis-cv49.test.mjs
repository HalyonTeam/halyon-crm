// CV-49 · el plan Gratis (límites aprobados por Maxi el 03/10): sin IA, sin
// Facebook, sin fidelización, sin recordatorios, sin casilla ni Google, una
// sola persona que atiende y tope de contactos cargados a mano.
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { copiaDelPlan, planDelCatalogo, planIncluye } from '../src/services/planes.js';
import { configTurnos } from '../src/services/turnos.js';
import { configFidelidad } from '../src/services/fidelidad.js';
import { vencerPrueba } from '../src/services/prueba.js';

let w;
let dueña;
let gratis;
before(async () => {
  gratis = await planDelCatalogo('prueba');
  w = await createWorkspace({
    name: 'Gratis CV49',
    members: [{ role: 'owner', name: 'Dueña' }],
    extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', ai_features_enabled: true, config: { plan: { ...copiaDelPlan(gratis), contactos_max: 1 }, fidelidad: { activa: true }, turnos: { recordatorio: { activo: true } } } },
  });
  dueña = w.users[0];
});
after(async () => {
  await db.from('staff_members').delete().eq('workspace_id', w.id);
  await cleanup();
  await stopApi();
});

describe('CV-49 · plan Gratis', () => {
  it('el catálogo tiene Gratis con sus límites', () => {
    assert.equal(gratis.nombre, 'Gratis');
    assert.equal(gratis.usuarios, 1);
    // Planes del 05/10: sin canales ni chats, 100 contactos, con casilla de mail y Google Calendar
    assert.equal(gratis.contactos_max, 100);
    assert.deepEqual(gratis.canales, { whatsapp: 0, instagram: 0, facebook: 0, total: 0 });
    for (const f of ['ia', 'chats', 'facebook', 'fidelizacion', 'recordatorios', 'varios_atienden']) assert.equal(gratis.funciones[f], false, f);
    for (const f of ['casilla_mail', 'google_calendar']) assert.notEqual(gratis.funciones[f], false, f);
  });

  it('lo que no incluye queda apagado aunque estuviera prendido', async () => {
    const { data } = await db.from('workspaces').select('config').eq('id', w.id).single();
    assert.equal(planIncluye(data.config, 'facebook'), false);
    assert.equal(configTurnos(data).recordatorio.activo, false, 'sin recordatorios');
    assert.equal(configFidelidad(data).activa, false, 'sin fidelización');
  });

  it('frena con un mensaje claro: canales, Facebook y prender la fidelización; deja la casilla y Google', async () => {
    const wa = await call('POST', '/api/canales/conectar', { as: dueña, body: { canal: 'whatsapp' } });
    assert.equal(wa.status, 402, JSON.stringify(wa.body));
    assert.equal(wa.body.code, 'plan_sin_lugar');
    assert.match(wa.body.error, /no incluye canales/);
    const fb = await call('POST', '/api/canales/conectar', { as: dueña, body: { canal: 'facebook' } });
    assert.equal(fb.status, 403, JSON.stringify(fb.body));
    assert.equal(fb.body.code, 'plan_no_incluye');
    assert.match(fb.body.error, /no incluye Facebook/);
    // La casilla y Google Calendar sí vienen en Gratis (sin probar una conexión real)
    const { data: cfg } = await db.from('workspaces').select('config').eq('id', w.id).single();
    assert.equal(planIncluye(cfg.config, 'casilla_mail'), true);
    assert.equal(planIncluye(cfg.config, 'google_calendar'), true);
    const g = await call('GET', '/api/integrations/google/auth-url', { as: dueña });
    assert.notEqual(g.body?.code, 'plan_no_incluye', JSON.stringify(g.body));
    const fid = await call('PUT', '/api/turnos/fidelidad/config', { as: dueña, body: { activa: true } });
    assert.equal(fid.status, 403, JSON.stringify(fid.body));
  });

  it('una sola persona que atiende y tope de contactos a mano', async () => {
    const uno = await call('POST', '/api/turnos/equipo', { as: dueña, body: { name: 'Ana' } });
    assert.equal(uno.status, 201, JSON.stringify(uno.body));
    const dos = await call('POST', '/api/turnos/equipo', { as: dueña, body: { name: 'Belén' } });
    assert.equal(dos.status, 403, JSON.stringify(dos.body));
    const c1 = await call('POST', '/api/contacts', { as: dueña, body: { name: 'Primera' } });
    assert.ok([200, 201].includes(c1.status), JSON.stringify(c1.body));
    const c2 = await call('POST', '/api/contacts', { as: dueña, body: { name: 'Segunda' } });
    assert.equal(c2.status, 403, JSON.stringify(c2.body));
    assert.match(c2.body.error, /hasta 1 contactos/);
  });

  it('al vencer la prueba pasa a Gratis y se apaga la IA', async () => {
    const otra = await createWorkspace({ name: 'Vence CV49', members: [{ role: 'owner' }], extra: { ai_features_enabled: true, config: { prueba: { plan: 'negocio', vuelve_a: 'prueba', hasta: new Date(Date.now() - 1000).toISOString() } } } });
    const { data: antes } = await db.from('workspaces').select('id, config').eq('id', otra.id).single();
    await vencerPrueba(antes);
    const { data: despues } = await db.from('workspaces').select('ai_features_enabled, config').eq('id', otra.id).single();
    assert.equal(despues.config.plan.nombre, 'Gratis');
    assert.equal(despues.ai_features_enabled, false);
  });
});
