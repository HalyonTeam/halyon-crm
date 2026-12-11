// CV-66: los feriados del país que elige cada negocio (Argentina por defecto).
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { cerradoEl, feriadoDe, normalizarFeriadosAbiertos, paisValido, proximosFeriados, PAISES_FERIADOS } from '../src/services/feriados.js';

describe('feriados por país (CV-66)', () => {
  it('sin elegir, Argentina (con su lista y sus puentes)', () => {
    assert.equal(paisValido(undefined), 'AR');
    assert.equal(paisValido('XX'), 'AR');
    assert.equal(feriadoDe('2026-10-12')?.nombre, 'Día de la Diversidad Cultural');
    assert.equal(feriadoDe('2026-03-23')?.nombre, 'Día no laborable (puente)');
  });

  it('otros países salen de la librería, solo los oficiales', () => {
    assert.equal(feriadoDe('2026-07-18', 'UY')?.nombre, 'Día de la Constitución');
    assert.equal(feriadoDe('2026-09-18', 'CL')?.nombre, 'Fiestas Patrias');
    assert.equal(feriadoDe('2026-09-16', 'MX')?.nombre, 'Día de la Independencia');
    assert.equal(feriadoDe('2026-10-12', 'UY'), null, 'en Uruguay el 12 de octubre no es feriado oficial');
    const uy = proximosFeriados('2026-10-01', 3, 'UY');
    assert.ok(uy.length === 3 && uy.every((f) => f.fecha >= '2026-10-01'));
  });

  it('"ninguno" apaga los feriados automáticos', () => {
    assert.equal(feriadoDe('2026-10-12', 'ninguno'), null);
    assert.deepEqual(proximosFeriados('2026-01-01', 10, 'ninguno'), []);
    assert.equal(cerradoEl({ pais: 'ninguno', cierres: [], feriadosAbiertos: [] }, '2026-12-25'), null);
  });

  it('cerrado según el país del negocio, y los "abro igual" de ese país', () => {
    assert.equal(cerradoEl({ pais: 'UY', cierres: [], feriadosAbiertos: [] }, '2026-08-25')?.tipo, 'feriado');
    assert.equal(cerradoEl({ pais: 'UY', cierres: [], feriadosAbiertos: ['2026-08-25'] }, '2026-08-25'), null);
    assert.equal(cerradoEl({ pais: 'AR', cierres: [], feriadosAbiertos: [] }, '2026-08-25'), null);
    assert.deepEqual(normalizarFeriadosAbiertos(['2026-08-25', '2026-10-12'], 'UY'), ['2026-08-25']);
  });

  it('la lista de países tiene Argentina primero y la opción de ninguno', () => {
    assert.equal(PAISES_FERIADOS[0].id, 'AR');
    assert.ok(PAISES_FERIADOS.some((p) => p.id === 'ninguno'));
  });
});
