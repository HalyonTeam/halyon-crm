// Reportes por rubro: el de Turnos (atendidos, ausentismo, facturación,
// cancelaciones, semana que viene) y el de Inmobiliaria (qué buscan y zonas).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const DIA = 86_400_000;
const LUN_A_VIE = [['09:00', '18:00']];
let turnos;
let inmo;
let otra;

/** Un turno de 60 minutos que empieza n días desde ahora. */
function turno(ws, servicio, persona, n, estado, extra = {}) {
  const ini = new Date(Date.now() + n * DIA);
  return {
    workspace_id: ws,
    service_id: servicio,
    staff_member_id: persona,
    contact_name_snapshot: 'Cliente de prueba',
    start_at: ini.toISOString(),
    end_at: new Date(ini.getTime() + 3_600_000).toISOString(),
    status: estado,
    source: 'web',
    created_at: new Date(ini.getTime() - 2 * DIA).toISOString(),
    ...extra,
  };
}

before(async () => {
  turnos = await createWorkspace({
    name: 'Estética',
    members: [{ role: 'owner' }, { role: 'vendedor' }],
    extra: { plantillas: ['turnos'], config: { turnos: { horarios: { 1: LUN_A_VIE, 2: LUN_A_VIE, 3: LUN_A_VIE, 4: LUN_A_VIE, 5: LUN_A_VIE } } } },
  });
  otra = await createWorkspace({ name: 'Otra', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'] } });
  inmo = await createWorkspace({ name: 'Inmo', members: [{ role: 'owner' }], extra: { plantillas: ['inmobiliaria'] } });

  const { data: s } = await db.from('services').insert({ workspace_id: turnos.id, name: 'Limpieza facial', slug: 'limpieza', duration_minutes: 60, price: 10000, currency: 'ARS', active: true }).select('id').single();
  const { data: p } = await db.from('staff_members').insert({ workspace_id: turnos.id, name: 'Ana', working_hours: {}, active: true }).select('id').single();
  const { error } = await db.from('appointments').insert([
    turno(turnos.id, s.id, p.id, -5, 'completed'),
    turno(turnos.id, s.id, p.id, -4, 'completed'),
    turno(turnos.id, s.id, p.id, -3, 'completed'),
    turno(turnos.id, s.id, p.id, -2, 'no_show'),
    turno(turnos.id, s.id, p.id, -1.5, 'cancelled', { cancellation_reason: 'Se enfermó' }),
    turno(turnos.id, s.id, p.id, 2, 'pending_confirmation'),
  ]);
  if (error) throw error;
  // Una clienta que venía y hace dos meses no vuelve, y otra que ya sacó turno
  const { data: cs } = await db.from('contacts').insert([
    { workspace_id: turnos.id, name: 'Marina Sosa', phone: '+5492494551203', source: 'otro' },
    { workspace_id: turnos.id, name: 'Vuelve Pronto', phone: '+5492494551204', source: 'otro' },
  ]).select('id, name');
  const [marina, vuelve] = cs;
  await db.from('appointments').insert([
    turno(turnos.id, s.id, p.id, -90, 'completed', { contact_id: marina.id }),
    turno(turnos.id, s.id, p.id, -60, 'completed', { contact_id: marina.id }),
    turno(turnos.id, s.id, p.id, -90, 'completed', { contact_id: vuelve.id }),
    turno(turnos.id, s.id, p.id, -60, 'completed', { contact_id: vuelve.id }),
    turno(turnos.id, s.id, p.id, 3, 'confirmed', { contact_id: vuelve.id }),
  ]);

  const { error: e2 } = await db.from('leads').insert([
    { workspace_id: inmo.id, title: 'Busca alquilar', stage: 'nuevo', necesidad: 'alquiler', campos: { zona: 'Centro' } },
    { workspace_id: inmo.id, title: 'Busca alquilar 2', stage: 'contactado', necesidad: 'alquiler', campos: { zona: 'centro ' } },
    { workspace_id: inmo.id, title: 'Quiere vender', stage: 'nuevo', necesidad: 'venta', campos: { zona: 'Barrio Norte' } },
  ]);
  if (e2) throw e2;
});

after(async () => {
  await db.from('appointments').delete().in('workspace_id', [turnos.id, otra.id]);
  await db.from('staff_members').delete().eq('workspace_id', turnos.id);
  await db.from('services').delete().eq('workspace_id', turnos.id);
  await cleanup();
  await stopApi();
});

describe('reportes por rubro', () => {
  it('turnos: atendidos, ausentismo, facturación y la semana que viene', async () => {
    const r = await call('GET', '/api/reportes?periodo=30d', { as: turnos.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.perfil.ventas, false);
    const t = r.body.turnos;
    assert.equal(t.resumen.atendidos, 3);
    assert.equal(t.resumen.no_vinieron, 1);
    assert.equal(t.resumen.ausentismo, 25);
    assert.equal(t.resumen.cancelados, 1);
    assert.equal(t.resumen.facturado, 30000);
    assert.equal(t.resumen.perdido_por_ausencias, 10000);
    assert.equal(t.resumen.ticket_promedio, 10000);
    assert.ok(t.resumen.ocupacion > 0 && t.resumen.ocupacion <= 100);
    assert.deepEqual(t.motivos_cancelacion, [{ nombre: 'Se enfermó', cantidad: 1 }]);
    assert.equal(t.por_servicio[0].turnos, 4);
    assert.equal(t.por_persona[0].nombre, 'Ana');
    assert.equal(t.proximos.turnos, 2);
    assert.equal(t.proximos.para_confirmar, 1);
    assert.deepEqual(t.recuperar.map((c) => [c.nombre, c.visitas]), [['Marina Sosa', 2]], 'la que ya sacó turno no aparece');
  });

  it('solo dueños y administradores, y cada empresa ve lo suyo', async () => {
    const v = await call('GET', '/api/reportes', { as: turnos.users[1] });
    assert.equal(v.status, 403);
    const o = await call('GET', '/api/reportes', { as: otra.users[0] });
    assert.equal(o.status, 200);
    assert.equal(o.body.turnos.resumen.turnos, 0);
  });

  it('inmobiliaria: qué buscan y zonas (sin repetir, como se escribieron)', async () => {
    const r = await call('GET', '/api/reportes?periodo=30d', { as: inmo.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.turnos, null);
    assert.deepEqual(
      r.body.por_necesidad.map((x) => [x.nombre, x.total]),
      [['Alquilar', 2], ['Vender su propiedad', 1]],
    );
    assert.deepEqual(
      r.body.por_zona.map((x) => [x.nombre, x.total]),
      // V2: como se escribió (no todo en minúscula)
      [['Centro', 2], ['Barrio Norte', 1]],
    );
  });
});

// CV-67: el reporte de un restaurante sale de las reservas, con cada mesa como "servicio"
describe('reporte de un restaurante', () => {
  it('cuenta las reservas por mesa, sin equipo', async () => {
    const resto = await createWorkspace({ name: 'Resto reporte', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], config: { turnos: { tipo: 'gastronomia' } } } });
    const { data: mesas } = await db.from('resources').insert([{ workspace_id: resto.id, type: 'mesa', name: 'Mesa ventana', capacity: 4, active: true }]).select('id');
    const hace = (dias) => new Date(Date.now() - dias * 86_400_000).toISOString();
    const fin = (dias) => new Date(Date.now() - dias * 86_400_000 + 7_200_000).toISOString();
    await db.from('reservations').insert([
      { workspace_id: resto.id, resource_id: mesas[0].id, contact_name: 'Ana', guests: 2, start_at: hace(3), end_at: fin(3), status: 'completed' },
      { workspace_id: resto.id, resource_id: mesas[0].id, contact_name: 'Beto', guests: 4, start_at: hace(2), end_at: fin(2), status: 'no_show' },
    ]);
    const r = await call('GET', '/api/reportes?periodo=30d', { as: resto.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const t = r.body.turnos;
    assert.equal(t.resumen.atendidos, 1);
    assert.equal(t.resumen.no_vinieron, 1);
    assert.equal(t.por_servicio[0].nombre, 'Mesa ventana');
    assert.equal(t.por_persona.length, 0);
    // M3: sin plata ni ticket; se cuentan las personas, y la tabla suma lo mismo que el resumen
    assert.equal(t.resumen.facturado, null);
    assert.equal(t.resumen.ticket_promedio, null);
    assert.equal(t.resumen.personas, 6);
    assert.equal(t.resumen.personas_vinieron, 2);
    assert.equal(t.por_servicio[0].facturado, null);
    assert.equal(t.por_servicio[0].personas, 6);
    assert.equal(t.por_servicio.reduce((x, f) => x + f.turnos, 0), t.resumen.turnos);
  });
});

// AU-48 y AU-49: los dólares van aparte y una clase llena no pasa el 100 %
describe('reporte de turnos: monedas y clases', () => {
  it('no suma dólares a los pesos y mide qué tan llenas estuvieron las clases', async () => {
    const yoga = await createWorkspace({ name: 'Yoga reporte', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], config: { turnos: { tipo: 'clases' } } } });
    const { data: srv } = await db
      .from('services')
      .insert([
        { workspace_id: yoga.id, name: 'Yoga', slug: `yoga-r-${Date.now()}`, duration_minutes: 60, price: 1000, currency: 'ARS', cupo: 4, active: true },
        { workspace_id: yoga.id, name: 'Clase privada', slug: `priv-r-${Date.now()}`, duration_minutes: 60, price: 20, currency: 'USD', active: true },
      ])
      .select('id, name');
    const yogaId = srv.find((s) => s.name === 'Yoga').id;
    const privId = srv.find((s) => s.name === 'Clase privada').id;
    const ini = new Date(Date.now() - 3 * 86_400_000);
    ini.setUTCMinutes(0, 0, 0);
    const fin = new Date(ini.getTime() + 3_600_000);
    const fila = (service_id, n) => ({ workspace_id: yoga.id, service_id, contact_name_snapshot: `Alumno ${n}`, start_at: ini.toISOString(), end_at: fin.toISOString(), status: 'completed', source: 'manual' });
    // Dos alumnos en la misma clase de Yoga (de 4 lugares) y una privada en dólares a otra hora
    const priv = { ...fila(privId, 'P'), start_at: new Date(ini.getTime() - 7_200_000).toISOString(), end_at: new Date(ini.getTime() - 3_600_000).toISOString() };
    const { error } = await db.from('appointments').insert([fila(yogaId, 1), fila(yogaId, 2), priv]);
    assert.ifError(error);
    const r = await call('GET', '/api/reportes?periodo=30d', { as: yoga.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const s = r.body.turnos.resumen;
    assert.equal(s.facturado, 2000, 'solo los pesos');
    assert.equal(s.facturado_usd, 20);
    assert.equal(s.ticket_promedio, 1000);
    assert.equal(s.llenado_clases, 50, 'la clase tuvo 2 de 4');
    // C2: ninguna clase tiene profe: "Equipo" no trae a nadie en cero
    assert.deepEqual(r.body.turnos.por_persona, []);
  });
});

describe('V2 · reportes de ventas: Facebook, dólares y zonas', () => {
  it('Facebook tiene su fila y lo ganado en dólares va aparte', async () => {
    const v = await createWorkspace({ name: 'Ventas V2', members: [{ role: 'owner' }] });
    const ahora = new Date().toISOString();
    const { error } = await db.from('leads').insert([
      { workspace_id: v.id, title: 'Por Facebook', stage: 'ganado', channel: 'facebook', monto: 100, moneda: 'USD', cerrada_at: ahora },
      { workspace_id: v.id, title: 'Por WhatsApp', stage: 'ganado', channel: 'whatsapp', monto: 50000, moneda: 'ARS', cerrada_at: ahora },
    ]);
    assert.equal(error, null, error?.message);
    const r = await call('GET', '/api/reportes?periodo=30d', { as: v.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const fb = r.body.plata_por_origen.find((f) => f.nombre === 'Facebook');
    assert.ok(fb, JSON.stringify(r.body.plata_por_origen));
    assert.equal(fb.canal, 'facebook');
    assert.equal(fb.monto, 0);
    assert.equal(fb.monto_usd, 100);
    assert.ok(!r.body.plata_por_origen.some((f) => f.nombre === 'Otro'));
  });

  it('las zonas se nombran como se escribieron más veces y "Sin zona definida" va al final', async () => {
    const { nombresDeZona } = await import('../src/routes/reportes.js');
    const nombre = nombresDeZona(['Villa del Lago', 'villa del lago', 'Villa del Lago', 'La Movediza', 'Cualquiera', '']);
    assert.equal(nombre('VILLA DEL LAGO '), 'Villa del Lago');
    assert.equal(nombre('la movediza'), 'La Movediza');
    assert.equal(nombre('Cualquiera'), 'Sin zona definida');
    assert.equal(nombre(undefined), 'Sin zona definida');
  });
});

describe('Reportes de ventas por persona (rediseño 04/10: "Todo el equipo")', () => {
  it('con ?persona= cuenta solo sus oportunidades; una persona de otra empresa se ignora', async () => {
    const v = await createWorkspace({ name: 'Ventas por persona', members: [{ role: 'owner' }, { role: 'vendedor', name: 'Lu' }] });
    const [duena, lu] = v.users;
    const { error } = await db.from('leads').insert([
      { workspace_id: v.id, title: 'De la dueña', stage: 'nuevo', assigned_to: duena.memberId },
      { workspace_id: v.id, title: 'De Lu 1', stage: 'nuevo', assigned_to: lu.memberId },
      { workspace_id: v.id, title: 'De Lu 2', stage: 'nuevo', assigned_to: lu.memberId },
    ]);
    assert.equal(error, null);
    const todos = await call('GET', '/api/reportes?periodo=30d', { as: duena });
    assert.equal(todos.status, 200);
    assert.equal(todos.body.resumen.oportunidades_nuevas, 3);
    assert.equal(todos.body.persona, null);
    const deLu = await call('GET', `/api/reportes?periodo=30d&persona=${lu.memberId}`, { as: duena });
    assert.equal(deLu.body.resumen.oportunidades_nuevas, 2);
    assert.equal(deLu.body.persona, lu.memberId);
    const ajena = await call('GET', `/api/reportes?periodo=30d&persona=${otra.users[0].memberId}`, { as: duena });
    assert.equal(ajena.body.resumen.oportunidades_nuevas, 3, 'alguien de otra empresa no filtra: se ve todo');
  });
});
