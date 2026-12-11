// La casilla con dominio propio (Maxi, 06/10): con iCloud+ (o Google
// Workspace) se entra con la @icloud.com y los clientes ven info@tunegocio.com.
process.env.EMAIL_MODE = 'simulado';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { _mailsSimulados, criterioDeBusqueda, direccionDeCasilla, normalizeEmailConfig, remitenteValido, sendEmail } from '../src/lib/email.js';

const icloud = { user: 'ana@icloud.com', password: 'abcd-efgh-ijkl-mnop', imap_host: 'imap.mail.me.com', imap_port: 993, smtp_host: 'smtp.mail.me.com', smtp_port: 587 };

describe('Casilla con dominio propio', () => {
  it('se entra con la de iCloud y se manda como la del dominio propio', () => {
    const cfg = normalizeEmailConfig({ ...icloud, remitente: ' Info@EstudioSol.com.ar ' });
    assert.equal(cfg.user, 'ana@icloud.com');
    assert.equal(cfg.remitente, 'info@estudiosol.com.ar');
    assert.equal(direccionDeCasilla(cfg), 'info@estudiosol.com.ar');
  });

  it('sin dirección propia (o una que no es un mail), sale con la de la casilla', () => {
    assert.equal(direccionDeCasilla(normalizeEmailConfig(icloud)), 'ana@icloud.com');
    assert.equal(normalizeEmailConfig({ ...icloud, remitente: 'no es un mail' }).remitente, null);
    assert.equal(remitenteValido('x@y'), null);
    assert.equal(remitenteValido('Info <info@estudiosol.com.ar>'), null, 'sin nombres ni símbolos que cambien el encabezado');
    assert.equal(remitenteValido('info@estudiosol.com.ar\r\nBcc: otro@x.com'), null, 'sin saltos de línea');
  });

  it('con dirección propia, solo se traen los que van a esa dirección y desde que se conectó', () => {
    const c = criterioDeBusqueda(normalizeEmailConfig({ ...icloud, remitente: 'info@estudiosol.com.ar', desde: '2026-10-06T15:00:00.000Z' }));
    assert.equal(c.seen, undefined, 'también importa lo leído en otro dispositivo');
    assert.deepEqual(c.or, [{ to: 'info@estudiosol.com.ar' }, { cc: 'info@estudiosol.com.ar' }]);
    assert.equal(c.since.toISOString(), '2026-10-06T15:00:00.000Z');
  });

  it('una casilla antigua sin fecha empieza hoy, sin importar todo su archivo', () => {
    const antes = Date.now();
    const criterio = criterioDeBusqueda(normalizeEmailConfig(icloud));
    assert.equal(criterio.seen, undefined);
    assert.ok(criterio.since.getTime() >= antes && criterio.since.getTime() <= Date.now());
  });

  it('el mail que manda la casilla sale con la dirección que ven los clientes', async () => {
    const cfg = normalizeEmailConfig({ ...icloud, remitente: 'info@estudiosol.com.ar' });
    const r = await sendEmail({ cfg, workspaceId: 'ws-prueba', to: 'cliente@test.halyon', subject: 'Hola', text: 'Hola' });
    assert.equal(r.ok, true);
    assert.equal(_mailsSimulados.at(-1).from, 'info@estudiosol.com.ar');
  });
});
