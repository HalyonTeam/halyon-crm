// Buscador del CRM (SA-13): busca en el servidor, encuentra todo (no solo
// los primeros 200) y respeta los permisos.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let otra;
let dueño;
let ana;
let beto;

before(async () => {
  ws = await createWorkspace({ name: 'Buscar', members: [{ role: 'owner' }, { role: 'vendedor', name: 'Ana' }, { role: 'vendedor', name: 'Beto' }] });
  [dueño, ana, beto] = ws.users;
  otra = await createWorkspace({ name: 'Otra', members: [{ role: 'owner' }] });
  const filas = Array.from({ length: 260 }, (_, i) => ({ workspace_id: ws.id, name: `Cliente ${String(i).padStart(3, '0')}`, phone: `+54911${String(10000000 + i)}` }));
  filas.push({ workspace_id: ws.id, name: 'Zulema Quiroga', company: 'Panadería La Espiga', email: 'zulema@espiga.test', phone: '+5492494777888' });
  const { error } = await db.from('contacts').insert(filas);
  assert.equal(error, null);
  await db.from('contacts').insert({ workspace_id: otra.id, name: 'Zulema de la otra empresa' });
  await db.from('leads').insert([
    { workspace_id: ws.id, title: 'Web para la Espiga', assigned_to: beto.memberId },
    { workspace_id: ws.id, title: 'Espiga: segunda sucursal', assigned_to: null },
  ]);
  await db.from('workspaces').update({ config: { equipo: { vendedor_ve: 'lo_suyo' } } }).eq('id', ws.id);
});

after(async () => {
  await db.from('mensajes').delete().eq('workspace_id', ws.id);
  await db.from('conversaciones').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('buscador (SA-13)', () => {
  it('encuentra un contacto que está más allá de los primeros 200', async () => {
    const r = await call('GET', '/api/buscar?q=Zulema', { as: dueño });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.contactos.map((c) => c.name), ['Zulema Quiroga']);
    const porTel = await call('GET', '/api/buscar?q=2494777888', { as: dueño });
    assert.equal(porTel.body.contactos[0]?.name, 'Zulema Quiroga');
    const porMail = await call('GET', `/api/buscar?q=${encodeURIComponent('espiga.test')}`, { as: dueño });
    assert.equal(porMail.body.contactos[0]?.name, 'Zulema Quiroga');
  });

  it('no trae nada de otra empresa', async () => {
    const r = await call('GET', '/api/buscar?q=Zulema', { as: otra.users[0] });
    assert.deepEqual(r.body.contactos.map((c) => c.name), ['Zulema de la otra empresa']);
  });

  it('con "lo suyo", no muestra oportunidades de otra persona', async () => {
    const ana_ = await call('GET', '/api/buscar?q=Espiga', { as: ana });
    assert.deepEqual(ana_.body.oportunidades.map((l) => l.title), ['Espiga: segunda sucursal']);
    const d = await call('GET', '/api/buscar?q=Espiga', { as: dueño });
    assert.equal(d.body.oportunidades.length, 2);
  });

  it('A11: encuentra lo que se escribió en un chat o un mail; con "lo suyo", solo sus charlas', async () => {
    const charla = async (canal, asignada, texto) => {
      // Cada charla con su propio contacto (la base agrupa los mensajes por cuenta y contacto)
      const ref = `+54911${Math.floor(Math.random() * 1e8)}`;
      const { data: c } = await db.from('conversaciones').insert({ workspace_id: ws.id, canal, cuenta: 'cuenta:buscar', contacto_ref: ref, asignada_a: asignada }).select('id').single();
      await db.from('mensajes').insert({ workspace_id: ws.id, conversacion_id: c.id, channel: canal, direction: 'inbound', waba_phone: 'cuenta:buscar', contact_phone: ref, type: 'text', body: texto, sent_at: new Date().toISOString() });
      return c.id;
    };
    const deBeto = await charla('whatsapp', beto.memberId, 'Quiero torta de frambuesa para el sábado');
    const mail = await charla('email', null, 'Presupuesto de frambuesa para el catering');
    const d = await call('GET', '/api/buscar?q=frambuesa', { as: dueño });
    assert.equal(d.status, 200, JSON.stringify(d.body));
    assert.deepEqual(d.body.charlas.map((c) => c.id), [deBeto]);
    assert.match(d.body.charlas[0].fragmento, /frambuesa/);
    assert.deepEqual(d.body.mails.map((c) => c.id), [mail]);
    const a_ = await call('GET', '/api/buscar?q=frambuesa', { as: ana });
    assert.deepEqual(a_.body.charlas, [], 'Ana no ve la charla de Beto');
    assert.deepEqual(a_.body.mails.map((c) => c.id), [mail], 'la de nadie sí');
    const o = await call('GET', '/api/buscar?q=frambuesa', { as: otra.users[0] });
    assert.deepEqual([...o.body.charlas, ...o.body.mails], [], 'nada de otra empresa');
  });

  it('pide al menos dos letras y limita lo que devuelve', async () => {
    assert.equal((await call('GET', '/api/buscar?q=a', { as: dueño })).status, 400);
    const r = await call('GET', '/api/buscar?q=Cliente', { as: dueño });
    assert.ok(r.body.contactos.length <= 20);
  });
});
