// 04/10 · El calendario del día en Turnos, Clases y Reservas: el mismo dibujo
// que Hoy (filas, bloques, huecos y lo cerrado), para cualquier día.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const H = 3_600_000;
const diaAR = (ms = Date.now()) => new Date(ms - 3 * H).toISOString().slice(0, 10);
const manana = diaAR(Date.now() + 24 * H);
const a = (dia, hhmm) => {
  const [y, m, d] = dia.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 3 + hh, mm)).toISOString();
};
const DE_9_A_18 = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [['09:00', '18:00']]]));

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Calendario del día · turnos', () => {
  let w;
  before(async () => {
    w = await createWorkspace({
      name: 'Peluquería calendario',
      members: [{ role: 'owner' }],
      extra: { plantillas: ['turnos'], appointments_enabled: true, config: { turnos: { tipo: 'servicios', horarios: DE_9_A_18 } } },
    });
    const { data: s } = await db.from('services').insert({ workspace_id: w.id, name: 'Corte', slug: `corte-${randomBytes(3).toString('hex')}`, duration_minutes: 30, price: 1, currency: 'ARS', active: true }).select('id').single();
    const { data: equipo } = await db
      .from('staff_members')
      .insert([
        { workspace_id: w.id, name: 'Ana', working_hours: DE_9_A_18, active: true, display_order: 1 },
        { workspace_id: w.id, name: 'Beto', working_hours: DE_9_A_18, active: true, display_order: 2 },
      ])
      .select('id, name');
    const ana = equipo.find((x) => x.name === 'Ana').id;
    const { error } = await db.from('appointments').insert({ workspace_id: w.id, service_id: s.id, staff_member_id: ana, contact_name_snapshot: 'Lola', start_at: a(manana, '10:00'), end_at: a(manana, '11:00'), status: 'confirmed', source: 'manual' });
    if (error) throw error;
  });

  it('pide un día que no es hoy y trae una fila por profesional, con sus turnos y los huecos', async () => {
    const r = await call('GET', `/api/turnos/dia?dia=${manana}`, { as: w.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const d = r.body.dia;
    assert.equal(d.tipo, 'turnos');
    assert.equal(d.dia, manana);
    assert.deepEqual(d.filas.map((f) => f.nombre), ['Ana', 'Beto']);
    assert.deepEqual(d.filas[0].bloques.map((b) => b.titulo), ['Lola']);
    // Mañana entero está por delante: Ana tiene libre antes y después del turno; Beto, todo el día
    assert.equal(d.filas[0].huecos.length, 2);
    assert.equal(d.filas[1].huecos[0].minutos, 9 * 60);
  });

  it('sin un día válido responde 400', async () => {
    const r = await call('GET', '/api/turnos/dia?dia=mañana', { as: w.users[0] });
    assert.equal(r.status, 400);
  });
});

describe('Calendario del día · clases', () => {
  let w;
  before(async () => {
    w = await createWorkspace({
      name: 'Yoga calendario',
      members: [{ role: 'owner' }],
      extra: { plantillas: ['turnos'], appointments_enabled: true, config: { turnos: { tipo: 'clases', horarios: DE_9_A_18 } } },
    });
    const dow = new Date(`${manana}T12:00:00Z`).getUTCDay();
    const clase = (name, horas) => ({ workspace_id: w.id, name, slug: `${name.toLowerCase()}-${randomBytes(3).toString('hex')}`, duration_minutes: 60, cupo: 10, price: 1, currency: 'ARS', active: true, horarios_fijos: { [dow]: horas } });
    const { error } = await db.from('services').insert([clase('Yoga', ['09:00', '17:00']), clase('Pilates', ['12:00'])]);
    if (error) throw error;
  });

  it('una fila por tipo de clase, ordenadas por la primera del día', async () => {
    const r = await call('GET', `/api/turnos/dia?dia=${manana}`, { as: w.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const d = r.body.dia;
    assert.equal(d.tipo, 'clases');
    assert.deepEqual(d.filas.map((f) => f.nombre), ['Yoga', 'Pilates']);
    assert.equal(d.filas[0].bloques.length, 2);
    assert.equal(d.filas[0].bloques[0].cupo, 10);
  });
});

describe('Calendario del día · reservas', () => {
  let w;
  let mesas;
  before(async () => {
    w = await createWorkspace({
      name: 'Bodegón calendario',
      members: [{ role: 'owner' }],
      extra: { plantillas: ['turnos'], appointments_enabled: true, config: { turnos: { tipo: 'gastronomia', horarios: DE_9_A_18 } } },
    });
    ({ data: mesas } = await db
      .from('resources')
      .insert([
        { workspace_id: w.id, type: 'mesa', name: 'Mesa 1', capacity: 4, active: true, display_order: 1, metadata: { zona: 'Salón' } },
        { workspace_id: w.id, type: 'mesa', name: 'Mesa 2', capacity: 2, active: true, display_order: 2, metadata: { zona: 'Vereda' } },
      ])
      .select('id, name'));
    const reserva = (mesa, hhmm, status) => ({ workspace_id: w.id, resource_id: mesa, contact_name: `Familia ${hhmm}`, guests: 3, start_at: a(manana, hhmm), end_at: new Date(new Date(a(manana, hhmm)).getTime() + 2 * H).toISOString(), status });
    const { error } = await db.from('reservations').insert([reserva(mesas[0].id, '13:00', 'confirmed'), reserva(mesas[1].id, '13:00', 'cancelled')]);
    if (error) throw error;
  });

  it('una fila por mesa con su zona, las reservas como bloques y lo libre', async () => {
    const r = await call('GET', `/api/turnos/dia?dia=${manana}`, { as: w.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const d = r.body.dia;
    assert.equal(d.tipo, 'mesas');
    assert.deepEqual(d.filas.map((f) => [f.nombre, f.grupo]), [['Mesa 1', 'Salón'], ['Mesa 2', 'Vereda']]);
    assert.deepEqual(d.filas[0].bloques.map((b) => [b.titulo, b.detalle]), [['Familia 13:00', '3 personas']]);
    assert.equal(d.filas[1].bloques.length, 0, 'la cancelada no se dibuja');
    // Mesa 1: libre de 9 a 13 y de 15 a 18; Mesa 2: todo el día
    assert.deepEqual(d.filas[0].huecos.map((h) => h.minutos), [240, 180]);
    assert.deepEqual(d.filas[1].huecos.map((h) => h.minutos), [540]);
    assert.equal(d.resumen.cantidad, 1);
  });
});
