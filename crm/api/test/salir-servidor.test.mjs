// Cerrar sesión también en el servidor (pedido de Maxi, 10/10): después de
// "Cerrar sesión", el mismo pase ya no abre nada aunque alguien lo haya
// copiado; los pases de las demás personas siguen andando.
process.env.EMAIL_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { call, cleanup, createWorkspace, db, ensureEmulatorUser, stopApi, tokenFor } from './helpers.mjs';

let empresa;
before(async () => {
  empresa = await createWorkspace({ name: 'Salir del servidor', members: [{ role: 'owner' }, { role: 'vendedor' }] });
  for (const u of empresa.users) await ensureEmulatorUser(u.uid, u.email);
});
after(async () => {
  await cleanup();
  await stopApi();
});

describe('cerrar sesión en el servidor', () => {
  it('el pase cerrado deja de valer; el de otra persona sigue', async () => {
    const [duena, vendedor] = empresa.users;
    const pase = tokenFor(duena.uid, duena.email);
    const otro = tokenFor(vendedor.uid, vendedor.email);
    assert.equal((await call('GET', '/api/workspace', { as: pase })).status, 200);

    const r = await call('POST', '/api/cuenta/salir', { as: pase });
    assert.equal(r.status, 200);

    assert.equal((await call('GET', '/api/workspace', { as: pase })).status, 401, 'el pase cerrado no entra');
    assert.equal((await call('GET', '/api/workspace', { as: otro })).status, 200, 'otra persona sigue adentro');

    // Queda la huella (nunca el pase) hasta que vence
    const huella = createHash('sha256').update(pase).digest('hex');
    const { data } = await db.from('sesiones_cerradas').select('huella, vence').eq('huella', huella).maybeSingle();
    assert.ok(data, 'la huella quedó guardada');
    assert.ok(Date.parse(data.vence) > Date.now(), 'vence más adelante');
    await db.from('sesiones_cerradas').delete().eq('huella', huella);
  });

  it('salir sin pase no rompe nada', async () => {
    assert.equal((await call('POST', '/api/cuenta/salir')).status, 401);
  });
});
