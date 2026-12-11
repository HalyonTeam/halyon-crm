// Planes por empresa (P10, P22): el Super Admin asigna el plan (precio,
// personas e IA incluidas) y amplía la IA del mes; el cliente lo ve en Mi
// cuenta y no puede sumar más personas que las del plan.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
let casa;
let cliente;
let dueña;

before(async () => {
  casa = await createWorkspace({ name: 'Casa', members: [] });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
  cliente = await createWorkspace({ name: 'Cliente', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { ai_features_enabled: true } });
  dueña = cliente.users[0];
});

after(async () => {
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await cleanup();
  await stopApi();
});

describe('planes (P10, P22)', () => {
  it('el Super Admin asigna el plan y queda en la ficha', async () => {
    const r = await call('PATCH', `/api/super/empresas/${cliente.id}`, { as: maxi, body: { plan: { nombre: 'Negocio', precio_ars: 45000, usuarios: 2, ia_usd_mes: 10 } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.empresa.plan, { nombre: 'Negocio', precio_ars: 45000, usuarios: 2, ia_usd_mes: 10 });
    assert.equal(r.body.empresa.tope_ia_usd, 10, 'la IA incluida es el tope del mes');
  });

  it('el cliente ve su plan, sus personas y su IA del mes (sin dólares, Maxi 06/10)', async () => {
    const r = await call('GET', '/api/me/plan', { as: cliente.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.plan.nombre, 'Negocio');
    assert.deepEqual(r.body.usuarios, { usados: 2, incluidos: 2 });
    assert.equal(r.body.ia.tope_usd, null, 'el tope en dólares es interno');
    assert.equal(r.body.ia.gastado_usd, null);
    assert.equal(typeof r.body.ia.porcentaje, 'number', 've el medidor');
  });

  it('el plan lo ven solo dueños y administradores (P48)', async () => {
    const vendedor = cliente.users[1];
    const r = await call('GET', '/api/me/plan', { as: vendedor });
    assert.equal(r.status, 403, 'un empleado no ve el plan de la empresa');
    assert.equal(r.body.plan, undefined);
  });

  it('no se pueden sumar más personas que las del plan', async () => {
    const r = await call('POST', '/api/team/invite', { as: dueña, body: { email: 'tercera@test.halyon', role: 'vendedor' } });
    assert.equal(r.status, 402, JSON.stringify(r.body));
    assert.equal(r.body.code, 'plan_sin_lugar');
  });

  it('ampliar la IA del mes suma al tope solo este mes', async () => {
    const r = await call('PATCH', `/api/super/empresas/${cliente.id}`, { as: maxi, body: { ia_extra_usd_mes: 5 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = await call('GET', '/api/me/plan', { as: dueña });
    assert.equal(p.body.ia.tope_usd, null, 'la dueña no ve dólares (Maxi, 06/10)');
    assert.equal(p.body.ia.extra_usd, 0);
    const { cupoDelMes } = await import('../src/services/ia.js');
    assert.equal((await cupoDelMes(cliente.id)).tope, 15, 'el tope real también');
    // El mes que viene el extra ya no cuenta
    const { data: w } = await db.from('workspaces').select('config').eq('id', cliente.id).single();
    await db.from('workspaces').update({ config: { ...w.config, ia: { ...w.config.ia, extra: { mes: '2020-01', usd: 5 } } } }).eq('id', cliente.id);
    assert.equal((await cupoDelMes(cliente.id)).tope, 10);
  });
});
