import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';
import { recortarFicha } from '../src/routes/contacts.js';

after(async () => {
  await cleanup();
  await stopApi();
});

describe('ficha de contacto', () => {
  it('junta oportunidad, nota, reunión y actividad; otra empresa no la ve', async () => {
    const a = await createWorkspace({ name: 'Ficha A' });
    const b = await createWorkspace({ name: 'Ficha B' });
    const yo = a.users[0];

    const c = await call('POST', '/api/contacts', { as: yo, body: { name: 'Carla Pet Shop', phone: '+5492494000111', email: 'carla@petshop.test' } });
    assert.equal(c.status, 201);
    const contacto = c.body.contact;

    const l = await call('POST', '/api/leads', { as: yo, body: { title: 'Web para el pet shop', contact_id: contacto.id, stage: 'nuevo' } });
    assert.equal(l.status, 201);
    const lead = l.body.lead;

    const cambio = await call('PATCH', `/api/leads/${lead.id}`, { as: yo, body: { stage: 'interesado', semaforo: 'verde' } });
    assert.equal(cambio.status, 200);

    const n = await call('POST', '/api/notas', { as: yo, body: { texto: 'Tiene Instagram con 3 mil seguidores', contact_id: contacto.id } });
    assert.equal(n.status, 201);

    const inicio = new Date(Date.now() + 86400000).toISOString();
    const fin = new Date(Date.now() + 86400000 + 1800000).toISOString();
    const r = await call('POST', '/api/reuniones', { as: yo, body: { titulo: 'Reunión con Carla', inicio, fin, lead_id: lead.id } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.reunion.contact_id, contacto.id, 'la reunión toma el contacto de la oportunidad');
    assert.ok(r.body.reunion.invitados.includes('carla@petshop.test'), 'invita al contacto por mail');

    const f = await call('GET', `/api/contacts/${contacto.id}/ficha`, { as: yo });
    assert.equal(f.status, 200);
    assert.equal(f.body.leads.length, 1);
    assert.equal(f.body.notas.length, 1);
    assert.equal(f.body.reuniones.length, 1);
    assert.equal(f.body.charla, null, 'sin mensajes, no hay charla para abrir');
    const tipos = f.body.actividad.map((x) => x.tipo);
    for (const t of ['contacto_creado', 'oportunidad_creada', 'etapa', 'semaforo', 'nota', 'reunion']) {
      assert.ok(tipos.includes(t), `falta actividad "${t}"`);
    }

    const ajena = await call('GET', `/api/contacts/${contacto.id}/ficha`, { as: b.users[0] });
    assert.equal(ajena.status, 404);
    const notaAjena = await call('POST', '/api/notas', { as: b.users[0], body: { texto: 'intruso', contact_id: contacto.id } });
    assert.equal(notaAjena.status, 404);
  });

  it('sin Chats, la ficha no dice cuál es su charla', () => {
    const ficha = { leads: [], projects: [], tasks: [], reuniones: [], notas: [], actividad: [], mensajes: [], charla: { id: 'c1', canal: 'whatsapp' } };
    assert.equal(recortarFicha(ficha, { charlas: 'no' }).charla, null);
    assert.deepEqual(recortarFicha(ficha, {}).charla, { id: 'c1', canal: 'whatsapp' });
  });

  it('valida los datos de una reunión', async () => {
    const a = await createWorkspace({ name: 'Ficha C' });
    const inicio = new Date(Date.now() + 3600000).toISOString();
    const r = await call('POST', '/api/reuniones', { as: a.users[0], body: { titulo: 'Mal', inicio, fin: inicio } });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /terminar después/);
  });
});
