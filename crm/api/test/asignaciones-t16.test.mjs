// Tanda 16 · Avisos al asignar (todas las empresas). Cuando a una persona le
// pasan una tarea, una oportunidad o un proyecto:
//  - le llega el aviso a la campana y al celular, con el link directo;
//  - solo a ella (no a quien la asignó, ni si se la asignó a sí misma);
//  - no si su rol no ve esa sección;
//  - en Hoy lo ve en "Te asignaron" mientras siga pendiente.
// Con los avisos push simulados (nada sale a internet).
process.env.PUSH_MODE = 'simulado';
process.env.IA_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { _enviadosPush } = await import('../src/lib/push.js');
const { esperarAvisos } = await import('../src/services/avisos-push.js');

let ws;
let dueña;
let lucia;
let pedro;
let sinTareas;

/** Los avisos de la campana de una persona. */
async function campana(u) {
  const r = await call('GET', '/api/notificaciones', { as: u });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.avisos;
}

/** Los push simulados que le llegaron a esa persona con ese texto. */
const pushes = (u, texto) => _enviadosPush.filter((x) => x.member_id === u.memberId && x.datos.titulo.includes(texto));

async function anotarCelular(u) {
  const r = await call('POST', '/api/yo/avisos/dispositivos', {
    as: u,
    body: { endpoint: `https://push.simulado.test/${randomBytes(8).toString('hex')}`, keys: { p256dh: randomBytes(32).toString('base64url'), auth: randomBytes(12).toString('base64url') }, nombre: 'Celu' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
}

before(async () => {
  ws = await createWorkspace({
    name: 'Asignaciones',
    members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Lucía' }, { role: 'vendedor', name: 'Pedro' }, { role: 'vendedor', name: 'Sin tareas' }],
    extra: { config: { equipo: { roles_personalizados: [{ id: 'sin-tareas', nombre: 'Sin tareas', base: 'vendedor', secciones: { tareas: 'no' } }] } } },
  });
  [dueña, lucia, pedro, sinTareas] = ws.users;
  await db.from('team_members').update({ rol_personalizado: 'sin-tareas' }).eq('id', sinTareas.memberId);
  for (const u of [dueña, lucia, pedro, sinTareas]) await anotarCelular(u);
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Tareas', () => {
  it('la dueña le asigna una tarea a Lucía: le llega a ella sola, a la campana y al celular, con el link', async () => {
    const marca = `Llamar a Ana ${randomBytes(3).toString('hex')}`;
    const r = await call('POST', '/api/tasks', { as: dueña, body: { title: marca, assigned_to: lucia.memberId, due_date: new Date(Date.now() + 3_600_000).toISOString() } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await esperarAvisos();
    const aviso = (await campana(lucia)).find((a) => a.titulo.includes(marca));
    assert.ok(aviso, 'Lucía tiene el aviso en la campana');
    assert.equal(aviso.titulo, `Dueña te asignó la tarea "${marca}"`);
    assert.equal(aviso.link, `/crm/tareas?tarea=${r.body.task.id}`);
    assert.match(aviso.cuerpo, /^Vence (hoy|mañana)/);
    assert.equal(pushes(lucia, marca).length, 1, 'y al celular, una vez');
    assert.equal(pushes(lucia, marca)[0].datos.link, `/crm/tareas?tarea=${r.body.task.id}`);
    // A nadie más
    assert.ok(!(await campana(pedro)).some((a) => a.titulo.includes(marca)));
    assert.equal(pushes(dueña, marca).length + pushes(pedro, marca).length, 0);
    // Queda quién se la pasó
    const { data } = await db.from('tasks').select('assigned_by, assigned_at').eq('id', r.body.task.id).single();
    assert.equal(data.assigned_by, dueña.memberId);
    assert.ok(data.assigned_at);
  });

  it('si se la asigna a sí misma, no hay aviso', async () => {
    const marca = `Mía ${randomBytes(3).toString('hex')}`;
    const r = await call('POST', '/api/tasks', { as: lucia, body: { title: marca } });
    assert.equal(r.status, 201);
    await esperarAvisos();
    assert.ok(!(await campana(lucia)).some((a) => a.titulo.includes(marca)));
    assert.equal(pushes(lucia, marca).length, 0);
    const { data } = await db.from('tasks').select('assigned_by').eq('id', r.body.task.id).single();
    assert.equal(data.assigned_by, null);
  });

  it('al pasarla a otra persona le llega a la nueva; guardarla sin cambiar de persona no avisa de nuevo', async () => {
    const marca = `Pasar ${randomBytes(3).toString('hex')}`;
    const t = (await call('POST', '/api/tasks', { as: dueña, body: { title: marca, assigned_to: lucia.memberId } })).body.task;
    await esperarAvisos();
    const r = await call('PATCH', `/api/tasks/${t.id}`, { as: dueña, body: { assigned_to: pedro.memberId } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await esperarAvisos();
    assert.equal(pushes(pedro, marca).length, 1);
    await call('PATCH', `/api/tasks/${t.id}`, { as: dueña, body: { title: `${marca} (editada)`, assigned_to: pedro.memberId } });
    await esperarAvisos();
    assert.equal(pushes(pedro, marca).length, 1, 'no se repite');
    assert.equal((await campana(pedro)).filter((a) => a.titulo.includes(marca)).length, 1);
  });

  it('una persona cuyo rol no ve Tareas no recibe el aviso', async () => {
    const marca = `Sin sección ${randomBytes(3).toString('hex')}`;
    const r = await call('POST', '/api/tasks', { as: dueña, body: { title: marca, assigned_to: sinTareas.memberId } });
    assert.equal(r.status, 201);
    await esperarAvisos();
    assert.equal(pushes(sinTareas, marca).length, 0);
    assert.ok(!(await campana(sinTareas)).some((a) => a.titulo.includes(marca)));
  });

  it('si apagó "Lo que te asignan", no le llega al celular (la campana sí lo guarda)', async () => {
    const p = await call('PUT', '/api/yo/avisos', { as: pedro, body: { tipos: { asignacion: false } } });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.ok(p.body.tipos.some((t) => t.id === 'asignacion'), 'se ofrece el tipo');
    const marca = `Apagado ${randomBytes(3).toString('hex')}`;
    await call('POST', '/api/tasks', { as: dueña, body: { title: marca, assigned_to: pedro.memberId } });
    await esperarAvisos();
    assert.equal(pushes(pedro, marca).length, 0);
    await call('PUT', '/api/yo/avisos', { as: pedro, body: { tipos: { asignacion: true } } });
  });
});

describe('Oportunidades y proyectos', () => {
  it('una oportunidad asignada a Lucía le avisa con el link a la oportunidad', async () => {
    const marca = `Consulta ${randomBytes(3).toString('hex')}`;
    const r = await call('POST', '/api/leads', { as: dueña, body: { title: marca, assigned_to: lucia.memberId } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await esperarAvisos();
    const aviso = (await campana(lucia)).find((a) => a.titulo.includes(marca));
    assert.ok(aviso);
    assert.equal(aviso.titulo, `Dueña te asignó la oportunidad "${marca}"`);
    assert.equal(aviso.link, `/crm/embudo?oportunidad=${r.body.lead.id}`);
    assert.equal(pushes(lucia, marca).length, 1);
  });

  it('reasignar una oportunidad le avisa a la nueva persona, no a quien la pasó', async () => {
    const marca = `Reasignada ${randomBytes(3).toString('hex')}`;
    const l = (await call('POST', '/api/leads', { as: lucia, body: { title: marca } })).body.lead;
    await esperarAvisos();
    assert.equal(pushes(lucia, marca).length, 0, 'se la creó ella');
    const r = await call('PATCH', `/api/leads/${l.id}`, { as: lucia, body: { assigned_to: pedro.memberId } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await esperarAvisos();
    assert.equal(pushes(pedro, marca).length, 1);
    assert.equal((await campana(pedro)).find((a) => a.titulo.includes(marca))?.titulo, `Lucía te asignó la oportunidad "${marca}"`);
    assert.equal(pushes(lucia, marca).length, 0);
  });

  it('un proyecto asignado avisa con el link al proyecto', async () => {
    const marca = `Web nueva ${randomBytes(3).toString('hex')}`;
    const r = await call('POST', '/api/projects', { as: dueña, body: { name: marca, assigned_to: pedro.memberId } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await esperarAvisos();
    const aviso = (await campana(pedro)).find((a) => a.titulo.includes(marca));
    assert.ok(aviso);
    assert.equal(aviso.titulo, `Dueña te asignó el proyecto "${marca}"`);
    assert.equal(aviso.link, `/crm/proyectos?proyecto=${r.body.project.id}`);
  });
});

describe('Hoy: "Te asignaron"', () => {
  it('cada persona ve lo que otra le pasó y sigue pendiente; lo hecho o lo propio no', async () => {
    const pendiente = `Hoy pendiente ${randomBytes(3).toString('hex')}`;
    const hecha = `Hoy hecha ${randomBytes(3).toString('hex')}`;
    const t1 = (await call('POST', '/api/tasks', { as: dueña, body: { title: pendiente, assigned_to: lucia.memberId } })).body.task;
    const t2 = (await call('POST', '/api/tasks', { as: dueña, body: { title: hecha, assigned_to: lucia.memberId } })).body.task;
    await call('PATCH', `/api/tasks/${t2.id}`, { as: lucia, body: { status: 'hecho' } });
    const r = await call('GET', '/api/hoy', { as: lucia });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const lista = r.body.te_asignaron;
    assert.ok(Array.isArray(lista));
    const item = lista.find((x) => x.id === t1.id);
    assert.ok(item, 'la pendiente está');
    assert.deepEqual({ tipo: item.tipo, titulo: item.titulo, por: item.por, link: item.link }, { tipo: 'tarea', titulo: pendiente, por: 'Dueña', link: `/crm/tareas?tarea=${t1.id}` });
    assert.ok(!lista.some((x) => x.id === t2.id), 'la hecha no');
    assert.ok(!lista.some((x) => x.titulo.startsWith('Mía ')), 'la que se creó ella no');
    // Las oportunidades que le pasaron también
    assert.ok(lista.some((x) => x.tipo === 'oportunidad' && x.titulo.startsWith('Consulta ')));
    // Aunque mire "Todo el equipo", sigue siendo lo suyo
    const todo = await call('GET', '/api/hoy?todo=1', { as: dueña });
    assert.ok(!todo.body.te_asignaron.some((x) => x.id === t1.id), 'a la dueña no le aparece lo de Lucía');
  });

  it('sin la sección Tareas, no aparecen tareas en "Te asignaron"', async () => {
    const r = await call('GET', '/api/hoy', { as: sinTareas });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(!r.body.te_asignaron.some((x) => x.tipo === 'tarea'));
  });
});
