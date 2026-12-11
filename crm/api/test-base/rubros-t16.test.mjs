// Tanda de rubros del 09/10 (t16-rubros), lo que no necesita base:
// el precio con su período, la propiedad que nombró el agente, los horarios
// repartidos del día, el recordatorio de la visita y Proyectos en el menú.
process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ||= 'sin-clave';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const { periodoDelPrecio, textoDelPrecio } = await import('../src/services/precio-propiedad.js');
const { elegirPropiedad } = await import('../src/services/coincidencias.js');
const { repartidos, opcionesDeCita, OPCIONES_VISITA } = await import('../src/services/bot.js');
const { avisoDeReunion } = await import('../src/services/recordatorios.js');
const { perfilDe } = await import('../src/services/plantillas.js');

describe('"/ mes" · el período del precio', () => {
  it('alquiler por mes, venta sin período, temporario lo elegido (o por mes)', () => {
    assert.equal(periodoDelPrecio({ operacion: 'alquiler' }), 'mes');
    assert.equal(periodoDelPrecio({ operacion: 'alquiler', precio_por: 'noche' }), 'mes');
    assert.equal(periodoDelPrecio({ operacion: 'venta' }), null);
    assert.equal(periodoDelPrecio({ operacion: 'alquiler_temporario' }), 'mes');
    assert.equal(periodoDelPrecio({ operacion: 'alquiler_temporario', precio_por: 'noche' }), 'noche');
    assert.equal(periodoDelPrecio({ operacion: 'alquiler_temporario', precio_por: 'semana' }), 'semana');
    assert.equal(periodoDelPrecio({ operacion: 'alquiler_temporario', precio_por: 'año' }), 'mes');
    assert.equal(periodoDelPrecio(null), null);
  });

  it('lo que dice el agente', () => {
    assert.equal(textoDelPrecio(450000, 'ARS', 'mes'), 'ARS 450.000 por mes');
    assert.equal(textoDelPrecio(118000, 'USD', null), 'USD 118.000');
    assert.equal(textoDelPrecio(null, 'ARS', 'mes'), null);
  });
});

describe('I4 · la propiedad que nombró el interesado', () => {
  const cartera = [
    { id: 'a', nombre: 'Depto San Martín 845', direccion: 'San Martín 845, Centro' },
    { id: 'b', nombre: 'Casa de Darragueira 1430', direccion: 'Darragueira 1430' },
    { id: 'c', nombre: 'Depto San Martín 1200', direccion: 'San Martín 1200' },
  ];
  it('la encuentra por la calle y el número', () => {
    assert.equal(elegirPropiedad('el depto de San Martín 845', cartera), 'a');
    assert.equal(elegirPropiedad('Casa de Darragueira', cartera), 'b');
  });
  it('si hay dudas (dos iguales) o no hay ninguna, no elige', () => {
    assert.equal(elegirPropiedad('el depto de San Martín', cartera), null);
    assert.equal(elegirPropiedad('una casa en la sierra', cartera), null);
    assert.equal(elegirPropiedad('', cartera), null);
  });
});

describe('Visitas · horarios repartidos en el día', () => {
  it('toma el primero, el del medio y el último', () => {
    assert.deepEqual(repartidos([1, 2, 3, 4, 5, 6, 7], 3), [1, 4, 7]);
    assert.deepEqual(repartidos([1, 2], 3), [1, 2]);
    assert.deepEqual(repartidos([1, 2, 3], Infinity), [1, 2, 3]);
  });
  it('solo la inmobiliaria (visitas) usa las opciones largas', () => {
    assert.equal(opcionesDeCita(perfilDe({ plantillas: ['inmobiliaria'] })), OPCIONES_VISITA);
    assert.equal(opcionesDeCita(perfilDe({ plantillas: ['ventas'] })), undefined);
    assert.equal(OPCIONES_VISITA.diasHabiles, 10);
  });
});

describe('I3/I4 · el recordatorio de la visita', () => {
  const r = { titulo: 'Visita con Franco', inicio: '2026-10-10T14:00:00Z', meet_url: null, responsable_id: 'm1', responsable: { name: 'Juli' }, propiedad: { name: 'Depto San Martín 845', rubro_data: { direccion: 'San Martín 845' } } };
  it('dice la palabra del rubro, la propiedad y quién va, y le llega a quien va', () => {
    const a = avisoDeReunion(r, 'visita');
    assert.equal(a.titulo, 'Visita a las 11:00: Visita con Franco');
    assert.equal(a.cuerpo, 'Propiedad: Depto San Martín 845 · Va: Juli');
    assert.equal(a.para, 'm1');
  });
  it('una reunión de antes (sin propiedad ni quién va) le llega a todos, como siempre', () => {
    const a = avisoDeReunion({ titulo: 'Reunión con Ana', inicio: '2026-10-10T14:00:00Z', meet_url: 'https://meet', responsable_id: null, propiedad: null, responsable: null });
    assert.equal(a.titulo, 'Reunión a las 11:00: Reunión con Ana');
    assert.equal(a.cuerpo, 'Tiene link de Meet');
    assert.equal(a.para, null);
  });
});

describe('Proyectos en el menú', () => {
  it('una empresa que vende los usa salvo que los apague; la inmobiliaria siempre', () => {
    assert.equal(perfilDe({ plantillas: ['ventas'] }).proyectos.usar, true);
    assert.equal(perfilDe({ plantillas: ['ventas'], config: { proyectos: { usar: false } } }).proyectos.usar, false);
    assert.equal(perfilDe({ plantillas: ['inmobiliaria'], config: { proyectos: { usar: false } } }).proyectos.usar, true);
  });
});
