// B5: ninguna ruta de Super Admin ni del panel de soporte se abre para alguien
// que no es parte de Halyon, aunque sea dueño de su empresa. Recorre todas las
// rutas, así una ruta nueva sin el control salta sola acá.
process.env.EMAIL_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';
import { ROUTES } from '../src/routes/index.js';

let A;
before(async () => {
  A = await createWorkspace({ name: 'B5 cerrado', members: [{ role: 'owner' }, { role: 'vendedor' }] });
});
after(async () => {
  await cleanup();
  await stopApi();
});

const conIds = (ruta) => ruta.replace(/:[a-zA-Z_]+/g, '00000000-0000-4000-8000-000000000000');

describe('B5 · Super Admin y soporte, cerrados para las empresas', () => {
  // /api/soporte/yo es para cualquiera con login: solo dice si la persona es del equipo
  const rutas = ROUTES.filter(([, p]) => /^\/api\/(super|soporte)\//.test(p) && p !== '/api/soporte/yo');
  it('hay rutas para revisar', () => assert.ok(rutas.length > 20, `solo ${rutas.length}`));
  it('/api/soporte/yo no dice nada de más', async () => {
    const r = await call('GET', '/api/soporte/yo', { as: A.users[0] });
    assert.equal(r.status, 200);
    assert.equal(r.body.rol, null);
    assert.deepEqual(Object.keys(r.body).sort(), ['email', 'ok', 'rol', 'solo_demos', 'tiene_empresa']);
  });
  for (const [metodo, ruta] of rutas) {
    it(`${metodo} ${ruta}`, async () => {
      for (const u of A.users) {
        const r = await call(metodo, conIds(ruta), { as: u, body: metodo === 'GET' ? undefined : {} });
        assert.ok([401, 403].includes(r.status), `${u.role}: ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
      }
    });
  }
});
