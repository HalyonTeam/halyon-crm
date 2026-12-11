// Tareas validadas y recordatorios de tareas y reuniones.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let otra;
let dueña;
let vendedor;
let lector;
let contactoAjeno;

before(async () => {
  ws = await createWorkspace({ name: 'Tareas', members: [{ role: 'owner' }, { role: 'vendedor' }, { role: 'viewer' }] });
  [dueña, vendedor, lector] = ws.users;
  otra = await createWorkspace({ name: 'Otra tareas', members: [{ role: 'owner' }] });
  const { data } = await db.from('contacts').insert({ workspace_id: otra.id, name: 'Ajeno' }).select('id').single();
  contactoAjeno = data.id;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('tareas', () => {
  let id;

  it('crea asignada a quien la crea e ignora campos que no son suyos', async () => {
    const r = await call('POST', '/api/tasks', { as: vendedor, body: { title: 'Llamar a Carla', due_date: new Date().toISOString(), workspace_id: otra.id, completed_at: '2020-01-01T00:00:00Z' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    id = r.body.task.id;
    assert.equal(r.body.task.assigned_to, vendedor.memberId);
    assert.equal(r.body.task.completed_at, null);
    const { data } = await db.from('tasks').select('workspace_id').eq('id', id).single();
    assert.equal(data.workspace_id, ws.id);
  });

  it('valida el formato y no deja vincular datos de otra empresa', async () => {
    assert.equal((await call('POST', '/api/tasks', { as: vendedor, body: { title: '' } })).status, 400);
    assert.equal((await call('PATCH', `/api/tasks/${id}`, { as: vendedor, body: { priority: 'urgentísima' } })).status, 400);
    assert.equal((await call('PATCH', `/api/tasks/${id}`, { as: vendedor, body: { contact_id: contactoAjeno } })).status, 404);
    assert.equal((await call('PATCH', `/api/tasks/${id}`, { as: otra.users[0], body: { title: 'x' } })).status, 404);
  });

  it('hecha guarda cuándo y quién; reabrir lo limpia', async () => {
    const r = await call('PATCH', `/api/tasks/${id}`, { as: vendedor, body: { status: 'hecho' } });
    assert.ok(r.body.task.completed_at);
    const r2 = await call('PATCH', `/api/tasks/${id}`, { as: vendedor, body: { status: 'pendiente' } });
    assert.equal(r2.body.task.completed_at, null);
  });

  it('solo lectura puede ver pero no tocar', async () => {
    assert.equal((await call('GET', '/api/tasks', { as: lector })).status, 200);
    assert.equal((await call('POST', '/api/tasks', { as: lector, body: { title: 'x' } })).status, 403);
    assert.equal((await call('DELETE', `/api/tasks/${id}`, { as: lector })).status, 403);
  });
});

describe('recordatorios', () => {
  it('avisa una vez antes de una tarea y de una reunión', async () => {
    const { recordar } = await import('../src/services/recordatorios.js');
    const en = (min) => new Date(Date.now() + min * 60_000).toISOString();
    const { data: t } = await db
      .from('tasks')
      .insert({ workspace_id: ws.id, title: 'Mandar ejemplos', status: 'pendiente', due_date: en(5), assigned_to: dueña.memberId })
      .select('id')
      .single();
    await db.from('tasks').insert({ workspace_id: ws.id, title: 'Para la semana que viene', status: 'pendiente', due_date: en(60 * 24 * 7) });
    const { data: r } = await db.from('reuniones').insert({ workspace_id: ws.id, titulo: 'Reunión con Sofía', inicio: en(10), fin: en(40) }).select('id').single();

    await recordar();
    await recordar(); // la segunda vuelta no repite
    const { data: avisos } = await db.from('notificaciones').select('titulo, para').eq('workspace_id', ws.id);
    const titulos = avisos.map((a) => a.titulo);
    assert.equal(new Set(titulos).size, titulos.length, 'ningún aviso repetido');
    assert.ok(titulos.some((x) => /^Reunión a las \d\d:\d\d: Reunión con Sofía$/.test(x)), JSON.stringify(titulos));
    assert.ok(titulos.some((x) => /^Tarea para las \d\d:\d\d: Mandar ejemplos$/.test(x)));
    assert.ok(!titulos.some((x) => x.includes('semana que viene')), 'lo lejano no se avisa');
    assert.equal(avisos.find((a) => a.titulo.endsWith('Mandar ejemplos')).para, dueña.memberId);

    // Si se mueve la tarea, el recordatorio vuelve a salir
    await call('PATCH', `/api/tasks/${t.id}`, { as: dueña, body: { due_date: en(8) } });
    const { data: movida } = await db.from('tasks').select('recordada_at').eq('id', t.id).single();
    assert.equal(movida.recordada_at, null);
    await db.from('reuniones').delete().eq('id', r.id);
  });
});
