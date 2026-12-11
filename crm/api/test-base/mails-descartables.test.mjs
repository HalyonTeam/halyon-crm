// ON2 · Mails descartables: la lista está en el código, se revisan los
// subdominios y se pueden sumar dominios por variable sin publicar código.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DOMINIOS_DESCARTABLES, dominioDe, esMailDescartable } from '../src/lib/mails-descartables.js';

describe('mails descartables (ON2)', () => {
  it('la lista está ordenada, en minúsculas y sin repetidos (fácil de actualizar)', () => {
    assert.ok(DOMINIOS_DESCARTABLES.length >= 150);
    assert.deepEqual([...DOMINIOS_DESCARTABLES].sort(), DOMINIOS_DESCARTABLES);
    assert.equal(new Set(DOMINIOS_DESCARTABLES).size, DOMINIOS_DESCARTABLES.length);
    for (const d of DOMINIOS_DESCARTABLES) assert.match(d, /^[a-z0-9.-]+\.[a-z]{2,}$/, d);
  });

  it('reconoce los conocidos, sus subdominios y mayúsculas', () => {
    for (const m of ['a@mailinator.com', 'A@YOPMAIL.COM', 'x@guerrillamail.com', 'x@sub.mailinator.com', 'x@10minutemail.com', 'x@temp-mail.org']) assert.ok(esMailDescartable(m), m);
  });

  it('deja pasar los mails de todos los días', () => {
    for (const m of ['lucia@gmail.com', 'info@estudiosol.com.ar', 'ventas@estudiosol.com.ar', 'x@outlook.com', 'x@icloud.com', 'x@hotmail.com', 'x@yahoo.com.ar', 'x@mailinator.com.ar.falso.com']) assert.equal(esMailDescartable(m), false, m);
    assert.equal(esMailDescartable('no es un mail'), false);
    assert.equal(dominioDe('Ana@Estudio.COM'), 'estudio.com');
  });

  it('se suman dominios con MAILS_DESCARTABLES_EXTRA', () => {
    const env = { MAILS_DESCARTABLES_EXTRA: ' nuevo-temporal.io , OTRO.net ' };
    assert.ok(esMailDescartable('a@nuevo-temporal.io', env));
    assert.ok(esMailDescartable('a@x.otro.net', env));
    assert.equal(esMailDescartable('a@nuevo-temporal.io', {}), false);
  });
});
