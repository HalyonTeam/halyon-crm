// P49 · El dueño elige qué puede ver cada rol (montos, reportes, importar,
// asistente). La API lo cumple, no solo la pantalla.
process.env.IA_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let dueño;
let vendedora;
let lector;
let lead;

before(async () => {
  ws = await createWorkspace({
    name: 'Permisos',
    members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Vero' }, { role: 'viewer', name: 'Lucho' }],
    extra: { ai_features_enabled: true },
  });
  [dueño, vendedora, lector] = ws.users;
  const { data } = await db.from('leads').insert({ workspace_id: ws.id, title: 'Con monto', stage: 'nuevo', monto: 900000, moneda: 'ARS', assigned_to: vendedora.memberId }).select('id').single();
  lead = data;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('permisos por rol (P49)', () => {
  it('de entrada: ventas ve montos y usa el asistente, pero no reportes ni importar', async () => {
    const w = await call('GET', '/api/workspace', { as: vendedora });
    assert.deepEqual(w.body.permisos, { montos: true, reportes: false, importar: false, asistente: true });
    assert.equal((await call('GET', '/api/reportes', { as: vendedora })).status, 403);
    assert.equal((await call('POST', '/api/contacts/importar', { as: vendedora, body: { contactos: [{ name: 'Ana' }] } })).status, 403);
    const l = await call('GET', '/api/leads', { as: vendedora });
    assert.equal(l.body.leads.find((x) => x.id === lead.id).monto, 900000);
  });

  it('solo dueños y administradores cambian los permisos', async () => {
    assert.equal((await call('PUT', '/api/team/permisos', { as: vendedora, body: { permisos: { vendedor: { reportes: true } } } })).status, 403);
    const g = await call('GET', '/api/team/permisos', { as: dueño });
    assert.equal(g.status, 200);
    assert.ok(g.body.catalogo.some((p) => p.id === 'montos'));
    assert.deepEqual(g.body.roles.map((r) => r.id), ['vendedor', 'operador', 'viewer']);
  });

  it('lo que elige el dueño se cumple en la API', async () => {
    const r = await call('PUT', '/api/team/permisos', {
      as: dueño,
      body: { permisos: { vendedor: { reportes: true, importar: true, montos: false, asistente: false } } },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.permisos.vendedor.montos, false);

    // Reportes e importar, habilitados
    const rep = await call('GET', '/api/reportes', { as: vendedora });
    assert.equal(rep.status, 200);
    assert.equal(JSON.stringify(rep.body).includes('monto'), false, 'los reportes llegan sin montos');
    const imp = await call('POST', '/api/contacts/importar', { as: vendedora, body: { contactos: [{ name: 'Ana Importada', phone: '2494000001' }] } });
    assert.equal(imp.status, 200, JSON.stringify(imp.body));

    // Montos: no le llegan en ninguna respuesta
    const l = await call('GET', '/api/leads', { as: vendedora });
    const suya = l.body.leads.find((x) => x.id === lead.id);
    assert.ok(suya, 'la oportunidad la sigue viendo');
    assert.equal('monto' in suya, false);
    const ficha = await call('GET', `/api/leads/${lead.id}`, { as: vendedora });
    assert.equal('monto' in ficha.body.lead, false);
    const hoy = await call('GET', '/api/hoy', { as: vendedora });
    assert.equal('monto_ganado_mes' in hoy.body.numeros, false);
    // …ni los puede cambiar
    assert.equal((await call('PATCH', `/api/leads/${lead.id}`, { as: vendedora, body: { monto: 1 } })).status, 403);
    const cambio = await call('PATCH', `/api/leads/${lead.id}`, { as: vendedora, body: { title: 'Nuevo título', monto: 1 } });
    assert.equal(cambio.status, 200);
    const { data } = await db.from('leads').select('title, monto').eq('id', lead.id).single();
    assert.deepEqual(data, { title: 'Nuevo título', monto: 900000 });

    // Asistente apagado para ventas
    const a = await call('POST', '/api/asistente', { as: vendedora, body: { mensajes: [{ rol: 'usuario', texto: 'hola' }] } });
    assert.equal(a.status, 403);
    assert.equal(a.body.code, 'sin_permiso');
  });

  it('el reporte de turnos tampoco manda plata a quien no ve montos', async () => {
    const t = await createWorkspace({
      name: 'Estética permisos',
      members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Recepción' }],
      extra: { plantillas: ['turnos'] },
    });
    const [dueñaT, recepcion] = t.users;
    const { data: s } = await db.from('services').insert({ workspace_id: t.id, name: 'Facial', slug: 'facial', duration_minutes: 60, price: 10000, currency: 'ARS', active: true }).select('id').single();
    const { data: p } = await db.from('staff_members').insert({ workspace_id: t.id, name: 'Ana', working_hours: {}, active: true }).select('id').single();
    const hace = (d) => new Date(Date.now() - d * 86_400_000);
    const turno = (d, status) => ({ workspace_id: t.id, service_id: s.id, staff_member_id: p.id, contact_name_snapshot: 'Clienta', start_at: hace(d).toISOString(), end_at: new Date(hace(d).getTime() + 3_600_000).toISOString(), status, source: 'web', created_at: hace(d + 2).toISOString() });
    const { error } = await db.from('appointments').insert([turno(3, 'completed'), turno(2, 'no_show')]);
    if (error) throw error;
    await call('PUT', '/api/team/permisos', { as: dueñaT, body: { permisos: { vendedor: { reportes: true, montos: false } } } });

    const plata = /"(facturado|ticket_promedio|perdido_por_ausencias)"/;
    const suyo = await call('GET', '/api/reportes', { as: recepcion });
    assert.equal(suyo.status, 200, JSON.stringify(suyo.body));
    assert.ok(suyo.body.turnos, 'le llega el reporte de turnos');
    assert.equal(plata.test(JSON.stringify(suyo.body)), false, 'sin facturado, ticket promedio ni lo perdido');
    const deLaDueña = await call('GET', '/api/reportes', { as: dueñaT });
    assert.equal(deLaDueña.body.turnos.resumen.facturado, 10000);
  });

  it('lo de un rol no toca a los otros ni al dueño', async () => {
    assert.equal((await call('GET', '/api/reportes', { as: lector })).status, 403);
    const l = await call('GET', '/api/leads', { as: dueño });
    assert.equal(l.body.leads.find((x) => x.id === lead.id).monto, 900000);
    const w = await call('GET', '/api/workspace', { as: dueño });
    assert.deepEqual(w.body.permisos, { montos: true, reportes: true, importar: true, asistente: true });
  });
});
