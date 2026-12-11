// 08/12/2026 (Maxi): la versión libre no trae cobros ni el procesador de pagos.
// Si vuelve a aparecer en el código, la base, la app o la ayuda, esta prueba lo frena.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CRM = fileURLToPath(new URL('../../', import.meta.url));
const SALTEAR = new Set(['node_modules', 'dist', '.git', 'test-base']);
function archivos(dir) {
  return readdirSync(dir).flatMap((n) => {
    if (SALTEAR.has(n)) return [];
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return archivos(p);
    return /\.(js|mjs|ts|tsx|sql|json|md|html|yaml|yml)$/.test(n) || n === 'Caddyfile' ? [p] : [];
  });
}

describe('versión libre sin cobros', () => {
  it('no hay rastro del procesador de pagos', () => {
    const con = ['api', 'app', 'db', 'ayuda'].flatMap((d) => archivos(join(CRM, d))).filter((f) => !/legales\.test\.ts$/.test(f) && /dodo/i.test(readFileSync(f, 'utf8')));
    assert.deepEqual(con, []);
  });
  it('no quedan las rutas de pago ni la dependencia', () => {
    const pkg = JSON.parse(readFileSync(join(CRM, 'api/package.json'), 'utf8'));
    assert.equal(pkg.dependencies.dodopayments, undefined);
    const rutas = readFileSync(join(CRM, 'api/src/routes/index.js'), 'utf8');
    assert.doesNotMatch(rutas, /cobros/);
  });
});
