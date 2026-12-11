// La caché de conexiones de mail no mezcla casillas (SA-02).
// Antes la clave era usuario@servidor:puerto: una contraseña mala o cambiada
// reusaba la conexión armada con la buena, aunque fuera de otra empresa.
delete process.env.EMAIL_MODE; // acá se prueba el envío de verdad, contra un servidor falso

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resetSmtpCache, sendEmail, verifySmtp } from '../src/lib/email.js';
import { smtpFalso } from './fixtures/smtp-falso.mjs';

let smtp;
const cfg = (password) => ({ user: 'ventas@negocio.test', password, imap: { host: '127.0.0.1', port: 993 }, smtp: { host: '127.0.0.1', port: smtp.puerto } });
const mail = { to: 'cliente@test.halyon', subject: 'Hola', text: 'Prueba' };

before(async () => {
  smtp = await smtpFalso({ usuario: 'ventas@negocio.test', clave: 'la-buena' });
});
after(async () => {
  resetSmtpCache();
  await smtp.cerrar();
});

describe('caché de conexiones de mail', () => {
  it('con la contraseña buena manda', async () => {
    const r = await sendEmail({ ...mail, cfg: cfg('la-buena'), workspaceId: 'empresa-a' });
    assert.equal(r.ok, true, r.error);
  });

  it('otra empresa con el mismo mail y una contraseña mala NO manda con la conexión de la primera', async () => {
    const antes = smtp.recibidos.length;
    const r = await sendEmail({ ...mail, cfg: cfg('una-mala'), workspaceId: 'empresa-b' });
    assert.equal(r.ok, false);
    assert.equal(smtp.recibidos.length, antes);
  });

  it('la misma empresa con la contraseña cambiada (y mala) tampoco usa la vieja', async () => {
    const r = await sendEmail({ ...mail, cfg: cfg('otra-mala'), workspaceId: 'empresa-a' });
    assert.equal(r.ok, false);
  });

  it('probar la casilla con una contraseña mala da error aunque haya una conexión buena guardada', async () => {
    await sendEmail({ ...mail, cfg: cfg('la-buena'), workspaceId: 'empresa-a' });
    const v = await verifySmtp(cfg('mala-al-probar'));
    assert.equal(v.ok, false);
  });

  it('borrar la casilla de una empresa no afecta a la otra', async () => {
    assert.equal((await sendEmail({ ...mail, cfg: cfg('la-buena'), workspaceId: 'empresa-a' })).ok, true);
    assert.equal((await sendEmail({ ...mail, cfg: cfg('la-buena'), workspaceId: 'empresa-c' })).ok, true);
    resetSmtpCache('empresa-a');
    assert.equal((await sendEmail({ ...mail, cfg: cfg('la-buena'), workspaceId: 'empresa-c' })).ok, true);
  });
});
