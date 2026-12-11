// Conversaciones separadas por canal y filtradas por tipo (P14, P16).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ventas;
let turnos;

async function charla(ws, { canal, ref, contactId = null, noLeidos = 0 }) {
  const { data, error } = await db
    .from('conversaciones')
    .insert({ workspace_id: ws, canal, cuenta: canal === 'email' ? 'info@negocio.test' : canal === 'instagram' ? 'ig:1' : 'cuenta:1', contacto_ref: ref, contact_id: contactId, no_leidos: noLeidos, ultimo_mensaje_at: new Date().toISOString() })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

before(async () => {
  ventas = await createWorkspace({ name: 'Ventas', members: [{ role: 'owner' }] });
  turnos = await createWorkspace({ name: 'Turnos', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'] } });
  const { data: conOp } = await db.from('contacts').insert({ workspace_id: ventas.id, name: 'Con oportunidad', phone: '+5491100000001' }).select('id').single();
  await db.from('leads').insert({ workspace_id: ventas.id, title: 'Venta abierta', contact_id: conOp.id });
  await charla(ventas.id, { canal: 'whatsapp', ref: '+5491100000001', contactId: conOp.id, noLeidos: 2 });
  await charla(ventas.id, { canal: 'whatsapp', ref: '+5491100000002' });
  await charla(ventas.id, { canal: 'email', ref: 'cliente@mail.test', noLeidos: 1 });
  await charla(ventas.id, { canal: 'instagram', ref: 'ig:777' });
  const { data: conTurno } = await db.from('contacts').insert({ workspace_id: turnos.id, name: 'Con turno', phone: '+5491100000003' }).select('id').single();
  const ini = new Date(Date.now() + 86_400_000);
  await db.from('appointments').insert({ workspace_id: turnos.id, contact_id: conTurno.id, start_at: ini.toISOString(), end_at: new Date(ini.getTime() + 3_600_000).toISOString(), status: 'confirmed', source: 'manual' });
  await charla(turnos.id, { canal: 'whatsapp', ref: '+5491100000003', contactId: conTurno.id });
  await charla(turnos.id, { canal: 'whatsapp', ref: '+5491100000004' });
});

after(async () => {
  await db.from('appointments').delete().eq('workspace_id', turnos.id);
  await db.from('conversaciones').delete().in('workspace_id', [ventas.id, turnos.id]);
  await cleanup();
  await stopApi();
});

describe('conversaciones por canal y tipo (P14, P16)', () => {
  it('cuenta cuántas hay sin leer en cada canal y qué canales tiene la empresa', async () => {
    const r = await call('GET', '/api/conversaciones/no-leidas', { as: ventas.users[0] });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.por_canal, { whatsapp: 1, email: 1, instagram: 0, facebook: 0 });
    assert.equal(r.body.chats, 1);
    assert.equal(r.body.correo, 1);
    assert.deepEqual(r.body.canales.sort(), ['email', 'instagram', 'whatsapp']);
  });

  it('filtra por canal sin mezclar mail con WhatsApp', async () => {
    const mail = await call('GET', '/api/conversaciones?canal=email', { as: ventas.users[0] });
    assert.deepEqual(mail.body.conversaciones.map((c) => c.canal), ['email']);
    const wa = await call('GET', '/api/conversaciones?canal=whatsapp', { as: ventas.users[0] });
    assert.equal(wa.body.conversaciones.length, 2);
    assert.ok(wa.body.conversaciones.every((c) => c.canal === 'whatsapp'));
  });

  it('filtra las charlas con oportunidad abierta (ventas) o con turno (turnos)', async () => {
    const op = await call('GET', '/api/conversaciones?filtro=con-oportunidad', { as: ventas.users[0] });
    assert.equal(op.status, 200);
    assert.deepEqual(op.body.conversaciones.map((c) => c.contacto_ref), ['+5491100000001']);
    const t = await call('GET', '/api/conversaciones?filtro=con-turno', { as: turnos.users[0] });
    assert.deepEqual(t.body.conversaciones.map((c) => c.contacto_ref), ['+5491100000003']);
  });
});
