// Inmobiliaria: cruce de consultas con propiedades (operación, zona,
// ambientes y presupuesto) en las dos fichas.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { coincidencia, leerPresupuesto } from '../src/services/coincidencias.js';

const depto = { name: 'Depto en San Martín', rubro_data: { operacion: 'alquiler', direccion: 'San Martín 845, Centro', ambientes: 2, precio: 420000, moneda_precio: 'ARS' } };
const casa = { name: 'Casa con parque', rubro_data: { operacion: 'venta', direccion: 'Los Aromos 230, Villa del Lago', ambientes: 4, precio: 118000, moneda_precio: 'USD' } };

describe('coincidencias (cálculo)', () => {
  it('lee presupuestos como los escribe la gente', () => {
    assert.deepEqual(leerPresupuesto('hasta USD 120.000'), { max: 120000, moneda: 'USD' });
    assert.deepEqual(leerPresupuesto('USD 70.000 a 90.000'), { max: 90000, moneda: 'USD' });
    assert.deepEqual(leerPresupuesto('hasta $ 450.000'), { max: 450000, moneda: 'ARS' });
    assert.deepEqual(leerPresupuesto('120k dólares'), { max: 120000, moneda: 'USD' });
    assert.equal(leerPresupuesto('no sabe'), null);
  });

  it('solo cruza la misma operación y explica por qué', () => {
    const alquila = { necesidad: 'alquiler', campos: { zona: 'Centro', ambientes: '2', presupuesto: 'hasta $ 450.000' } };
    assert.equal(coincidencia(alquila, casa), null);
    const c = coincidencia(alquila, depto);
    assert.deepEqual(c.razones, ['En Centro', '2 ambientes', 'Dentro del presupuesto']);
    const compra = { necesidad: 'compra', campos: { zona: 'Villa del Lago', presupuesto: 'hasta USD 100.000' } };
    const c2 = coincidencia(compra, casa);
    assert.deepEqual(c2.razones, ['En Villa del Lago']);
    assert.deepEqual(c2.avisos, ['Se pasa del presupuesto']);
    assert.equal(coincidencia({ necesidad: 'venta', campos: {} }, casa), null, 'quien vende no busca');
  });
});

let inmo;
let otra;
let leadId;
let propId;

before(async () => {
  inmo = await createWorkspace({ name: 'Inmo', members: [{ role: 'owner' }], extra: { plantillas: ['inmobiliaria'] } });
  otra = await createWorkspace({ name: 'Otra', members: [{ role: 'owner' }], extra: { plantillas: ['inmobiliaria'] } });
  const { data: l } = await db.from('leads').insert({ workspace_id: inmo.id, title: 'Busca alquilar', stage: 'contactado', necesidad: 'alquiler', campos: { zona: 'centro', ambientes: '2', presupuesto: 'hasta $ 500.000' } }).select('id').single();
  leadId = l.id;
  const { data: p } = await db.from('projects').insert({ workspace_id: inmo.id, name: depto.name, stage: 'publicada', rubro_data: depto.rubro_data, share_enabled: true, share_token: `tok-${Date.now()}-abcdefghijkl` }).select('id').single();
  propId = p.id;
  await db.from('projects').insert({ workspace_id: inmo.id, name: casa.name, stage: 'publicada', rubro_data: casa.rubro_data });
  // Una propiedad igual en otra empresa no tiene que aparecer
  await db.from('projects').insert({ workspace_id: otra.id, name: 'Depto de otra', stage: 'publicada', rubro_data: depto.rubro_data });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('coincidencias en las fichas', () => {
  it('la consulta muestra las propiedades que le sirven (solo de su empresa)', async () => {
    const r = await call('GET', `/api/leads/${leadId}`, { as: inmo.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.propiedades.length, 1);
    assert.equal(r.body.propiedades[0].nombre, depto.name);
    // AU-72 (auditoría del 03/10): el link /p/ es el seguimiento del dueño: nunca se ofrece a un interesado
    assert.equal(r.body.propiedades[0].link, null);
    assert.ok(r.body.propiedades[0].razones.includes('Dentro del presupuesto'));
  });

  it('la propiedad muestra quién la busca', async () => {
    const r = await call('GET', `/api/projects/${propId}`, { as: inmo.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.interesados.map((x) => x.id), [leadId]);
  });
});
