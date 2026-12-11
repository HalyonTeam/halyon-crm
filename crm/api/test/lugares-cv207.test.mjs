// CV-207 · la dirección del envío se busca en Google mientras se escribe (por
// la API, la clave no sale al navegador). Las pruebas nunca llaman a Google:
// se simula su respuesta.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';

let w;
before(async () => {
  w = await createWorkspace({ name: 'Almacén direcciones', members: [{ role: 'owner' }] });
});
after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-207 · direcciones de Google', () => {
  it('sin clave (o con poco escrito) no sugiere nada y se escribe a mano', async () => {
    const r = await call('GET', '/api/lugares/direcciones?q=Sa', { as: w.users[0] });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.direcciones, []);
  });

  it('arma las sugerencias con lo que devuelve Google, favoreciendo la ciudad', async () => {
    const antes = { clave: process.env.GOOGLE_MAPS_KEY, fetch: globalThis.fetch };
    process.env.GOOGLE_MAPS_KEY = 'clave-de-prueba';
    const pedidos = [];
    globalThis.fetch = async (u, op) => {
      pedidos.push({ u: String(u), cuerpo: op?.body ? JSON.parse(op.body) : null });
      if (String(u).includes('geocode')) return new Response(JSON.stringify({ status: 'OK', results: [{ geometry: { location: { lat: -37.32, lng: -59.13 } } }] }));
      return new Response(JSON.stringify({ suggestions: [{ placePrediction: { text: { text: 'San Martín 845, Tandil, Provincia de Buenos Aires, Argentina' }, structuredFormat: { mainText: { text: 'San Martín 845' }, secondaryText: { text: 'Tandil, Provincia de Buenos Aires' } } } }] }));
    };
    try {
      const { sugerirDirecciones } = await import('../src/services/lugares.js');
      const r = await sugerirDirecciones('San Martín 84', { ciudad: 'Tandil', sesion: 'abc' });
      assert.deepEqual(r, [{ texto: 'San Martín 845, Tandil, Provincia de Buenos Aires, Argentina', principal: 'San Martín 845', secundario: 'Tandil, Provincia de Buenos Aires' }]);
      const auto = pedidos.find((p) => p.u.includes('places:autocomplete'));
      assert.equal(auto.cuerpo.sessionToken, 'abc');
      assert.deepEqual(auto.cuerpo.includedRegionCodes, ['ar']);
      assert.equal(auto.cuerpo.locationBias.circle.center.latitude, -37.32, 'cerca de la ciudad de la empresa');
    } finally {
      process.env.GOOGLE_MAPS_KEY = antes.clave ?? '';
      if (antes.clave === undefined) delete process.env.GOOGLE_MAPS_KEY;
      globalThis.fetch = antes.fetch;
    }
  });
});
