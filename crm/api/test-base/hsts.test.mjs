// OBS-02 (revisión externa del 29/09): la API manda Strict-Transport-Security
// en producción, en todas las respuestas (también en los errores). En local
// no, porque localhost es HTTP.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { applyCors, cabecerasDeSeguridad, HSTS } from '../src/lib/http.js';

const API = fileURLToPath(new URL('..', import.meta.url));

/** Un res de mentira que junta las cabeceras. */
const resFalso = () => {
  const h = {};
  return { h, setHeader: (k, v) => (h[k.toLowerCase()] = v) };
};

describe('HSTS en la API (OBS-02)', () => {
  it('en producción va HSTS de dos años con los subdominios, junto al resto de las cabeceras', () => {
    const c = cabecerasDeSeguridad(true);
    assert.equal(c['strict-transport-security'], HSTS);
    assert.match(HSTS, /max-age=(\d+)/);
    assert.ok(Number(HSTS.match(/max-age=(\d+)/)[1]) >= 31_536_000, 'al menos un año');
    assert.match(HSTS, /includeSubDomains/);
    assert.equal(c['x-frame-options'], 'DENY');
    assert.equal(c['cache-control'], 'no-store');
  });

  it('en local no va (localhost es HTTP)', () => {
    assert.equal(cabecerasDeSeguridad(false)['strict-transport-security'], undefined);
  });

  it('con NODE_ENV=production la API la pone en cualquier respuesta, antes del handler (también en un error)', () => {
    const codigo = `
      const { applyCors } = await import('./src/lib/http.js');
      const h = {};
      applyCors({ headers: {}, url: '/api/lo-que-no-existe' }, { setHeader: (k, v) => (h[k.toLowerCase()] = v) });
      console.log(JSON.stringify(h));`;
    const env = { PATH: process.env.PATH, NODE_ENV: 'production', APP_URL: 'https://app.example.com' };
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', codigo], { cwd: API, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const h = JSON.parse(r.stdout.trim().split('\n').at(-1));
    assert.equal(h['strict-transport-security'], HSTS);
  });

  it('en esta corrida (no producción) applyCors no la manda', () => {
    const res = resFalso();
    applyCors({ headers: {}, url: '/health' }, res);
    assert.equal(res.h['strict-transport-security'], process.env.NODE_ENV === 'production' ? HSTS : undefined);
    assert.equal(res.h['x-content-type-options'], 'nosniff');
  });
});
