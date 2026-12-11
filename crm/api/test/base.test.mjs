import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, ensureEmulatorUser, stopApi, tokenFor } from './helpers.mjs';

after(async () => {
  await cleanup();
  await stopApi();
});

describe('salud y login', () => {
  it('GET /health responde sin login', async () => {
    const r = await call('GET', '/health');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
  });

  it('sin token: 401', async () => {
    const r = await call('GET', '/api/contacts');
    assert.equal(r.status, 401);
  });

  it('token basura: 401', async () => {
    const r = await call('GET', '/api/contacts', { as: 'no-es-un-token' });
    assert.equal(r.status, 401);
  });

  it('usuario sin empresa: 403 user_not_registered', async () => {
    const r = await call('GET', '/api/contacts', { as: { uid: `test-nadie-${randomUUID().slice(0, 6)}` } });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'user_not_registered');
  });

  it('una invitación pendiente se acepta sola al entrar con ese mail', async () => {
    const ws = await createWorkspace({ name: 'Invitaciones' });
    const email = `invitada-${randomUUID().slice(0, 6)}@test.halyon`;
    const { error } = await db.from('team_members').insert({
      workspace_id: ws.id, email, name: 'Invitada', role: 'vendedor', status: 'pendiente',
    });
    assert.ifError(error);
    const uid = `test-inv-${randomUUID().slice(0, 8)}`;
    await ensureEmulatorUser(uid, email);
    const r = await call('GET', '/api/workspace', { as: tokenFor(uid, email) });
    assert.equal(r.status, 200);
    assert.equal(r.body.workspace.id, ws.id);
    const { data } = await db.from('team_members').select('firebase_uid, status').eq('workspace_id', ws.id).eq('email', email).single();
    assert.equal(data.firebase_uid, uid);
    assert.equal(data.status, 'activo');
  });

  it('una invitación NO se acepta si el mail no está verificado', async () => {
    const ws = await createWorkspace({ name: 'Invitaciones2' });
    const email = `sinverificar-${randomUUID().slice(0, 6)}@test.halyon`;
    await db.from('team_members').insert({ workspace_id: ws.id, email, role: 'viewer', status: 'pendiente' });
    const uid = `test-nv-${randomUUID().slice(0, 8)}`;
    await ensureEmulatorUser(uid, email, { emailVerified: false });
    const r = await call('GET', '/api/workspace', { as: tokenFor(uid, email, { email_verified: false }) });
    assert.equal(r.status, 403);
  });
});

describe('aislamiento básico entre empresas', () => {
  it('B no ve ni toca los contactos de A', async () => {
    const a = await createWorkspace({ name: 'A' });
    const b = await createWorkspace({ name: 'B' });
    const ua = a.users[0];
    const ub = b.users[0];

    const creado = await call('POST', '/api/contacts', { as: ua, body: { name: 'Contacto de A', phone: '+5492494000001' } });
    assert.equal(creado.status, 201, JSON.stringify(creado.body));
    const idA = creado.body.contact?.id ?? creado.body.id;
    assert.ok(idA);

    const listaB = await call('GET', '/api/contacts', { as: ub });
    assert.equal(listaB.status, 200);
    const contactosB = listaB.body.contacts ?? listaB.body;
    assert.ok(!contactosB.some((c) => c.id === idA), 'B no debería ver el contacto de A');

    await call('PATCH', `/api/contacts/${idA}`, { as: ub, body: { name: 'Hackeado' } });
    await call('DELETE', `/api/contacts/${idA}`, { as: ub });
    const { data } = await db.from('contacts').select('name, deleted_at').eq('id', idA).single();
    assert.equal(data.name, 'Contacto de A');
    assert.equal(data.deleted_at, null);
  });
});
