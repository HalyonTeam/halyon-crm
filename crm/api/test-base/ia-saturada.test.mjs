// OpenAI saturada (06/10): ante "demasiados pedidos" (429) se espera lo que
// pide OpenAI, con tope, y el pedido de una persona tiene un plazo total.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { esperaParaReintentar, llamarTexto } from '../src/ia/openai.js';

const respuesta = (status, headers = {}, cuerpo = {}) => ({ status, ok: status < 400, headers: new Headers(headers), json: async () => cuerpo });

describe('IA saturada', () => {
  it('espera lo que pide OpenAI, con un poco de azar y nunca más de 10 s', () => {
    const a = esperaParaReintentar(respuesta(429, { 'retry-after-ms': '700' }), 1);
    assert.ok(a >= 700 && a < 1100, String(a));
    const b = esperaParaReintentar(respuesta(429, { 'retry-after': '2' }), 1);
    assert.ok(b >= 2000 && b < 2400, String(b));
    assert.ok(esperaParaReintentar(respuesta(429, { 'retry-after': '120' }), 1) < 10_400, 'con tope');
    const sin = esperaParaReintentar(respuesta(503), 2);
    assert.ok(sin >= 3000 && sin < 3400, 'sin encabezado: 1,5 s por intento');
  });

  it('reintenta después de un 429 y devuelve la respuesta buena', async () => {
    let n = 0;
    const fetchImpl = async () => (++n === 1 ? respuesta(429, { 'retry-after-ms': '50' }) : respuesta(200, {}, { ok: 1 }));
    const r = await llamarTexto({}, { clave: 'x', fetchImpl });
    assert.equal(r.ok, true);
    assert.equal(n, 2);
  });

  it('con plazo, no reintenta si no llega a tiempo', async () => {
    let n = 0;
    const fetchImpl = async () => (n++, respuesta(429, { 'retry-after': '5' }));
    const r = await llamarTexto({}, { clave: 'x', fetchImpl, hasta: Date.now() + 3000 });
    assert.equal(r.status, 429);
    assert.equal(n, 1, 'no esperó 5 s con 3 s de plazo');
  });

  it('con el plazo vencido, ni llama', async () => {
    await assert.rejects(llamarTexto({}, { clave: 'x', fetchImpl: async () => respuesta(200), hasta: Date.now() - 1 }), (e) => e.code === 'IA_TIEMPO');
  });
});
