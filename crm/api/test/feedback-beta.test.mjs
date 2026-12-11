import { randomUUID } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-feedback-${randomUUID()}`;
process.env.EMAIL_MODE = 'simulado';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, createWorkspace, cleanup, db, stopApi } from './helpers.mjs';

// Un mail por corrida: con el emulador ya prendido, un mail repetido no crea el usuario nuevo
const superUser = { uid: process.env.SUPER_ADMIN_UID, email: `feedback-admin-${randomUUID().slice(0, 8)}@test.halyon` };
let cliente;
let anterior;
let respaldo = false;
before(async () => {
  const { data, error } = await db.from('halyon_ajustes').select('*').eq('clave', 'feedback_beta').maybeSingle();
  assert.ifError(error);
  anterior = data;
  respaldo = true;
  cliente = await createWorkspace({ name: 'Test feedback', members: [{ role: 'owner' }] });
});
after(async () => {
  if (respaldo) {
    const { error } = anterior
      ? await db.from('halyon_ajustes').upsert(anterior)
      : await db.from('halyon_ajustes').delete().eq('clave', 'feedback_beta');
    assert.ifError(error);
  }
  await db.from('auditoria').delete().eq('actor_uid', superUser.uid);
  await cleanup();
  await stopApi();
});

test('sólo Super Admin puede apagar el feedback, ni siquiera el dueño de una empresa', async () => {
  assert.equal((await call('PATCH', '/api/super/feedback-beta', { body: { activo: false } })).status, 401);
  assert.equal((await call('PATCH', '/api/super/feedback-beta', { as: cliente.users[0], body: { activo: false } })).status, 403);
});
test('valida booleano estricto y rechaza otros ajustes', async () => {
  for (const body of [{ activo: 'false' }, { activo: true, pagos: true }, {}]) {
    assert.equal((await call('PATCH', '/api/super/feedback-beta', { as: superUser, body })).status, 400);
  }
});
test('el interruptor persiste, invalida la lectura y sólo publica su estado', async () => {
  for (const activo of [false, true]) {
    const r = await call('PATCH', '/api/super/feedback-beta', { as: superUser, body: { activo } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { data, error } = await db.from('halyon_ajustes').select('valor,cambiado_por').eq('clave', 'feedback_beta').single();
    assert.ifError(error);
    assert.deepEqual(data.valor, { activo });
    assert.equal(data.cambiado_por, superUser.uid);
    const publico = await call('GET', '/api/public/feedback-beta');
    assert.equal(publico.status, 200);
    assert.deepEqual(publico.body, { ok: true, activo });
    assert.equal(publico.headers.get('cache-control'), 'no-store');
  }
  const { data, error } = await db.from('auditoria').select('accion').eq('actor_uid', superUser.uid).eq('accion', 'feedback_beta');
  assert.ifError(error);
  assert.equal(data.length, 2);
});
