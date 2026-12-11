// CV-66 · el negocio elige de qué país son sus feriados.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';

let w;
before(async () => {
  w = await createWorkspace({ name: 'Feriados CV66', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments' } });
});
after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-66 · feriados por país', () => {
  it('arranca en Argentina, se cambia a Uruguay y a ninguno', async () => {
    const yo = w.users[0];
    const antes = await call('GET', '/api/turnos/config', { as: yo });
    assert.equal(antes.status, 200, JSON.stringify(antes.body));
    assert.equal(antes.body.config.pais, 'AR');
    assert.ok(antes.body.paises_feriados.some((p) => p.id === 'UY'));

    const uy = await call('PUT', '/api/turnos/config', { as: yo, body: { pais: 'UY' } });
    assert.equal(uy.status, 200, JSON.stringify(uy.body));
    assert.equal(uy.body.config.pais, 'UY');
    assert.ok(uy.body.feriados.length > 0);
    assert.ok(uy.body.feriados.every((f) => f.nombre !== 'Día de la Diversidad Cultural'), 'ya no trae los de Argentina');

    const otro = uy.body.feriados[0].fecha;
    const abre = await call('PUT', '/api/turnos/config', { as: yo, body: { feriados_abiertos: [otro] } });
    assert.equal(abre.status, 200, JSON.stringify(abre.body));
    assert.deepEqual(abre.body.config.feriados_abiertos, [otro]);

    const ninguno = await call('PUT', '/api/turnos/config', { as: yo, body: { pais: 'ninguno', feriados_abiertos: [] } });
    assert.equal(ninguno.status, 200);
    assert.deepEqual(ninguno.body.feriados, []);

    assert.equal((await call('PUT', '/api/turnos/config', { as: yo, body: { pais: 'XX' } })).status, 400, 'un país que no está en la lista no entra');
  });
});
