// Tanda 6 (C1 y M1): la semana de Clases muestra clases con su cupo y la de
// Reservas, las reservas (antes leía la tabla de turnos y salía vacía).
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { diaDeLaSemana, diaLocal, instante } = await import('../src/services/turnos.js');

const DIA_MS = 86_400_000;
const TODO = [['09:00', '23:00']];
const horariosSin = (...cerrados) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].filter((d) => !cerrados.includes(d)).map((d) => [d, TODO]));
/** El próximo día (desde mañana) que cae en ese día de la semana. */
const proximo = (dow) => {
  for (let i = 1; i <= 7; i++) {
    const d = diaLocal(new Date(Date.now() + i * DIA_MS));
    if (diaDeLaSemana(d) === dow) return d;
  }
  throw new Error('sin día');
};
// La semana que se mira: del próximo lunes en adelante (martes = lunes + 1, …)
const LUNES = proximo(1);
const delLunes = (n) => diaLocal(instante(LUNES, 12 * 60 + n * 24 * 60));
const a = (dia, hhmm) => instante(dia, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))).toISOString();

let yoga;
let resto;
let clase;

const empresa = (nombre, turnos) =>
  createWorkspace({
    name: nombre,
    members: [{ role: 'owner' }],
    extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', config: { turnos: { intervalo: 30, anticipacion_horas: 0, dias_adelante: 60, ...turnos } } },
  });

before(async () => {
  yoga = await empresa('Yoga semana T6', { tipo: 'clases', horarios: horariosSin() });
  resto = await empresa('Resto semana T6', { tipo: 'gastronomia', horarios: horariosSin(1) });
  // Yoga los martes y jueves a las 19, con cupo 12
  const c = await call('POST', '/api/turnos/servicios', { as: yoga.users[0], body: { name: 'Yoga', duration_minutes: 60, cupo: 12, horarios_fijos: { 2: ['19:00'], 4: ['19:00'] } } });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  clase = c.body.servicio;
  for (const nombre of ['Ana Clase', 'Bea Clase']) {
    const t = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio: a(delLunes(1), '19:00'), nombre } });
    assert.equal(t.status, 201, JSON.stringify(t.body));
  }
  const m = await call('POST', '/api/turnos/salon/mesas', { as: resto.users[0], body: { nombre: 'Mesa grande', capacidad: 8 } });
  assert.equal(m.status, 201, JSON.stringify(m.body));
  const m2 = await call('POST', '/api/turnos/salon/mesas', { as: resto.users[0], body: { nombre: 'Mesa chica', capacidad: 4 } });
  assert.equal(m2.status, 201, JSON.stringify(m2.body));
  const martes = delLunes(1);
  for (const [hora, personas] of [['13:00', 2], ['21:00', 4], ['21:00', 3]]) {
    const r = await call('POST', '/api/turnos/salon/reservas', { as: resto.users[0], body: { inicio: a(martes, hora), personas, nombre: `Reserva ${hora}` } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
  }
});

after(async () => {
  for (const w of [yoga, resto].filter(Boolean)) {
    for (const t of ['appointments', 'reservations', 'resources', 'services', 'staff_members']) await db.from(t).delete().eq('workspace_id', w.id);
  }
  await cleanup();
  await stopApi();
});

describe('C1 · la semana de Clases muestra clases con su cupo', () => {
  it('las clases de un rango de días, cada una con su cupo y sus anotados', async () => {
    const r = await call('GET', `/api/turnos/clases?desde=${LUNES}&dias=7`, { as: yoga.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const dias = r.body.clases.map((c) => diaLocal(c.inicio));
    assert.deepEqual(dias, [delLunes(1), delLunes(3)], 'martes y jueves');
    const martes = r.body.clases[0];
    assert.equal(martes.nombre, 'Yoga');
    assert.equal(martes.hora, '19:00');
    assert.equal(martes.cupo, 12);
    assert.equal(martes.turnos.length, 2);
    assert.equal(martes.lugares, 10);
  });

  it('con un día solo sigue andando como antes', async () => {
    const r = await call('GET', `/api/turnos/clases?dia=${delLunes(3)}`, { as: yoga.users[0] });
    assert.equal(r.body.clases.length, 1);
  });
});

describe('M1 · la semana de Reservas muestra las reservas', () => {
  it('por día y por servicio, con los días cerrados', async () => {
    const r = await call('GET', `/api/turnos/salon/semana?desde=${LUNES}&dias=7`, { as: resto.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.dias.length, 7);
    const [lun, mar, mie] = r.body.dias;
    assert.equal(lun.cerrado, 'Los lunes no abre');
    assert.equal(mar.reservas, 3);
    assert.equal(mar.personas, 9);
    assert.deepEqual(mar.servicios, [
      { nombre: 'Mediodía', reservas: 1, personas: 2 },
      { nombre: 'Noche', reservas: 2, personas: 7 },
    ]);
    assert.equal(mie.reservas, 0);
    assert.equal(mie.cerrado, null);
  });

  it('una empresa que no es restaurante no tiene esta semana', async () => {
    const r = await call('GET', `/api/turnos/salon/semana?desde=${LUNES}`, { as: yoga.users[0] });
    assert.notEqual(r.status, 200);
  });
});
