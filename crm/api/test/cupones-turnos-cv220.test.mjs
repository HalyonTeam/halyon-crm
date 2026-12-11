// CV-220 (13/10) · Cupones en turnos y clases: se ve el descuento antes de
// reservar en la página pública, se aplica al crear el turno (en la base,
// con su uso), se pone o se saca desde la ficha del turno y, si el turno se
// cancela, el cupón vuelve a estar disponible.
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { diaDeLaSemana, diaLocal } = await import('../src/services/turnos.js');

const DIA_MS = 86_400_000;
const TODO = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [['09:00', '20:00']]]));
const ip = () => `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;
const publico = (metodo, ruta, body) => call(metodo, ruta, { headers: { 'x-forwarded-for': ip() }, ...(body ? { body } : {}) });
const proximoHabil = () => {
  for (let i = 2; i <= 9; i++) {
    const d = diaLocal(new Date(Date.now() + i * DIA_MS));
    if (diaDeLaSemana(d) >= 1 && diaDeLaSemana(d) <= 5) return d;
  }
  throw new Error('sin día');
};

let pelu;
let duena;
let corte;
const usos = async (codigo) => (await db.from('cupones').select('usos').eq('workspace_id', pelu.id).eq('codigo', codigo).single()).data.usos;

async function libres(n = 3) {
  const r = await publico('GET', `/api/public/turnos/${pelu.slug}/${corte.slug}/libres?dia=${proximoHabil()}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return (r.body.libres ?? r.body.horarios ?? []).slice(0, n).map((h) => h.inicio);
}

before(async () => {
  pelu = await createWorkspace({
    name: 'Pelu Cupones CV220',
    members: [{ role: 'owner' }, { role: 'vendedor' }],
    extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', config: { turnos: { tipo: 'servicios', intervalo: 60, anticipacion_horas: 0, dias_adelante: 60, horarios: TODO, tope_reservas: 10 } } },
  });
  duena = pelu.users[0];
  const s = await call('POST', '/api/turnos/servicios', { as: duena, body: { name: 'Corte', duration_minutes: 60, price: 10000 } });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  corte = s.body.servicio;
  for (const body of [
    { codigo: 'PELU20', tipo: 'porcentaje', valor: 20 },
    { codigo: 'MIL', tipo: 'monto', valor: 1000, tope_usos: 1 },
  ]) {
    const c = await call('POST', '/api/cupones', { as: duena, body });
    assert.equal(c.status, 201, JSON.stringify(c.body));
  }
});

after(async () => {
  for (const t of ['cupon_usos', 'appointments', 'cupones', 'services', 'staff_members']) await db.from(t).delete().eq('workspace_id', pelu.id);
  await cleanup();
  await stopApi();
});

describe('CV-220 · cupones en la página para sacar turno', () => {
  it('se ve el descuento antes de reservar; un código que no existe avisa', async () => {
    const v = await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}/cupon`, { codigo: 'pelu20' });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.deepEqual([v.body.ok, v.body.codigo, v.body.descuento, v.body.precio], [true, 'PELU20', 2000, 10000]);
    const mal = await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}/cupon`, { codigo: 'NOEXISTE' });
    assert.equal(mal.body.ok, false);
    assert.match(mal.body.error, /no existe/);
  });

  it('al reservar con cupón, el turno queda con el descuento y el cupón cuenta un uso', async () => {
    const [inicio] = await libres();
    const r = await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { inicio, nombre: 'Sofía Paz', telefono: '2494 555-220', cupon: 'PELU20' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.deepEqual(r.body.turno.cupon, { codigo: 'PELU20', descuento: 2000 });
    const { data: t } = await db.from('appointments').select('precio, cupon_codigo, cupon_descuento').eq('token', r.body.turno.token).single();
    assert.deepEqual([Number(t.precio), t.cupon_codigo, Number(t.cupon_descuento)], [10000, 'PELU20', 2000]);
    assert.equal(await usos('PELU20'), 1);
  });

  it('un cupón agotado no deja el turno a medias: no se crea', async () => {
    const [a, b] = await libres();
    const primero = await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { inicio: a, nombre: 'Juan', telefono: '2494 555-221', cupon: 'MIL' });
    assert.equal(primero.status, 201, JSON.stringify(primero.body));
    const antes = (await db.from('appointments').select('id', { count: 'exact', head: true }).eq('workspace_id', pelu.id)).count;
    const segundo = await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { inicio: b, nombre: 'Ana', telefono: '2494 555-222', cupon: 'MIL' });
    assert.equal(segundo.status, 400);
    assert.equal(segundo.body.code, 'cupon');
    assert.match(segundo.body.error, /todas las veces/);
    assert.equal((await db.from('appointments').select('id', { count: 'exact', head: true }).eq('workspace_id', pelu.id)).count, antes, 'el turno no quedó');
  });
});

describe('CV-220 · cupones desde la ficha del turno', () => {
  let id;
  before(async () => {
    const [, , c] = await libres();
    const r = await call('POST', '/api/turnos', { as: duena, body: { servicio_id: corte.id, inicio: c, nombre: 'Marta', telefono: '2494 555-223' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    id = r.body.turno.id;
  });

  it('se pone y se saca; con uno puesto no entra otro', async () => {
    const r = await call('POST', `/api/turnos/${id}/cupon`, { as: pelu.users[1], body: { codigo: 'PELU20' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.cupon.descuento, r.body.a_pagar], [2000, 8000]);
    const otro = await call('POST', `/api/turnos/${id}/cupon`, { as: duena, body: { codigo: 'PELU20' } });
    assert.equal(otro.body.code, 'turno_con_cupon');
    const usosAntes = await usos('PELU20');
    assert.equal((await call('DELETE', `/api/turnos/${id}/cupon`, { as: duena })).status, 200);
    assert.equal(await usos('PELU20'), usosAntes - 1, 'vuelve a estar disponible');
    const { data: t } = await db.from('appointments').select('cupon_codigo, cupon_descuento').eq('id', id).single();
    assert.deepEqual([t.cupon_codigo, Number(t.cupon_descuento)], [null, 0]);
  });

  it('si el turno se cancela, el cupón se libera solo', async () => {
    await call('POST', `/api/turnos/${id}/cupon`, { as: duena, body: { codigo: 'PELU20' } });
    const usosAntes = await usos('PELU20');
    const c = await call('PATCH', `/api/turnos/${id}`, { as: duena, body: { estado: 'cancelled' } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(await usos('PELU20'), usosAntes - 1);
    const { data: t } = await db.from('appointments').select('cupon_codigo').eq('id', id).single();
    assert.equal(t.cupon_codigo, null);
  });

  it('un turno de otra empresa no se toca', async () => {
    const ajena = await createWorkspace({ name: 'Ajena CV220', extra: { plantillas: ['turnos'] } });
    const r = await call('POST', `/api/turnos/${id}/cupon`, { as: ajena.users[0], body: { codigo: 'PELU20' } });
    assert.ok([400, 404].includes(r.status));
  });
});
