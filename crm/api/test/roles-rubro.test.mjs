// Roles según el rubro y más de un rol por persona (P24).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let inmo;
let turnos;

before(async () => {
  inmo = await createWorkspace({ name: 'Inmo', members: [{ role: 'owner' }, { role: 'admin' }], extra: { plantillas: ['inmobiliaria'] } });
  turnos = await createWorkspace({ name: 'Estética', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], appointments_enabled: true } });
});

after(async () => {
  await db.from('staff_members').delete().eq('workspace_id', turnos.id);
  await cleanup();
  await stopApi();
});

describe('roles por rubro (P24)', () => {
  it('cada rubro muestra sus roles con sus nombres', async () => {
    const i = await call('GET', '/api/team/roles', { as: inmo.users[0] });
    assert.equal(i.status, 200, JSON.stringify(i.body));
    const nombres = Object.fromEntries(i.body.roles.map((r) => [r.id, r.nombre]));
    assert.equal(nombres.vendedor, 'Asesor comercial');
    assert.equal(nombres.operador, 'Gestión de propiedades');
    const t = await call('GET', '/api/team/roles', { as: turnos.users[0] });
    const nt = Object.fromEntries(t.body.roles.map((r) => [r.id, r.nombre]));
    assert.equal(nt.vendedor, 'Recepción');
    assert.equal(nt.operador, 'Profesional');
    assert.ok(t.body.roles.every((r) => r.ayuda));
  });

  it('una persona puede tener más de un rol y le valen los permisos de todos', async () => {
    const r = await call('POST', '/api/team/invite', { as: inmo.users[0], body: { email: 'ana@inmo.test', roles: ['vendedor', 'admin'] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.deepEqual(r.body.member.roles, ['admin', 'vendedor']);
    assert.equal(r.body.member.role, 'admin', 'el principal es el de más permisos');
    const lista = await call('GET', '/api/team', { as: inmo.users[0] });
    assert.deepEqual(lista.body.members.find((m) => m.email === 'ana@inmo.test').roles, ['admin', 'vendedor']);
    const cambio = await call('PATCH', `/api/team/${r.body.member.id}`, { as: inmo.users[0], body: { roles: ['vendedor', 'operador'] } });
    assert.equal(cambio.status, 200, JSON.stringify(cambio.body));
    assert.equal(cambio.body.member.role, 'vendedor');
    assert.deepEqual(cambio.body.member.roles, ['vendedor', 'operador']);
  });

  it('A21: Roles y permisos muestra solo las secciones del menú del rubro', async () => {
    const secciones = async (u) => (await call('GET', '/api/roles', { as: u })).body.secciones.map((s) => s.id);
    // Turnos: sin Embudo, Proyectos ni Agenda (su semana está en Turnos)
    const t = await secciones(turnos.users[0]);
    assert.deepEqual(t, ['charlas', 'contactos', 'tareas', 'turnos']);
    // Inmobiliaria: sin Turnos
    const i = await secciones(inmo.users[0]);
    assert.ok(i.includes('embudo') && i.includes('proyectos') && i.includes('agenda'));
    assert.ok(!i.includes('turnos'));
  });

  it('un administrador no da el rol de dueño ni mezclado con otros', async () => {
    const r = await call('POST', '/api/team/invite', { as: inmo.users[1], body: { email: 'beto@inmo.test', roles: ['vendedor', 'owner'] } });
    assert.equal(r.status, 403);
  });

  it('en Turnos, "Profesional" suma a la persona a la agenda', async () => {
    const r = await call('POST', '/api/team/invite', { as: turnos.users[0], body: { email: 'lu@estetica.test', name: 'Lu', roles: ['operador'] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const { data } = await db.from('staff_members').select('name').eq('workspace_id', turnos.id).eq('team_member_id', r.body.member.id);
    assert.deepEqual(data.map((s) => s.name), ['Lu']);
  });
});
