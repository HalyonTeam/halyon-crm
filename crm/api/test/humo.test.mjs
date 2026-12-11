// Tests de humo: cada ruta de la API existe, responde JSON y no rompe el
// servidor (sin 500) con un usuario dueño de una empresa de prueba.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';
import { ROUTES } from '../src/routes/index.js';
import { matchPath } from '../src/lib/http.js';

// Rutas que llaman a servicios pagos o externos aunque el cuerpo esté vacío.
const SALTEAR = new Set([
  'POST /api/integrations/:provider/test',
  'POST /api/integrations/email-imap/test',
  'GET /api/integrations/:provider/models',
]);

let dueño;
before(async () => {
  const ws = await createWorkspace({ name: 'Humo' });
  dueño = ws.users[0];
});
after(async () => {
  await cleanup();
  await stopApi();
});

function concretar(path) {
  return path
    .replace(':provider', 'openai')
    .replace(':moduleKey', 'sales')
    .replace(':scope', 'reset-onboarding')
    .replace(/:[A-Za-z_]+/g, randomUUID());
}

describe('humo: todas las rutas privadas', () => {
  for (const [method, path] of ROUTES) {
    const clave = `${method} ${path}`;
    it(clave, { skip: SALTEAR.has(clave) }, async () => {
      const body = ['POST', 'PUT', 'PATCH'].includes(method) ? {} : undefined;
      const r = await call(method, concretar(path), { as: dueño, body });
      assert.notEqual(r.body?.error, 'Ruta no encontrada', 'la ruta no existe');
      assert.equal(typeof r.body, 'object', `respuesta no JSON (${r.status})`);
      // 501 = funcionalidad anunciada que todavía no está (se permite).
      assert.ok(r.status < 500 || r.status === 501, `respondió ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
    });
  }
});

describe('rutas: ninguna queda tapada por otra', () => {
  it('cada ruta la atiende su propio handler', () => {
    const tapadas = [];
    ROUTES.forEach(([metodo, ruta], i) => {
      const concreta = ruta.replace(/:[A-Za-z_]+/g, 'x-y-z');
      const primera = ROUTES.findIndex(([m, r]) => m === metodo && matchPath(r, concreta) !== null);
      if (primera !== i) tapadas.push(`${metodo} ${ruta} (la atiende ${ROUTES[primera][1]})`);
    });
    assert.deepEqual(tapadas, []);
  });
});
