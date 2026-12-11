// B3 (Bloque 7 de la etapa 4): la casilla de mail de una empresa, de punta a
// punta contra un servidor de mail. Se contesta un mail desde Correo y tiene
// que salir por el SMTP de la casilla (con su usuario y contraseña), con
// "Re:" en el asunto y encadenado al mail del cliente (In-Reply-To y
// References), así en el programa de mail del cliente queda en la misma
// conversación. La lectura por IMAP se prueba con una casilla real (🙋).
delete process.env.EMAIL_MODE; // acá sale de verdad, contra el servidor de prueba

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { smtpFalso } from './fixtures/smtp-falso.mjs';

let smtp;
let ws;
let dueña;
let charla;
const ID_CLIENTE = `<consulta-${randomBytes(4).toString('hex')}@cliente.test>`;

before(async () => {
  smtp = await smtpFalso({ usuario: 'ventas@negocio.test', clave: 'la-buena' });
  ws = await createWorkspace({ name: 'Casilla B3', members: [{ role: 'owner', name: 'Dueña' }] });
  [dueña] = ws.users;
  const { error } = await db.from('integrations').insert({
    workspace_id: ws.id,
    module_key: 'sales',
    provider: 'email-imap',
    api_key: 'la-buena',
    config: { user: 'ventas@negocio.test', imap_host: '127.0.0.1', imap_port: 993, smtp_host: '127.0.0.1', smtp_port: smtp.puerto },
  });
  if (error) throw error;
  const { data: c, error: e2 } = await db.from('conversaciones').insert({ workspace_id: ws.id, canal: 'email', cuenta: 'email', contacto_ref: 'cliente@cliente.test' }).select('id').single();
  if (e2) throw e2;
  charla = c.id;
  const { error: e3 } = await db.from('mensajes').insert({
    workspace_id: ws.id,
    conversacion_id: charla,
    channel: 'email',
    direction: 'inbound',
    waba_phone: 'email',
    contact_phone: 'cliente@cliente.test',
    external_id: ID_CLIENTE,
    type: 'email',
    body: '¿Tienen stock del modelo azul?',
    raw: { subject: 'Consulta por stock', references: [] },
    status: 'received',
    sent_at: new Date().toISOString(),
  });
  if (e3) throw e3;
});

after(async () => {
  await db.from('integrations').delete().eq('workspace_id', ws.id);
  await db.from('mensajes').delete().eq('workspace_id', ws.id);
  await db.from('conversaciones').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
  await smtp.cerrar();
});

describe('casilla de mail de punta a punta (B3)', () => {
  it('la respuesta desde Correo sale por el SMTP de la casilla, encadenada al mail del cliente', async () => {
    const antes = smtp.recibidos.length;
    const r = await call('POST', `/api/conversaciones/${charla}/mensajes`, { as: dueña, body: { texto: 'Sí, nos quedan 3. ¿Te lo reservo?' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(smtp.recibidos.length, antes + 1, 'llegó al servidor de mail');
    assert.ok(smtp.logins.at(-1).ok, 'entró con el usuario y la contraseña de la casilla');
    const mail = smtp.recibidos.at(-1);
    assert.match(mail, /^From: .*ventas@negocio\.test/m);
    assert.match(mail, /^To: .*cliente@cliente\.test/m);
    assert.match(mail, /^Subject: Re: Consulta por stock/m);
    assert.ok(mail.includes(`In-Reply-To: ${ID_CLIENTE}`), 'encadenado al mail del cliente');
    assert.match(mail, /^References: .*consulta-/m);
    assert.match(mail, /nos quedan 3/);
    const { data: guardado } = await db.from('mensajes').select('direction, external_id, raw').eq('conversacion_id', charla).eq('direction', 'outbound').single();
    assert.ok(guardado.external_id, 'queda guardado con su Message-ID');
    assert.equal(guardado.raw.simulado, false);
  });

  it('con la contraseña cambiada no manda y lo dice claro', async () => {
    await db.from('integrations').update({ api_key: 'una-vieja' }).eq('workspace_id', ws.id);
    const r = await call('POST', `/api/conversaciones/${charla}/mensajes`, { as: dueña, body: { texto: 'Otra respuesta' } });
    assert.equal(r.status, 502);
    assert.match(r.body.error, /Revisá la casilla/);
    await db.from('integrations').update({ api_key: 'la-buena' }).eq('workspace_id', ws.id);
  });
});
