// AU-36: los mails que llegan en base64 o quoted-printable se leen bien
// (antes se veían "SG9sYSwg…" o con "=C3=B1"), con acentos y adjuntos.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decodificarCuerpo, extractBodyFromMime } from '../src/lib/email.js';

const crudo = (lineas) => Buffer.from(lineas.join('\r\n'), 'utf8').toString('latin1');

describe('cuerpo de los mails que llegan (AU-36)', () => {
  it('base64 en utf-8', () => {
    const b64 = Buffer.from('Hola, ¿cómo va? Quiero un turno.', 'utf8').toString('base64');
    const r = extractBodyFromMime(crudo(['From: a@b.test', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64]));
    assert.equal(r.text, 'Hola, ¿cómo va? Quiero un turno.');
  });

  it('quoted-printable en latin1, con cortes de línea suaves', () => {
    assert.equal(decodificarCuerpo('Se=F1or, ma=\r\n=F1ana', 'quoted-printable', 'iso-8859-1'), 'Señor, mañana');
  });

  it('texto dentro de partes anidadas, sin tomar el adjunto', () => {
    const b64 = Buffer.from('Te mando el presupuesto', 'utf8').toString('base64');
    const r = extractBodyFromMime(
      crudo([
        'Content-Type: multipart/mixed; boundary="XX"',
        '',
        '--XX',
        'Content-Type: multipart/alternative; boundary="YY"',
        '',
        '--YY',
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        b64,
        '--YY',
        'Content-Type: text/html; charset=utf-8',
        'Content-Transfer-Encoding: quoted-printable',
        '',
        '<p>Te mando el presupuesto =C3=B1</p>',
        '--YY--',
        '--XX',
        'Content-Type: text/plain',
        'Content-Disposition: attachment; filename=otro.txt',
        '',
        'esto es un adjunto',
        '--XX--',
      ]),
    );
    assert.equal(r.text, 'Te mando el presupuesto');
    assert.equal(r.html, '<p>Te mando el presupuesto ñ</p>');
  });

  it('un mail simple sin codificar, con acentos', () => {
    const r = extractBodyFromMime(crudo(['Content-Type: text/plain; charset=utf-8', '', 'Mañana paso']));
    assert.equal(r.text, 'Mañana paso');
  });
});
