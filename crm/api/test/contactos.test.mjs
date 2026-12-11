import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

after(async () => {
  await cleanup();
  await stopApi();
});

describe('contactos', () => {
  it('valida y normaliza: teléfono argentino a +549, mail en minúscula, sin campos extra', async () => {
    const { users: [yo] } = await createWorkspace({ name: 'Contactos 1' });
    const malo = await call('POST', '/api/contacts', { as: yo, body: { name: 'X', email: 'no-es-mail' } });
    assert.equal(malo.status, 400);
    const r = await call('POST', '/api/contacts', {
      as: yo,
      body: { name: 'Ana', phone: '0249 15 400-0123', email: 'ANA@Negocio.TEST', workspace_id: '00000000-0000-0000-0000-000000000001', deleted_at: '2020-01-01' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.contact.phone, '+5492494000123');
    assert.equal(r.body.contact.email, 'ana@negocio.test');
    assert.equal(r.body.contact.deleted_at, null, 'no se puede mandar deleted_at');
    assert.notEqual(r.body.contact.workspace_id, '00000000-0000-0000-0000-000000000001', 'no se puede elegir la empresa');
  });

  it('"Último contacto" toma el último mensaje de su charla aunque no tenga la fecha cargada', async () => {
    const ws = await createWorkspace({ name: 'Contactos ultimo' });
    const yo = ws.users[0];
    const c = (await call('POST', '/api/contacts', { as: yo, body: { name: 'Lía', phone: '+5492494000177' } })).body.contact;
    const sin = (await call('POST', '/api/contacts', { as: yo, body: { name: 'Nadie', phone: '+5492494000178' } })).body.contact;
    const cuando = '2026-10-03T15:00:00.000Z';
    const { error } = await db.from('conversaciones').insert({ workspace_id: ws.id, cuenta: 'cuenta:x', contacto_ref: '+5492494000177', contact_id: c.id, ultimo_mensaje_at: cuando });
    assert.equal(error, null);
    const lista = (await call('GET', '/api/contacts', { as: yo })).body.contacts;
    assert.equal(new Date(lista.find((x) => x.id === c.id).ultimo_contacto_at).toISOString(), cuando);
    assert.equal(lista.find((x) => x.id === sin.id).ultimo_contacto_at, null);
  });

  it('importa sin duplicar y completa datos vacíos', async () => {
    const { users: [yo] } = await createWorkspace({ name: 'Contactos 2' });
    await call('POST', '/api/contacts', { as: yo, body: { name: 'Carla', phone: '+5492494000101' } });
    const r = await call('POST', '/api/contacts/importar', {
      as: yo,
      body: {
        contactos: [
          { name: 'Carla B', phone: '2494000101', email: 'carla@luna.test', rubro: 'Pet shop' }, // ya existe: completa
          { name: 'Martín', phone: '2494000102' },
          { name: 'Martín repetido', phone: '+54 9 249 400-0102' }, // repetido en el mismo archivo
          { name: 'Sin datos' },
          { email: 'mal@' },
          {},
        ],
      },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.creados, 2); // Martín y "Sin datos"
    assert.equal(r.body.completados, 1);
    assert.ok(r.body.salteados.length >= 2);
    const lista = await call('GET', '/api/contacts', { as: yo });
    const carla = lista.body.contacts.find((c) => c.phone === '+5492494000101');
    assert.equal(carla.email, 'carla@luna.test');
    assert.equal(carla.rubro, 'Pet shop');
    assert.equal(carla.name, 'Carla', 'no pisa lo que ya estaba');
  });

  it('detecta duplicados y los fusiona pasando las oportunidades', async () => {
    const { users: [yo] } = await createWorkspace({ name: 'Contactos 3' });
    const a = (await call('POST', '/api/contacts', { as: yo, body: { name: 'Tomás', phone: '+5492494000110' } })).body.contact;
    const b = (await call('POST', '/api/contacts', { as: yo, body: { name: 'Tomás H', phone: '249 400-0110', email: 'tomas@bikes.test' } })).body.contact;
    await call('POST', '/api/leads', { as: yo, body: { title: 'Web bicis', contact_id: b.id } });
    const d = await call('GET', '/api/contacts/duplicados', { as: yo });
    assert.equal(d.body.grupos.length, 1);
    assert.equal(d.body.grupos[0].contactos.length, 2);
    const f = await call('POST', `/api/contacts/${a.id}/fusionar`, { as: yo, body: { con: b.id } });
    assert.equal(f.status, 200);
    const ficha = await call('GET', `/api/contacts/${a.id}/ficha`, { as: yo });
    assert.equal(ficha.body.leads.length, 1, 'la oportunidad pasó al contacto que queda');
    assert.equal(ficha.body.contact.email, 'tomas@bikes.test', 'completa el mail');
    const d2 = await call('GET', '/api/contacts/duplicados', { as: yo });
    assert.equal(d2.body.grupos.length, 0);
  });
});
