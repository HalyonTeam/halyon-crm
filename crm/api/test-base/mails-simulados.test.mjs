// ON3 · Con EMAIL_MODE=simulado no sale ningún mail: quedan en memoria y se
// ven en /dev/mails (cada plantilla con datos de ejemplo y los "mandados").
// Fuera del modo simulado, esa vista no existe (404).
process.env.EMAIL_MODE = 'simulado';
delete process.env.NODE_ENV;
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const { _mailsSimulados, mandarPlantilla, sendEmail } = await import('../src/lib/email.js');
const { handleVistaMails } = await import('../src/routes/dev-mails.js');
const { IDS_PLANTILLAS_MAIL } = await import('../src/lib/mail-plantillas.js');

function pedir(ruta) {
  const url = new URL(ruta, 'http://localhost');
  const r = { status: 0, h: {}, cuerpo: '' };
  const res = { setHeader: (k, v) => (r.h[k.toLowerCase()] = v), writeHead: (s, h = {}) => ((r.status = s), Object.assign(r.h, h)), end: (c = '') => (r.cuerpo = String(c)) };
  handleVistaMails({ url: ruta }, res, url);
  return r;
}

describe('mails simulados y su vista (ON3)', () => {
  it('mandar una plantilla no sale a ningún lado y queda anotada como del sistema', async () => {
    const antes = _mailsSimulados.length;
    const r = await mandarPlantilla('link_entrar', { link: 'https://crm.estudiosol.com.ar/login?oobCode=x' }, { to: 'ana@ejemplo.com' });
    assert.equal(r.ok, true);
    assert.equal(r.simulado, true);
    const m = _mailsSimulados.at(-1);
    assert.equal(_mailsSimulados.length, antes + 1);
    assert.equal(m.plantilla, 'link_entrar');
    assert.equal(m.sistema, true);
    assert.ok(m.html && m.text);
  });

  it('un mail de la casilla de una empresa también queda simulado, con su remitente', async () => {
    await sendEmail({ cfg: { user: 'turnos@estudio.com', password: 'x', smtp: {}, imap: {} }, to: 'c@d.com', subject: 'Hola', text: 't', fromName: 'Estudio Sol' });
    const m = _mailsSimulados.at(-1);
    assert.equal(m.from, 'turnos@estudio.com');
    assert.equal(m.fromNombre, 'Estudio Sol');
    assert.equal(m.sistema, false);
  });

  it('/dev/mails muestra cada plantilla y los mandados', () => {
    const r = pedir('/dev/mails');
    assert.equal(r.status, 200);
    for (const id of IDS_PLANTILLAS_MAIL) assert.match(r.cuerpo, new RegExp(`data-plantilla="${id}"`));
    assert.match(r.cuerpo, /data-enviado="\d+"/);
    assert.match(r.h['content-security-policy'], /img-src \*/, 'deja ver el logo');
  });

  it('cada plantilla se ve en HTML y en texto', () => {
    for (const id of IDS_PLANTILLAS_MAIL) {
      const html = pedir(`/dev/mails/plantilla/${id}`);
      assert.equal(html.status, 200, id);
      assert.match(html.cuerpo, /^<!doctype html>/);
      const texto = pedir(`/dev/mails/plantilla/${id}?texto=1`);
      assert.match(texto.cuerpo, /<pre/);
      assert.match(texto.cuerpo, /Asunto: /);
    }
    assert.equal(pedir('/dev/mails/plantilla/no_existe').status, 404);
  });

  it('un mail mandado se abre por su número y la lista en JSON sigue', () => {
    const n = _mailsSimulados.length - 1;
    assert.equal(pedir(`/dev/mails/enviado/${n}?texto=1`).status, 200);
    assert.equal(pedir('/dev/mails/enviado/9999').status, 404);
    const j = JSON.parse(pedir('/dev/mails/enviados').cuerpo);
    assert.equal(j.mails.length, _mailsSimulados.length);
  });

  it('sin el modo simulado, la vista no existe', () => {
    process.env.EMAIL_MODE = '';
    try {
      assert.equal(pedir('/dev/mails').status, 404);
      assert.equal(pedir('/dev/mails/plantilla/codigo').status, 404);
    } finally {
      process.env.EMAIL_MODE = 'simulado';
    }
  });
});
