// El Super Admin se reconoce por uid o por su mail verificado (pedido 8):
// entra igual si usa otro medio de login con el mismo mail.
import { randomBytes } from 'node:crypto';
const MAIL = `super-${randomBytes(3).toString('hex')}@test.halyon`;
const MAIL_SIN_VERIFICAR = `alguien-${randomBytes(3).toString('hex')}@test.halyon`;
process.env.SUPER_ADMIN_UID = `otro-uid-${randomBytes(3).toString('hex')}`;
process.env.SUPER_ADMIN_EMAILS = `${MAIL_SIN_VERIFICAR}, ${MAIL.toUpperCase()}`;
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, ensureEmulatorUser, stopApi, tokenFor } from './helpers.mjs';

let casa;
// En el equipo quedó guardado con otra cuenta (otro uid); ahora entra con esta
const nueva = { uid: `sa-nueva-${randomBytes(3).toString('hex')}`, email: MAIL };
const SIN_VERIFICAR = { uid: `sa-sinverif-${randomBytes(3).toString('hex')}`, email: MAIL_SIN_VERIFICAR };

before(async () => {
  casa = await createWorkspace({ name: 'Casa SA', members: [{ role: 'owner' }] });
  await db.from('team_members').insert([
    { workspace_id: casa.id, email: MAIL, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: `uid-viejo-${randomBytes(3).toString('hex')}` },
    { workspace_id: casa.id, email: SIN_VERIFICAR.email, name: 'Alguien', role: 'admin', status: 'activo', firebase_uid: SIN_VERIFICAR.uid },
  ]);
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Super Admin por mail', () => {
  it('con su mail verificado entra al Super Admin y a su empresa, con otra cuenta y otro uid', async () => {
    const w = await call('GET', '/api/workspace', { as: nueva });
    assert.equal(w.status, 200, JSON.stringify(w.body));
    assert.equal(w.body.workspace.id, casa.id);
    assert.equal(w.body.is_super_admin, true);
    const r = await call('GET', '/api/super/empresas', { as: nueva });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  });

  it('con el mail de la lista pero sin verificar, no', async () => {
    await ensureEmulatorUser(SIN_VERIFICAR.uid, SIN_VERIFICAR.email, { emailVerified: false });
    const token = tokenFor(SIN_VERIFICAR.uid, SIN_VERIFICAR.email, { email_verified: false });
    const w = await call('GET', '/api/workspace', { as: token });
    assert.equal(w.status, 200, JSON.stringify(w.body));
    assert.equal(w.body.is_super_admin, false);
    assert.equal((await call('GET', '/api/super/empresas', { as: token })).status, 403);
  });

  it('abre la ficha de Halyon Team (id 00000000-…-0001)', async () => {
    const r = await call('GET', '/api/super/empresas/00000000-0000-0000-0000-000000000001', { as: nueva });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  });

  it('otra persona de la empresa no es Super Admin', async () => {
    const r = await call('GET', '/api/super/empresas', { as: casa.users[0] });
    assert.equal(r.status, 403);
  });
});
