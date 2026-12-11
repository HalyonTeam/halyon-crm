// CV-176 · un restaurante que se anotó para reservas y prende Pedidos con la
// tienda: la tienda anda y su dirección propia avisa que la tiene (muestra
// las reservas y suma "Hacer un pedido"). La inmobiliaria nunca tiene tienda.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let resto;
let inmo;
const slugDe = async (x) => (await db.from('workspaces').select('slug').eq('id', x.id).single()).data.slug;

before(async () => {
  resto = await createWorkspace({ name: 'Bistró tienda CV176', extra: { plantillas: ['turnos'], config: { turnos: { tipo: 'gastronomia' }, pedidos: { usar: true, web: true } } } });
  inmo = await createWorkspace({ name: 'Inmo tienda CV176', extra: { plantillas: ['inmobiliaria'], config: { pedidos: { usar: true, web: true } } } });
  await db.from('products').insert({ workspace_id: resto.id, name: 'Milanesa', precio: 9000, moneda: 'ARS' });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-176 · la tienda en un restaurante de reservas', () => {
  it('la tienda pública anda', async () => {
    const r = await call('GET', `/api/public/tienda/${await slugDe(resto)}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.productos.map((p) => p.nombre), ['Milanesa']);
  });
  it('la dirección propia muestra las reservas y avisa que hay tienda', async () => {
    const r = await call('GET', `/api/public/negocio/${await slugDe(resto)}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.tipo, 'turnos');
    assert.equal(r.body.tienda, true);
  });
  it('la inmobiliaria no tiene tienda', async () => {
    assert.equal((await call('GET', `/api/public/tienda/${await slugDe(inmo)}`)).status, 404);
  });
});
