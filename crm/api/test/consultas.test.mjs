// Leer de a 1.000 (Supabase corta ahí sin avisar) y trabajar de a tandas (05/10).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { enTandas, todas } from '../src/lib/consultas.js';

/** Una consulta de mentira con `n` filas que, como Supabase, devuelve como mucho 1.000 por pedido. */
const consultaDe = (n, pedidos = []) => () => ({
  range: async (desde, hasta) => {
    pedidos.push([desde, hasta]);
    const fin = Math.min(hasta + 1, desde + 1000, n);
    return { data: Array.from({ length: Math.max(0, fin - desde) }, (_, i) => desde + i), error: null };
  },
});

describe('todas: de a 1.000', () => {
  it('trae las 2.500 filas en 3 pedidos (antes se cortaba en 1.000)', async () => {
    const pedidos = [];
    const { data } = await todas(consultaDe(2500, pedidos));
    assert.equal(data.length, 2500);
    assert.deepEqual(pedidos, [[0, 999], [1000, 1999], [2000, 2999]]);
  });
  it('respeta el tope', async () => {
    const { data } = await todas(consultaDe(10_000), { tope: 1500 });
    assert.equal(data.length, 1500);
  });
  it('si un pedido falla, devuelve el error', async () => {
    const r = await todas(() => ({ range: async () => ({ data: null, error: { message: 'mal' } }) }));
    assert.equal(r.error.message, 'mal');
  });
});

describe('enTandas', () => {
  it('nunca corre más de n a la vez y conserva el orden', async () => {
    let corriendo = 0;
    let maximo = 0;
    const r = await enTandas([1, 2, 3, 4, 5, 6, 7], 3, async (x) => {
      corriendo++;
      maximo = Math.max(maximo, corriendo);
      await new Promise((ok) => setTimeout(ok, 5));
      corriendo--;
      return x * 10;
    });
    assert.deepEqual(r, [10, 20, 30, 40, 50, 60, 70]);
    assert.ok(maximo <= 3);
  });
});
