// Tanda 1 (A1 y A2): una sola regla de quién ve qué tareas y quién las cierra.
// - La lista de /api/tasks: dueños reciben todas; "ven todo", las del equipo
//   menos las de arriba (jerarquía, 05/10: tareas-jerarquia.test.mjs); "solo lo suyo",
//   las suyas y las de nadie.
// - /api/workspace dice si a la persona le llega lo del equipo (ve_equipo):
//   es lo que decide el botón "Todo el equipo" de Tareas, la Agenda y Hoy.
// - Hoy, sin pedir el equipo, trae solo las suyas y las de nadie.
// - Una vendedora no cierra ni borra la tarea de otra persona; las suyas y
//   las de nadie, sí. El dueño, cualquiera.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { olvidarVisibilidad } from '../src/services/permisos.js';

let ws;
let dueño;
let vendedora;
let otraVendedora;
const ids = {};

const ayer = () => new Date(Date.now() - 86_400_000).toISOString();

async function verSoloLoSuyo(si) {
  await db.from('workspaces').update({ config: si ? { equipo: { vendedor_ve: 'lo_suyo' } } : {} }).eq('id', ws.id);
  olvidarVisibilidad(ws.id);
}

before(async () => {
  ws = await createWorkspace({ name: 'Quién ve', members: [{ role: 'owner', name: 'Maxi' }, { role: 'vendedor', name: 'Lucía' }, { role: 'vendedor', name: 'Sofía' }] });
  [dueño, vendedora, otraVendedora] = ws.users;
  const filas = [
    ['delDueño', 'Llamar a Sofía (de Maxi)', dueño.memberId],
    ['deLucía', 'Mandar el presupuesto (de Lucía)', vendedora.memberId],
    ['deNadie', 'Ordenar la agenda (de nadie)', null],
    ['deSofía', 'Pasar fotos (de Sofía)', otraVendedora.memberId],
  ];
  for (const [clave, title, assigned_to] of filas) {
    const { data, error } = await db.from('tasks').insert({ workspace_id: ws.id, title, status: 'pendiente', due_date: ayer(), assigned_to }).select('id').single();
    if (error) throw error;
    ids[clave] = data.id;
  }
});

after(async () => {
  await cleanup();
  await stopApi();
});

const titulos = (r) => r.body.tasks.map((t) => t.id).sort();

describe('A1 · quién ve qué tareas', () => {
  it('el dueño recibe todas y puede ver el equipo', async () => {
    const r = await call('GET', '/api/tasks?abiertas=1', { as: dueño });
    assert.equal(r.status, 200);
    assert.deepEqual(titulos(r), Object.values(ids).sort());
    assert.equal((await call('GET', '/api/workspace', { as: dueño })).body.ve_equipo, true);
  });

  it('una vendedora con "ven todo" recibe las del equipo menos las del dueño (por jerarquía, 05/10) y puede ver el equipo', async () => {
    await verSoloLoSuyo(false);
    const r = await call('GET', '/api/tasks?abiertas=1', { as: vendedora });
    assert.deepEqual(titulos(r), [ids.deLucía, ids.deNadie, ids.deSofía].sort());
    assert.equal((await call('GET', '/api/workspace', { as: vendedora })).body.ve_equipo, true);
  });

  it('una vendedora con "solo lo suyo" recibe las suyas y las de nadie, y no ve el equipo', async () => {
    await verSoloLoSuyo(true);
    try {
      const r = await call('GET', '/api/tasks?abiertas=1', { as: vendedora });
      assert.deepEqual(titulos(r), [ids.deLucía, ids.deNadie].sort());
      assert.equal((await call('GET', '/api/workspace', { as: vendedora })).body.ve_equipo, false);
    } finally {
      await verSoloLoSuyo(false);
    }
  });

  it('Hoy, sin pedir el equipo, trae las mías y las de nadie (igual que Tareas y la Agenda)', async () => {
    for (const quien of [dueño, vendedora]) {
      const r = await call('GET', '/api/hoy', { as: quien });
      assert.equal(r.status, 200);
      const vistas = [...r.body.tareas.vencidas, ...r.body.tareas.hoy].map((t) => t.id).sort();
      const esperadas = [quien === dueño ? ids.delDueño : ids.deLucía, ids.deNadie].sort();
      assert.deepEqual(vistas, esperadas, `Hoy de ${quien.role}`);
    }
  });
});

describe('A2 · nadie cierra lo ajeno sin querer', () => {
  it('una vendedora no puede tildar ni borrar la tarea de otra vendedora', async () => {
    const r = await call('PATCH', `/api/tasks/${ids.deSofía}`, { as: vendedora, body: { status: 'hecho' } });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.match(r.body.error, /otra persona/);
    assert.equal((await call('DELETE', `/api/tasks/${ids.deSofía}`, { as: vendedora })).status, 403);
    const { data } = await db.from('tasks').select('status, deleted_at').eq('id', ids.deSofía).single();
    assert.equal(data.status, 'pendiente');
    assert.equal(data.deleted_at, null);
  });

  it('la del dueño ni la ve (jerarquía, 05/10): no la puede tildar ni borrar', async () => {
    assert.equal((await call('PATCH', `/api/tasks/${ids.delDueño}`, { as: vendedora, body: { status: 'hecho' } })).status, 404);
    assert.equal((await call('DELETE', `/api/tasks/${ids.delDueño}`, { as: vendedora })).status, 404);
    const { data } = await db.from('tasks').select('status, deleted_at').eq('id', ids.delDueño).single();
    assert.deepEqual(data, { status: 'pendiente', deleted_at: null });
  });

  it('sí puede cambiarle otra cosa que no sea el estado (por ejemplo, la fecha)', async () => {
    const r = await call('PATCH', `/api/tasks/${ids.deSofía}`, { as: vendedora, body: { due_date: new Date().toISOString() } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  });

  it('puede tildar las suyas y las de nadie, y deshacerlo', async () => {
    for (const id of [ids.deLucía, ids.deNadie]) {
      const r = await call('PATCH', `/api/tasks/${id}`, { as: vendedora, body: { status: 'hecho' } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.ok(r.body.task.completed_at);
      const d = await call('PATCH', `/api/tasks/${id}`, { as: vendedora, body: { status: 'pendiente' } });
      assert.equal(d.status, 200);
      assert.equal(d.body.task.completed_at, null);
    }
  });

  it('el dueño puede tildar la tarea de una vendedora', async () => {
    const r = await call('PATCH', `/api/tasks/${ids.deSofía}`, { as: dueño, body: { status: 'hecho' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  });
});
