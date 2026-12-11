// Tanda 12 (A12): a una empresa sin Instagram ni Facebook no se le ofrece el
// aviso de "Comentarios"; con una de esas cuentas, sí.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let sinRedes;
let conRedes;

before(async () => {
  sinRedes = await createWorkspace({ name: 'Sin redes A12', members: [{ role: 'owner' }] });
  conRedes = await createWorkspace({ name: 'Con redes A12', members: [{ role: 'owner' }] });
  const { error } = await db.from('cuentas_canal').insert({ workspace_id: conRedes.id, canal: 'instagram', nombre: 'Instagram', clave: `prueba:ig:${randomBytes(4).toString('hex')}`, estado: 'conectada', proveedor: 'simulado' });
  if (error) throw error;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('A12 · los avisos que se ofrecen', () => {
  it('sin Instagram ni Facebook, no aparece "Comentarios"', async () => {
    const r = await call('GET', '/api/yo/avisos', { as: sinRedes.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const ids = r.body.tipos.map((t) => t.id);
    assert.ok(ids.includes('mensaje'));
    assert.ok(!ids.includes('comentario'));
  });

  it('con Instagram conectado, sí', async () => {
    const r = await call('GET', '/api/yo/avisos', { as: conRedes.users[0] });
    assert.ok(r.body.tipos.map((t) => t.id).includes('comentario'));
  });
});
