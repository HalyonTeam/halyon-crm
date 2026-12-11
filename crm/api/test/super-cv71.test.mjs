// CV-71 · Super Admin a primer nivel: los gráficos de Inicio, los planes con
// un interruptor por función ("qué incluye" se arma solo), el plan
// Personalizado por empresa, un rubro por cliente, siempre un plan y los
// recordatorios que respetan el plan.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
// La API se importa después de poner SUPER_ADMIN_UID (config.js lo lee al cargar)
const { incluyeDe } = await import('../src/services/planes.js');
const { ultimosMeses } = await import('../src/services/super-numeros.js');

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const sufijo = randomBytes(3).toString('hex');
let casa;
let cliente;
let planPrueba;

before(async () => {
  casa = await createWorkspace({ name: 'Casa CV71', members: [] });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
  cliente = await createWorkspace({ name: 'Cliente CV71', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], appointments_enabled: true, primary_module: 'appointments', ai_features_enabled: true } });
});

after(async () => {
  if (planPrueba) await db.from('planes').delete().eq('id', planPrueba);
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await cleanup();
  await stopApi();
});

describe('CV-71 · Inicio', () => {
  it('los meses van del más viejo al actual, en hora de Argentina', () => {
    const m = ultimosMeses(3, new Date('2026-10-01T02:00:00Z'));
    // 1/10 a las 2 de la mañana UTC todavía es 30/09 en Argentina
    assert.deepEqual(
      m.map((x) => x.mes),
      ['2026-07', '2026-08', '2026-09'],
    );
    assert.equal(m[2].desde.toISOString(), '2026-09-01T03:00:00.000Z');
  });

  it('las series: solo el Super Admin, con empresas, mensajes, IA e ingresos por mes', async () => {
    const no = await call('GET', '/api/super/series', { as: cliente.users[0] });
    assert.equal(no.status, 403);
    const r = await call('GET', '/api/super/series?meses=4', { as: maxi });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.meses.length, 4);
    const ult = r.body.meses.at(-1);
    for (const k of ['empresas', 'mensajes', 'ia', 'ingresos']) assert.ok(ult[k], k);
    assert.ok(ult.empresas.nuevas >= 1, 'la empresa de la prueba es nueva este mes');
    assert.ok(Array.isArray(r.body.por_plan));
  });

  it('el resumen trae las altas que esperan y no las cuenta como prueba', async () => {
    const espera = await createWorkspace({ name: 'Espera CV71', members: [{ role: 'owner' }], extra: { config: { alta: { estado: 'esperando', pedida_at: new Date().toISOString() }, prueba: { hasta: new Date(Date.now() + 10 * 86_400_000).toISOString() } } } });
    const r = await call('GET', '/api/super/resumen', { as: maxi });
    assert.equal(r.status, 200);
    assert.ok(r.body.altas_esperando.some((a) => a.id === espera.id));
    assert.ok(!r.body.pruebas.empresas.some((p) => p.id === espera.id));
  });
});

describe('S1 · una sola cuenta de clientes vivos', () => {
  it('el resumen, la tarjeta del mes y Pipo dan el mismo número de clientes y de personas', async () => {
    const { resumenGeneral } = await import('../src/services/super-consultas.js');
    const [r, s, p] = await Promise.all([call('GET', '/api/super/resumen', { as: maxi }), call('GET', '/api/super/series?meses=3', { as: maxi }), resumenGeneral()]);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.clientes.activos, s.body.meses.at(-1).empresas.activas);
    assert.equal(r.body.clientes.activos, p.empresas.clientes_activas);
    assert.equal(r.body.usuarios_activos, p.personas.usando);
    // La empresa de prueba de este archivo es un cliente vivo; la de Halyon (plan Dueño o la de siempre) no
    const { clientesVivos } = await import('../src/services/super-numeros.js');
    const vivos = clientesVivos([
      { id: 'a', created_at: '2026-01-01', config: {} },
      { id: 'b', created_at: '2026-01-01', config: { demo: true } },
      { id: 'c', created_at: '2026-01-01', config: { plan: { id: 'dueno' } } },
      { id: 'd', created_at: '2026-01-01', config: {}, suspendida_at: '2026-02-01' },
      { id: 'e', created_at: '2026-01-01', config: {}, archivada_at: '2026-02-01' },
    ]);
    assert.deepEqual(vivos.map((w) => w.id), ['a']);
  });
});

describe('CV-71 · Planes', () => {
  it('"qué incluye" se arma con los topes y las funciones', () => {
    const l = incluyeDe({ usuarios: 1, cuentas_por_canal: 2, contactos_max: 300, ia_usd_mes: 5, funciones: { facebook: false, ia: true } });
    assert.ok(l.includes('1 persona'));
    assert.ok(l.includes('2 cuentas por canal'));
    // Maxi (06/10): el tope de IA en dólares no se muestra
    assert.ok(l.includes('Agente con IA y Pipo'));
    assert.ok(!l.some((x) => x.includes('IA') && x.includes('US$')));
    assert.ok(!l.includes('Facebook e Instagram'));
  });

  it('un plan nuevo con sus funciones; al cambiar una, se propaga a sus empresas', async () => {
    const c = await call('POST', '/api/super/planes', { as: maxi, body: { nombre: `Prueba CV71 ${sufijo}`, usuarios: 2, funciones: { facebook: false } } });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    planPrueba = c.body.plan.id;
    assert.ok(!c.body.plan.incluye.includes('Facebook e Instagram'));
    const asignar = await call('PATCH', `/api/super/empresas/${cliente.id}`, { as: maxi, body: { plan_id: planPrueba } });
    assert.equal(asignar.status, 200, JSON.stringify(asignar.body));
    const r = await call('PATCH', `/api/super/planes/${planPrueba}`, { as: maxi, body: { funciones: { recordatorios: false }, contactos_max: 50 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.plan.funciones.facebook, false, 'se suma a lo que ya tenía');
    assert.equal(r.body.plan.funciones.recordatorios, false);
    assert.ok(r.body.plan.incluye.includes('Hasta 50 contactos cargados a mano'));
    assert.equal(r.body.empresas, 1);
    const { data } = await db.from('workspaces').select('config').eq('id', cliente.id).single();
    assert.equal(data.config.plan.funciones.recordatorios, false);
    assert.equal(data.config.plan.contactos_max, 50);
  });

  it('una función inventada no se acepta', async () => {
    const r = await call('PATCH', `/api/super/planes/${planPrueba}`, { as: maxi, body: { funciones: { teletransporte: true } } });
    assert.equal(r.status, 400);
  });

  it('los recordatorios no se prenden si el plan no los incluye', async () => {
    const r = await call('PUT', '/api/turnos/config', { as: cliente.users[0], body: { recordatorio: { activo: true, horas: 24 } } });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.funcion, 'recordatorios');
  });
});

describe('CV-71 · Un rubro por cliente y el plan Personalizado', () => {
  it('con un plan fijo, no se le suma un segundo rubro', async () => {
    const r = await call('PATCH', `/api/super/empresas/${cliente.id}`, { as: maxi, body: { plantillas: ['turnos', 'ventas'] } });
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.equal(r.body.code, 'un_rubro');
  });

  it('con el Personalizado sí, y se arma a medida para esa empresa', async () => {
    const p = await call('PATCH', `/api/super/empresas/${cliente.id}`, { as: maxi, body: { plan_id: 'a-medida', a_medida: { precio_usd: 70, usuarios: 4, funciones: { google_calendar: false } } } });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.empresa.plan.id, 'a-medida');
    assert.equal(p.body.empresa.plan.precio_usd, 70);
    assert.equal(p.body.empresa.plan.usuarios, 4);
    assert.equal(p.body.empresa.plan.funciones.google_calendar, false);
    assert.equal(p.body.empresa.plan.funciones.recordatorios, false, 'arranca con lo que tenía del plan anterior');
    const dos = await call('PATCH', `/api/super/empresas/${cliente.id}`, { as: maxi, body: { plantillas: ['turnos', 'ventas'] } });
    assert.equal(dos.status, 200, JSON.stringify(dos.body));
    assert.deepEqual([...dos.body.empresa.plantillas].sort(), ['turnos', 'ventas']);
    const ajuste = await call('PATCH', `/api/super/empresas/${cliente.id}`, { as: maxi, body: { a_medida: { funciones: { recordatorios: true } } } });
    assert.equal(ajuste.status, 200, JSON.stringify(ajuste.body));
    assert.equal(ajuste.body.empresa.plan.funciones.recordatorios, true);
    assert.equal(ajuste.body.empresa.plan.precio_usd, 70, 'lo demás queda');
  });

  it('cambiar la plantilla del Personalizado en el catálogo no pisa lo de cada empresa', async () => {
    const r = await call('PATCH', '/api/super/planes/a-medida', { as: maxi, body: { descripcion: 'Armado a medida para cada cliente.' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.empresas, 0);
    const { data } = await db.from('workspaces').select('config').eq('id', cliente.id).single();
    assert.equal(data.config.plan.precio_usd, 70);
  });

  it('con dos rubros no se puede pasar a un plan fijo', async () => {
    const r = await call('PATCH', `/api/super/empresas/${cliente.id}`, { as: maxi, body: { plan_id: planPrueba } });
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.equal(r.body.code, 'un_rubro');
  });

  it('"a medida" solo con el plan Personalizado', async () => {
    const otra = await createWorkspace({ name: 'Otra CV71', members: [{ role: 'owner' }] });
    await call('PATCH', `/api/super/empresas/${otra.id}`, { as: maxi, body: { plan_id: 'negocio' } });
    const r = await call('PATCH', `/api/super/empresas/${otra.id}`, { as: maxi, body: { a_medida: { usuarios: 9 } } });
    assert.equal(r.status, 400, JSON.stringify(r.body));
  });

  it('siempre hay un plan: sacarlo deja el Gratis', async () => {
    const otra = await createWorkspace({ name: 'Sin plan CV71', members: [{ role: 'owner' }], extra: { ai_features_enabled: true } });
    const r = await call('PATCH', `/api/super/empresas/${otra.id}`, { as: maxi, body: { plan_id: null } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.empresa.plan.id, 'prueba');
    assert.equal(r.body.empresa.ia, false, 'el Gratis no trae IA');
  });
});
