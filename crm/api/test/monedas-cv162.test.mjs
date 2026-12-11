// CV-162 · varias monedas: la de la empresa (la que eligió o la de su país) y
// la de cada producto, oportunidad o propiedad.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';
import { monedaDeLaEmpresa, textoPrecio } from '../src/lib/monedas.js';

let w;

before(async () => {
  w = await createWorkspace({ name: 'Tienda CV162', members: [{ role: 'owner' }], extra: { plantillas: ['ventas'], products_enabled: true, config: { negocio: { pais: 'UY' } } } });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-162 · varias monedas', () => {
  it('la empresa arranca con la moneda de su país y la puede cambiar', async () => {
    assert.equal((await call('GET', '/api/workspace', { as: w.users[0] })).body.workspace.moneda, 'UYU');
    const r = await call('PUT', '/api/negocio', { as: w.users[0], body: { moneda: 'USD' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.negocio.moneda, 'USD');
    assert.equal((await call('GET', '/api/workspace', { as: w.users[0] })).body.workspace.moneda, 'USD');
    assert.equal((await call('PUT', '/api/negocio', { as: w.users[0], body: { moneda: 'XXX' } })).status, 400);
  });

  it('un producto en euros y una oportunidad en pesos uruguayos', async () => {
    const p = await call('POST', '/api/products', { as: w.users[0], body: { name: 'Mate de autor', precio: 80, moneda: 'EUR', kind: 'fisico' } });
    assert.equal(p.status, 201, JSON.stringify(p.body));
    assert.equal((p.body.product ?? p.body).moneda, 'EUR');
    const l = await call('POST', '/api/leads', { as: w.users[0], body: { title: 'Pedido de mates', monto: 1500, moneda: 'UYU' } });
    assert.ok([200, 201].includes(l.status), JSON.stringify(l.body));
    assert.equal((l.body.lead ?? l.body).moneda, 'UYU');
  });

  it('los precios se escriben con su moneda', () => {
    assert.equal(textoPrecio(45000, 'ARS'), '$ 45.000');
    assert.equal(textoPrecio(120, 'USD'), 'USD 120');
    assert.equal(textoPrecio(80, 'EUR'), 'EUR 80');
    assert.equal(monedaDeLaEmpresa({ config: { negocio: { moneda: 'BRL' } } }), 'BRL');
    assert.equal(monedaDeLaEmpresa({ config: {} }), 'ARS');
  });
});
