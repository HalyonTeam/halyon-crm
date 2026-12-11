// CV-18 · promos y descuentos en los servicios.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';
import { cuandoVale, etiquetaDe, precioConPromo, promoDe } from '../src/services/promos.js';

describe('CV-18 · cuentas de la promo', () => {
  it('precio fijo o porcentaje, con fechas y días', () => {
    assert.equal(precioConPromo(15000, { tipo: 'precio', valor: 12000 }), 12000);
    assert.equal(precioConPromo(15000, { tipo: 'porcentaje', valor: 20 }), 12000);
    assert.equal(precioConPromo(15000, { tipo: 'precio', valor: 16000 }), null, 'no sube el precio');
    assert.equal(etiquetaDe({ tipo: 'porcentaje', valor: 15 }, 1000), '-15 %');
    assert.equal(etiquetaDe({ tipo: 'precio', valor: 750 }, 1000), '-25 %');
    assert.equal(etiquetaDe({ tipo: 'precio', valor: 750, etiqueta: 'Semana de la manicura' }, 1000), 'Semana de la manicura');
    const promos = { a: { tipo: 'porcentaje', valor: 10, hasta: '2026-10-05' }, b: { tipo: 'porcentaje', valor: 10, dias: [2, 3] } };
    assert.ok(promoDe(promos, 'a', new Date('2026-10-04T15:00:00-03:00')));
    assert.equal(promoDe(promos, 'a', new Date('2026-10-06T15:00:00-03:00')), null, 'vencida');
    assert.ok(promoDe(promos, 'b', new Date('2026-10-06T15:00:00-03:00')), 'martes');
    assert.equal(promoDe(promos, 'b', new Date('2026-10-08T15:00:00-03:00')), null, 'jueves no');
    assert.equal(cuandoVale({ dias: [2, 3], hasta: '2026-10-31' }), 'los martes y miércoles, hasta el 31/10');
  });
});

describe('CV-18 · promo en un servicio', () => {
  let w;
  let servicio;
  before(async () => {
    const slug = `promo-${Date.now()}`;
    w = await createWorkspace({ name: 'Promo CV18', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['turnos'], slug } });
    w.slug = slug;
    const { data } = await db.from('services').insert({ workspace_id: w.id, name: 'Manicura', slug: 'manicura', duration_minutes: 60, price: 15000, currency: 'ARS', active: true, reserva_online: true }).select('id').single();
    servicio = data.id;
  });
  after(async () => {
    await db.from('services').delete().eq('workspace_id', w.id);
    await cleanup();
    await stopApi();
  });

  it('el dueño la guarda, la página la muestra tachada y se puede sacar; un vendedor no puede', async () => {
    const [duenia, vende] = w.users;
    assert.equal((await call('PUT', `/api/turnos/servicios/${servicio}/promo`, { as: vende, body: { promo: { tipo: 'porcentaje', valor: 20 } } })).status, 403);
    assert.equal((await call('PUT', `/api/turnos/servicios/${servicio}/promo`, { as: duenia, body: { promo: { tipo: 'precio', valor: 20000 } } })).status, 400, 'más cara no');
    const r = await call('PUT', `/api/turnos/servicios/${servicio}/promo`, { as: duenia, body: { promo: { tipo: 'porcentaje', valor: 20 } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const base = await startApi();
    const pub = await (await fetch(`${base}/api/public/turnos/${w.slug}`)).json();
    const s = pub.servicios.find((x) => x.slug === 'manicura');
    assert.equal(s.precio, 15000);
    assert.equal(s.precio_promo, 12000);
    assert.equal(s.promo_etiqueta, '-20 %');
    assert.equal((await call('PUT', `/api/turnos/servicios/${servicio}/promo`, { as: duenia, body: { promo: null } })).status, 200);
    const pub2 = await (await fetch(`${base}/api/public/turnos/${w.slug}`)).json();
    assert.equal(pub2.servicios.find((x) => x.slug === 'manicura').precio_promo, undefined);
  });
});
