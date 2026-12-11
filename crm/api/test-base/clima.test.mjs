import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { buscarCiudades, puntoValido, resumirPronostico, traerClima } from '../src/services/clima.js';
import { rutas } from '../src/routes/clima.js';

afterEach(() => mock.restoreAll());

function pronostico(temperatura = 18.6, fecha = new Date().toISOString()) {
  return { properties: { timeseries: [{ time: fecha, data: {
    instant: { details: { air_temperature: temperatura } },
    next_1_hours: { summary: { symbol_code: 'cloudy' } },
  } }] } };
}

describe('clima de la ciudad', () => {
  it('rechaza coordenadas imposibles, vacías y no numéricas antes de consultar al proveedor', async () => {
    assert.equal(puntoValido(-37.33, -59.14), true);
    for (const [lat, lon] of [[NaN, 0], [0, Infinity], [91, 0], [0, -181]]) {
      assert.equal(puntoValido(lat, lon), false);
      await assert.rejects(traerClima(lat, lon));
    }
    for (const path of ['/api/clima', '/api/clima?lat= &lon=0', '/api/clima?lat=abc&lon=0', '/api/clima?lat=91&lon=0', '/api/clima/ciudades?nombre=A']) {
      const u = new URL(path, 'http://localhost');
      const ruta = rutas.find((x) => x[1] === u.pathname);
      let resultado;
      await ruta[2](null, { writeHead(status) { resultado = status; }, end() {} }, {}, u);
      assert.equal(resultado, 400);
    }
  });

  it('elige la hora más cercana y no presenta datos viejos, fechas inválidas o temperaturas faltantes como actuales', () => {
    const ahora = Date.now();
    const dato = pronostico(19.7, new Date(ahora + 600000).toISOString());
    dato.properties.timeseries.unshift({ time: 'no-es-fecha' });
    dato.properties.timeseries.push(pronostico(8, new Date(ahora - 7200000).toISOString()).properties.timeseries[0]);
    assert.deepEqual(resumirPronostico(dato, ahora), { temperatura: 20, simbolo: 'cloudy', fecha: dato.properties.timeseries[1].time });
    assert.throws(() => resumirPronostico(pronostico(20, new Date(ahora - 4 * 3600000).toISOString()), ahora));
    assert.throws(() => resumirPronostico(pronostico(undefined, 'inválida'), ahora));
    assert.throws(() => resumirPronostico(pronostico(null), ahora));
  });

  it('redondea la ubicación por ciudad y comparte una consulta entre pedidos concurrentes y posteriores', async () => {
    let consultas = 0;
    mock.method(globalThis, 'fetch', async (url, opciones) => {
      consultas++;
      assert.equal(url.searchParams.get('lat'), '-37.33');
      assert.equal(url.searchParams.get('lon'), '-59.14');
      assert.match(opciones.headers['User-Agent'], /CRM-Clima/);
      return new Response(JSON.stringify(pronostico()), { headers: { expires: new Date(Date.now() + 3600000).toUTCString() } });
    });
    const xs = await Promise.all([traerClima(-37.331, -59.141), traerClima(-37.332, -59.142)]);
    assert.equal(xs[0].temperatura, 19);
    assert.deepEqual(xs[0], xs[1]);
    await traerClima(-37.333, -59.143);
    assert.equal(consultas, 1);
  });

  it('permite reintentar después de una caída y no guarda una respuesta fallida', async () => {
    let consultas = 0;
    mock.method(globalThis, 'fetch', async () => {
      consultas++;
      return consultas === 1 ? new Response('', { status: 503 }) : new Response(JSON.stringify(pronostico(12)));
    });
    await assert.rejects(traerClima(-34.6, -58.4));
    assert.equal((await traerClima(-34.6, -58.4)).temperatura, 12);
    assert.equal(consultas, 2);
  });

  it('busca solamente una ciudad, descarta coordenadas inválidas y reutiliza su resultado', async () => {
    let consultas = 0;
    mock.method(globalThis, 'fetch', async (url) => {
      consultas++;
      assert.equal(url.searchParams.get('city'), 'Tandil');
      assert.equal(url.searchParams.has('q'), false);
      return new Response(JSON.stringify([
        { lat: '-37.331', lon: '-59.141', address: { city: 'Tandil', state: 'Buenos Aires', country: 'Argentina' } },
        { name: 'Inválida', lat: 'NaN', lon: '1' },
      ]));
    });
    const xs = await buscarCiudades('Tandil');
    assert.deepEqual(xs, [{ nombre: 'Tandil', region: 'Buenos Aires, Argentina', lat: -37.33, lon: -59.14 }]);
    assert.deepEqual(await buscarCiudades(' tandil '), xs);
    assert.equal(consultas, 1);
  });
});
