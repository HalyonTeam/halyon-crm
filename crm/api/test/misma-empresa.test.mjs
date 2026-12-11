// La base no deja relacionar datos de dos empresas distintas (SA-03, SEG-02).
// Aunque la API se equivoque, una tarea, nota, turno u oportunidad de la
// empresa A no puede apuntar a un contacto, oportunidad o persona de la B.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let a;
let b;
let contactoB;
let leadB;
let leadA;
let contactoA;

before(async () => {
  a = await createWorkspace({ name: 'Empresa A', members: [{ role: 'owner' }] });
  b = await createWorkspace({ name: 'Empresa B', members: [{ role: 'owner' }] });
  ({ data: contactoA } = await db.from('contacts').insert({ workspace_id: a.id, name: 'De A' }).select('id').single());
  ({ data: contactoB } = await db.from('contacts').insert({ workspace_id: b.id, name: 'De B' }).select('id').single());
  ({ data: leadA } = await db.from('leads').insert({ workspace_id: a.id, title: 'Oportunidad A', contact_id: contactoA.id }).select('id').single());
  ({ data: leadB } = await db.from('leads').insert({ workspace_id: b.id, title: 'Oportunidad B', contact_id: contactoB.id }).select('id').single());
});

after(async () => {
  await db.from('notas').delete().in('workspace_id', [a.id, b.id]);
  await cleanup();
  await stopApi();
});

const rechaza = (r) => {
  assert.ok(r.error, 'la base tenía que rechazarlo');
  assert.match(r.error.message, /otra empresa/);
};

describe('la base no mezcla empresas', () => {
  it('una tarea de A no apunta a una oportunidad de B', async () => {
    rechaza(await db.from('tasks').insert({ workspace_id: a.id, title: 'x', status: 'pendiente', priority: 'media', lead_id: leadB.id }));
  });

  it('una tarea de A no apunta a un contacto de B', async () => {
    rechaza(await db.from('tasks').insert({ workspace_id: a.id, title: 'x', status: 'pendiente', priority: 'media', contact_id: contactoB.id }));
  });

  it('una tarea de A no se asigna a alguien de B', async () => {
    rechaza(await db.from('tasks').insert({ workspace_id: a.id, title: 'x', status: 'pendiente', priority: 'media', assigned_to: b.users[0].memberId }));
  });

  it('una oportunidad de A no usa un contacto de B, ni al editarla', async () => {
    rechaza(await db.from('leads').insert({ workspace_id: a.id, title: 'x', contact_id: contactoB.id }));
    rechaza(await db.from('leads').update({ contact_id: contactoB.id }).eq('id', leadA.id));
  });

  it('una nota de A no cuelga de una oportunidad de B', async () => {
    rechaza(await db.from('notas').insert({ workspace_id: a.id, texto: 'x', lead_id: leadB.id }));
  });

  it('lo de la misma empresa sí se puede', async () => {
    const r = await db.from('tasks').insert({ workspace_id: a.id, title: 'ok', status: 'pendiente', priority: 'media', lead_id: leadA.id, contact_id: contactoA.id, assigned_to: a.users[0].memberId }).select('id').single();
    assert.equal(r.error, null);
    const n = await db.from('notas').insert({ workspace_id: a.id, texto: 'ok', lead_id: leadA.id, contact_id: contactoA.id }).select('id').single();
    assert.equal(n.error, null);
  });
});
