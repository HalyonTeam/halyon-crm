// CV-54 · si la charla no está en el embudo y el cliente muestra interés,
// Pipo propone sumarla; con la oportunidad abierta, ya no lo propone.
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let dueña;
let conv;
let contacto;
before(async () => {
  ws = await createWorkspace({ name: 'Ventas CV54', members: [{ role: 'owner', name: 'Dueña' }], extra: { ai_features_enabled: true } });
  dueña = ws.users[0];
  const { data: c } = await db.from('contacts').insert({ workspace_id: ws.id, name: 'Marta Interesada', phone: '+5492494555777', source: 'whatsapp' }).select('id').single();
  contacto = c.id;
  const ahora = new Date().toISOString();
  const { data } = await db
    .from('conversaciones')
    .insert({ workspace_id: ws.id, canal: 'whatsapp', cuenta: 'cuenta:cv54', contacto_ref: '+5492494555777', contact_id: contacto, ultimo_entrante_at: ahora, ultimo_mensaje_at: ahora, ultimo_mensaje_direccion: 'inbound', ultimo_mensaje_texto: 'Hola' })
    .select('*')
    .single();
  conv = data;
  await db.from('mensajes').insert({ workspace_id: ws.id, conversacion_id: conv.id, channel: 'whatsapp', direction: 'inbound', waba_phone: 'cuenta:cv54', contact_phone: conv.contacto_ref, type: 'text', body: 'Hola! ¿Cuánto sale una página web con turnos?', sent_at: ahora });
});
after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-54 · Pipo propone sumar la charla al embudo', () => {
  it('sin oportunidad y con interés, propone; con la oportunidad creada, ya no', async () => {
    const r = await call('POST', `/api/conversaciones/${conv.id}/detectar`, { as: dueña, body: { forzar: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.propuesta, JSON.stringify(r.body));
    assert.equal(r.body.propuesta.canal, 'whatsapp');
    assert.ok(r.body.propuesta.titulo);
    // Con un toque: se crea la oportunidad con el canal
    const l = await call('POST', '/api/leads', { as: dueña, body: { title: r.body.propuesta.titulo, contact_id: contacto, channel: 'whatsapp' } });
    assert.equal(l.status, 201, JSON.stringify(l.body));
    const otra = await call('POST', `/api/conversaciones/${conv.id}/detectar`, { as: dueña, body: {} });
    assert.equal(otra.status, 200, JSON.stringify(otra.body));
    assert.equal(otra.body.propuesta, null, 'ya está en el embudo');
    assert.equal(otra.body.oportunidad_id, l.body.lead.id);
  });
});
