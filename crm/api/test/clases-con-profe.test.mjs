// Migración 0057: una clase con profe asignado admite varios alumnos (antes el
// segundo chocaba con la restricción vieja de "una persona, un turno a la vez"),
// y los turnos de a uno de una misma persona siguen sin poder pisarse.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let profe;
let clase;
let corte;
const inicio = new Date(Date.now() + 5 * 86_400_000);
inicio.setUTCMinutes(0, 0, 0);
const fin = new Date(inicio.getTime() + 3_600_000);

before(async () => {
  w = await createWorkspace({ name: 'Clases con profe', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], config: { turnos: { tipo: 'clases' } } } });
  ({ data: profe } = await db.from('staff_members').insert({ workspace_id: w.id, name: 'Profe Ana', active: true }).select('id').single());
  ({ data: clase } = await db.from('services').insert({ workspace_id: w.id, name: 'Yoga', slug: `yoga-${randomBytes(3).toString('hex')}`, duration_minutes: 60, cupo: 3, active: true }).select('id').single());
  ({ data: corte } = await db.from('services').insert({ workspace_id: w.id, name: 'Privada', slug: `priv-${randomBytes(3).toString('hex')}`, duration_minutes: 60, active: true }).select('id').single());
});

after(async () => {
  await cleanup();
  await stopApi();
});

const turno = (service_id, n) => ({ workspace_id: w.id, service_id, staff_member_id: profe.id, contact_name_snapshot: `Alumno ${n}`, start_at: inicio.toISOString(), end_at: fin.toISOString(), status: 'confirmed', source: 'manual' });

describe('clases con profe (0057)', () => {
  it('entran varios alumnos con el mismo profe, hasta el cupo', async () => {
    for (const n of [1, 2, 3]) {
      const { error } = await db.from('appointments').insert(turno(clase.id, n));
      assert.ifError(error);
    }
    const { error } = await db.from('appointments').insert(turno(clase.id, 4));
    assert.equal(error?.code, '23P01', 'el cuarto no entra: la clase es de 3');
  });

  it('dos turnos de a uno de la misma persona siguen sin poder pisarse', async () => {
    const otraHora = { start_at: new Date(inicio.getTime() + 2 * 3_600_000).toISOString(), end_at: new Date(fin.getTime() + 2 * 3_600_000).toISOString() };
    const { error: e1 } = await db.from('appointments').insert({ ...turno(corte.id, 'A'), ...otraHora });
    assert.ifError(e1);
    const { error: e2 } = await db.from('appointments').insert({ ...turno(corte.id, 'B'), ...otraHora });
    assert.equal(e2?.code, '23P01');
  });
});
