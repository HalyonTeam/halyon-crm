// P32 · Las direcciones propias (negocio.tudominio.com) no pueden pisar los
// subdominios de Halyon. La lista vive en dos lugares (API y app) y tiene que ser la misma; los que usamos (el entorno de prueba,
// n8n, Evolution) tienen que estar.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { esSubdominioReservado, SUBDOMINIOS_RESERVADOS } from '../src/lib/subdominios.js';

const raiz = fileURLToPath(new URL('../../../', import.meta.url));
const listaDe = (archivo) => {
  const texto = readFileSync(`${raiz}${archivo}`, 'utf8');
  const m = texto.match(/const RESERVADOS = new Set\(\[([\s\S]*?)\]\)/);
  assert.ok(m, `no encontré la lista en ${archivo}`);
  return [...m[1].matchAll(/'([a-z0-9-]+)'/g)].map((x) => x[1]).sort();
};

describe('subdominios reservados (P32)', () => {
  it('incluye los de Halyon que se usan o se van a usar', () => {
    for (const s of ['crm', 'api', 'panel', 'preview', 'www', 'prueba', 'api-prueba', 'n8n', 'evolution']) {
      assert.ok(esSubdominioReservado(s), s);
    }
    assert.equal(esSubdominioReservado('estetica'), false);
  });

  it('la app tiene la misma lista que la API', () => {
    const api = [...SUBDOMINIOS_RESERVADOS].sort();
    assert.deepEqual(listaDe('crm/app/src/lib/pagina-propia.ts'), api);
  });
});
