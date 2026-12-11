// A23: la salud de una cuenta de canal, con una sola regla (Canales de la
// empresa, Canales y Salud del Super Admin). Sin base de datos.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { estadoDeSalud, saludDe } from '../src/services/salud-canal.js';

const ahora = Date.parse('2026-10-05T12:00:00Z');
const hace = (h) => new Date(ahora - h * 3_600_000).toISOString();
const cuenta = (extra = {}) => ({ estado: 'conectada', proveedor: 'zernio', proveedor_cuenta_id: 'acc123', conectada_at: hace(24 * 30), datos: {}, ...extra });

describe('A23 · un solo estado por cuenta', () => {
  it('una cuenta que recibía y hace más de 36 h que no entra nada queda "para revisar"', () => {
    const s = saludDe(cuenta(), { ultimo_recibido: hace(40) }, ahora);
    assert.match(s.aviso, /36 horas/);
    assert.equal(estadoDeSalud(cuenta(), s), 'revisar');
  });
  it('una cuenta que nunca recibió no queda "para revisar" (es tranquila, no rota)', () => {
    const s = saludDe(cuenta(), {}, ahora);
    assert.equal(s.aviso, null);
    assert.equal(estadoDeSalud(cuenta(), s), 'conectada');
  });
  it('las cuentas simuladas o de prueba no se cuentan', () => {
    for (const c of [cuenta({ proveedor: 'simulado' }), cuenta({ datos: { prueba: true } }), cuenta({ proveedor_cuenta_id: 'seed-wa-1' })]) {
      assert.equal(saludDe(c, { ultimo_recibido: hace(100) }, ahora).aviso, null);
    }
  });
  it('recibiendo, conectada; vencida o con error, problema', () => {
    assert.equal(estadoDeSalud(cuenta(), saludDe(cuenta(), { ultimo_recibido: hace(2) }, ahora)), 'conectada');
    assert.equal(estadoDeSalud(cuenta({ estado: 'vencida' }), null), 'problema');
  });
});
