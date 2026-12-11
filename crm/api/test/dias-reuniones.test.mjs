// 05/10 · Días para reuniones: el agente ofrece reuniones solo en los días que
// la empresa habilita; sin días, no ofrece ninguno; no pisa lo ya agendado.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { configReuniones, hoyAR, iniciosEnDias } from '../src/services/dias-reuniones.js';
import { horariosLibres } from '../src/services/bot.js';

after(async () => {
  await cleanup();
  await stopApi();
});

const H = 3_600_000;
const diaAR = (ms) => new Date(ms - 3 * H).toISOString().slice(0, 10);
const enDias = (n) => diaAR(Date.now() + n * 24 * H);

describe('Días para reuniones · reglas', () => {
  it('deja afuera los días pasados y los ordena', () => {
    const ayer = enDias(-1);
    const c = configReuniones({ reuniones: { modo: 'dias', dias: [{ fecha: enDias(3), desde: '15:00', hasta: '16:00' }, { fecha: ayer, desde: '10:00', hasta: '11:00' }, { fecha: enDias(2), desde: '09:00', hasta: '10:00' }] } });
    assert.equal(c.modo, 'dias');
    assert.deepEqual(c.dias.map((d) => d.fecha), [enDias(2), enDias(3)]);
    // Sin elegir nada, solo los días que marque (y sin días, ninguno)
    assert.equal(configReuniones({}).modo, 'dias');
    assert.equal(configReuniones({ reuniones: { modo: 'atencion' } }).modo, 'atencion');
    assert.equal(hoyAR().length, 10);
  });

  it('arma un inicio cada 30 minutos dentro de la franja', () => {
    const i = iniciosEnDias([{ fecha: '2026-10-07', desde: '15:00', hasta: '16:30' }]);
    assert.deepEqual(i.map((d) => d.toISOString()), ['2026-10-07T18:00:00.000Z', '2026-10-07T18:30:00.000Z', '2026-10-07T19:00:00.000Z']);
  });
});

describe('Días para reuniones · el agente', () => {
  let w;
  let dueno;
  const dia = enDias(3);
  before(async () => {
    w = await createWorkspace({ name: 'Reuniones dias', extra: { plantillas: ['ventas'] } });
    dueno = w.users[0];
  });

  it('una empresa que no eligió nada no ofrece horarios hasta marcar sus días', async () => {
    assert.deepEqual(await horariosLibres(w.id), []);
    const r = await call('GET', '/api/reuniones/disponibilidad', { as: dueno });
    assert.equal(r.body.modo, 'dias');
    assert.deepEqual(r.body.proximos, []);
  });

  it('en modo días, sin días habilitados no ofrece ningún horario', async () => {
    await db.from('workspaces').update({ config: { reuniones: { modo: 'dias', dias: [] } } }).eq('id', w.id);
    assert.deepEqual(await horariosLibres(w.id), []);
  });

  it('con un día habilitado ofrece solo ese día y no pisa lo agendado', async () => {
    const r = await call('PUT', '/api/reuniones/disponibilidad', { as: dueno, body: { modo: 'dias', dias: [{ fecha: dia, desde: '15:00', hasta: '17:00' }, { fecha: enDias(-2), desde: '10:00', hasta: '12:00' }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.modo, 'dias');
    assert.deepEqual(r.body.dias, [{ fecha: dia, desde: '15:00', hasta: '17:00' }]);
    // Una reunión ya agendada a las 15:30
    await db.from('reuniones').insert({ workspace_id: w.id, titulo: 'Ocupado', inicio: `${dia}T15:30:00-03:00`, fin: `${dia}T16:00:00-03:00`, estado: 'agendada', origen: 'manual' });
    const libres = await horariosLibres(w.id);
    const horas = libres.map((l) => new Date(l.inicio).toISOString());
    assert.deepEqual(horas, [`${dia}T18:00:00.000Z`, `${dia}T19:00:00.000Z`, `${dia}T19:30:00.000Z`]);
    const g = await call('GET', '/api/reuniones/disponibilidad', { as: dueno });
    assert.equal(g.body.proximos.length, 3);
    assert.equal(g.body.google, false);
  });

  it('en modo horario de atención sigue como antes (ofrece días hábiles)', async () => {
    const r = await call('PUT', '/api/reuniones/disponibilidad', { as: dueno, body: { modo: 'atencion', dias: [] } });
    assert.equal(r.status, 200);
    assert.ok((await horariosLibres(w.id)).length > 0);
  });

  it('valida la franja', async () => {
    const r = await call('PUT', '/api/reuniones/disponibilidad', { as: dueno, body: { modo: 'dias', dias: [{ fecha: dia, desde: '18:00', hasta: '15:00' }] } });
    assert.equal(r.status, 400);
  });
});
