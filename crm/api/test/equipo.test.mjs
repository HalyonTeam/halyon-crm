// Equipo (auditoría SEG-03): reinvitar no le cambia el rol a nadie y los
// cambios de rol, desactivaciones y bajas valen desde el próximo pedido.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let dueño;
let admin;
let vende;
let otro;
let tercero;

before(async () => {
  ws = await createWorkspace({
    name: 'Equipo',
    members: [{ role: 'owner' }, { role: 'admin' }, { role: 'vendedor' }, { role: 'vendedor' }, { role: 'vendedor' }],
  });
  [dueño, admin, vende, otro, tercero] = ws.users;
});

after(async () => {
  await cleanup();
  await stopApi();
});

const rolDe = async (memberId) => (await db.from('team_members').select('role, status').eq('id', memberId).single()).data;

describe('reinvitar', () => {
  it('un administrador no degrada al dueño reinvitándolo', async () => {
    const r = await call('POST', '/api/team/invite', { as: admin, body: { email: dueño.email, role: 'vendedor' } });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'ya_en_el_equipo');
    assert.deepEqual(await rolDe(dueño.memberId), { role: 'owner', status: 'activo' });
  });

  it('tampoco le cambia el rol a otra persona del equipo', async () => {
    const r = await call('POST', '/api/team/invite', { as: dueño, body: { email: vende.email.toUpperCase(), role: 'viewer' } });
    assert.equal(r.status, 409);
    assert.equal((await rolDe(vende.memberId)).role, 'vendedor');
  });

  it('a quien se sacó sí se lo puede volver a invitar', async () => {
    assert.equal((await call('DELETE', `/api/team/${tercero.memberId}`, { as: dueño })).status, 200);
    const r = await call('POST', '/api/team/invite', { as: admin, body: { email: tercero.email, role: 'vendedor' } });
    assert.equal(r.status, 201);
    assert.equal(r.body.member.status, 'pendiente');
  });

  it('CV-146: si vuelve a entrar con su misma cuenta, la invitación queda aceptada', async () => {
    // Como quedó en producción: la cuenta unida pero "pendiente"
    await db.from('team_members').update({ firebase_uid: tercero.uid, status: 'pendiente' }).eq('id', tercero.memberId);
    assert.equal((await call('GET', '/api/workspace', { as: tercero })).status, 200);
    assert.equal((await rolDe(tercero.memberId)).status, 'activo');
  });
});

describe('los cambios valen al instante', () => {
  it('bajar a solo lectura corta la escritura en el próximo pedido', async () => {
    assert.equal((await call('POST', '/api/leads', { as: vende, body: { title: 'Antes' } })).status, 201);
    assert.equal((await call('PATCH', `/api/team/${vende.memberId}`, { as: admin, body: { role: 'viewer' } })).status, 200);
    assert.equal((await call('POST', '/api/leads', { as: vende, body: { title: 'Después' } })).status, 403);
  });

  it('desactivar corta el acceso en el próximo pedido', async () => {
    assert.equal((await call('GET', '/api/workspace', { as: otro })).status, 200);
    assert.equal((await call('PATCH', `/api/team/${otro.memberId}`, { as: admin, body: { status: 'inactivo' } })).status, 200);
    const r = await call('GET', '/api/workspace', { as: otro });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'user_inactive');
  });

  it('sacar del equipo corta el acceso en el próximo pedido', async () => {
    assert.equal((await call('PATCH', `/api/team/${otro.memberId}`, { as: admin, body: { status: 'activo' } })).status, 200);
    assert.equal((await call('GET', '/api/workspace', { as: otro })).status, 200);
    assert.equal((await call('DELETE', `/api/team/${otro.memberId}`, { as: admin })).status, 200);
    const r = await call('GET', '/api/workspace', { as: otro });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'user_not_registered');
  });
});

describe('CV-39 · reenviar la invitación', () => {
  it('el dueño la reenvía a quien todavía no entró; a quien ya entró, no; un vendedor no puede', async () => {
    process.env.EMAIL_MODE = 'simulado';
    const mail = `reenviar-${Date.now()}@test.halyon`;
    const inv = await call('POST', '/api/team/invite', { as: dueño, body: { email: mail, roles: ['vendedor'] } });
    assert.equal(inv.status, 201, JSON.stringify(inv.body));
    const id = inv.body.member.id;
    const r = await call('POST', `/api/team/${id}/reenviar`, { as: dueño, body: {} });
    assert.ok([200, 503].includes(r.status), JSON.stringify(r.body));
    if (r.status === 200) assert.equal(r.body.email, mail);
    assert.equal((await call('POST', `/api/team/${id}/reenviar`, { as: vende, body: {} })).status, 403);
    const yaEntro = await call('POST', `/api/team/${admin.memberId}/reenviar`, { as: dueño, body: {} });
    assert.equal(yaEntro.status, 409);
    assert.equal((await call('POST', `/api/team/00000000-0000-0000-0000-000000000000/reenviar`, { as: dueño, body: {} })).status, 404);
    await db.from('team_members').delete().eq('id', id);
  });
});

describe('CV-42 · foto de perfil sin Google', () => {
  it('cada uno sube su foto, el equipo la ve y se puede sacar; solo imágenes', async () => {
    const foto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
    const r = await call('PUT', '/api/yo/foto', { as: vende, body: { foto } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const lista = await call('GET', '/api/team', { as: dueño });
    assert.equal(lista.body.members.find((m) => m.id === vende.memberId).avatar_url, foto);
    const yo = await call('GET', '/api/workspace', { as: vende });
    assert.equal(yo.body.me.avatar_url, foto);
    assert.equal((await call('PUT', '/api/yo/foto', { as: vende, body: { foto: 'https://ejemplo.test/x.png' } })).status, 400);
    assert.equal((await call('PUT', '/api/yo/foto', { as: vende, body: { foto: null } })).status, 200);
    const despues = await call('GET', '/api/team', { as: dueño });
    assert.equal(despues.body.members.find((m) => m.id === vende.memberId).avatar_url, null);
  });
});

describe('CV-44 · a quien sacan del equipo', () => {
  it('al volver a entrar, la API le dice de qué equipo lo sacaron (no "todavía damos de alta a mano")', async () => {
    const sacada = (await createWorkspace({ name: 'Equipo CV44', members: [{ role: 'owner' }, { role: 'vendedor' }] })).users;
    const [duenia, vendedora] = sacada;
    assert.equal((await call('DELETE', `/api/team/${vendedora.memberId}`, { as: duenia })).status, 200);
    const r = await call('GET', '/api/registro/pendiente', { as: { ...vendedora, memberId: null } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.ex_equipo?.empresa ?? '', /Equipo CV44/);
  });
});

describe('CV-40 y CV-03 · "Atiende clientes" aparte del perfil', () => {
  it('al invitar, prender y apagar; unir a quien atendía sin cuenta; no se apaga con turnos por venir', async () => {
    const t = await createWorkspace({ name: 'Equipo turnos CV40', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['turnos'], primary_module: 'appointments' } });
    const [duenia, recepcion] = t.users;
    // Invitar como Recepción que también atiende
    const inv = await call('POST', '/api/team/invite', { as: duenia, body: { email: `atiende-${Date.now()}@test.halyon`, name: 'Ana', roles: ['vendedor'], atiende: true } });
    assert.equal(inv.status, 201, JSON.stringify(inv.body));
    let lista = await call('GET', '/api/team', { as: duenia });
    assert.equal(lista.body.members.find((m) => m.id === inv.body.member.id).atiende, true);
    // Recepción (ya en el equipo) empieza a atender y después deja
    assert.equal((await call('POST', `/api/team/${recepcion.memberId}/atiende`, { as: duenia, body: { atiende: true } })).status, 200);
    lista = await call('GET', '/api/team', { as: duenia });
    assert.equal(lista.body.members.find((m) => m.id === recepcion.memberId).atiende, true);
    assert.equal((await call('POST', `/api/team/${recepcion.memberId}/atiende`, { as: duenia, body: { atiende: false } })).status, 200);
    lista = await call('GET', '/api/team', { as: duenia });
    assert.equal(lista.body.members.find((m) => m.id === recepcion.memberId).atiende, false);
    // Alguien que atendía sin cuenta: aparece y se une al invitarla
    const { data: belen } = await db.from('staff_members').insert({ workspace_id: t.id, name: 'Belén', working_hours: {}, active: true }).select('id').single();
    lista = await call('GET', '/api/team', { as: duenia });
    assert.deepEqual(lista.body.atienden_sin_cuenta.map((p) => p.nombre), ['Belén']);
    const inv2 = await call('POST', '/api/team/invite', { as: duenia, body: { email: `belen-${Date.now()}@test.halyon`, name: 'Belén', roles: ['operador'], atiende: true, persona_id: belen.id } });
    assert.equal(inv2.status, 201, JSON.stringify(inv2.body));
    const { data: unida } = await db.from('staff_members').select('team_member_id').eq('id', belen.id).single();
    assert.equal(unida.team_member_id, inv2.body.member.id);
    lista = await call('GET', '/api/team', { as: duenia });
    assert.deepEqual(lista.body.atienden_sin_cuenta, []);
    // Con un turno por venir no se apaga
    const { data: srv } = await db.from('services').insert({ workspace_id: t.id, name: 'Corte', slug: `corte-${Date.now()}`, duration_minutes: 30 }).select('id').single();
    const inicio = new Date(Date.now() + 3 * 86_400_000);
    await db.from('appointments').insert({ workspace_id: t.id, service_id: srv.id, staff_member_id: belen.id, start_at: inicio.toISOString(), end_at: new Date(inicio.getTime() + 1_800_000).toISOString(), status: 'confirmed', contact_name_snapshot: 'Cliente' });
    const no = await call('POST', `/api/team/${inv2.body.member.id}/atiende`, { as: duenia, body: { atiende: false } });
    assert.equal(no.status, 409);
    assert.equal(no.body.code, 'tiene_turnos');
    // Recepción no puede tocar esto
    assert.equal((await call('POST', `/api/team/${inv2.body.member.id}/atiende`, { as: recepcion, body: { atiende: false } })).status, 403);
    await db.from('appointments').delete().eq('workspace_id', t.id);
    await db.from('services').delete().eq('workspace_id', t.id);
    await db.from('staff_members').delete().eq('workspace_id', t.id);
  });
});
