// Tareas por jerarquía (05/10, Maxi): cada uno ve las tareas de su nivel y de
// los de abajo, nunca las de arriba. Dueño > administración > vendedoras (y
// operación y solo mirar). Las de nadie las ven todos. Vale para la lista de
// Tareas (y la Agenda), Hoy con "Todo el equipo", la ficha del contacto, la
// oportunidad, y cambiar o borrar una tarea.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { nivelDeRol } from '../src/services/permisos.js';

let ws;
let dueño;
let admin;
let otroAdmin;
let vendedora;
let otraVendedora;
let contacto;
let lead;
const ids = {};

const ayer = () => new Date(Date.now() - 86_400_000).toISOString();

before(async () => {
  ws = await createWorkspace({
    name: 'Jerarquía',
    members: [{ role: 'owner', name: 'Maxi' }, { role: 'admin', name: 'Ana Admin' }, { role: 'admin', name: 'Beto Admin' }, { role: 'vendedor', name: 'Lucía' }, { role: 'vendedor', name: 'Sofía' }],
  });
  [dueño, admin, otroAdmin, vendedora, otraVendedora] = ws.users;
  contacto = (await db.from('contacts').insert({ workspace_id: ws.id, name: 'Cliente Jerarquía' }).select('id').single()).data.id;
  lead = (await db.from('leads').insert({ workspace_id: ws.id, title: 'Consulta Jerarquía', contact_id: contacto }).select('id').single()).data.id;
  const filas = [
    ['delDueño', dueño.memberId],
    ['deAna', admin.memberId],
    ['deBeto', otroAdmin.memberId],
    ['deLucía', vendedora.memberId],
    ['deSofía', otraVendedora.memberId],
    ['deNadie', null],
  ];
  for (const [clave, assigned_to] of filas) {
    const { data, error } = await db.from('tasks').insert({ workspace_id: ws.id, title: `Tarea ${clave}`, status: 'pendiente', due_date: ayer(), assigned_to, contact_id: contacto, lead_id: lead }).select('id').single();
    if (error) throw error;
    ids[clave] = data.id;
  }
});

after(async () => {
  await cleanup();
  await stopApi();
});

const de = (lista) => lista.map((t) => t.id).sort();
const esperado = {
  dueño: () => Object.values(ids).sort(),
  admin: () => [ids.deAna, ids.deBeto, ids.deLucía, ids.deSofía, ids.deNadie].sort(),
  vendedora: () => [ids.deLucía, ids.deSofía, ids.deNadie].sort(),
};

describe('tareas por jerarquía', () => {
  it('el orden de los roles', () => {
    assert.ok(nivelDeRol('owner') > nivelDeRol('admin'));
    assert.ok(nivelDeRol('admin') > nivelDeRol('vendedor'));
    assert.equal(nivelDeRol('vendedor'), nivelDeRol('operador'));
    assert.equal(nivelDeRol('viewer'), nivelDeRol('vendedor'));
  });

  it('la lista de Tareas: cada uno, su nivel y los de abajo', async () => {
    for (const [quien, u] of [['dueño', dueño], ['admin', admin], ['vendedora', vendedora]]) {
      const r = await call('GET', '/api/tasks?abiertas=1', { as: u });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual(de(r.body.tasks), esperado[quien](), quien);
    }
  });

  it('Hoy con "Todo el equipo" respeta lo mismo', async () => {
    for (const [quien, u] of [['dueño', dueño], ['admin', admin], ['vendedora', vendedora]]) {
      const r = await call('GET', '/api/hoy?todo=1', { as: u });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual(de([...r.body.tareas.vencidas, ...r.body.tareas.hoy]), esperado[quien](), quien);
    }
  });

  it('la ficha del contacto y la oportunidad no muestran las de arriba', async () => {
    for (const [quien, u] of [['admin', admin], ['vendedora', vendedora]]) {
      const ficha = await call('GET', `/api/contacts/${contacto}/ficha`, { as: u });
      assert.equal(ficha.status, 200, JSON.stringify(ficha.body));
      assert.deepEqual(de(ficha.body.tasks), esperado[quien](), `ficha · ${quien}`);
      const op = await call('GET', `/api/leads/${lead}`, { as: u });
      assert.equal(op.status, 200, JSON.stringify(op.body));
      assert.deepEqual(de(op.body.tareas), esperado[quien](), `oportunidad · ${quien}`);
    }
  });

  it('nadie cambia ni borra una tarea de arriba (para quien no la ve, no existe)', async () => {
    assert.equal((await call('PATCH', `/api/tasks/${ids.delDueño}`, { as: admin, body: { title: 'hackeado' } })).status, 404);
    assert.equal((await call('DELETE', `/api/tasks/${ids.delDueño}`, { as: admin })).status, 404);
    assert.equal((await call('PATCH', `/api/tasks/${ids.deAna}`, { as: vendedora, body: { title: 'hackeado' } })).status, 404);
    const { data } = await db.from('tasks').select('title, deleted_at').in('id', [ids.delDueño, ids.deAna]);
    assert.ok(data.every((t) => t.title.startsWith('Tarea ') && !t.deleted_at));
    // Las de su nivel y las de abajo, sí: administración edita una de una vendedora
    assert.equal((await call('PATCH', `/api/tasks/${ids.deLucía}`, { as: admin, body: { priority: 'alta' } })).status, 200);
  });
});
