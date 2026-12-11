// CV-68 · cambiar la dirección de la página: la vieja sigue llevando a la nueva.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';
import { direccionDe } from '../src/services/empresas.js';

let w;
const vieja = `rosas-${Date.now().toString(36)}`;
const nueva = `${vieja}-nueva`;
before(async () => {
  w = await createWorkspace({ name: 'Dirección CV68', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', slug: vieja } });
  await db.from('workspaces').update({ slug: vieja }).eq('id', w.id);
});
after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-68 · dirección de la página', () => {
  it('las nuevas salen sin guiones', () => {
    assert.equal(direccionDe('Peluquería Las Rosas'), 'peluquerialasrosas');
  });

  it('el dueño la cambia; la vieja sigue encontrando al negocio (con la nueva) y nadie más la puede tomar', async () => {
    const [duenia, vende] = w.users;
    assert.equal((await call('PUT', '/api/turnos/pagina/direccion', { as: vende, body: { direccion: nueva } })).status, 403);
    assert.equal((await call('PUT', '/api/turnos/pagina/direccion', { as: duenia, body: { direccion: 'app' } })).status, 400, 'reservada');
    const r = await call('PUT', '/api/turnos/pagina/direccion', { as: duenia, body: { direccion: nueva } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.direccion, nueva);
    const base = await startApi();
    const porVieja = await (await fetch(`${base}/api/public/turnos/${vieja}`)).json();
    assert.equal(porVieja.empresa.slug, nueva, 'la vieja lleva a la nueva');
    const libre = await call('GET', `/api/public/registro/direccion?direccion=${vieja}`);
    assert.equal(libre.body.libre, false, 'la vieja no la puede tomar otro negocio');
  });
});
