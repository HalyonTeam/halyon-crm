// CV-173 y CV-174 · los mails con el estilo nuevo y la bienvenida firmada por Maxi.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { armarMail, ejemploDe, PLANTILLAS_MAIL } from '../src/lib/mail-plantillas.js';
import { MARCA } from '../src/config.js';

describe('CV-173 · todos los mails con el estilo nuevo', () => {
  it('cada plantilla lleva su etiqueta arriba y el pie con mail, términos y privacidad', () => {
    for (const id of Object.keys(PLANTILLAS_MAIL)) {
      const m = ejemploDe(id);
      assert.match(m.html, /letter-spacing:1\.6px;text-transform:uppercase/, `${id}: sin etiqueta`);
      if (id !== 'recordatorio_turno') {
        assert.match(m.html, /¿Algo no cuadra\?/, `${id}: sin pie`);
        assert.match(m.html, /\/terminos/, id);
        assert.match(m.html, /\/privacidad/, id);
      }
    }
  });
  it('los códigos dicen cuándo vencen', () => {
    assert.match(ejemploDe('codigo').html, /Vence en 10 minutos y sirve una sola vez/);
    assert.match(ejemploDe('codigo_entrar').html, /Vence en 10 minutos y sirve una sola vez/);
  });
});

describe('CV-174 · la bienvenida firmada por Maxi', () => {
  it('"Tu Halyon ya está listo", los pasos con su avance y la firma con su mail', () => {
    const m = armarMail('bienvenida', PLANTILLAS_MAIL.bienvenida.ejemplo);
    assert.match(m.html, /ya está listo/);
    assert.match(m.html, /0 de 4/);
    assert.match(m.html, /Conectá tu WhatsApp o Instagram/);
    assert.match(m.html, new RegExp(MARCA.firma.mail.replace('.', '\\.')));
    assert.match(m.text, /Escribime directo/);
  });
  it('sale con el nombre de Maxi y las respuestas le llegan a él', () => {
    const m = armarMail('bienvenida', PLANTILLAS_MAIL.bienvenida.ejemplo);
    assert.equal(m.replyTo, MARCA.firma.mail);
    assert.match(m.fromName, /de Halyon/);
    assert.equal(armarMail('codigo', PLANTILLAS_MAIL.codigo.ejemplo).replyTo, undefined);
  });
});
