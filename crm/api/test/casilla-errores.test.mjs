// Conectar la casilla (C8): el error del servidor de mail llega en simple.
// Con contraseña mala, imapflow tira un "Command failed" genérico y nodemailer
// un "Invalid login: 535…"; los dos tienen que decir que la clave está mal.
process.env.EMAIL_MODE = 'simulado';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const { errorDeCasilla } = await import('../src/lib/email.js');

const con = (mensaje, extra) => Object.assign(new Error(mensaje), extra);

describe('errores de la casilla', () => {
  it('contraseña mala en IMAP (imapflow) y en SMTP (nodemailer)', () => {
    const imap = errorDeCasilla(con('Command failed', { authenticationFailed: true, responseText: 'Invalid credentials (Failure)' }));
    assert.equal(imap.codigo, 'clave');
    assert.match(imap.error, /contraseña no son correctos/);
    const smtp = errorDeCasilla(con('Invalid login: 535-5.7.8 Username and Password not accepted', { code: 'EAUTH' }));
    assert.equal(smtp.codigo, 'clave');
  });

  it('servidor que no existe o que no responde', () => {
    assert.equal(errorDeCasilla(con('getaddrinfo ENOTFOUND imap.mal.com', { code: 'ENOTFOUND' })).codigo, 'servidor');
    assert.equal(errorDeCasilla(con('Connection timeout', { code: 'ETIMEDOUT' })).codigo, 'tiempo');
    assert.equal(errorDeCasilla(con('connect ECONNREFUSED 1.2.3.4:993', { code: 'ECONNREFUSED' })).codigo, 'tiempo');
  });

  it('los tiempos de imapflow y los cortes de conexión segura', () => {
    assert.equal(errorDeCasilla(con('Failed to establish connection in required time', { code: 'CONNECT_TIMEOUT' })).codigo, 'tiempo');
    assert.equal(errorDeCasilla(con('Failed to receive greeting from server in required time', { code: 'GREETING_TIMEOUT' })).codigo, 'tiempo');
    assert.equal(errorDeCasilla(con('Socket timeout', { code: 'ETIMEOUT' })).codigo, 'tiempo');
    assert.equal(errorDeCasilla(con('Unexpected close', { code: 'ClosedAfterConnectTLS' })).codigo, 'conexion');
    assert.equal(errorDeCasilla(con('wrong version number', { code: 'ESOCKET' })).codigo, 'conexion');
  });

  it('Gmail con la contraseña de siempre pide la de aplicación', () => {
    assert.equal(errorDeCasilla(con('Command failed', { responseText: '[ALERT] Application-specific password required' })).codigo, 'clave');
  });

  it('lo desconocido no muestra el texto técnico en inglés', () => {
    const r = errorDeCasilla(con('Algo raro'));
    assert.equal(r.codigo, 'otro');
    assert.doesNotMatch(r.error, /Algo raro/);
  });
});
