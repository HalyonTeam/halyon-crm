// Proyectos: validación, arranque desde una oportunidad, etapas y link público seguro.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

let ws;
let otra;
let dueña;
let lector;

before(async () => {
  ws = await createWorkspace({
    name: 'Proyectos',
    members: [{ role: 'owner' }, { role: 'viewer' }],
    // Como Halyon: cada servicio arranca con sus entregables
    extra: { config: { proyectos: { entregables: { catalogo: ['Recibir fotos', 'Diseño aprobado', 'Productos cargados', 'Web publicada'] } } } },
  });
  [dueña, lector] = ws.users;
  otra = await createWorkspace({ name: 'Otra proyectos', members: [{ role: 'owner' }] });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('proyectos', () => {
  let id;
  let token;

  it('se crea desde una oportunidad ganada con sus datos y entregables base', async () => {
    const { data: c } = await db.from('contacts').insert({ workspace_id: ws.id, name: 'Carla', company: 'Pet Shop Luna' }).select('id').single();
    const { data: l } = await db.from('leads').insert({ workspace_id: ws.id, title: 'Catálogo', contact_id: c.id, stage: 'ganado', monto: 850000, moneda: 'ARS', necesidad: 'catalogo' }).select('id').single();
    const r = await call('POST', '/api/projects', { as: dueña, body: { name: 'Web Pet Shop Luna', lead_id: l.id, workspace_id: otra.id } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const p = r.body.project;
    id = p.id;
    assert.equal(p.stage, 'material');
    assert.equal(p.contact_id, c.id);
    assert.equal(Number(p.monto), 850000);
    assert.equal(p.servicio, 'catalogo');
    assert.ok(p.entregables.length >= 4);
    assert.equal(p.client_name, 'Pet Shop Luna');
  });

  it('valida etapa, montos y vínculos', async () => {
    assert.equal((await call('PATCH', `/api/projects/${id}`, { as: dueña, body: { stage: 'inventada' } })).status, 400);
    assert.equal((await call('PATCH', `/api/projects/${id}`, { as: dueña, body: { cobrado: -1 } })).status, 400);
    const { data: ajeno } = await db.from('contacts').insert({ workspace_id: otra.id, name: 'Ajeno' }).select('id').single();
    assert.equal((await call('PATCH', `/api/projects/${id}`, { as: dueña, body: { contact_id: ajeno.id } })).status, 404);
    assert.equal((await call('PATCH', `/api/projects/${id}`, { as: otra.users[0], body: { name: 'x' } })).status, 404);
    assert.equal((await call('PATCH', `/api/projects/${id}`, { as: lector, body: { name: 'x' } })).status, 403);
  });

  it('terminar guarda cuándo', async () => {
    const r = await call('PATCH', `/api/projects/${id}`, { as: dueña, body: { stage: 'publicado', cobrado: 850000, notes: 'Nota interna: cobró por transferencia' } });
    assert.ok(r.body.project.terminado_at);
  });

  it('el link público muestra el avance pero nunca notas ni plata', async () => {
    const r = await call('POST', `/api/projects/${id}/share`, { as: dueña });
    token = r.body.share_token;
    const base = await startApi();
    const pub = await (await fetch(`${base}/api/public/projects/${token}`)).json();
    assert.equal(pub.ok, true);
    const texto = JSON.stringify(pub);
    assert.doesNotMatch(texto, /Nota interna|850000|monto|cobrado|notes|contact_id|workspace_id/);
    assert.ok(pub.project.entregables.length);
    assert.ok(pub.etapas.length);
  });

  it('regenerar invalida el link viejo y apagar lo corta', async () => {
    const base = await startApi();
    const r = await call('POST', `/api/projects/${id}/share/regenerate`, { as: dueña });
    assert.notEqual(r.body.share_token, token);
    assert.equal((await fetch(`${base}/api/public/projects/${token}`)).status, 404);
    await call('DELETE', `/api/projects/${id}/share`, { as: dueña });
    assert.equal((await fetch(`${base}/api/public/projects/${r.body.share_token}`)).status, 404);
  });
});

describe('proyectos por rubro', () => {
  it('Inmobiliaria: la propiedad arranca con su lista y sus etapas', async () => {
    const inmo = await createWorkspace({ name: 'Inmo proyectos', members: [{ role: 'owner' }], extra: { plantillas: ['inmobiliaria'] } });
    const r = await call('POST', '/api/projects', { as: inmo.users[0], body: { name: 'Depto 3 amb. en Centro', rubro_data: { operacion: 'venta', direccion: 'San Martín 450' } } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.project.stage, 'captacion');
    assert.ok(r.body.project.entregables.some((e) => e.texto === 'Publicada en portales'));
    assert.equal(r.body.project.rubro_data.operacion, 'venta');
    const w = await call('GET', '/api/workspace', { as: inmo.users[0] });
    assert.equal(w.body.workspace.textos.proyectos, 'Propiedades');
    assert.equal(w.body.workspace.plantilla_principal, 'inmobiliaria');
    assert.deepEqual(w.body.workspace.embudo.necesidades.map((n) => n.id), ['compra', 'alquiler', 'venta', 'tasacion']);
    assert.equal(w.body.workspace.config, undefined, 'la configuración no sale entera');
  });
});

describe('link público: qué muestra y hasta cuándo', () => {
  it('muestra solo lo elegido y deja de andar al vencer', async () => {
    const { users: [yo] } = await createWorkspace({ name: 'Link público' });
    const p = (await call('POST', '/api/projects', { as: yo, body: { name: 'Web', client_name: 'Carla', delivery_date: '2030-01-10', entregables: [{ id: 'e1', texto: 'Diseño', hecho: true }] } })).body.project;
    const token = (await call('POST', `/api/projects/${p.id}/share`, { as: yo })).body.share_token;
    const todo = await call('GET', `/api/public/projects/${token}`);
    assert.equal(todo.body.project.client_name, 'Carla');
    assert.equal(todo.body.project.entregables.length, 1);

    const c = await call('PATCH', `/api/projects/${p.id}`, { as: yo, body: { share_campos: { cliente: false, entrega: false } } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.project.share_campos.entregables, true, 'lo que no se cambió queda');
    const menos = await call('GET', `/api/public/projects/${token}`);
    assert.equal(menos.body.project.client_name, null);
    assert.equal(menos.body.project.delivery_date, null);
    assert.equal(menos.body.project.entregables.length, 1);

    await call('PATCH', `/api/projects/${p.id}`, { as: yo, body: { share_vence_at: new Date(Date.now() - 60_000).toISOString() } });
    const vencido = await call('GET', `/api/public/projects/${token}`);
    assert.equal(vencido.status, 404);
    assert.match(vencido.body.error, /venció/);
  });
});
