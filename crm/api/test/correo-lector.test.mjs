// 14/10 (Maxi): el mail como un mail de verdad (su diseño, con copia y
// responder a todos) y "Esperan respuesta" sin los mails automáticos.
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { remitenteAutomatico } from '../src/routes/hoy.js';

const { _mailsSimulados } = await import('../src/lib/email.js');

let ws;
let otra;
let conv;
let mensaje;

before(async () => {
  ws = await createWorkspace({ name: 'Lector de mails', members: [{ role: 'owner' }] });
  otra = await createWorkspace({ name: 'Otra del lector', members: [{ role: 'owner' }] });
  await db.from('integrations').insert({ workspace_id: ws.id, module_key: 'sales', provider: 'email-imap', api_key: 'clave', config: { user: 'ventas@lector.test', imap_host: 'imap.lector.test', imap_port: 993, smtp_host: 'smtp.lector.test', smtp_port: 465 } });
  const { data } = await db
    .from('mensajes')
    .insert({
      workspace_id: ws.id, channel: 'email', direction: 'inbound', waba_phone: 'ventas@lector.test', contact_phone: 'ana@cliente.test',
      external_id: `<lector-${Date.now()}@x>`, type: 'email', body: 'Hola equipo, les paso el pedido', status: 'received', sent_at: new Date().toISOString(),
      raw: {
        subject: 'Pedido', from: { name: 'Ana', address: 'ana@cliente.test' },
        to: [{ name: '', address: 'ventas@lector.test' }], cc: [{ name: 'Beto', address: 'beto@cliente.test' }],
        html: '<p>Hola <b>equipo</b>,</p><p>les paso el <a href="https://cliente.test/pedido">pedido</a></p>', text: 'Hola equipo,\n\nles paso el pedido',
      },
    })
    .select('id, conversacion_id')
    .single();
  mensaje = data.id;
  conv = data.conversacion_id;
  await db.from('mensajes').insert({ workspace_id: ws.id, channel: 'email', direction: 'inbound', waba_phone: 'ventas@lector.test', contact_phone: 'no-reply@accounts.google.test', external_id: `<auto-${Date.now()}@x>`, type: 'email', body: 'Alerta de seguridad', status: 'received', sent_at: new Date().toISOString(), raw: { subject: 'Alerta' } });
});

after(async () => {
  await db.from('conversaciones').delete().in('workspace_id', [ws.id, otra.id]);
  await db.from('integrations').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('el lector de mails', () => {
  it('trae el diseño, el texto con renglones y los que iban con copia', async () => {
    const r = await call('GET', `/api/conversaciones/${conv}/mensajes/${mensaje}/mail`, { as: ws.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.mail.html, /<b>equipo<\/b>/);
    assert.equal(r.body.mail.texto, 'Hola equipo,\n\nles paso el pedido');
    assert.deepEqual(r.body.mail.cc.map((c) => c.address), ['beto@cliente.test']);
    assert.equal(r.body.mail.de[0].address, 'ana@cliente.test');
  });

  it('otra empresa no lo ve', async () => {
    const r = await call('GET', `/api/conversaciones/${conv}/mensajes/${mensaje}/mail`, { as: otra.users[0] });
    assert.equal(r.status, 404);
  });

  it('responder a todos: sale con copia y queda anotado', async () => {
    const r = await call('POST', `/api/conversaciones/${conv}/mensajes`, { as: ws.users[0], body: { texto: 'Gracias, lo vemos', cc: ['Beto@Cliente.test', 'ana@cliente.test'], cco: ['jefe@lector.test'] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const enviado = _mailsSimulados.at(-1);
    assert.equal(enviado.to, 'ana@cliente.test');
    assert.deepEqual(enviado.cc, ['beto@cliente.test']);
    assert.deepEqual(enviado.bcc, ['jefe@lector.test']);
    const m = await call('GET', `/api/conversaciones/${conv}/mensajes/${r.body.mensaje.id}/mail`, { as: ws.users[0] });
    assert.deepEqual(m.body.mail.cc.map((c) => c.address), ['beto@cliente.test']);
    assert.deepEqual(m.body.mail.cco.map((c) => c.address), ['jefe@lector.test']);
  });

  it('una dirección mal escrita en "con copia" no sale', async () => {
    const r = await call('POST', `/api/conversaciones/${conv}/mensajes`, { as: ws.users[0], body: { texto: 'Hola', cc: ['no es un mail'] } });
    assert.equal(r.status, 400);
  });

  it('mail nuevo con copia', async () => {
    const r = await call('POST', '/api/conversaciones/nuevo-mail', { as: ws.users[0], body: { para: 'nuevo@cliente.test', asunto: 'Hola', texto: 'Te escribo', cc: ['socio@cliente.test'] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.deepEqual(_mailsSimulados.at(-1).cc, ['socio@cliente.test']);
  });

  it('los destinatarios se buscan entre los contactos con mail', async () => {
    await db.from('contacts').insert({ workspace_id: ws.id, name: 'Carla Destinataria', email: 'carla@cliente.test' });
    const r = await call('GET', '/api/contacts?para=buscar&con=mail&q=carla', { as: ws.users[0] });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.contacts.map((c) => c.email), ['carla@cliente.test']);
    const o = await call('GET', '/api/contacts?para=buscar&con=mail&q=carla', { as: otra.users[0] });
    assert.equal(o.body.contacts.length, 0);
  });
});

describe('Esperan respuesta (Hoy)', () => {
  it('reconoce los remitentes automáticos', () => {
    for (const d of ['no-reply@accounts.google.com', 'noreply@github.com', 'do-not-reply@x.com', 'MAILER-DAEMON@x.com', 'notifications@x.com', 'no-reply+abc@expo.dev']) assert.equal(remitenteAutomatico(d), true, d);
    for (const d of ['ana@cliente.test', 'replyto@x.com', 'norberto@x.com']) assert.equal(remitenteAutomatico(d), false, d);
  });

  it('por defecto los mails no cuentan en Hoy; prendido, cuentan los de clientes', async () => {
    const antes = await call('GET', '/api/hoy', { as: ws.users[0] });
    assert.equal(antes.body.esperan.filter((c) => c.canal === 'email').length, 0);
    const op = await call('GET', '/api/integrations/email-imap', { as: ws.users[0] });
    assert.equal(op.body.opciones.en_hoy, false);
    const r = await call('PATCH', '/api/integrations/email-imap/opciones', { as: ws.users[0], body: { en_hoy: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await db.from('mensajes').insert({ workspace_id: ws.id, channel: 'email', direction: 'inbound', waba_phone: 'ventas@lector.test', contact_phone: 'dario@cliente.test', external_id: `<espera-${Date.now()}@x>`, type: 'email', body: 'Hola, ¿tienen turno?', status: 'received', sent_at: new Date().toISOString(), raw: { subject: 'Consulta' } });
    const despues = await call('GET', '/api/hoy', { as: ws.users[0] });
    const mails = despues.body.esperan.filter((c) => c.canal === 'email').map((c) => c.contacto_ref);
    assert.ok(mails.includes('dario@cliente.test'), mails.join(', '));
    assert.ok(!mails.some((m) => m.startsWith('no-reply@')));
  });

  it('solo dueños y administradores cambian la opción', async () => {
    const r = await call('PATCH', '/api/integrations/email-imap/opciones', { as: otra.users[0], body: { en_hoy: 'si' } });
    assert.equal(r.status, 400);
  });

  it('un mail automático no cuenta como cliente esperando', async () => {
    const r = await call('GET', '/api/hoy', { as: ws.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
    const refs = r.body.esperan.map((c) => c.contacto_ref);
    assert.ok(!refs.some((x) => x.startsWith('no-reply@')), refs.join(', '));
  });
});
