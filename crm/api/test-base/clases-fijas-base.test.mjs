// Garantías de la base del Bloque 17 bis (migraciones 0046 y 0047), en un
// Postgres descartable en memoria:
//  - CL1: los alumnos fijos cuentan para el cupo de cada clase, también con
//    dos pedidos a la vez; una inscripción fija no se pasa del cupo.
//  - AU-62: corregir una visita nunca deja la tarjeta en negativo.
//  - AU-59: el mismo número de operación no descuenta dos veces.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { baseDescartable } from './base.mjs';

let db;
const W = '00000000-0000-0000-0000-0000000000f1';
const uno = async (sql, params = []) => (await db.query(sql, params)).rows[0];
let clase;
let ana;
let beto;

// Un lunes lejano a las 18 (hora de Argentina = 21 UTC)
const LUNES = '2030-01-07';
const a18 = (dia) => `${dia} 21:00+00`;
const a19 = (dia) => `${dia} 22:00+00`;

before(async () => {
  db = await baseDescartable();
  await db.query(`insert into workspaces (id, name, slug) values ($1, 'Yoga', 'yoga-base')`, [W]);
  clase = (await uno(`insert into services (workspace_id, name, slug, duration_minutes, cupo) values ($1, 'Yoga', 'yoga', 60, 2) returning id`, [W])).id;
  ana = (await uno(`insert into contacts (workspace_id, name) values ($1, 'Ana') returning id`, [W])).id;
  beto = (await uno(`insert into contacts (workspace_id, name) values ($1, 'Beto') returning id`, [W])).id;
});

const fija = (contacto, dia = 1, hora = '18:00', desde = '2029-12-31') =>
  db.query(`select halyon_fija_guardar($1, null, $2::jsonb, $3::jsonb, 4) as id`, [W, JSON.stringify({ contact_id: contacto, estado: 'activa', desde }), JSON.stringify([{ service_id: clase, dia, hora }])]);
const suelto = (nombre, dia = LUNES) => db.query(`insert into appointments (workspace_id, service_id, contact_name_snapshot, start_at, end_at, status, source) values ($1, $2, $3, $4, $5, 'confirmed', 'manual')`, [W, clase, nombre, a18(dia), a19(dia)]);

describe('clases fijas (0046)', () => {
  it('un fijo ocupa su lugar en cada clase de su día; con el cupo lleno, la base no deja entrar a otro', async () => {
    const id = (await fija(ana)).rows[0].id;
    assert.ok(id);
    assert.equal((await uno(`select halyon_fijos_en($1, $2, $3) as n`, [W, clase, a18(LUNES)])).n, 1);
    assert.equal((await uno(`select halyon_fijos_en($1, $2, $3) as n`, [W, clase, '2030-01-08 21:00+00'])).n, 0, 'el martes no');
    await suelto('Carla');
    await assert.rejects(suelto('Dani'), (e) => e.code === '23P01', 'Ana (fija) y Carla llenan la clase de 2');
    // Otro lunes, entra un suelto (Carla era solo de ese)
    await suelto('Dani', '2030-01-14');
  });

  it('una inscripción fija no se pasa del cupo en las próximas semanas', async () => {
    await assert.rejects(fija(beto), (e) => e.code === '23P01' && /No hay lugar fijo/.test(e.message));
    const { n } = await uno(`select count(*)::int as n from inscripciones_fijas where contact_id = $1`, [beto]);
    assert.equal(n, 0, 'no queda guardada a medias');
  });

  it('una falta (su clase como turno cancelado) libera el lugar solo esa vez', async () => {
    const insc = (await uno(`select id from inscripciones_fijas where contact_id = $1`, [ana])).id;
    await db.query(`insert into appointments (workspace_id, service_id, contact_id, start_at, end_at, status, source, inscripcion_id, inscripcion_inicio) values ($1, $2, $3, $4, $5, 'cancelled', 'web', $6, $4)`, [W, clase, ana, a18(LUNES), a19(LUNES), insc]);
    assert.equal((await uno(`select halyon_fijos_en($1, $2, $3) as n`, [W, clase, a18(LUNES)])).n, 0);
    await suelto('Eva');
    assert.equal((await uno(`select halyon_fijos_en($1, $2, $3) as n`, [W, clase, a18('2030-01-21')])).n, 1, 'el lunes siguiente sigue fija');
  });

  it('una clase cancelada entera no cuenta a los fijos', async () => {
    await db.query(`insert into clases_sesiones (workspace_id, service_id, inicio, estado) values ($1, $2, $3, 'cancelada')`, [W, clase, a18('2030-01-28')]);
    assert.equal((await uno(`select halyon_fijos_en($1, $2, $3) as n`, [W, clase, a18('2030-01-28')])).n, 0);
  });
});

describe('fidelización (0047)', () => {
  let tarjeta;
  let turno;
  before(async () => {
    tarjeta = (await uno(`insert into fidelidad_tarjetas (workspace_id, contact_id) values ($1, $2) returning id`, [W, ana])).id;
    turno = (await uno(`insert into appointments (workspace_id, service_id, contact_id, start_at, end_at, status, source, sobreturno) values ($1, $2, $3, '2029-06-03 21:00+00', '2029-06-03 22:00+00', 'completed', 'manual', true) returning id`, [W, clase, ana])).id;
  });

  it('el mismo número de operación no descuenta dos veces', async () => {
    const op = '00000000-0000-0000-0000-0000000000aa';
    await db.query(`select halyon_fidelidad_mover($1, $2, 5, 'ajuste', 'x', null, null, null, null)`, [tarjeta, W]);
    const r1 = await uno(`select halyon_fidelidad_mover($1, $2, -3, 'canje', 'premio', null, null, null, $3) as t`, [tarjeta, W, op]);
    const r2 = await uno(`select halyon_fidelidad_mover($1, $2, -3, 'canje', 'premio', null, null, null, $3) as t`, [tarjeta, W, op]);
    assert.equal(r1.t.saldo, 2);
    assert.equal(r2.t.saldo, 2);
    assert.equal(r2.t.repetido, true);
  });

  it('corregir una visita después de un canje no deja la tarjeta en negativo', async () => {
    await db.query(`select halyon_fidelidad_mover($1, $2, 1, 'visita', 'Visita', $3, null, null, null)`, [tarjeta, W, turno]);
    await db.query(`select halyon_fidelidad_mover($1, $2, -3, 'canje', 'premio', null, null, null, null)`, [tarjeta, W]);
    const r = (await uno(`select halyon_fidelidad_corregir($1, $2, null, null, null) as r`, [W, turno])).r;
    assert.equal(r.premio_usado, true);
    assert.equal(r.descontado, 0);
    assert.equal(r.tarjeta.saldo, 0);
    assert.equal((await uno(`select halyon_fidelidad_corregir($1, $2, null, null, null) as r`, [W, turno])).r, null, 'dos veces no');
    // Se puede volver a sumar esa visita (la anterior quedó anulada)
    await db.query(`select halyon_fidelidad_mover($1, $2, 1, 'visita', 'Visita', $3, null, null, null)`, [tarjeta, W, turno]);
    assert.equal((await uno(`select saldo from fidelidad_tarjetas where id = $1`, [tarjeta])).saldo, 1);
  });
});
