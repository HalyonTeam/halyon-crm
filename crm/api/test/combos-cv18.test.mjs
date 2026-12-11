// CV-18 (segunda parte) · combos: un servicio que agrupa otros.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';
import { incluyeDe, textoIncluye } from '../src/services/combos.js';

describe('CV-18 · textos del combo', () => {
  it('nombres y "A + B"', () => {
    const n = new Map([['a', 'Manicura'], ['b', 'Depilación'], ['c', 'Pedicura']]);
    assert.deepEqual(incluyeDe({ x: ['a', 'b'] }, 'x', n), ['Manicura', 'Depilación']);
    assert.equal(incluyeDe({ x: ['a', 'zz'] }, 'x', n), null, 'si uno ya no existe, deja de ser combo');
    assert.equal(incluyeDe({}, 'x', n), null);
    assert.equal(textoIncluye(['Manicura', 'Depilación']), 'Manicura + Depilación');
    assert.equal(textoIncluye(['A', 'B', 'C']), 'A, B y C');
  });
});

describe('CV-18 · combos de punta a punta', () => {
  let w;
  const ids = {};
  before(async () => {
    w = await createWorkspace({ name: 'Combos CV18', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments' } });
    const slug = `combos-${Date.now().toString(36)}`;
    await db.from('workspaces').update({ slug }).eq('id', w.id);
    w.slug = slug;
    const filas = [
      ['Manicura', 'manicura', 45, 12000, null],
      ['Depilación', 'depilacion', 30, 9000, null],
      ['Manicura + Depilación', 'mani-depi', 75, 18000, null],
      ['Yoga', 'yoga', 60, 5000, 10],
    ];
    for (const [name, slug2, dur, price, cupo] of filas) {
      const { data } = await db.from('services').insert({ workspace_id: w.id, name, slug: slug2, duration_minutes: dur, price, currency: 'ARS', active: true, reserva_online: true, cupo }).select('id').single();
      ids[slug2] = data.id;
    }
  });
  after(async () => {
    await db.from('services').delete().eq('workspace_id', w.id);
    await cleanup();
    await stopApi();
  });

  it('el dueño arma el combo, la página y la configuración lo muestran, y se saca', async () => {
    const [duenia, vende] = w.users;
    const ruta = `/api/turnos/servicios/${ids['mani-depi']}/combo`;
    assert.equal((await call('PUT', ruta, { as: vende, body: { incluye: [ids.manicura, ids.depilacion] } })).status, 403);
    assert.equal((await call('PUT', ruta, { as: duenia, body: { incluye: [ids.manicura] } })).status, 400, 'al menos dos');
    assert.equal((await call('PUT', ruta, { as: duenia, body: { incluye: [ids.manicura, ids['mani-depi']] } })).status, 400, 'no se incluye a sí mismo');
    assert.equal((await call('PUT', ruta, { as: duenia, body: { incluye: [ids.manicura, ids.yoga] } })).status, 400, 'clases no');
    const r = await call('PUT', ruta, { as: duenia, body: { incluye: [ids.manicura, ids.depilacion] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const otro = await call('PUT', `/api/turnos/servicios/${ids.manicura}/combo`, { as: duenia, body: { incluye: [ids['mani-depi'], ids.depilacion] } });
    assert.equal(otro.status, 400, 'un combo no incluye otro combo');

    const cfg = await call('GET', '/api/turnos/config', { as: duenia });
    assert.deepEqual(cfg.body.combos[ids['mani-depi']], [ids.manicura, ids.depilacion]);
    const base = await startApi();
    const pub = await (await fetch(`${base}/api/public/turnos/${w.slug}`)).json();
    assert.deepEqual(pub.servicios.find((x) => x.slug === 'mani-depi').incluye, ['Manicura', 'Depilación']);
    assert.equal(pub.servicios.find((x) => x.slug === 'manicura').incluye, null);

    assert.equal((await call('PUT', ruta, { as: duenia, body: { incluye: null } })).status, 200);
    const pub2 = await (await fetch(`${base}/api/public/turnos/${w.slug}`)).json();
    assert.equal(pub2.servicios.find((x) => x.slug === 'mani-depi').incluye, null);
  });
});
