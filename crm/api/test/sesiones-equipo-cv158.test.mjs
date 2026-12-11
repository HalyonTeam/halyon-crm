// CV-158 · el dueño cierra la sesión de todo el equipo (por defecto, la suya no).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, ensureEmulatorUser, stopApi } from './helpers.mjs';

let w;

before(async () => {
  w = await createWorkspace({ name: 'Equipo CV158', members: [{ role: 'owner' }, { role: 'admin' }, { role: 'vendedor' }] });
  // En el emulador de login, para que se puedan cerrar de verdad
  for (const u of w.users) await ensureEmulatorUser(u.uid, u.email).catch(() => {});
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-158 · cerrar las sesiones del equipo', () => {
  it('solo el dueño (un administrador no)', async () => {
    assert.equal((await call('POST', '/api/team/cerrar-sesiones', { as: w.users[1], body: {} })).status, 403);
    assert.equal((await call('POST', '/api/team/cerrar-sesiones', { as: w.users[2], body: {} })).status, 403);
  });

  it('cierra las de los demás y no la del dueño (salvo que la incluya)', async () => {
    const r = await call('POST', '/api/team/cerrar-sesiones', { as: w.users[0], body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.personas, 2);
    assert.equal(r.body.cerradas, 2);
  });
});
