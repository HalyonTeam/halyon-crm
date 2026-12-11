// CV-49 · probar el agente (en el primer ingreso o en el Laboratorio) deja
// tildado "Probá el agente" en Primeros pasos.
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';

let w;
before(async () => {
  w = await createWorkspace({ name: 'Probar CV49', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', ai_features_enabled: true } });
});
after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-49 · Probá el agente', () => {
  it('queda hecho después de la primera prueba', async () => {
    const dueña = w.users[0];
    const antes = await call('GET', '/api/hoy', { as: dueña });
    assert.equal(antes.body.primeros_pasos.pasos.find((p) => p.id === 'probar_agente').hecho, false);
    const r = await call('POST', '/api/ajustes/bot/probar', { as: dueña, body: { mensajes: [{ rol: 'cliente', texto: 'Hola, ¿tienen turno mañana?' }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await new Promise((x) => setTimeout(x, 500));
    const despues = await call('GET', '/api/hoy', { as: dueña });
    assert.equal(despues.body.primeros_pasos.pasos.find((p) => p.id === 'probar_agente').hecho, true);
  });
});
