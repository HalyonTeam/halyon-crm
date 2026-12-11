// El mail dentro de Conversaciones (P15): asunto en la lista, escribir un
// mail nuevo a cualquier dirección y un asistente que mejora la redacción.
process.env.EMAIL_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let sinMail;
let sinIA;

before(async () => {
  ws = await createWorkspace({ name: 'Correo', members: [{ role: 'owner' }], extra: { ai_features_enabled: true } });
  await db.from('integrations').insert({ workspace_id: ws.id, module_key: 'sales', provider: 'email-imap', api_key: 'clave', config: { user: 'Ventas@Negocio.test', imap_host: 'imap.negocio.test', imap_port: 993, smtp_host: 'smtp.negocio.test', smtp_port: 465 } });
  sinMail = await createWorkspace({ name: 'Sin mail', members: [{ role: 'owner' }] });
  sinIA = await createWorkspace({ name: 'Sin IA', members: [{ role: 'owner' }], extra: { ai_features_enabled: false } });
  await db.from('mensajes').insert({ workspace_id: ws.id, channel: 'email', direction: 'inbound', waba_phone: 'ventas@negocio.test', contact_phone: 'lucas@cliente.test', external_id: `<m-${Date.now()}@x>`, type: 'email', body: 'Hola, quería consultar', status: 'received', sent_at: new Date().toISOString(), raw: { subject: 'Consulta por precios', from: { address: 'lucas@cliente.test', name: 'Lucas Díaz' } } });
});

after(async () => {
  await db.from('conversaciones').delete().in('workspace_id', [ws.id, sinMail.id, sinIA.id]);
  await db.from('integrations').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('el mail en Conversaciones (P15)', () => {
  it('la lista muestra el asunto y quién lo manda', async () => {
    const r = await call('GET', '/api/conversaciones?canal=email', { as: ws.users[0] });
    const c = r.body.conversaciones.find((x) => x.contacto_ref === 'lucas@cliente.test');
    assert.equal(c.asunto, 'Consulta por precios');
    const d = await call('GET', `/api/conversaciones/${c.id}`, { as: ws.users[0] });
    assert.equal(d.body.conversacion.nombre_sugerido, 'Lucas Díaz');
  });

  it('manda un mail nuevo a cualquier dirección y arma su charla', async () => {
    const r = await call('POST', '/api/conversaciones/nuevo-mail', { as: ws.users[0], body: { para: 'Nueva@Empresa.test', asunto: 'Propuesta', texto: 'Hola, te paso la propuesta.' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const c = await call('GET', `/api/conversaciones/${r.body.conversacion_id}`, { as: ws.users[0] });
    assert.equal(c.body.conversacion.canal, 'email');
    assert.equal(c.body.conversacion.contacto_ref, 'nueva@empresa.test');
    assert.equal(c.body.mensajes.at(-1).asunto, 'Propuesta');
  });

  it('sin casilla propia avisa cómo conectarla', async () => {
    const r = await call('POST', '/api/conversaciones/nuevo-mail', { as: sinMail.users[0], body: { para: 'a@b.test', asunto: 'Hola', texto: 'Hola' } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'mail_sin_conectar');
  });

  it('el asistente mejora la redacción (y con la IA apagada avisa)', async () => {
    const r = await call('POST', '/api/asistente/redactar', { as: ws.users[0], body: { texto: 'hola te paso precio mañana', canal: 'email' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.texto.length > 10);
    const no = await call('POST', '/api/asistente/redactar', { as: sinIA.users[0], body: { texto: 'hola', canal: 'email' } });
    assert.equal(no.status, 409);
  });
});
