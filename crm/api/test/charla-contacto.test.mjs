// Agregar a contactos a quien escribe por primera vez, desde la charla (P18).
// A19: lo que se guarda desde "Agregar a contactos" sale de lo que Pipo
// detectó, y lo detectado se compara con el contacto de ahora.
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let otra;
let dueña;

async function charla(w, canal, ref, texto = 'Hola') {
  const { data } = await db.from('conversaciones').insert({ workspace_id: w, canal, cuenta: canal === 'email' ? 'info@x.test' : 'cuenta:1', contacto_ref: ref }).select('id').single();
  await db.from('mensajes').insert({ workspace_id: w, conversacion_id: data.id, channel: canal, direction: 'inbound', waba_phone: canal === 'email' ? 'info@x.test' : 'cuenta:1', contact_phone: ref, external_id: `m-${ref}-${Date.now()}`, type: canal === 'email' ? 'email' : 'text', body: texto, status: 'received', sent_at: new Date().toISOString() });
  return data.id;
}

before(async () => {
  ws = await createWorkspace({ name: 'Contactos desde charla', members: [{ role: 'owner' }, { role: 'viewer' }], extra: { ai_features_enabled: true } });
  dueña = ws.users[0];
  otra = await createWorkspace({ name: 'Otra', members: [{ role: 'owner' }] });
});

after(async () => {
  await db.from('conversaciones').delete().in('workspace_id', [ws.id, otra.id]);
  await cleanup();
  await stopApi();
});

describe('agregar a contactos desde la charla (P18)', () => {
  it('crea el contacto con su número y lo vincula a la charla y sus mensajes', async () => {
    const id = await charla(ws.id, 'whatsapp', '+5492494111222');
    const r = await call('POST', `/api/conversaciones/${id}/contacto`, { as: dueña, body: { nombre: 'Carla Gómez', negocio: 'Panadería Sur' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.conversacion.contact.name, 'Carla Gómez');
    const { data: c } = await db.from('contacts').select('name, phone, company, source').eq('id', r.body.conversacion.contact_id).single();
    assert.deepEqual(c, { name: 'Carla Gómez', phone: '+5492494111222', company: 'Panadería Sur', source: 'whatsapp' });
    const { count } = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', id).is('contact_id', null);
    assert.equal(count, 0, 'los mensajes quedan del contacto');
  });

  it('si ya existía un contacto con ese mail, lo usa en vez de duplicarlo', async () => {
    const { data: ya } = await db.from('contacts').insert({ workspace_id: ws.id, name: 'Marina', email: 'marina@estudio.test' }).select('id').single();
    const id = await charla(ws.id, 'email', 'marina@estudio.test');
    const r = await call('POST', `/api/conversaciones/${id}/contacto`, { as: dueña, body: { nombre: 'Marina Ruiz' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.conversacion.contact_id, ya.id);
  });

  it('con contacto ya vinculado, le cambia el nombre (el que venía era el número)', async () => {
    const id = await charla(ws.id, 'whatsapp', '+5492494333444');
    const { data: c } = await db.from('contacts').insert({ workspace_id: ws.id, name: '+5492494333444', phone: '+5492494333444' }).select('id').single();
    await db.from('conversaciones').update({ contact_id: c.id }).eq('id', id);
    const r = await call('POST', `/api/conversaciones/${id}/contacto`, { as: dueña, body: { nombre: 'Juan Pérez' } });
    assert.equal(r.body.conversacion.contact.name, 'Juan Pérez');
  });

  it('sugiere el nombre que trae el mensaje (remitente del mail, perfil de WhatsApp o Instagram)', async () => {
    const { nombreSugerido } = await import('../src/routes/conversaciones.js');
    assert.equal(nombreSugerido([{ direction: 'inbound', raw: { from: 'Pablo Luz <pablo@luz.test>' } }]), 'Pablo Luz');
    assert.equal(nombreSugerido([{ direction: 'inbound', raw: { conversation: { contact_name: 'Carla' } } }]), 'Carla');
    assert.equal(nombreSugerido([{ direction: 'inbound', raw: { perfil: 'modaluna.ok' } }]), 'modaluna.ok');
    assert.equal(nombreSugerido([{ direction: 'outbound', raw: { from: 'Nosotros <a@b.c>' } }]), null);
  });

  it('solo lectura no agrega y otra empresa no la ve', async () => {
    const id = await charla(ws.id, 'whatsapp', '+5492494555666');
    assert.equal((await call('POST', `/api/conversaciones/${id}/contacto`, { as: ws.users[1], body: { nombre: 'X' } })).status, 403);
    assert.equal((await call('POST', `/api/conversaciones/${id}/contacto`, { as: otra.users[0], body: { nombre: 'X' } })).status, 404);
    assert.equal((await call('POST', `/api/conversaciones/${id}/contacto`, { as: dueña, body: { nombre: '' } })).status, 400);
  });
});

describe('A19 · Pipo no propone guardar dos veces lo mismo', () => {
  it('guardar desde "Agregar a contactos" saca esos datos de lo detectado', async () => {
    const id = await charla(ws.id, 'whatsapp', '+5492494777888', 'Hola, soy de Tandil y tengo una panadería');
    const antes = await call('POST', `/api/conversaciones/${id}/detectar`, { as: dueña, body: {} });
    assert.equal(antes.status, 200, JSON.stringify(antes.body));
    assert.equal(antes.body.contacto_id, null, 'todavía no es contacto');
    assert.equal(antes.body.nuevos.ciudad?.valor, 'Tandil');
    assert.equal(antes.body.nuevos.rubro?.valor, 'panadería');

    // En el formulario confirma la ciudad (corregida) y deja el rubro sin cargar
    const r = await call('POST', `/api/conversaciones/${id}/contacto`, { as: dueña, body: { nombre: 'Lucía Paz', ciudad: 'Tandil, Buenos Aires' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { data: conv } = await db.from('conversaciones').select('deteccion').eq('id', id).single();
    assert.equal(conv.deteccion.nuevos.ciudad, undefined, 'la ciudad ya se guardó: sale de lo detectado');
    assert.equal(conv.deteccion.nuevos.rubro?.valor, 'panadería', 'el rubro no se guardó: sigue para decidir');

    const despues = await call('POST', `/api/conversaciones/${id}/detectar`, { as: dueña, body: {} });
    assert.equal(despues.body.contacto_id, r.body.conversacion.contact_id);
    assert.deepEqual(Object.keys(despues.body.nuevos), ['rubro']);
  });

  it('lo detectado se compara con el contacto de ahora: si ya lo tiene, no se propone', async () => {
    const id = await charla(ws.id, 'whatsapp', '+5492494999000', 'Hola, soy de Azul y tengo una ferretería');
    const antes = await call('POST', `/api/conversaciones/${id}/detectar`, { as: dueña, body: {} });
    assert.equal(antes.body.nuevos.rubro?.valor, 'ferretería');
    const r = await call('POST', `/api/conversaciones/${id}/contacto`, { as: dueña, body: { nombre: 'Pedro Sosa' } });
    // El rubro se carga por otro lado (la ficha del contacto), igual pero con mayúscula
    await db.from('contacts').update({ rubro: 'Ferretería' }).eq('id', r.body.conversacion.contact_id);
    const despues = await call('POST', `/api/conversaciones/${id}/detectar`, { as: dueña, body: {} });
    assert.equal(despues.body.nuevos.rubro, undefined, 'el contacto ya tiene ese rubro');
    assert.equal(despues.body.nuevos.ciudad?.valor, 'Azul', 'la ciudad sigue: el contacto no la tiene');
  });

  it('si ya existía el contacto, completa lo que no tenía y lo saca de lo detectado', async () => {
    const { data: ya } = await db.from('contacts').insert({ workspace_id: ws.id, name: 'Rosa', phone: '+5492494121212' }).select('id').single();
    const id = await charla(ws.id, 'whatsapp', '+5492494121212', 'Hola, soy de Olavarría y tengo una librería');
    await call('POST', `/api/conversaciones/${id}/detectar`, { as: dueña, body: {} });
    const r = await call('POST', `/api/conversaciones/${id}/contacto`, { as: dueña, body: { nombre: 'Rosa Díaz', ciudad: 'Olavarría' } });
    assert.equal(r.body.conversacion.contact_id, ya.id);
    const { data: c } = await db.from('contacts').select('ciudad').eq('id', ya.id).single();
    assert.equal(c.ciudad, 'Olavarría');
    const despues = await call('POST', `/api/conversaciones/${id}/detectar`, { as: dueña, body: {} });
    assert.equal(despues.body.nuevos.ciudad, undefined);
  });
});
