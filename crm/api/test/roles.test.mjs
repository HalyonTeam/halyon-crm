// Roles (handoff 4.3): dueño, administrador, vendedor y solo lectura.
// Reglas del equipo y "el vendedor ve solo lo suyo" validados en la API.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { buscarContactos } from '../src/services/asistente.js';
import { olvidarVisibilidad, vendedorVe } from '../src/services/permisos.js';

let ws;
let dueño;
let admin;
let ana; // vendedora
let beto; // vendedor
let lector;

before(async () => {
  ws = await createWorkspace({
    name: 'Roles',
    members: [{ role: 'owner', name: 'Dueño' }, { role: 'admin', name: 'Admin' }, { role: 'vendedor', name: 'Ana' }, { role: 'vendedor', name: 'Beto' }, { role: 'viewer', name: 'Lector' }],
  });
  [dueño, admin, ana, beto, lector] = ws.users;
});

after(async () => {
  await db.from('conversaciones').delete().eq('workspace_id', ws.id);
  await db.from('notas').delete().eq('workspace_id', ws.id);
  await db.from('actividad').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('equipo', () => {
  it('un administrador no toca al dueño ni nombra dueños', async () => {
    const a = await call('PATCH', `/api/team/${dueño.memberId}`, { as: admin, body: { role: 'vendedor' } });
    assert.equal(a.status, 403);
    const b = await call('DELETE', `/api/team/${dueño.memberId}`, { as: admin });
    assert.equal(b.status, 403);
    const c = await call('PATCH', `/api/team/${ana.memberId}`, { as: admin, body: { role: 'owner' } });
    assert.equal(c.status, 403);
    const d = await call('POST', '/api/team/invite', { as: admin, body: { email: 'otro@test.halyon', role: 'owner' } });
    assert.equal(d.status, 403);
    const ok = await call('PATCH', `/api/team/${beto.memberId}`, { as: admin, body: { role: 'vendedor' } });
    assert.equal(ok.status, 200);
  });

  it('nadie se saca a sí mismo y siempre queda un dueño', async () => {
    const a = await call('DELETE', `/api/team/${dueño.memberId}`, { as: dueño });
    assert.equal(a.status, 400);
    const b = await call('PATCH', `/api/team/${admin.memberId}`, { as: admin, body: { role: 'vendedor' } });
    assert.equal(b.status, 400);
  });

  it('solo lectura no escribe y ventas no borra oportunidades', async () => {
    const no = await call('POST', '/api/leads', { as: lector, body: { title: 'X' } });
    assert.equal(no.status, 403);
    const l = await call('POST', '/api/leads', { as: ana, body: { title: 'De Ana' } });
    assert.equal(l.status, 201);
    const borrar = await call('DELETE', `/api/leads/${l.body.lead.id}`, { as: ana });
    assert.equal(borrar.status, 403);
    const borraAdmin = await call('DELETE', `/api/leads/${l.body.lead.id}`, { as: admin });
    assert.equal(borraAdmin.status, 200);
  });
});

describe('contactos, notas y módulos ocultos', () => {
  it('solo lectura no carga; ventas no borra, no importa ni fusiona', async () => {
    assert.equal((await call('POST', '/api/contacts', { as: lector, body: { name: 'X' } })).status, 403);
    const c = await call('POST', '/api/contacts', { as: ana, body: { name: 'Cliente de Ana' } });
    assert.equal(c.status, 201);
    assert.equal((await call('DELETE', `/api/contacts/${c.body.contact.id}`, { as: ana })).status, 403);
    assert.equal((await call('POST', '/api/contacts/importar', { as: ana, body: { contactos: [] } })).status, 403);
    assert.equal((await call('POST', `/api/contacts/${c.body.contact.id}/fusionar`, { as: ana, body: { con: c.body.contact.id } })).status, 403);
    assert.equal((await call('DELETE', `/api/contacts/${c.body.contact.id}`, { as: admin })).status, 200);
  });

  it('una nota la cambia quien la escribió o un administrador', async () => {
    const c = await call('POST', '/api/contacts', { as: ana, body: { name: 'Con nota' } });
    const n = await call('POST', '/api/notas', { as: ana, body: { texto: 'De Ana', contact_id: c.body.contact.id } });
    assert.equal(n.status, 201, JSON.stringify(n.body));
    assert.equal((await call('POST', '/api/notas', { as: lector, body: { texto: 'X', contact_id: c.body.contact.id } })).status, 403);
    assert.equal((await call('PATCH', `/api/notas/${n.body.nota.id}`, { as: beto, body: { texto: 'Cambiada por Beto' } })).status, 403);
    assert.equal((await call('PATCH', `/api/notas/${n.body.nota.id}`, { as: ana, body: { texto: 'Corregida' } })).status, 200);
    assert.equal((await call('DELETE', `/api/notas/${n.body.nota.id}`, { as: admin })).status, 200);
  });

  it('Productos anda para quien vende y solo lectura no carga; la ruta vieja de reservas ya no existe (AU-38)', async () => {
    // Desde el Bloque 11 (V1), Productos es parte de Ventas: la empresa que vende lo tiene
    assert.equal((await call('GET', '/api/products', { as: dueño })).status, 200);
    assert.equal((await call('POST', '/api/products', { as: lector, body: { name: 'No' } })).status, 403);
    assert.equal((await call('POST', '/api/reservations', { as: dueño, body: {} })).status, 404);
  });

  it('una empresa que no vende ni tiene Productos prendido no los ve', async () => {
    const soloTurnos = await createWorkspace({ name: 'Sin productos', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true } });
    assert.equal((await call('GET', '/api/products', { as: soloTurnos.users[0] })).status, 403);
    assert.equal((await call('POST', '/api/products', { as: soloTurnos.users[0], body: { name: 'No' } })).status, 403);
    // Y cargar una oportunidad donde no hay embudo avisa claro (antes era un error interno)
    const lead = await call('POST', '/api/leads', { as: soloTurnos.users[0], body: { title: 'No hay embudo' } });
    assert.ok([400, 403, 409].includes(lead.status), `${lead.status} ${JSON.stringify(lead.body)}`);
    assert.doesNotMatch(lead.body.error ?? '', /interno/i);
  });
});

describe('qué ve ventas', () => {
  let deBeto;
  let deAna;
  let sinNadie;
  let charlaBeto;
  let tareaBeto;

  before(async () => {
    deBeto = (await call('POST', '/api/leads', { as: beto, body: { title: 'De Beto' } })).body.lead;
    deAna = (await call('POST', '/api/leads', { as: ana, body: { title: 'Otra de Ana' } })).body.lead;
    sinNadie = (await call('POST', '/api/leads', { as: dueño, body: { title: 'Sin nadie', assigned_to: null } })).body.lead;
    const { data: c1 } = await db.from('conversaciones').insert({ workspace_id: ws.id, cuenta: 'cuenta:x', contacto_ref: '+5491100000001', asignada_a: beto.memberId, no_leidos: 2 }).select('id').single();
    await db.from('conversaciones').insert({ workspace_id: ws.id, cuenta: 'cuenta:x', contacto_ref: '+5491100000002', asignada_a: null, no_leidos: 1 });
    charlaBeto = c1.id;
    tareaBeto = (await call('POST', '/api/tasks', { as: beto, body: { title: 'Llamar' } })).body.task;
  });

  it('por defecto ven todo', async () => {
    const r = await call('GET', '/api/leads', { as: ana });
    assert.ok(r.body.leads.some((l) => l.id === deBeto.id));
    const v = await call('GET', '/api/team/visibilidad', { as: dueño });
    assert.equal(v.body.vendedor_ve, 'todo');
  });

  it('A4: aun viendo todo, el número de sin leer de Ana es lo suyo y lo sin asignar; el del dueño, todo', async () => {
    assert.equal((await call('GET', '/api/conversaciones/no-leidas', { as: ana })).body.chats, 1);
    assert.equal((await call('GET', '/api/conversaciones/no-leidas', { as: dueño })).body.chats, 2);
  });

  it('solo dueños y administradores lo cambian', async () => {
    const no = await call('PUT', '/api/team/visibilidad', { as: ana, body: { vendedor_ve: 'lo_suyo' } });
    assert.equal(no.status, 403);
    const ok = await call('PUT', '/api/team/visibilidad', { as: admin, body: { vendedor_ve: 'lo_suyo' } });
    assert.equal(ok.body.vendedor_ve, 'lo_suyo');
  });

  it('con "lo suyo", Ana ve lo suyo y lo sin asignar, nada de Beto', async () => {
    const r = await call('GET', '/api/leads', { as: ana });
    const ids = r.body.leads.map((l) => l.id);
    assert.ok(ids.includes(deAna.id));
    assert.ok(ids.includes(sinNadie.id));
    assert.ok(!ids.includes(deBeto.id));
    assert.equal((await call('GET', `/api/leads/${deBeto.id}`, { as: ana })).status, 404);
    assert.equal((await call('PATCH', `/api/leads/${deBeto.id}`, { as: ana, body: { title: 'mío' } })).status, 404);

    const charlas = await call('GET', '/api/conversaciones', { as: ana });
    assert.ok(!charlas.body.conversaciones.some((c) => c.id === charlaBeto));
    assert.equal(charlas.body.conversaciones.length, 1, 'la sin asignar sí');
    assert.equal((await call('GET', `/api/conversaciones/${charlaBeto}`, { as: ana })).status, 404);
    assert.equal((await call('POST', `/api/conversaciones/${charlaBeto}/mensajes`, { as: ana, body: { texto: 'hola' } })).status, 404);
    const noLeidas = await call('GET', '/api/conversaciones/no-leidas', { as: ana });
    assert.equal(noLeidas.body.charlas, 1);

    const tareas = await call('GET', '/api/tasks', { as: ana });
    assert.ok(!tareas.body.tasks.some((t) => t.id === tareaBeto.id));
    assert.equal((await call('PATCH', `/api/tasks/${tareaBeto.id}`, { as: ana, body: { status: 'hecho' } })).status, 404);
  });

  it('con "lo suyo", la ficha del contacto no muestra lo de Beto (SA-04)', async () => {
    const tel = '+5491100000009';
    const { data: c } = await db.from('contacts').insert({ workspace_id: ws.id, name: 'Cliente compartido', phone: tel }).select('id').single();
    const { data: lb } = await db.from('leads').insert({ workspace_id: ws.id, title: 'Lead de Beto', contact_id: c.id, assigned_to: beto.memberId }).select('id').single();
    const { data: la } = await db.from('leads').insert({ workspace_id: ws.id, title: 'Lead libre', contact_id: c.id }).select('id').single();
    await db.from('notas').insert([
      { workspace_id: ws.id, contact_id: c.id, lead_id: lb.id, texto: 'Secreto de Beto' },
      { workspace_id: ws.id, contact_id: c.id, texto: 'Nota del contacto' },
    ]);
    await db.from('tasks').insert({ workspace_id: ws.id, title: 'Tarea de Beto', status: 'pendiente', priority: 'media', contact_id: c.id, assigned_to: beto.memberId });
    await db.from('actividad').insert({ workspace_id: ws.id, contact_id: c.id, lead_id: lb.id, tipo: 'etapa', detalle: {} });
    const ini = new Date(Date.now() + 86_400_000);
    await db.from('reuniones').insert({ workspace_id: ws.id, contact_id: c.id, lead_id: lb.id, titulo: 'Reunión de Beto', inicio: ini.toISOString(), fin: new Date(ini.getTime() + 1_800_000).toISOString() });
    const { data: conv } = await db.from('conversaciones').insert({ workspace_id: ws.id, cuenta: 'cuenta:x', contacto_ref: tel, contact_id: c.id, asignada_a: beto.memberId }).select('id').single();
    const m = await db.from('mensajes').insert({ workspace_id: ws.id, channel: 'whatsapp', direction: 'inbound', waba_phone: 'cuenta:x', contact_phone: tel, contact_id: c.id, conversacion_id: conv.id, type: 'text', body: 'Mensaje para Beto', status: 'received', external_id: `wamid.ROL${Date.now()}`, sent_at: new Date().toISOString() });
    assert.equal(m.error, null, m.error?.message);

    const r = await call('GET', `/api/contacts/${c.id}/ficha`, { as: ana });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.leads.map((l) => l.id), [la.id]);
    assert.deepEqual(r.body.notas.map((n) => n.texto), ['Nota del contacto']);
    assert.equal(r.body.tasks.length, 0);
    assert.equal(r.body.reuniones.length, 0);
    assert.ok(!r.body.actividad.some((a) => a.lead_id === lb.id));
    assert.equal(r.body.mensajes.length, 0);

    const d = await call('GET', `/api/contacts/${c.id}/ficha`, { as: dueño });
    assert.equal(d.body.leads.length, 2);
    assert.equal(d.body.notas.length, 2);
    assert.equal(d.body.tasks.length, 1);
    assert.equal(d.body.mensajes.length, 1);

    // El asistente de IA tampoco le cuenta las oportunidades de Beto
    const ana2 = { ...ana, workspaceId: ws.id, role: 'vendedor' };
    const encontrados = await buscarContactos(ws.id, 'compartido', ana2);
    assert.deepEqual(encontrados[0].oportunidades.map((o) => o.title), ['Lead libre']);
    // Tampoco por URL directa
    const notas = await call('GET', `/api/notas?lead_id=${lb.id}`, { as: ana });
    assert.equal(notas.body.notas.length, 0);
    const reus = await call('GET', '/api/reuniones', { as: ana });
    assert.ok(!reus.body.reuniones.some((x) => x.titulo === 'Reunión de Beto'));
    const { data: pb } = await db.from('projects').insert({ workspace_id: ws.id, name: 'Proyecto de Beto', lead_id: lb.id, contact_id: c.id }).select('id').single();
    assert.equal((await call('GET', `/api/projects/${pb.id}`, { as: ana })).status, 404);
    assert.ok(!(await call('GET', '/api/projects', { as: ana })).body.projects.some((x) => x.id === pb.id));
    assert.equal((await call('GET', `/api/projects/${pb.id}`, { as: dueño })).status, 200);
    await db.from('mensajes').delete().eq('conversacion_id', conv.id);
    await db.from('conversaciones').delete().eq('id', conv.id);
  });

  it('si no se puede leer la regla, no se abre todo (SA-04)', async () => {
    olvidarVisibilidad('no-es-una-empresa');
    assert.equal(await vendedorVe('no-es-una-empresa'), 'lo_suyo');
  });

  it('el dueño y Beto siguen viendo lo de Beto', async () => {
    assert.equal((await call('GET', `/api/leads/${deBeto.id}`, { as: beto })).status, 200);
    assert.equal((await call('GET', `/api/leads/${deBeto.id}`, { as: dueño })).status, 200);
    const charlas = await call('GET', '/api/conversaciones', { as: dueño });
    assert.equal(charlas.body.conversaciones.length, 2);
  });
});
