// Turnos: configuración, horarios libres, choques, equipo, página pública
// (sacar, ver y cancelar), límites y aislamiento entre empresas.
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { diaLocal, instante } from '../src/services/turnos.js';
import { feriadoDe } from '../src/services/feriados.js';

let ws;
let dueña;
let vendedor;
let otra;
let dia; // un lunes que viene, con margen
const ip = () => ({ 'x-forwarded-for': `10.${randomBytes(3).join('.')}` });

before(async () => {
  ws = await createWorkspace({
    name: 'Peluquería',
    members: [{ role: 'owner' }, { role: 'vendedor' }],
    extra: { plantillas: ['turnos'] },
  });
  [dueña, vendedor] = ws.users;
  otra = await createWorkspace({ name: 'Otra', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'] } });
  let d = new Date(Date.now() + 3 * 86_400_000);
  // Un lunes que no sea feriado (Bloque 15: los feriados cierran)
  while (new Date(`${diaLocal(d)}T12:00:00Z`).getUTCDay() !== 1 || feriadoDe(diaLocal(d))) d = new Date(d.getTime() + 86_400_000);
  dia = diaLocal(d);
});

after(async () => {
  await db.from('appointments').delete().in('workspace_id', [ws.id, otra.id]);
  await cleanup();
  await stopApi();
});

const hora = (hhmm) => instante(dia, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))).toISOString();

describe('configuración de turnos', () => {
  it('solo con la plantilla Turnos', async () => {
    const ventas = await createWorkspace({ name: 'Ventas', members: [{ role: 'owner' }] });
    const r = await call('GET', '/api/turnos/config', { as: ventas.users[0] });
    assert.equal(r.status, 403);
  });

  it('dueños cambian horarios y servicios; vendedores solo miran', async () => {
    const no = await call('PUT', '/api/turnos/config', { as: vendedor, body: { intervalo: 15 } });
    assert.equal(no.status, 403);
    const r = await call('PUT', '/api/turnos/config', {
      as: dueña,
      body: { horarios: { 1: [['09:00', '12:00']], 2: [['09:00', '12:00']] }, intervalo: 30, anticipacion_horas: 2, dias_adelante: 30 },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.config.horarios['1'], [['09:00', '12:00']]);
    assert.deepEqual(r.body.config.horarios['0'], []);
    const malo = await call('PUT', '/api/turnos/config', { as: dueña, body: { horarios: { 1: [['12:00', '09:00']] } } });
    assert.equal(malo.status, 400);

    const s = await call('POST', '/api/turnos/servicios', { as: dueña, body: { name: 'Corte de pelo', duration_minutes: 60, price: 12000 } });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    assert.equal(s.body.servicio.slug, 'corte-de-pelo');
    const s2 = await call('POST', '/api/turnos/servicios', { as: dueña, body: { name: 'Corte de pelo', duration_minutes: 30 } });
    assert.equal(s2.body.servicio.slug, 'corte-de-pelo-2', 'el link no se repite');
    const oculto = await call('POST', '/api/turnos/servicios', { as: dueña, body: { name: 'Color', duration_minutes: 90, reserva_online: false } });
    assert.equal(oculto.status, 201);
    const ver = await call('GET', '/api/turnos/config', { as: vendedor });
    assert.equal(ver.status, 200);
    assert.equal(ver.body.servicios.length, 3);
    assert.match(ver.body.link, /\/reservar\/test-/);
    const noServ = await call('POST', '/api/turnos/servicios', { as: vendedor, body: { name: 'X', duration_minutes: 30 } });
    assert.equal(noServ.status, 403);
  });
});

describe('agenda de turnos', () => {
  let corte;
  let turno;
  let sobreturno;

  before(async () => {
    const c = await call('GET', '/api/turnos/config', { as: dueña });
    corte = c.body.servicios.find((s) => s.slug === 'corte-de-pelo');
  });

  it('calcula los horarios libres según el horario y la duración', async () => {
    const r = await call('GET', `/api/turnos/libres?servicio=${corte.id}&dia=${dia}`, { as: vendedor });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.libres.map((h) => h.hora), ['09:00', '09:30', '10:00', '10:30', '11:00']);
  });

  it('agenda, no deja pisar un turno salvo que se fuerce, y cambia estados', async () => {
    const r = await call('POST', '/api/turnos', { as: vendedor, body: { servicio_id: corte.id, inicio: hora('10:00'), nombre: 'Carla Gómez', telefono: '249 4123456' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    turno = r.body.turno;
    assert.equal(turno.status, 'confirmed');
    assert.equal(turno.contact.phone, '+5492494123456');
    assert.ok(turno.end_at > turno.start_at);

    const libres = await call('GET', `/api/turnos/libres?servicio=${corte.id}&dia=${dia}`, { as: vendedor });
    assert.deepEqual(libres.body.libres.map((h) => h.hora), ['09:00', '11:00'], 'lo que se pisa con 10 a 11 no está');

    const choque = await call('POST', '/api/turnos', { as: vendedor, body: { servicio_id: corte.id, inicio: hora('10:30'), nombre: 'Otro' } });
    assert.equal(choque.status, 409);
    assert.equal(choque.body.code, 'ocupado');
    const forzado = await call('POST', '/api/turnos', { as: vendedor, body: { servicio_id: corte.id, inicio: hora('10:30'), nombre: 'Sobreturno', forzar: true } });
    assert.equal(forzado.status, 201);
    sobreturno = forzado.body.turno;

    // Mismo teléfono → mismo contacto
    const otra = await call('POST', '/api/turnos', { as: vendedor, body: { servicio_id: corte.id, inicio: hora('09:00'), nombre: 'Carla', telefono: '+54 9 249 412-3456' } });
    assert.equal(otra.status, 201);
    assert.equal(otra.body.turno.contact.id, turno.contact.id);

    const hecho = await call('PATCH', `/api/turnos/${turno.id}`, { as: vendedor, body: { estado: 'completed' } });
    assert.equal(hecho.status, 200);
    assert.equal(hecho.body.turno.status, 'completed');
    const lista = await call('GET', `/api/turnos?desde=${hora('00:00')}&hasta=${hora('23:59')}`, { as: vendedor });
    assert.equal(lista.body.turnos.length, 3);
  });

  it('reprograma solo a un horario libre', async () => {
    const r = await call('PATCH', `/api/turnos/${turno.id}`, { as: vendedor, body: { inicio: hora('09:00') } });
    assert.equal(r.status, 409, 'a las 9 ya hay otro');
    const ocupada = await call('PATCH', `/api/turnos/${turno.id}`, { as: vendedor, body: { inicio: hora('11:00') } });
    assert.equal(ocupada.status, 409, 'el sobreturno ocupa hasta las 11:30');
    const borrar = await call('DELETE', `/api/turnos/${sobreturno.id}`, { as: vendedor });
    assert.equal(borrar.status, 200);
    const ok = await call('PATCH', `/api/turnos/${turno.id}`, { as: vendedor, body: { inicio: hora('11:00') } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.turno.start_at.slice(11, 16), '14:00');
  });

  it('no se reactiva un turno cancelado si el horario ya se ocupó (SA-10)', async () => {
    let lunes = diaLocal(new Date(`${dia}T15:00:00Z`).getTime() + 7 * 86_400_000);
    // Que no caiga en un feriado (Bloque 15: los feriados cierran)
    while (feriadoDe(lunes)) lunes = diaLocal(new Date(`${lunes}T15:00:00Z`).getTime() + 7 * 86_400_000);
    const diez = instante(lunes, 10 * 60).toISOString();
    const a = await call('POST', '/api/turnos', { as: vendedor, body: { servicio_id: corte.id, inicio: diez, nombre: 'Primero' } });
    assert.equal(a.status, 201, JSON.stringify(a.body));
    assert.equal((await call('PATCH', `/api/turnos/${a.body.turno.id}`, { as: vendedor, body: { estado: 'cancelled' } })).status, 200);
    const b = await call('POST', '/api/turnos', { as: vendedor, body: { servicio_id: corte.id, inicio: diez, nombre: 'Segundo' } });
    assert.equal(b.status, 201, 'el horario quedó libre');
    const volver = await call('PATCH', `/api/turnos/${a.body.turno.id}`, { as: vendedor, body: { estado: 'confirmed' } });
    assert.equal(volver.status, 409, 'ya lo ocupa otro');
    assert.equal(volver.body.code, 'ocupado');
    const forzado = await call('PATCH', `/api/turnos/${a.body.turno.id}`, { as: vendedor, body: { estado: 'confirmed', forzar: true } });
    assert.equal(forzado.status, 200, 'como sobreturno, a propósito, sí');
    await call('DELETE', `/api/turnos/${a.body.turno.id}`, { as: vendedor });
    await call('DELETE', `/api/turnos/${b.body.turno.id}`, { as: vendedor });
  });

  it('dos movimientos a la vez al último lugar no dejan dos turnos (SA-10)', async () => {
    const lunes = diaLocal(new Date(`${dia}T15:00:00Z`).getTime() + 14 * 86_400_000);
    const t1 = await call('POST', '/api/turnos', { as: vendedor, body: { servicio_id: corte.id, inicio: instante(lunes, 9 * 60).toISOString(), nombre: 'Uno' } });
    const t2 = await call('POST', '/api/turnos', { as: vendedor, body: { servicio_id: corte.id, inicio: instante(lunes, 10 * 60).toISOString(), nombre: 'Dos' } });
    assert.equal(t1.status, 201);
    assert.equal(t2.status, 201);
    const once = instante(lunes, 11 * 60).toISOString();
    const [m1, m2] = await Promise.all([
      call('PATCH', `/api/turnos/${t1.body.turno.id}`, { as: vendedor, body: { inicio: once } }),
      call('PATCH', `/api/turnos/${t2.body.turno.id}`, { as: vendedor, body: { inicio: once } }),
    ]);
    assert.deepEqual([m1.status, m2.status].sort(), [200, 409]);
    await call('DELETE', `/api/turnos/${t1.body.turno.id}`, { as: vendedor });
    await call('DELETE', `/api/turnos/${t2.body.turno.id}`, { as: vendedor });
  });

  it('la base no deja dos turnos en el mismo horario aunque no tengan persona (SA-10)', async () => {
    const ini = new Date(`${diaLocal(new Date(`${dia}T15:00:00Z`).getTime() + 21 * 86_400_000)}T13:00:00Z`);
    const fila = (n) => ({ workspace_id: ws.id, service_id: corte.id, contact_name_snapshot: n, start_at: ini.toISOString(), end_at: new Date(ini.getTime() + 3_600_000).toISOString(), status: 'confirmed', source: 'manual' });
    const uno = await db.from('appointments').insert(fila('Uno')).select('id').single();
    assert.equal(uno.error, null);
    const dos = await db.from('appointments').insert(fila('Dos')).select('id').single();
    assert.ok(dos.error, 'la base tenía que rechazarlo');
    assert.equal(dos.error.code, '23P01');
    const sobre = await db.from('appointments').insert({ ...fila('Sobreturno'), sobreturno: true }).select('id').single();
    assert.equal(sobre.error, null, 'un sobreturno marcado sí');
    await db.from('appointments').delete().in('id', [uno.data.id, sobre.data.id]);
  });

  it('con equipo, el mismo horario sirve para otra persona', async () => {
    const a = await call('POST', '/api/turnos/equipo', { as: dueña, body: { name: 'Ana' } });
    const b = await call('POST', '/api/turnos/equipo', { as: dueña, body: { name: 'Beto', working_hours: { 2: [['09:00', '10:00']] } } });
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
    // Los turnos sin persona (de antes) bloquean a todos: el martes está vacío
    const martes = diaLocal(new Date(`${dia}T15:00:00Z`).getTime() + 86_400_000);
    const t1 = await call('POST', '/api/turnos', { as: vendedor, body: { servicio_id: corte.id, inicio: instante(martes, 9 * 60).toISOString(), nombre: 'Uno' } });
    assert.equal(t1.status, 201);
    assert.ok(t1.body.turno.staff, 'se asigna a alguien libre');
    const t2 = await call('POST', '/api/turnos', { as: vendedor, body: { servicio_id: corte.id, inicio: instante(martes, 9 * 60).toISOString(), nombre: 'Dos' } });
    assert.equal(t2.status, 201, JSON.stringify(t2.body));
    assert.notEqual(t2.body.turno.staff.id, t1.body.turno.staff.id);
    const t3 = await call('POST', '/api/turnos', { as: vendedor, body: { servicio_id: corte.id, inicio: instante(martes, 9 * 60).toISOString(), nombre: 'Tres' } });
    assert.equal(t3.status, 409, 'ya no queda nadie');
    // Beto solo trabaja de 9 a 10: a las 10 solo está Ana
    const libres = await call('GET', `/api/turnos/libres?servicio=${corte.id}&dia=${martes}`, { as: vendedor });
    const diez = libres.body.libres.find((h) => h.hora === '10:00');
    assert.deepEqual(diez.personas, [a.body.persona.id]);
    // Equipo fuera de la cuenta para el resto de los tests
    await db.from('staff_members').update({ active: false }).eq('workspace_id', ws.id);
  });

  it('otra empresa no ve ni toca estos turnos', async () => {
    const r = await call('PATCH', `/api/turnos/${turno.id}`, { as: otra.users[0], body: { estado: 'cancelled' } });
    assert.equal(r.status, 404);
    const l = await call('GET', '/api/turnos', { as: otra.users[0] });
    assert.equal(l.body.turnos.length, 0);
    const s = await call('GET', `/api/turnos/libres?servicio=${corte.id}&dia=${dia}`, { as: otra.users[0] });
    assert.equal(s.status, 404);
  });
});

describe('Hoy para una empresa de turnos', () => {
  it('trae los turnos del día y no calcula oportunidades', async () => {
    const { data: s } = await db.from('services').select('id').eq('workspace_id', ws.id).eq('slug', 'corte-de-pelo').single();
    const ini = new Date(Date.now() + 60_000);
    await db.from('appointments').insert({ workspace_id: ws.id, service_id: s.id, contact_name_snapshot: 'Hoy Mismo', start_at: ini.toISOString(), end_at: new Date(ini.getTime() + 60_000).toISOString(), status: 'pending_confirmation', source: 'web' });
    const r = await call('GET', '/api/hoy', { as: vendedor });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.perfil, { ventas: false, turnos: true, tipo: 'servicios' });
    assert.ok(r.body.turnos.hoy.some((t) => t.contact_name_snapshot === 'Hoy Mismo'));
    assert.ok(r.body.turnos.por_confirmar >= 1);
    assert.match(r.body.turnos.link, /\/reservar\//);
    assert.equal(r.body.oportunidades.atrasadas.length, 0);
    assert.equal(typeof r.body.numeros.turnos_semana, 'number');
  });
});

describe('página pública para sacar turno', () => {
  let token;

  it('muestra la empresa y solo los servicios con turno online', async () => {
    const r = await call('GET', `/api/public/turnos/${ws.slug}`, { headers: ip() });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.servicios.map((s) => s.slug).sort(), ['corte-de-pelo', 'corte-de-pelo-2']);
    assert.equal(r.body.servicios[0].precio !== undefined, true);
    assert.equal(JSON.stringify(r.body).includes('Carla'), false, 'no muestra clientes');
    const nada = await call('GET', '/api/public/turnos/no-existe-esta', { headers: ip() });
    assert.equal(nada.status, 404);
    const oculto = await call('GET', `/api/public/turnos/${ws.slug}/color/libres?dia=${dia}`, { headers: ip() });
    assert.equal(oculto.status, 404);
  });

  it('muestra los días con lugar y los horarios libres', async () => {
    const d = await call('GET', `/api/public/turnos/${ws.slug}/corte-de-pelo-2/dias?desde=${dia}`, { headers: ip() });
    assert.equal(d.status, 200);
    assert.equal(d.body.dias.length, 14);
    assert.equal(d.body.dias[0].dia, dia);
    assert.ok(d.body.dias[0].libres > 0);
    assert.equal(d.body.dias[6].libres, 0, 'el domingo no se atiende');
    const l = await call('GET', `/api/public/turnos/${ws.slug}/corte-de-pelo-2/libres?dia=${dia}`, { headers: ip() });
    assert.ok(l.body.libres.length > 0);
    assert.equal(l.body.libres[0].personas, undefined, 'no dice quién');
  });

  it('saca un turno, avisa al equipo y el cliente lo puede ver y cancelar', async () => {
    const l = await call('GET', `/api/public/turnos/${ws.slug}/corte-de-pelo-2/libres?dia=${dia}`, { headers: ip() });
    const inicio = l.body.libres.at(-1).inicio;
    const trampa = await call('POST', `/api/public/turnos/${ws.slug}/corte-de-pelo-2`, { headers: ip(), body: { inicio, nombre: 'Robot', telefono: '2494000000', sitio: 'spam' } });
    assert.equal(trampa.status, 400, 'la trampa para robots corta');

    const r = await call('POST', `/api/public/turnos/${ws.slug}/corte-de-pelo-2`, { headers: ip(), body: { inicio, nombre: 'Sofía Pérez', telefono: '2494 555123', email: 'sofia@example.com' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.turno.estado, 'confirmed');
    token = r.body.turno.token;
    const { data: t } = await db.from('appointments').select('source, contact_id, contact:contacts(email)').eq('token', token).single();
    assert.equal(t.source, 'web');
    assert.equal(t.contact.email, 'sofia@example.com');
    const { data: aviso } = await db.from('notificaciones').select('titulo').eq('workspace_id', ws.id).eq('tipo', 'turno');
    assert.ok(aviso.some((a) => /Sofía Pérez/.test(a.titulo)));

    const otra = await call('POST', `/api/public/turnos/${ws.slug}/corte-de-pelo-2`, { headers: ip(), body: { inicio, nombre: 'Tarde', telefono: '2494 777777' } });
    assert.equal(otra.status, 409, 'el horario ya no está');

    const ver = await call('GET', `/api/public/turno/${token}`, { headers: ip() });
    assert.equal(ver.status, 200);
    assert.equal(ver.body.turno.nombre, 'Sofía');
    assert.equal(ver.body.turno.puede_cancelar, true);
    assert.equal(ver.body.turno.telefono, undefined);

    const c = await call('POST', `/api/public/turno/${token}/cancelar`, { headers: ip() });
    assert.equal(c.status, 200);
    const de_nuevo = await call('POST', `/api/public/turno/${token}/cancelar`, { headers: ip() });
    assert.equal(de_nuevo.status, 409);
    const libre = await call('GET', `/api/public/turnos/${ws.slug}/corte-de-pelo-2/libres?dia=${dia}`, { headers: ip() });
    assert.ok(libre.body.libres.some((h) => h.inicio === inicio), 'el horario vuelve a estar libre');
  });

  it('respeta la anticipación y los días hacia adelante', async () => {
    const lejos = diaLocal(Date.now() + 60 * 86_400_000);
    const r = await call('GET', `/api/public/turnos/${ws.slug}/corte-de-pelo-2/libres?dia=${lejos}`, { headers: ip() });
    assert.equal(r.body.libres.length, 0);
  });

  it('corta a quien pide demasiado y no abre empresas suspendidas', async () => {
    const mismo = ip();
    const l = await call('GET', `/api/public/turnos/${ws.slug}/corte-de-pelo-2/libres?dia=${dia}`, { headers: mismo });
    let ultimo;
    // 12 pedidos cada 10 minutos por IP (Bloque 17 bis: alcanza para anotarse a varias clases)
    for (let i = 0; i < 13; i++) {
      ultimo = await call('POST', `/api/public/turnos/${ws.slug}/corte-de-pelo-2`, { headers: mismo, body: { inicio: l.body.libres[0].inicio, nombre: 'X', telefono: `24940000${i}0` } });
    }
    assert.equal(ultimo.status, 429);

    await db.from('workspaces').update({ suspendida_at: new Date().toISOString() }).eq('id', ws.id);
    const s = await call('GET', `/api/public/turnos/${ws.slug}`, { headers: ip() });
    assert.equal(s.status, 404);
    await db.from('workspaces').update({ suspendida_at: null }).eq('id', ws.id);
  });
});
