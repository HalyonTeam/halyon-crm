// Auditoría de Codex del 03/10: lo que encontró, probado.
//  1. "Solo lo suyo" en turnos: un profesional ve sus turnos y los sin asignar,
//     nunca los de otro (lista, cambiar, borrar, avisos y calendario exportado).
//  2. Notas: quien perdió el permiso de editar la sección ya no cambia ni borra
//     su nota.
//  3. Una sesión revocada (cambio de contraseña, cerrar todo) deja de valer ya,
//     no recién cuando vence el token.
//  7. Reportes: lo facturado usa el precio que tenía cada turno (0058), no el de hoy.
//  6. Inmobiliaria: al cliente solo se le ofrecen propiedades publicadas y nunca
//     el link de seguimiento del dueño.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, ensureEmulatorUser, stopApi, tokenFor } from './helpers.mjs';
import { ofrecibleAClientes, propiedadesParaConsulta } from '../src/services/coincidencias.js';

let w;
let duena;
let ana; // profesional (operador) que ve solo lo suyo
let fichaAna;
let fichaBeto;
const turnos = {};

before(async () => {
  w = await createWorkspace({
    name: 'Auditoría lo suyo',
    members: [{ role: 'owner' }, { role: 'operador', name: 'Ana' }],
    extra: { plantillas: ['turnos'], appointments_enabled: true, config: { equipo: { vendedor_ve: 'lo_suyo' } } },
  });
  [duena, ana] = w.users;
  ({ data: fichaAna } = await db.from('staff_members').insert({ workspace_id: w.id, name: 'Ana', team_member_id: ana.memberId, active: true }).select('id').single());
  ({ data: fichaBeto } = await db.from('staff_members').insert({ workspace_id: w.id, name: 'Beto', active: true }).select('id').single());
  const { data: srv } = await db.from('services').insert({ workspace_id: w.id, name: 'Corte', slug: `corte-${randomBytes(3).toString('hex')}`, duration_minutes: 30, active: true }).select('id').single();
  const base = new Date(Date.now() + 4 * 86_400_000);
  base.setUTCHours(13, 0, 0, 0);
  const t = (n, ficha, nombre) => ({ workspace_id: w.id, service_id: srv.id, staff_member_id: ficha, contact_name_snapshot: nombre, contact_phone_snapshot: '+5492494000000', start_at: new Date(base.getTime() + n * 3_600_000).toISOString(), end_at: new Date(base.getTime() + n * 3_600_000 + 1_800_000).toISOString(), status: 'confirmed', source: 'manual', token: randomBytes(12).toString('hex') });
  const { data } = await db.from('appointments').insert([t(0, fichaAna.id, 'De Ana'), t(1, fichaBeto.id, 'De Beto'), t(2, null, 'Sin asignar')]).select('id, contact_name_snapshot');
  for (const x of data) turnos[x.contact_name_snapshot] = x.id;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Auditoría 03/10 · 1. "Solo lo suyo" en turnos', () => {
  it('la lista trae lo suyo y lo sin asignar, no lo de otro profesional', async () => {
    const r = await call('GET', '/api/turnos', { as: ana });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const nombres = r.body.turnos.map((t) => t.contact_name_snapshot).sort();
    assert.deepEqual(nombres, ['De Ana', 'Sin asignar']);
    const d = await call('GET', '/api/turnos', { as: duena });
    assert.equal(d.body.turnos.length, 3, 'la dueña ve toda la agenda');
  });

  it('no puede cambiar, borrar ni avisar el turno de otro', async () => {
    const id = turnos['De Beto'];
    assert.equal((await call('PATCH', `/api/turnos/${id}`, { as: ana, body: { notas: 'mío' } })).status, 404);
    assert.equal((await call('DELETE', `/api/turnos/${id}`, { as: ana })).status, 404);
    assert.equal((await call('GET', `/api/turnos/${id}/avisar?tipo=confirmacion`, { as: ana })).status, 404);
    const { data } = await db.from('appointments').select('deleted_at').eq('id', id).single();
    assert.equal(data.deleted_at, null, 'el turno de Beto sigue');
  });

  it('el calendario exportado de Ana no trae los turnos de Beto, aunque no pida ?solo=mios', async () => {
    const tok = randomBytes(18).toString('hex');
    await db.from('team_members').update({ calendario_token: tok }).eq('id', ana.memberId);
    const r = await call('GET', `/api/public/calendario/${tok}.ics`);
    assert.equal(r.status, 200);
    const ics = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    assert.ok(ics.includes('De Ana'), 'trae los suyos');
    assert.ok(!ics.includes('De Beto'), 'no trae los de Beto');
  });
});

describe('Auditoría 03/10 · 2. Notas: el permiso se revisa también al cambiar y borrar', () => {
  it('si a su rol le sacan editar Contactos, no puede tocar su propia nota', async () => {
    const v = await createWorkspace({ name: 'Auditoría notas', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['ventas'] } });
    const [duena2, vende] = v.users;
    const c = await call('POST', '/api/contacts', { as: vende, body: { name: 'Cliente notas', phone: '+5492494111222' } });
    assert.ok(c.status < 300, JSON.stringify(c.body));
    const n = await call('POST', '/api/notas', { as: vende, body: { texto: 'Mi nota', contact_id: c.body.contact.id } });
    assert.ok(n.status < 300, JSON.stringify(n.body));
    const id = n.body.nota.id;
    assert.equal((await call('PATCH', `/api/notas/${id}`, { as: vende, body: { texto: 'cambiada' } })).status, 200, 'con permiso, sí');
    const r = await call('PUT', '/api/roles/vendedor', { as: duena2, body: { secciones: { contactos: 'ver' } } });
    assert.ok(r.status < 300, JSON.stringify(r.body));
    assert.equal((await call('PATCH', `/api/notas/${id}`, { as: vende, body: { texto: 'otra vez' } })).status, 403);
    assert.equal((await call('DELETE', `/api/notas/${id}`, { as: vende })).status, 403);
    const { data } = await db.from('notas').select('texto, deleted_at').eq('id', id).single();
    assert.deepEqual(data, { texto: 'cambiada', deleted_at: null });
  });
});

describe('Auditoría 03/10 · 3. Sesiones revocadas', () => {
  it('un token de antes de revocar la sesión ya no entra; uno nuevo, sí', async () => {
    const r = await createWorkspace({ name: 'Auditoría sesiones', members: [{ role: 'owner' }] });
    const u = r.users[0];
    const mail = u.email || `${u.uid}@test.halyon`;
    await ensureEmulatorUser(u.uid, mail);
    const viejo = tokenFor(u.uid, mail);
    await new Promise((x) => setTimeout(x, 1200));
    // Lo que hace Firebase al revocar: las sesiones de antes de ahora dejan de valer
    const emu = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
    const proyecto = process.env.FIREBASE_PROJECT_ID || 'demo-halyon';
    const rev = await fetch(`http://${emu}/identitytoolkit.googleapis.com/v1/projects/${proyecto}/accounts:update`, {
      method: 'POST',
      headers: { authorization: 'Bearer owner', 'content-type': 'application/json' },
      body: JSON.stringify({ localId: u.uid, validSince: String(Math.floor(Date.now() / 1000)) }),
    });
    assert.ok(rev.ok, await rev.text());
    assert.equal((await call('GET', '/api/workspace', { as: viejo })).status, 401, 'el token viejo ya no entra');
    await new Promise((x) => setTimeout(x, 1100));
    assert.equal((await call('GET', '/api/workspace', { as: tokenFor(u.uid, mail) })).status, 200, 'con una sesión nueva, sí');
  });
});

describe('Auditoría 03/10 · 6. Propiedades que el bot le ofrece a un interesado', () => {
  it('solo las publicadas, y sin el link del dueño', async () => {
    const inmo = await createWorkspace({ name: 'Auditoría inmo', members: [{ role: 'owner' }], extra: { plantillas: ['inmobiliaria'] } });
    const w2 = { id: inmo.id, plantillas: ['inmobiliaria'], config: {} };
    const datos = { operacion: 'alquiler', tipo: 'departamento', zona: 'Centro', ambientes: '2', precio: 300000, moneda_precio: 'ARS' };
    const fila = (stage, nombre) => ({ workspace_id: inmo.id, name: nombre, stage, rubro_data: datos, share_enabled: true, share_token: `tok-${randomBytes(6).toString('hex')}` });
    const { error } = await db.from('projects').insert([fila('captacion', 'En captación'), fila('tasacion', 'En tasación'), fila('publicada', 'Publicada')]);
    assert.ifError(error);
    assert.equal(ofrecibleAClientes(w2, { stage: 'captacion' }), false);
    assert.equal(ofrecibleAClientes(w2, { stage: 'publicada' }), true);
    const lead = { necesidad: 'alquiler', contact_id: null, campos: { zona: 'Centro', ambientes: '2', presupuesto: '400000' } };
    const alCliente = await propiedadesParaConsulta(w2, lead, { paraClientes: true });
    assert.deepEqual(alCliente.map((p) => p.nombre), ['Publicada']);
    assert.ok(alCliente.every((p) => p.link === null), 'sin el link de seguimiento');
    const alEquipo = await propiedadesParaConsulta(w2, lead);
    assert.ok(alEquipo.length >= 1, 'el equipo sigue viendo la cartera');
  });
});

describe('Auditoría 03/10 · 7. El precio de cada turno queda guardado', () => {
  it('subir el precio del servicio no cambia lo facturado de antes', async () => {
    const pelu = await createWorkspace({ name: 'Auditoría precios', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'] } });
    const { data: srv } = await db.from('services').insert({ workspace_id: pelu.id, name: 'Corte', slug: `corte-p-${randomBytes(3).toString('hex')}`, duration_minutes: 30, price: 1000, currency: 'ARS', active: true }).select('id').single();
    const ini = new Date(Date.now() - 5 * 86_400_000);
    const { data: t, error } = await db.from('appointments').insert({ workspace_id: pelu.id, service_id: srv.id, contact_name_snapshot: 'Clienta', start_at: ini.toISOString(), end_at: new Date(ini.getTime() + 1_800_000).toISOString(), status: 'completed', source: 'manual' }).select('precio, moneda').single();
    assert.ifError(error);
    assert.deepEqual({ precio: Number(t.precio), moneda: t.moneda }, { precio: 1000, moneda: 'ARS' }, 'la base copió el precio');
    await db.from('services').update({ price: 2500 }).eq('id', srv.id);
    const r = await call('GET', '/api/reportes?periodo=30d', { as: pelu.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.turnos.resumen.facturado, 1000, 'con el precio de ese día, no el de hoy');
  });
});
