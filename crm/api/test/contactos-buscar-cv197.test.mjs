// CV-197 · el buscador de clientes (Pedidos y POS) busca en la base y trae
// pocos: nunca baja todos los contactos ni muestra los de otra empresa.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let otra;

before(async () => {
  w = await createWorkspace({ name: 'Buscar CV197' });
  otra = await createWorkspace({ name: 'Otra CV197' });
  const filas = Array.from({ length: 12 }, (_, i) => ({ workspace_id: w.id, name: `Cliente ${i + 1}`, phone: `+54924940000${String(i).padStart(2, '0')}` }));
  filas.push({ workspace_id: w.id, name: 'Julieta Ramos', phone: '+5492494000123' });
  await db.from('contacts').insert(filas);
  await db.from('contacts').insert({ workspace_id: otra.id, name: 'Julieta Ajena', phone: '+5492494111111' });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-197 · buscar clientes', () => {
  it('sin texto trae como mucho 8', async () => {
    const r = await call('GET', '/api/contacts?para=buscar&q=', { as: w.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.contacts.length, 8);
    assert.deepEqual(Object.keys(r.body.contacts[0]).sort(), ['id', 'name', 'phone']);
  });
  it('por nombre, solo los de la empresa', async () => {
    const r = await call('GET', `/api/contacts?para=buscar&q=${encodeURIComponent('julieta')}`, { as: w.users[0] });
    assert.deepEqual(r.body.contacts.map((c) => c.name), ['Julieta Ramos']);
  });
  it('por teléfono, aunque se escriba con espacios', async () => {
    const r = await call('GET', `/api/contacts?para=buscar&q=${encodeURIComponent('400 0123')}`, { as: w.users[0] });
    assert.deepEqual(r.body.contacts.map((c) => c.name), ['Julieta Ramos']);
  });
  it('lo que rompería la consulta se limpia', async () => {
    const r = await call('GET', `/api/contacts?para=buscar&q=${encodeURIComponent('a,b),name.ilike.*')}`, { as: w.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  });
});
