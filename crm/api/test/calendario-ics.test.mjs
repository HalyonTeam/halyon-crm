// Agenda del CRM en el calendario del celular sin Google (P6): un link ICS
// privado por persona que se suscribe desde iPhone, Outlook o Google.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

let ws;
let dueña;
let vendedora;
let otra;

before(async () => {
  ws = await createWorkspace({ name: 'Agenda', members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Vendedora' }] });
  [dueña, vendedora] = ws.users;
  otra = await createWorkspace({ name: 'Otra', members: [{ role: 'owner' }] });
  const ini = new Date(Date.now() + 2 * 86_400_000);
  await db.from('reuniones').insert([
    { workspace_id: ws.id, titulo: 'Reunión con Panadería, Sur; y más', inicio: ini.toISOString(), fin: new Date(ini.getTime() + 1_800_000).toISOString(), meet_url: 'https://meet.google.com/abc-defg-hij' },
    { workspace_id: otra.id, titulo: 'Reunión de otra empresa', inicio: ini.toISOString(), fin: new Date(ini.getTime() + 1_800_000).toISOString() },
  ]);
});

after(async () => {
  await cleanup();
  await stopApi();
});

async function bajarIcs(url) {
  const base = await startApi();
  const r = await fetch(`${base}${new URL(url).pathname}`);
  return { status: r.status, tipo: r.headers.get('content-type'), texto: await r.text() };
}

describe('calendario en el celular (P6)', () => {
  it('cada persona saca su link privado y trae su agenda en formato de calendario', async () => {
    const r = await call('POST', '/api/me/calendario', { as: dueña });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.url, /\/api\/public\/calendario\/[A-Za-z0-9_-]{24,}\.ics$/);
    const ics = await bajarIcs(r.body.url);
    assert.equal(ics.status, 200);
    assert.match(ics.tipo, /text\/calendar/);
    assert.match(ics.texto, /^BEGIN:VCALENDAR/);
    assert.match(ics.texto, /SUMMARY:Reunión con Panadería\\, Sur\\; y más/);
    assert.match(ics.texto, /meet\.google\.com\/abc-defg-hij/);
    assert.ok(!ics.texto.includes('otra empresa'), 'nada de otra empresa');
  });

  it('el calendario de cada persona trae lo que su rol ve: sin Agenda no van las reuniones', async () => {
    const link = await call('POST', '/api/me/calendario', { as: vendedora });
    assert.equal(link.status, 200, JSON.stringify(link.body));
    assert.match((await bajarIcs(link.body.url)).texto, /Reunión con Panadería/, 'con Agenda, las trae');
    const sin = await call('PUT', '/api/roles/vendedor', { as: dueña, body: { secciones: { agenda: 'no' } } });
    assert.equal(sin.status, 200, JSON.stringify(sin.body));
    const ics = await bajarIcs(link.body.url);
    assert.equal(ics.status, 200);
    assert.doesNotMatch(ics.texto, /Reunión con Panadería|meet\.google/);
    // Y los eventos del Google Calendar de la empresa tampoco
    const eventos = await call('GET', `/api/calendar/events?start=${new Date().toISOString()}&end=${new Date(Date.now() + 86_400_000).toISOString()}`, { as: vendedora });
    assert.equal(eventos.status, 403, JSON.stringify(eventos.body));
    assert.equal(eventos.body.code, 'sin_acceso');
    await call('PUT', '/api/roles/vendedor', { as: dueña, body: { secciones: { agenda: 'editar' } } });
  });

  it('se puede cortar el link (y deja de andar)', async () => {
    const r = await call('POST', '/api/me/calendario', { as: vendedora });
    assert.equal((await bajarIcs(r.body.url)).status, 200);
    assert.equal((await call('DELETE', '/api/me/calendario', { as: vendedora })).status, 200);
    assert.equal((await bajarIcs(r.body.url)).status, 404);
  });

  it('un nombre con saltos raros no agrega datos al evento', async () => {
    const { armarIcs } = await import('../src/routes/calendario.js');
    const ics = armarIcs('Agenda', [{ uid: 'x', inicio: new Date(), fin: new Date(), titulo: 'Ana\rATTENDEE:mailto:otro@ejemplo.com\u0007' }]);
    const lineas = ics.split('\r\n');
    assert.equal(lineas.some((l) => l.startsWith('ATTENDEE')), false, 'no aparece una propiedad nueva');
    assert.ok(lineas.some((l) => l.startsWith('SUMMARY:Ana\\nATTENDEE:mailto:otro@ejemplo.com') && !l.includes('\u0007')));
  });

  it('CV-04: quien atiende puede traer solo sus turnos', async () => {
    const pelu = await createWorkspace({
      name: 'Pelu ICS',
      members: [{ role: 'owner', name: 'Dueña' }, { role: 'operador', name: 'Ana' }],
      extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments' },
    });
    const ana = pelu.users[1];
    const { data: s } = await db.from('services').insert({ workspace_id: pelu.id, name: 'Corte', slug: 'corte', duration_minutes: 30, price: 8000, currency: 'ARS', active: true }).select('id').single();
    const { data: fichas } = await db.from('staff_members').insert([
      { workspace_id: pelu.id, name: 'Ana', team_member_id: ana.memberId },
      { workspace_id: pelu.id, name: 'Belén' },
    ]).select('id, name');
    const de = (n) => fichas.find((f) => f.name === n).id;
    const ini = new Date(Date.now() + 3 * 86_400_000);
    const fin = new Date(ini.getTime() + 1_800_000);
    const { error } = await db.from('appointments').insert([
      { workspace_id: pelu.id, service_id: s.id, staff_member_id: de('Ana'), contact_name_snapshot: 'Clienta de Ana', start_at: ini.toISOString(), end_at: fin.toISOString(), status: 'confirmed', source: 'manual' },
      { workspace_id: pelu.id, service_id: s.id, staff_member_id: de('Belén'), contact_name_snapshot: 'Clienta de Belén', start_at: ini.toISOString(), end_at: fin.toISOString(), status: 'confirmed', source: 'manual' },
    ]);
    assert.equal(error, null, JSON.stringify(error));
    const ver = await call('GET', '/api/me/calendario', { as: ana });
    assert.equal(ver.body.atiende, true);
    const link = await call('POST', '/api/me/calendario', { as: ana });
    const todos = await bajarIcs(link.body.url);
    assert.match(todos.texto, /Clienta de Ana/);
    assert.match(todos.texto, /Clienta de Belén/);
    const base = await startApi();
    const mios = await (await fetch(`${base}${new URL(link.body.url).pathname}?solo=mios`)).text();
    assert.match(mios, /Clienta de Ana/);
    assert.doesNotMatch(mios, /Clienta de Belén/);
    // La dueña no atiende: "solo los míos" no le saca nada
    assert.equal((await call('GET', '/api/me/calendario', { as: pelu.users[0] })).body.atiende, false);
  });

  it('un link inventado no trae nada', async () => {
    const base = await startApi();
    const r = await fetch(`${base}/api/public/calendario/inventado1234567890abcdef.ics`);
    assert.equal(r.status, 404);
  });
});
