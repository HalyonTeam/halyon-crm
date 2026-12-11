// Tanda 9 (T1): la ficha del cliente no se contradice.
// - "Cada cuánto viene" es el promedio (de la primera a la última visita):
//   visitas agrupadas ya no dan "cada 2 días" a quien viene cada 5.
// - La tarjeta de fidelidad dice cuántos turnos ya pasaron sin marcar (no
//   suman hasta que se marcan "Vino").
process.env.ZERNIO_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { cadaCuantosDias, sugerir } = await import('../src/services/preferencias.js');

const DIA = 86_400_000;
let pelu;
let contacto;

before(async () => {
  pelu = await createWorkspace({
    name: 'Pelu ficha T1',
    members: [{ role: 'owner' }],
    extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, config: { turnos: { tipo: 'servicios' }, fidelidad: { activa: true, meta: 8, premio: 'Un corte' } } },
  });
  const { data, error } = await db.from('contacts').insert({ workspace_id: pelu.id, name: 'Belén Ficha', phone: '+5492494009911' }).select('id').single();
  if (error) throw error;
  contacto = data.id;
  const turno = (dias, status) => ({ workspace_id: pelu.id, contact_id: contacto, contact_name_snapshot: 'Belén Ficha', start_at: new Date(Date.now() - dias * DIA).toISOString(), end_at: new Date(Date.now() - dias * DIA + 3_600_000).toISOString(), status, source: 'manual' });
  const r = await db.from('appointments').insert([turno(10, 'completed'), turno(6, 'confirmed'), turno(3, 'confirmed'), turno(-2, 'confirmed')]);
  if (r.error) throw r.error;
});

after(async () => {
  await db.from('appointments').delete().eq('workspace_id', pelu.id);
  await cleanup();
  await stopApi();
});

describe('T1 · cada cuánto viene', () => {
  it('con visitas agrupadas da el promedio, no la mediana de los saltos', () => {
    // 1, 2, 3 y 21 de un mes: saltos de 1, 1 y 18 (la mediana decía "cada 1 día"); en promedio, cada 7
    assert.equal(cadaCuantosDias(['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-22']), 7);
    assert.equal(cadaCuantosDias(['2026-09-01', '2026-09-22', '2026-10-13']), 21);
  });

  it('sugerir usa el promedio', () => {
    const ahora = new Date('2026-10-05T12:00:00Z');
    const v = (d) => ({ inicio: `2026-09-${d}T15:00:00Z`, hecha: true, profesional_id: null, servicio_id: null, mesa_id: null });
    const s = sugerir([v('01'), v('02'), v('03'), v('22')], { ahora });
    assert.equal(s.frecuencia?.dias, 7);
  });
});

describe('T1 · la tarjeta dice cuántos turnos quedaron sin marcar', () => {
  it('cuenta los que ya pasaron y nadie marcó (no el que viene ni el que vino)', async () => {
    const r = await call('GET', `/api/turnos/fidelidad/cliente/${contacto}`, { as: pelu.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.sin_marcar, 2);
  });
});
