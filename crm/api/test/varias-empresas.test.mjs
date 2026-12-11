// Una persona en más de una empresa (P5): elige con cuál trabajar y la API
// valida en cada pedido que sea de esa empresa.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let a;
let b;
let ajena;
let persona;

before(async () => {
  a = await createWorkspace({ name: 'Primera', members: [{ role: 'owner', name: 'Sofi' }] });
  persona = a.users[0];
  b = await createWorkspace({ name: 'Segunda', members: [] });
  ajena = await createWorkspace({ name: 'Ajena', members: [{ role: 'owner' }] });
  // La misma persona (mismo login) es vendedora en la segunda
  const { error } = await db.from('team_members').insert({ workspace_id: b.id, email: persona.email, name: 'Sofi', role: 'vendedor', status: 'activo', firebase_uid: persona.uid });
  assert.equal(error, null);
  await db.from('contacts').insert([{ workspace_id: a.id, name: 'Cliente de la primera' }, { workspace_id: b.id, name: 'Cliente de la segunda' }]);
});

after(async () => {
  await cleanup();
  await stopApi();
});

const en = (ws) => ({ 'x-halyon-empresa': ws });

describe('una persona en varias empresas (P5)', () => {
  it('ve sus empresas con su rol en cada una', async () => {
    const r = await call('GET', '/api/me/empresas', { as: persona });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const porId = Object.fromEntries(r.body.empresas.map((e) => [e.id, e.rol]));
    assert.deepEqual(porId, { [a.id]: 'owner', [b.id]: 'vendedor' });
  });

  it('trabaja en la que elige, con el rol de esa empresa', async () => {
    const sin = await call('GET', '/api/contacts', { as: persona });
    assert.deepEqual(sin.body.contacts.map((c) => c.name), ['Cliente de la primera'], 'por defecto, la primera');
    const r = await call('GET', '/api/contacts', { as: persona, headers: en(b.id) });
    assert.deepEqual(r.body.contacts.map((c) => c.name), ['Cliente de la segunda']);
    const borrar = await call('DELETE', `/api/contacts/${r.body.contacts[0].id}`, { as: persona, headers: en(b.id) });
    assert.equal(borrar.status, 403, 'en la segunda es vendedora: no borra');
  });

  it('no puede elegir una empresa de la que no es parte', async () => {
    const r = await call('GET', '/api/contacts', { as: persona, headers: en(ajena.id) });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'empresa_no_permitida');
    const basura = await call('GET', '/api/contacts', { as: persona, headers: en('no-es-un-id') });
    assert.equal(basura.status, 403);
  });

  it('una invitación nueva a otra empresa se suma sin sacarle las que tenía', async () => {
    const c = await createWorkspace({ name: 'Tercera', members: [] });
    await db.from('team_members').insert({ workspace_id: c.id, email: persona.email, name: 'Sofi', role: 'admin', status: 'pendiente' });
    const r = await call('GET', '/api/me/empresas', { as: persona });
    assert.deepEqual(r.body.empresas.map((e) => e.id).sort(), [a.id, b.id, c.id].sort());
    const { data } = await db.from('team_members').select('firebase_uid, status').eq('workspace_id', c.id).eq('email', persona.email).single();
    assert.deepEqual(data, { firebase_uid: persona.uid, status: 'activo' });
  });

  it('si la sacan de una, deja de entrar a esa al instante (y sigue en la otra)', async () => {
    const dueño = { uid: `test-${randomUUID().slice(0, 12)}` };
    await db.from('team_members').insert({ workspace_id: b.id, email: `${dueño.uid}@test.halyon`, name: 'Dueño', role: 'owner', status: 'activo', firebase_uid: dueño.uid });
    const { data: m } = await db.from('team_members').select('id').eq('workspace_id', b.id).eq('firebase_uid', persona.uid).single();
    assert.equal((await call('GET', '/api/contacts', { as: persona, headers: en(b.id) })).status, 200);
    const sacar = await call('DELETE', `/api/team/${m.id}`, { as: dueño, headers: en(b.id) });
    assert.equal(sacar.status, 200, JSON.stringify(sacar.body));
    assert.equal((await call('GET', '/api/contacts', { as: persona, headers: en(b.id) })).status, 403);
    assert.equal((await call('GET', '/api/contacts', { as: persona, headers: en(a.id) })).status, 200);
  });
});
