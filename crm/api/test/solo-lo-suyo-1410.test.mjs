// Auditoría de seguridad del 14/10: con "solo lo suyo", un vendedor no puede
// tocar la oportunidad de un compañero vinculándola desde una reunión, una
// tarea, un proyecto o una nota, ni cancelar o quedarse con una reunión que
// tiene a otra persona de responsable.
import { randomBytes } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let a;
let b;
let leadB;
let reunionB;
const en = (h) => new Date(Date.now() + h * 3_600_000).toISOString();

before(async () => {
  w = await createWorkspace({
    name: 'Solo lo suyo 14-10',
    members: [{ role: 'owner' }, { role: 'vendedor', name: 'A' }, { role: 'vendedor', name: 'B' }],
    extra: { plantillas: ['ventas'], config: { equipo: { vendedor_ve: 'lo_suyo' } } },
  });
  [, a, b] = w.users;
  const { data: l } = await db.from('leads').insert({ workspace_id: w.id, title: 'Oportunidad de B', stage: 'nuevo', assigned_to: b.memberId, proxima_accion: 'Llamar el lunes', monto: 4321 }).select('id').single();
  leadB = l.id;
  const { data: r } = await db.from('reuniones').insert({ workspace_id: w.id, titulo: 'Reunión de B', inicio: en(48), fin: en(49), responsable_id: b.memberId }).select('id').single();
  reunionB = r.id;
});
after(async () => {
  await cleanup();
  await stopApi();
});

describe('solo lo suyo: vincular la oportunidad de un compañero', () => {
  it('la oportunidad de B no se ve (como antes)', async () => {
    assert.equal((await call('GET', `/api/leads/${leadB}`, { as: a })).status, 404);
  });

  it('crear una reunión con la oportunidad de B: 404 y la oportunidad queda igual', async () => {
    const r = await call('POST', '/api/reuniones', { as: a, body: { titulo: 'Puesto por A', inicio: en(24), fin: en(25), lead_id: leadB, con_meet: false } });
    assert.equal(r.status, 404, JSON.stringify(r.body));
    const { data } = await db.from('leads').select('stage, proxima_accion').eq('id', leadB).single();
    assert.deepEqual(data, { stage: 'nuevo', proxima_accion: 'Llamar el lunes' });
  });

  it('crear una tarea, un proyecto o una nota con la oportunidad de B: 404', async () => {
    assert.equal((await call('POST', '/api/tasks', { as: a, body: { title: 'x', lead_id: leadB } })).status, 404);
    assert.equal((await call('POST', '/api/projects', { as: a, body: { name: 'Proyecto de A', lead_id: leadB } })).status, 404);
    assert.equal((await call('POST', '/api/notas', { as: a, body: { texto: 'nota', lead_id: leadB } })).status, 404);
  });

  it('con una oportunidad propia, sí', async () => {
    const { data: l } = await db.from('leads').insert({ workspace_id: w.id, title: 'Oportunidad de A', stage: 'nuevo', assigned_to: a.memberId }).select('id').single();
    const r = await call('POST', '/api/tasks', { as: a, body: { title: 'Llamar', lead_id: l.id } });
    assert.ok(r.status < 300, JSON.stringify(r.body));
  });
});

describe('solo lo suyo: la reunión que tiene a otra persona de responsable', () => {
  it('A no la ve en la lista, en Hoy ni en su calendario exportado (verificación final del 14/10)', async () => {
    const ahora = new Date();
    const { data: hoy } = await db.from('reuniones').insert({ workspace_id: w.id, titulo: 'Reunión de hoy de B', inicio: new Date(ahora.getTime() + 20 * 60_000).toISOString(), fin: new Date(ahora.getTime() + 50 * 60_000).toISOString(), responsable_id: b.memberId }).select('id').single();
    const lista = await call('GET', '/api/reuniones', { as: a });
    assert.equal(lista.status, 200);
    assert.ok(!lista.body.reuniones.some((r) => r.id === reunionB || r.id === hoy.id), 'no está en la lista');
    const deB = await call('GET', '/api/reuniones', { as: b });
    assert.ok(deB.body.reuniones.some((r) => r.id === reunionB), 'B sí la ve');
    const h = await call('GET', '/api/hoy', { as: a });
    assert.equal(h.status, 200);
    assert.ok(!JSON.stringify(h.body.reuniones ?? []).includes('Reunión de hoy de B'), 'no está en Hoy');
    const tok = randomBytes(18).toString('hex');
    await db.from('team_members').update({ calendario_token: tok }).eq('id', a.memberId);
    const ics = await call('GET', `/api/public/calendario/${tok}.ics`);
    assert.equal(ics.status, 200);
    assert.ok(!String(typeof ics.body === 'string' ? ics.body : JSON.stringify(ics.body)).includes('Reunión de B'), 'no está en el calendario');
  });

  it('A no la cancela, no la borra ni se la queda', async () => {
    assert.equal((await call('PATCH', `/api/reuniones/${reunionB}`, { as: a, body: { estado: 'cancelada' } })).status, 404);
    assert.equal((await call('PATCH', `/api/reuniones/${reunionB}`, { as: a, body: { responsable_id: a.memberId } })).status, 404);
    assert.equal((await call('DELETE', `/api/reuniones/${reunionB}`, { as: a })).status, 404);
    const { data } = await db.from('reuniones').select('estado, responsable_id, deleted_at').eq('id', reunionB).single();
    assert.equal(data.responsable_id, b.memberId);
    assert.equal(data.deleted_at, null);
    assert.notEqual(data.estado, 'cancelada');
  });

  it('B sí la puede cambiar, pero no pasársela a otra persona', async () => {
    assert.equal((await call('PATCH', `/api/reuniones/${reunionB}`, { as: b, body: { titulo: 'Reunión de B (cambiada)' } })).status, 200);
    assert.equal((await call('PATCH', `/api/reuniones/${reunionB}`, { as: b, body: { responsable_id: a.memberId } })).status, 403);
  });
});
