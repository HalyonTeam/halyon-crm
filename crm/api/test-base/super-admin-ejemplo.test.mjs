// Seguridad de la instalación: el mail de ejemplo del .env.example (vos@tudominio.com)
// no puede quedar como Super Admin si alguien se olvida de cambiarlo.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const API = fileURLToPath(new URL('..', import.meta.url));

function superAdmins(valor) {
  const codigo = `const { SUPER_ADMIN_EMAILS } = await import('./src/config.js'); console.log(JSON.stringify(SUPER_ADMIN_EMAILS));`;
  const env = { PATH: process.env.PATH, SUPER_ADMIN_EMAILS: valor, SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_KEY: 'x' };
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', codigo], { cwd: API, env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').at(-1));
}

describe('SUPER_ADMIN_EMAILS', () => {
  it('ignora los mails de ejemplo y deja los reales', () => {
    assert.deepEqual(superAdmins('vos@tudominio.com, Duena@Negocio.com.ar, a@example.com, b@ejemplo.com'), ['duena@negocio.com.ar']);
  });
  it('vacío queda vacío', () => {
    assert.deepEqual(superAdmins(''), []);
  });
});
