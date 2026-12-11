// SA-10: las pruebas no dejan basura en la base de desarrollo. Alguien sin
// invitación que intenta entrar deja una solicitud, y una acción del Super
// Admin deja un movimiento: después de cleanup() no queda ninguno de los dos.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

after(stopApi);

describe('las pruebas no dejan basura (SA-10)', () => {
  it('cleanup borra las solicitudes y los movimientos de usuarios de prueba', async () => {
    const casa = await createWorkspace({ name: 'Casa', members: [] });
    const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
    await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
    const extraño = { uid: `test-nadie-${randomBytes(3).toString('hex')}`, email: `nadie-${randomBytes(3).toString('hex')}@test.halyon` };

    await call('GET', '/api/workspace', { as: extraño });
    await call('POST', `/api/super/empresas/${casa.id}/soporte`, { as: maxi });
    const { count: solicitudes } = await db.from('pending_signups').select('id', { count: 'exact', head: true }).eq('firebase_uid', extraño.uid);
    const { count: movimientos } = await db.from('auditoria').select('id', { count: 'exact', head: true }).eq('actor_uid', maxi.uid);
    assert.ok(solicitudes >= 1, 'el intento de entrar dejó una solicitud');
    assert.ok(movimientos >= 1, 'la entrada como soporte dejó un movimiento');

    await cleanup();
    const { count: s2 } = await db.from('pending_signups').select('id', { count: 'exact', head: true }).eq('firebase_uid', extraño.uid);
    const { count: m2 } = await db.from('auditoria').select('id', { count: 'exact', head: true }).eq('actor_uid', maxi.uid);
    assert.equal(s2, 0, 'no queda la solicitud');
    assert.equal(m2, 0, 'no queda el movimiento');
  });
});
