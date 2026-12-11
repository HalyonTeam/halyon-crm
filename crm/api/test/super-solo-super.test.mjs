// Seguridad (lista de Maxi, 10/10): ninguna ruta de Super Admin ni de soporte
// deja pasar a un dueño común. Se recorren todas las que existan, así una
// ruta nueva sin el control también salta acá.
process.env.EMAIL_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';

const { ROUTES } = await import('../src/routes/index.js');
let dueno;
before(async () => {
  dueno = (await createWorkspace({ name: 'Dueño común' })).users[0];
});
after(async () => {
  await cleanup();
  await stopApi();
});

describe('Super Admin y soporte: solo para Halyon', () => {
  // /api/soporte/yo es para cualquiera con login ("¿soy del equipo de Halyon?"): se prueba aparte
  const rutas = ROUTES.filter(([, r]) => /^\/api\/(super|soporte)\//.test(r) && r !== '/api/soporte/yo');
  it('/api/soporte/yo le dice a un dueño común que no es del equipo', async () => {
    const r = await call('GET', '/api/soporte/yo', { as: dueno });
    assert.equal(r.status, 200);
    assert.equal(r.body.rol, null);
  });
  it('hay rutas para revisar', () => assert.ok(rutas.length > 20, `solo ${rutas.length}`));
  for (const [metodo, ruta] of rutas) {
    it(`${metodo} ${ruta}`, async () => {
      const path = ruta.replace(/:[a-z_]+/gi, randomUUID());
      const r = await call(metodo, path, { as: dueno, body: metodo === 'GET' || metodo === 'DELETE' ? undefined : { motivo: 'prueba de permisos', confirmo: true } });
      assert.ok([401, 403, 404].includes(r.status), `respondió ${r.status}: ${JSON.stringify(r.body).slice(0, 160)}`);
    });
  }
});
