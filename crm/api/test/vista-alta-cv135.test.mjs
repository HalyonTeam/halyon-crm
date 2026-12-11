// CV-135 · lo que se arma con el rubro, a la vista en el alta (sale de las mismas plantillas que crean la empresa).
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, stopApi } from './helpers.mjs';

after(async () => {
  await stopApi();
});

describe('CV-135 · vista del alta', () => {
  it('inmobiliaria: consultas, datos de cada cliente y propiedades', async () => {
    const r = await call('GET', '/api/public/registro/vista?plantilla=inmobiliaria');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.vista.embudo[0].nombre, 'Consulta nueva');
    assert.ok(r.body.vista.datos.includes('Presupuesto'));
    assert.equal(r.body.vista.seccion.nombre, 'Propiedades');
  });
  it('un comercio arranca con Pedidos; clases muestra la agenda', async () => {
    assert.equal((await call('GET', '/api/public/registro/vista?plantilla=ventas&vende=productos')).body.vista.seccion.nombre, 'Pedidos');
    assert.equal((await call('GET', '/api/public/registro/vista?plantilla=turnos&tipo=clases')).body.vista.tipo, 'clases');
    assert.equal((await call('GET', '/api/public/registro/vista?plantilla=otra')).status, 400);
  });
});
