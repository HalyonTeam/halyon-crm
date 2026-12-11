// CV-72 · Hoy a primer nivel: "Tu día" (la franja del día por rubro) y la
// plata, que solo le llega a quien tiene el permiso de montos y eligió verla.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const H = 3_600_000;
const D = 24 * H;
/** Hoy en Argentina (AAAA-MM-DD) y un momento de ese día a una hora dada. */
const diaAR = (ms = Date.now()) => new Date(ms - 3 * H).toISOString().slice(0, 10);
const hoy = diaAR();
const a = (dia, hhmm) => {
  const [y, m, d] = dia.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 3 + hh, mm)).toISOString();
};
const haceDias = (n) => diaAR(Date.now() - n * D);
const TODO_EL_DIA = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [['00:00', '23:55']]]));
/** ¿Hay alguna plata en la respuesta? */
const PLATA = /"(plata|monto|monto_ganado_mes|facturado|perdido_por_ausencias|estimado|en_juego|ganado)"/;

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Tu día · turnos de a uno, y la plata solo para quien la ve', () => {
  let w;
  let dueña;
  let sinMontos;
  let propio;
  let conMontos;
  let profe;
  let ana;
  let beto;
  const ids = {};

  before(async () => {
    w = await createWorkspace({
      name: 'Peluquería CV72',
      members: [
        { role: 'owner', name: 'Dueña' },
        { role: 'vendedor', name: 'Recepción sin montos' },
        { role: 'operador', name: 'Cadete' },
        { role: 'operador', name: 'Encargada' },
        { role: 'operador', name: 'Beto' },
      ],
      extra: {
        plantillas: ['turnos'],
        appointments_enabled: true,
        config: {
          turnos: { tipo: 'servicios', horarios: TODO_EL_DIA },
          // Ventas sin montos; los operadores sí (el de siempre), salvo el rol propio
          equipo: {
            permisos: { vendedor: { montos: false } },
            roles_personalizados: [{ id: 'cadete-sin-plata', nombre: 'Cadete', base: 'operador', permisos: { montos: false } }],
          },
        },
      },
    });
    [dueña, sinMontos, propio, conMontos, profe] = w.users;
    await db.from('team_members').update({ rol_personalizado: 'cadete-sin-plata' }).eq('id', propio.memberId);

    const { data: s } = await db
      .from('services')
      .insert({ workspace_id: w.id, name: 'Corte', slug: `corte-${randomBytes(3).toString('hex')}`, duration_minutes: 30, price: 10000, currency: 'ARS', active: true })
      .select('id')
      .single();
    const { data: equipo } = await db
      .from('staff_members')
      .insert([
        { workspace_id: w.id, name: 'Ana', working_hours: TODO_EL_DIA, active: true, display_order: 1 },
        { workspace_id: w.id, name: 'Beto', working_hours: TODO_EL_DIA, active: true, display_order: 2, team_member_id: profe.memberId },
      ])
      .select('id, name');
    ana = equipo.find((x) => x.name === 'Ana').id;
    beto = equipo.find((x) => x.name === 'Beto').id;
    const turno = (dia, hhmm, staff, status, nombre) => ({
      workspace_id: w.id,
      service_id: s.id,
      staff_member_id: staff,
      contact_name_snapshot: nombre,
      start_at: a(dia, hhmm),
      end_at: new Date(new Date(a(dia, hhmm)).getTime() + 60 * 60_000).toISOString(),
      status,
      source: 'manual',
    });
    const { data: creados, error } = await db
      .from('appointments')
      .insert([
        turno(hoy, '10:00', ana, 'confirmed', 'Ana Cliente'),
        turno(hoy, '11:00', beto, 'requested', 'Sofi'),
        turno(hoy, '12:00', beto, 'cancelled', 'Cancelada'),
        turno(haceDias(2), '10:00', ana, 'completed', 'Vino'),
        turno(haceDias(1), '10:00', ana, 'no_show', 'Faltó'),
        turno(haceDias(10), '10:00', ana, 'completed', 'Semana anterior'),
      ])
      .select('id, contact_name_snapshot');
    if (error) throw error;
    for (const c of creados) ids[c.contact_name_snapshot] = c.id;
  });

  it('dibuja una fila por profesional, con sus turnos, los huecos y qué tan lleno está el día', async () => {
    const r = await call('GET', '/api/hoy?todo=1', { as: dueña });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const td = r.body.tu_dia;
    assert.equal(td.tipo, 'turnos');
    assert.equal(td.dia, hoy);
    assert.deepEqual(td.filas.map((f) => f.nombre), ['Ana', 'Beto']);
    const deAna = td.filas[0].bloques;
    assert.deepEqual(deAna.map((b) => b.id), [ids['Ana Cliente']]);
    assert.equal(deAna[0].estado, 'confirmed');
    assert.equal(deAna[0].titulo, 'Ana Cliente');
    assert.equal(deAna[0].detalle, 'Corte');
    const deBeto = td.filas[1].bloques;
    assert.deepEqual(deBeto.map((b) => b.estado), ['requested'], 'el cancelado no se dibuja');
    assert.equal(td.resumen.cantidad, 2);
    assert.equal(td.resumen.por_confirmar, 1);
    // Abren casi 24 h cada uno: 2 h ocupadas de ~48 → entre 1 y 10 %
    assert.ok(td.resumen.ocupacion >= 1 && td.resumen.ocupacion <= 10, `ocupación ${td.resumen.ocupacion}`);
    // Los huecos son de acá en adelante, alcanzan para el servicio más corto y no pisan turnos
    const ahora = Date.now();
    for (const f of td.filas) {
      for (const h of f.huecos) {
        assert.ok(new Date(h.fin).getTime() > ahora - 60_000, 'el hueco no terminó');
        assert.ok(h.minutos >= 30);
        for (const b of f.bloques) assert.ok(!(new Date(h.inicio) < new Date(b.fin) && new Date(h.fin) > new Date(b.inicio)), 'un hueco no pisa un turno');
      }
    }
    assert.equal(td.resumen.huecos, td.filas.reduce((s, f) => s + f.huecos.length, 0));
  });

  it('la dueña ve la plata: lo de hoy, la semana, las ausencias y la semana anterior', async () => {
    const r = await call('GET', '/api/hoy?todo=1', { as: dueña });
    assert.deepEqual(r.body.ver_plata, { permiso: true, mostrar: true });
    const p = r.body.plata;
    assert.equal(p.tipo, 'turnos');
    assert.equal(p.hoy.estimado, 20000, 'los dos turnos de hoy a precio de lista (el cancelado no)');
    assert.equal(p.semana.facturado, 10000);
    assert.equal(p.semana.perdido_por_ausencias, 10000);
    assert.equal(p.semana.semana_anterior, 10000);
    assert.equal(p.semana.dias.length, 7);
    assert.equal(p.semana.dias.at(-1).dia, hoy);
    assert.equal(p.semana.dias.find((x) => x.dia === haceDias(2)).valor, 10000);
    // La semana pasada, para comparar las tarjetas
    assert.equal(typeof r.body.numeros.turnos_semana_anterior, 'number');
    assert.equal(typeof r.body.numeros.charlas_semana_anterior, 'number');
  });

  it('a ventas sin el permiso de montos la API no le manda ninguna plata', async () => {
    const r = await call('GET', '/api/hoy?todo=1', { as: sinMontos });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.ver_plata, { permiso: false, mostrar: true });
    assert.equal('plata' in r.body, false);
    assert.equal(PLATA.test(JSON.stringify(r.body)), false, 'ningún monto en toda la respuesta');
    assert.ok(r.body.turnos.hoy.length > 0);
    assert.ok(r.body.turnos.hoy.every((t) => t.service?.price == null), 'ni el precio de los turnos');
    // Tu día lo ve igual (sin plata)
    assert.equal(r.body.tu_dia.tipo, 'turnos');
  });

  it('un rol propio sin montos tampoco recibe plata (aunque su base la vea)', async () => {
    const r = await call('GET', '/api/hoy', { as: propio });
    assert.equal(r.status, 200);
    assert.equal(r.body.ver_plata.permiso, false);
    assert.equal(PLATA.test(JSON.stringify(r.body)), false);
    assert.ok(r.body.turnos.hoy.every((t) => t.service?.price == null));
    // Su base (operador) sí la ve
    const base = await call('GET', '/api/hoy', { as: conMontos });
    assert.equal(base.body.ver_plata.permiso, true);
    assert.ok(base.body.plata);
  });

  it('cada persona elige no ver la plata en Hoy: se guarda por persona y la API deja de mandarla', async () => {
    const antes = await call('GET', '/api/hoy/preferencias', { as: conMontos });
    assert.deepEqual(antes.body.plata, { permiso: true, mostrar: true });

    assert.equal((await call('PUT', '/api/hoy/preferencias', { as: conMontos, body: { plata: 'no' } })).status, 400);
    const cambio = await call('PUT', '/api/hoy/preferencias', { as: conMontos, body: { plata: false } });
    assert.equal(cambio.status, 200, JSON.stringify(cambio.body));
    assert.deepEqual(cambio.body.plata, { permiso: true, mostrar: false });
    const { data } = await db.from('team_members').select('avisos').eq('id', conMontos.memberId).single();
    assert.equal(data.avisos.plata_en_hoy, false);

    const sinla = await call('GET', '/api/hoy', { as: conMontos });
    assert.deepEqual(sinla.body.ver_plata, { permiso: true, mostrar: false });
    assert.equal(PLATA.test(JSON.stringify(sinla.body)), false, 'eligió no verla: no le llega');
    // Es suya: la dueña la sigue viendo
    const deLaDueña = await call('GET', '/api/hoy?todo=1', { as: dueña });
    assert.ok(deLaDueña.body.plata);
    const otra = await db.from('team_members').select('avisos').eq('id', dueña.memberId).single();
    assert.equal(otra.data.avisos?.plata_en_hoy, undefined);

    // Y la puede volver a prender
    await call('PUT', '/api/hoy/preferencias', { as: conMontos, body: { plata: true } });
    const devuelta = await call('GET', '/api/hoy', { as: conMontos });
    assert.ok(devuelta.body.plata);
    // Los avisos de esa persona no se tocan
    const avisos = await call('GET', '/api/yo/avisos', { as: conMontos });
    assert.equal(avisos.status, 200);
  });

  it('quien no ve montos tampoco puede prenderla (su preferencia no le da el permiso)', async () => {
    await call('PUT', '/api/hoy/preferencias', { as: sinMontos, body: { plata: true } });
    const r = await call('GET', '/api/hoy', { as: sinMontos });
    assert.equal(PLATA.test(JSON.stringify(r.body)), false);
  });

  it('el profesional ve su fila en "lo mío"', async () => {
    const r = await call('GET', '/api/hoy', { as: profe });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.tu_dia.filas.map((f) => f.nombre), ['Beto']);
    assert.deepEqual(r.body.tu_dia.filas[0].bloques.map((b) => b.id), [ids.Sofi]);
  });

  it('sin la sección Turnos, no hay Tu día ni su plata; sin Agenda, no hay día de visitas', async () => {
    const { recortarHoy } = await import('../src/routes/hoy.js');
    const r = await call('GET', '/api/hoy?todo=1', { as: dueña });
    const sinTurnos = recortarHoy(r.body, { turnos: 'no' });
    assert.equal(sinTurnos.tu_dia, null);
    assert.equal(sinTurnos.plata, null);
    const conTurnos = recortarHoy(r.body, { agenda: 'no' });
    assert.equal(conTurnos.tu_dia.tipo, 'turnos', 'la agenda no tapa los turnos');
    const visitas = { ...r.body, tu_dia: { tipo: 'agenda' }, plata: { tipo: 'ventas' } };
    assert.equal(recortarHoy(visitas, { agenda: 'no' }).tu_dia, null);
    assert.equal(recortarHoy(visitas, { embudo: 'no' }).plata, null);
  });
});

describe('Tu día · clases', () => {
  let w;
  let yoga;
  before(async () => {
    w = await createWorkspace({
      name: 'Yoga CV72',
      members: [{ role: 'owner' }],
      extra: { plantillas: ['turnos'], appointments_enabled: true, config: { turnos: { tipo: 'clases', horarios: TODO_EL_DIA } } },
    });
    const dow = new Date(`${hoy}T12:00:00Z`).getUTCDay();
    ({ data: yoga } = await db
      .from('services')
      .insert({ workspace_id: w.id, name: 'Yoga', slug: `yoga-${randomBytes(3).toString('hex')}`, duration_minutes: 60, cupo: 10, price: 5000, currency: 'ARS', active: true, horarios_fijos: { [dow]: ['18:00'] } })
      .select('id')
      .single());
    const alumno = (n) => ({ workspace_id: w.id, service_id: yoga.id, contact_name_snapshot: n, start_at: a(hoy, '18:00'), end_at: a(hoy, '19:00'), status: 'confirmed', source: 'manual' });
    const { error } = await db.from('appointments').insert([alumno('Uno'), alumno('Dos'), alumno('Tres')]);
    if (error) throw error;
  });

  it('cada clase muestra sus lugares ("Yoga 3/10") y el día cuenta anotados y lugares', async () => {
    const r = await call('GET', '/api/hoy', { as: w.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const td = r.body.tu_dia;
    assert.equal(td.tipo, 'clases');
    const clase = td.filas[0].bloques.find((b) => b.titulo === 'Yoga');
    assert.ok(clase, JSON.stringify(td));
    assert.equal(clase.anotados, 3);
    assert.equal(clase.cupo, 10);
    assert.equal(td.resumen.cantidad, 1);
    assert.equal(td.resumen.anotados, 3);
    assert.equal(td.resumen.ocupacion, 30);
    assert.equal(r.body.plata.hoy.estimado, 15000);
  });
});

describe('Tu día · restaurante', () => {
  let w;
  before(async () => {
    w = await createWorkspace({
      name: 'Bodegón CV72',
      members: [{ role: 'owner' }],
      extra: { plantillas: ['turnos'], appointments_enabled: true, config: { turnos: { tipo: 'gastronomia', horarios: TODO_EL_DIA } } },
    });
    const { data: mesas } = await db
      .from('resources')
      .insert([1, 2, 3, 4].map((n) => ({ workspace_id: w.id, type: 'mesa', name: `Mesa ${n}`, capacity: 4, active: true })))
      .select('id');
    const reserva = (mesa, hhmm, guests, status = 'confirmed') => ({ workspace_id: w.id, resource_id: mesa, contact_name: `Familia ${hhmm}`, guests, start_at: a(hoy, hhmm), end_at: new Date(new Date(a(hoy, hhmm)).getTime() + 2 * H).toISOString(), status });
    const { error } = await db.from('reservations').insert([reserva(mesas[0].id, '21:00', 4), reserva(mesas[1].id, '21:00', 2), reserva(mesas[2].id, '13:00', 3), reserva(mesas[3].id, '21:00', 6, 'cancelled')]);
    if (error) throw error;
  });

  it('muestra la ocupación de mesas por media hora, con el pico, y sin plata', async () => {
    const r = await call('GET', '/api/hoy', { as: w.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const td = r.body.tu_dia;
    assert.equal(td.tipo, 'mesas');
    assert.equal(td.mesas_total, 4);
    const a21 = td.curva.find((x) => x.minuto === 21 * 60);
    assert.deepEqual({ mesas: a21.mesas, personas: a21.personas }, { mesas: 2, personas: 6 }, 'la cancelada no cuenta');
    assert.deepEqual(td.resumen.pico, { minuto: 21 * 60, mesas: 2 });
    assert.equal(td.resumen.cantidad, 3);
    assert.equal(td.resumen.personas, 9);
    assert.equal(td.resumen.ocupacion, 50);
    assert.equal(r.body.plata, null, 'las reservas de mesa no tienen precio');
  });
});

describe('Tu día · inmobiliaria (visitas) y ventas', () => {
  let w;
  let dueña;
  let vendedor;
  before(async () => {
    w = await createWorkspace({
      name: 'Inmo CV72',
      members: [{ role: 'owner' }, { role: 'vendedor' }],
      extra: { plantillas: ['inmobiliaria'], config: { equipo: { permisos: { vendedor: { montos: false } } } } },
    });
    [dueña, vendedor] = w.users;
    const { data: lead } = await db.from('leads').insert({ workspace_id: w.id, title: 'Depto centro', stage: 'visita', monto: 90000000, moneda: 'ARS' }).select('id').single();
    await db.from('leads').insert({ workspace_id: w.id, title: 'Casa vendida', stage: 'ganado', monto: 1000000, moneda: 'ARS', cerrada_at: new Date(Date.now() - 60_000).toISOString() });
    // De a una: en un lote con columnas distintas, las que faltan irían en null
    for (const fila of [
      { workspace_id: w.id, titulo: 'Visita Depto centro', inicio: a(hoy, '15:00'), fin: a(hoy, '15:45'), lead_id: lead.id },
      { workspace_id: w.id, titulo: 'Cancelada', inicio: a(hoy, '16:00'), fin: a(hoy, '16:30'), estado: 'cancelada' },
    ]) {
      const { error } = await db.from('reuniones').insert(fila);
      if (error) throw error;
    }
  });

  it('el día son las visitas; la plata en juego hoy y lo ganado en la semana', async () => {
    const r = await call('GET', '/api/hoy', { as: dueña });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const td = r.body.tu_dia;
    assert.equal(td.tipo, 'agenda');
    assert.deepEqual(td.filas[0].bloques.map((b) => b.titulo), ['Visita Depto centro']);
    assert.equal(td.resumen.cantidad, 1);
    assert.equal(r.body.plata.tipo, 'ventas');
    assert.equal(r.body.plata.hoy.en_juego, 90000000);
    assert.equal(r.body.plata.semana.ganado, 1000000);
    assert.equal(r.body.plata.semana.dias.at(-1).valor, 1000000);
  });

  it('el vendedor sin montos ve sus visitas, sin plata', async () => {
    const r = await call('GET', '/api/hoy', { as: vendedor });
    assert.equal(r.body.tu_dia.tipo, 'agenda');
    assert.equal(PLATA.test(JSON.stringify(r.body)), false);
  });
});

describe('Tu día · inmobiliaria en dólares', () => {
  it('muestra la plata en la moneda en que trabaja (pesos y dólares no se suman)', async () => {
    const w = await createWorkspace({ name: 'Inmo USD CV72', members: [{ role: 'owner' }], extra: { plantillas: ['inmobiliaria'] } });
    const { data: lead } = await db.from('leads').insert({ workspace_id: w.id, title: 'Casa en dólares', stage: 'visita', monto: 120000, moneda: 'USD' }).select('id').single();
    await db.from('leads').insert({ workspace_id: w.id, title: 'Alquiler', stage: 'ganado', monto: 500, moneda: 'ARS', cerrada_at: new Date(Date.now() - 60_000).toISOString() });
    const { error } = await db.from('reuniones').insert({ workspace_id: w.id, titulo: 'Visita casa', inicio: a(hoy, '11:00'), fin: a(hoy, '12:00'), lead_id: lead.id });
    if (error) throw error;
    const r = await call('GET', '/api/hoy', { as: w.users[0] });
    assert.equal(r.body.plata.moneda, 'USD');
    assert.equal(r.body.plata.hoy.en_juego, 120000);
    assert.equal(r.body.plata.semana.ganado, 0, 'los 500 pesos no se suman a los dólares');
  });
});
