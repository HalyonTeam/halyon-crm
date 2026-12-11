// Bloque 12 de la etapa 4 · Rubro Turnos y reservas.
//  T1 Tipos de negocio: turnos de a uno, clases con cupo y gastronomía.
//  T2 Reserva de mesas: el salón, la mesa más justa, sin pisarse, página pública.
//  T4 Fidelización: la tarjeta suma con cada visita y se canjea; gift cards.
//  T5 Qué le gusta a cada cliente: el historial sugiere, la persona confirma.
//  T6 Reservar por WhatsApp (simulado): servicio → profesional → día →
//     horario → confirmar; en gastronomía, mesa; en clases, anotarse.
//  T7 Todo se configura dentro de Turnos (con el permiso de esa sección).
// Con pruebas de permisos (dueño, ventas, solo lectura) y de aislamiento
// entre empresas. IA, WhatsApp, Google y mail simulados: no sale nada.
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.GOOGLE_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const { diaDeLaSemana, diaLocal, instante } = await import('../src/services/turnos.js');
const { cadaCuanto, haceCuanto, preferenciasParaElBot, sugerir } = await import('../src/services/preferencias.js');
const { limpiarCodigo } = await import('../src/services/fidelidad.js');
const { diaDicho, herramientasPara, personasDichas, resumenDeLoHecho } = await import('../src/services/bot.js');
const { perfilDe } = await import('../src/services/plantillas.js');
const { casosPara } = await import('../src/services/laboratorio.js');

const SECRETO = process.env.ZERNIO_WEBHOOK_SECRET;
const DIA_MS = 86_400_000;
const TODOS = [['08:00', '20:00']];
const SIEMPRE = { 0: TODOS, 1: TODOS, 2: TODOS, 3: TODOS, 4: TODOS, 5: TODOS, 6: TODOS };
/** Un día por venir (en Argentina), a N días de hoy. */
const enDias = (n) => diaLocal(new Date(Date.now() + n * DIA_MS));
const a = (dia, hhmm) => instante(dia, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))).toISOString();

let pelu; // turnos de a uno (peluquería)
let yoga; // clases con cupo
let resto; // gastronomía
let otra; // otra empresa, para el aislamiento
let otroResto;

const empresa = (nombre, tipo, members = [{ role: 'owner' }], fidelidad = null) =>
  createWorkspace({
    name: nombre,
    members,
    extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', ai_features_enabled: true, config: { turnos: { tipo, horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0 }, ...(fidelidad ? { fidelidad } : {}) } },
  });

before(async () => {
  pelu = await empresa('Pelu B12', 'servicios', [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Recepción' }, { role: 'viewer', name: 'Lectura' }]);
  yoga = await empresa('Yoga B12', 'clases');
  resto = await empresa('Resto B12', 'gastronomia', [{ role: 'owner', name: 'Dueño' }, { role: 'vendedor', name: 'Moza' }, { role: 'viewer', name: 'Lectura' }]);
  otra = await empresa('Otra pelu B12', 'servicios', [{ role: 'owner' }], { activa: true, meta: 3 });
  otroResto = await empresa('Otro resto B12', 'gastronomia');
});

after(async () => {
  for (const w of [pelu, yoga, resto, otra, otroResto].filter(Boolean)) {
    for (const t of ['trabajos', 'gift_cards', 'fidelidad_tarjetas', 'appointments', 'reservations', 'resources', 'services', 'staff_members', 'ai_settings', 'conversaciones', 'cuentas_canal', 'notificaciones', 'actividad']) {
      await db.from(t).delete().eq('workspace_id', w.id);
    }
  }
  await cleanup();
  await stopApi();
});

const contactoDe = async (w, nombre, telefono = null) => {
  const { data, error } = await db.from('contacts').insert({ workspace_id: w.id, name: nombre, phone: telefono }).select('id, name, phone').single();
  if (error) throw error;
  return data;
};

// ═════════════════════════════════════════════════════════════════════════
describe('T1 · tipos de negocio', () => {
  it('el tipo se ve en Configurar turnos; ventas no lo cambia, uno inventado no entra y, ya elegido, lo cambia Halyon (Bloque 15)', async () => {
    const ver = await call('GET', '/api/turnos/config', { as: pelu.users[0] });
    assert.equal(ver.status, 200, JSON.stringify(ver.body));
    assert.equal(ver.body.config.tipo, 'servicios');
    assert.equal((await call('PUT', '/api/turnos/config', { as: pelu.users[1], body: { tipo: 'clases' } })).status, 403);
    assert.equal((await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { tipo: 'consultorio' } })).status, 400);
    const c = await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { tipo: 'clases' } });
    assert.equal(c.status, 409, JSON.stringify(c.body));
    assert.equal(c.body.code, 'tipo_fijo');
    // La página pública también lo sabe, para mostrar la pantalla que corresponde
    const pub = await call('GET', `/api/public/turnos/${resto.slug}`);
    assert.equal(pub.body.tipo, 'gastronomia');
  });

  it('el agente tiene las herramientas de su tipo de negocio', () => {
    const base = { plantillas: ['turnos'] };
    const nombres = (tipo) => herramientasPara(perfilDe({ ...base, config: { turnos: { tipo } } })).map((h) => h.function.name);
    assert.deepEqual(nombres('servicios'), ['registrar_datos', 'turnos_libres', 'sacar_turno', 'mis_turnos', 'mover_turno', 'cancelar_turno', 'pasar_a_persona']);
    // Bloque 17 bis (CL1): en clases, además, lo de las clases fijas (solo mira)
    assert.deepEqual(nombres('clases'), ['registrar_datos', 'turnos_libres', 'sacar_turno', 'mis_turnos', 'mover_turno', 'cancelar_turno', 'mis_clases_fijas', 'lugares_fijos', 'pasar_a_persona']);
    assert.deepEqual(nombres('gastronomia'), ['registrar_datos', 'mesas_libres', 'reservar_mesa', 'mis_reservas', 'cancelar_reserva', 'pasar_a_persona']);
    assert.ok(casosPara('turnos', 'gastronomia').some((c) => /mesa/.test(c.cliente.join(' '))), 'el laboratorio prueba con clientes de un restaurante');
    assert.ok(casosPara('turnos', 'clases').some((c) => /clase/.test(c.cliente.join(' '))));
    assert.ok(casosPara('turnos').some((c) => /turno/.test(c.cliente.join(' '))));
  });
});

describe('T1 · clases con cupo', () => {
  const dia = enDias(3);
  let clase;
  let masaje;
  let ana;

  before(async () => {
    const dueña = yoga.users[0];
    const c = await call('POST', '/api/turnos/servicios', { as: dueña, body: { name: 'Yoga', duration_minutes: 60, cupo: 3, horarios_fijos: { [diaDeLaSemana(dia)]: ['18:00', '09:00'] } } });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    clase = c.body.servicio;
    const m = await call('POST', '/api/turnos/servicios', { as: dueña, body: { name: 'Masaje', duration_minutes: 60 } });
    assert.equal(m.status, 201, JSON.stringify(m.body));
    masaje = m.body.servicio;
    ana = await contactoDe(yoga, 'Ana Yoga', '+5492494800001');
  });

  it('la clase guarda su cupo y sus horas; un cupo inválido no entra', async () => {
    assert.equal(clase.cupo, 3);
    assert.deepEqual(clase.horarios_fijos[diaDeLaSemana(dia)], ['09:00', '18:00'], 'ordenadas');
    assert.equal(masaje.cupo, null);
    assert.equal((await call('POST', '/api/turnos/servicios', { as: yoga.users[0], body: { name: 'Mal', duration_minutes: 60, cupo: 0 } })).status, 400);
    assert.equal((await call('POST', '/api/turnos/servicios', { as: yoga.users[0], body: { name: 'Mal', duration_minutes: 60, horarios_fijos: { 1: ['25:00'] } } })).status, 400);
    // Un cupo de 1 es un turno común
    const uno = await call('PATCH', `/api/turnos/servicios/${masaje.id}`, { as: yoga.users[0], body: { cupo: 1 } });
    assert.equal(uno.body.servicio.cupo, null);
  });

  it('se ofrece solo en sus horas, con los lugares que quedan', async () => {
    const r = await call('GET', `/api/turnos/libres?servicio=${clase.id}&dia=${dia}`, { as: yoga.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.libres.map((h) => [h.hora, h.lugares, h.cupo]), [['09:00', 3, 3], ['18:00', 3, 3]]);
    const otroDia = await call('GET', `/api/turnos/libres?servicio=${clase.id}&dia=${enDias(4)}`, { as: yoga.users[0] });
    assert.deepEqual(otroDia.body.libres, [], 'ese día no se da');
  });

  it('se anotan hasta llenar el cupo; la misma persona no se anota dos veces', async () => {
    const inicio = a(dia, '18:00');
    const uno = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio, contacto_id: ana.id } });
    assert.equal(uno.status, 201, JSON.stringify(uno.body));
    assert.equal(uno.body.turno.staff_member_id, null);
    const repetida = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio, contacto_id: ana.id } });
    assert.equal(repetida.status, 409, JSON.stringify(repetida.body));
    assert.equal(repetida.body.code, 'ya_anotado');
    for (const nombre of ['Beto Yoga', 'Caro Yoga']) {
      const r = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio, nombre } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }
    const lleno = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio, nombre: 'Dani Yoga' } });
    assert.equal(lleno.status, 409, JSON.stringify(lleno.body));
    assert.match(lleno.body.error, /clase/);
    const libres = await call('GET', `/api/turnos/libres?servicio=${clase.id}&dia=${dia}`, { as: yoga.users[0] });
    assert.deepEqual(libres.body.libres.map((h) => h.hora), ['09:00'], 'la de las 18 ya no se ofrece');
    // A propósito (sobrecupo) sí, como el sobreturno
    const forzada = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio, nombre: 'Dani Yoga', forzar: true } });
    assert.equal(forzada.status, 201, JSON.stringify(forzada.body));
  });

  it('dos pedidos a la vez por el último lugar: entra uno solo', async () => {
    const inicio = a(dia, '09:00');
    for (const nombre of ['Uno', 'Dos']) {
      assert.equal((await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio, nombre } })).status, 201);
    }
    const juntos = await Promise.all(['Tres', 'Cuatro'].map((nombre) => call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio, nombre } })));
    assert.deepEqual(juntos.map((r) => r.status).sort(), [201, 409], JSON.stringify(juntos.map((r) => r.body)));
    const { count } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('workspace_id', yoga.id).eq('service_id', clase.id).eq('start_at', inicio).eq('sobreturno', false);
    assert.equal(count, 3, 'nunca más que el cupo');
  });

  it('la clase no le saca lugar a los turnos de a uno, ni al revés', async () => {
    const inicio = a(dia, '18:00');
    const libres = await call('GET', `/api/turnos/libres?servicio=${masaje.id}&dia=${dia}`, { as: yoga.users[0] });
    assert.ok(libres.body.libres.some((h) => h.hora === '18:00'), 'el masaje de las 18 sigue libre aunque la clase esté llena');
    const m = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: masaje.id, inicio, nombre: 'Masajeada' } });
    assert.equal(m.status, 201, JSON.stringify(m.body));
    const otro = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: masaje.id, inicio, nombre: 'Otra' } });
    assert.equal(otro.status, 409, 'el turno de a uno sí se pisa con otro turno de a uno');
    // Y a la otra clase del día todavía se puede anotar gente
    const dia2 = enDias(10);
    await call('PATCH', `/api/turnos/servicios/${clase.id}`, { as: yoga.users[0], body: { horarios_fijos: { [diaDeLaSemana(dia)]: ['09:00', '18:00'], [diaDeLaSemana(dia2)]: ['10:00'] } } });
    await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: masaje.id, inicio: a(dia2, '10:00'), nombre: 'Masaje de las 10' } });
    const c = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio: a(dia2, '10:00'), nombre: 'A la clase' } });
    assert.equal(c.status, 201, JSON.stringify(c.body));
  });

  it('a una clase que ya empezó la anota quien atiende; por la página pública no se ofrece', async () => {
    // Una clase de una hora que arrancó hace 10 minutos
    const empezo = new Date(Date.now() - 10 * 60_000);
    const hoy = diaLocal(empezo);
    const hhmm = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(empezo);
    const inicio = a(hoy, hhmm);
    const c = await call('POST', '/api/turnos/servicios', { as: yoga.users[0], body: { name: 'Funcional', duration_minutes: 60, cupo: 2, horarios_fijos: { [diaDeLaSemana(hoy)]: [hhmm] } } });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    const enCurso = c.body.servicio;
    const libres = await call('GET', `/api/turnos/libres?servicio=${enCurso.id}&dia=${hoy}`, { as: yoga.users[0] });
    assert.deepEqual(libres.body.libres.map((h) => [h.inicio, h.lugares]), [[inicio, 2]], 'en el panel se ofrece mientras no termine');
    const llego = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: enCurso.id, inicio, nombre: 'Llegó sobre la hora' } });
    assert.equal(llego.status, 201, JSON.stringify(llego.body));
    const publica = await call('GET', `/api/public/turnos/${yoga.slug}/${enCurso.slug}/libres?dia=${hoy}`);
    assert.equal(publica.status, 200, JSON.stringify(publica.body));
    assert.ok(!publica.body.libres.some((h) => h.inicio === inicio), 'por la página pública no se anota a una clase empezada');
    // La que ya terminó no se ofrece a nadie
    const termino = new Date(Date.now() - 90 * 60_000);
    if (diaLocal(termino) === hoy) {
      const vieja = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(termino);
      await call('PATCH', `/api/turnos/servicios/${enCurso.id}`, { as: yoga.users[0], body: { horarios_fijos: { [diaDeLaSemana(hoy)]: [vieja] } } });
      const pasada = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: enCurso.id, inicio: a(hoy, vieja), nombre: 'Tarde' } });
      assert.equal(pasada.status, 409, JSON.stringify(pasada.body));
    }
    await call('DELETE', `/api/turnos/servicios/${enCurso.id}`, { as: yoga.users[0] });
  });

  it('la pantalla de clases muestra cada clase con su cupo y sus anotados', async () => {
    const r = await call('GET', `/api/turnos/clases?dia=${dia}`, { as: yoga.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const de18 = r.body.clases.find((c) => c.hora === '18:00');
    assert.equal(de18.nombre, 'Yoga');
    assert.equal(de18.cupo, 3);
    assert.equal(de18.lugares, 0);
    assert.equal(de18.turnos.length, 4, 'tres del cupo y uno de sobrecupo');
    assert.equal((await call('GET', '/api/turnos/clases', { as: yoga.users[0] })).status, 400);
  });

  it('en la página pública se ven los lugares y una persona se anota', async () => {
    const dia2 = enDias(10);
    const pub = await call('GET', `/api/public/turnos/${yoga.slug}`);
    assert.equal(pub.status, 200, JSON.stringify(pub.body));
    assert.equal(pub.body.servicios.find((s) => s.nombre === 'Yoga').cupo, 3);
    const libres = await call('GET', `/api/public/turnos/${yoga.slug}/yoga/libres?dia=${dia2}`);
    assert.deepEqual(libres.body.libres.map((h) => [h.hora, h.lugares]), [['10:00', 2]]);
    const r = await call('POST', `/api/public/turnos/${yoga.slug}/yoga`, { body: { inicio: a(dia2, '10:00'), nombre: 'Elena Pública', telefono: '2494 80-0002' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const otraVez = await call('POST', `/api/public/turnos/${yoga.slug}/yoga`, { body: { inicio: a(dia2, '10:00'), nombre: 'Elena Pública', telefono: '2494 80-0002' } });
    assert.equal(otraVez.status, 409);
    assert.match(otraVez.body.error, /Ya estás anotad/);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T2 · reserva de mesas', () => {
  const dia = enDias(4);
  const mesas = {};
  let reservaDeDos;

  it('solo un negocio de gastronomía tiene salón', async () => {
    const r = await call('GET', '/api/turnos/salon', { as: pelu.users[0] });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal((await call('POST', '/api/turnos/salon/reservas', { as: pelu.users[0], body: { inicio: a(dia, '21:00'), personas: 2, nombre: 'X' } })).status, 403);
    assert.equal((await call('GET', `/api/public/mesas/${pelu.slug}/libres?dia=${dia}&personas=2`)).status, 404);
  });

  it('las mesas las carga el dueño (ventas no), con su capacidad y su zona', async () => {
    const [dueño, moza] = resto.users;
    assert.equal((await call('POST', '/api/turnos/salon/mesas', { as: moza, body: { nombre: 'Mesa 1', capacidad: 2 } })).status, 403);
    assert.equal((await call('POST', '/api/turnos/salon/mesas', { as: dueño, body: { nombre: 'Mesa 1', capacidad: 0 } })).status, 400);
    for (const [nombre, capacidad, zona] of [['Mesa 1', 2, 'Salón'], ['Mesa 2', 4, 'Salón'], ['Mesa 3', 6, 'Vereda']]) {
      const r = await call('POST', '/api/turnos/salon/mesas', { as: dueño, body: { nombre, capacidad, zona } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      mesas[nombre] = r.body.mesa;
    }
    const salon = await call('GET', `/api/turnos/salon?dia=${dia}`, { as: moza });
    assert.equal(salon.status, 200, JSON.stringify(salon.body));
    assert.deepEqual(salon.body.zonas, ['Salón', 'Vereda']);
    assert.deepEqual(salon.body.mesas.map((m) => [m.nombre, m.capacidad, m.zona]), [['Mesa 1', 2, 'Salón'], ['Mesa 2', 4, 'Salón'], ['Mesa 3', 6, 'Vereda']]);
    assert.equal(salon.body.config.duracion_reserva, 120);
    const c = await call('PATCH', `/api/turnos/salon/mesas/${mesas['Mesa 3'].id}`, { as: dueño, body: { zona: 'Patio' } });
    assert.equal(c.body.mesa.zona, 'Patio');
  });

  it('CV-28: las reservas de un cliente, para la ficha de la charla (solo las suyas y de su empresa)', async () => {
    const moza = resto.users[1];
    const r = await call('POST', '/api/turnos/salon/reservas', { as: moza, body: { inicio: a(dia, '20:00'), personas: 3, nombre: 'Clienta Ficha', telefono: '2494 81-0099' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const contacto = r.body.reserva.contacto_id;
    assert.ok(contacto, 'la reserva queda unida a un contacto');
    const l = await call('GET', `/api/turnos/salon/reservas?contacto=${contacto}`, { as: moza });
    assert.equal(l.status, 200, JSON.stringify(l.body));
    assert.deepEqual(l.body.reservas.map((x) => x.id), [r.body.reserva.id]);
    assert.equal(l.body.reservas[0].personas, 3);
    // De otra empresa no ve nada
    const ajeno = await call('GET', `/api/turnos/salon/reservas?contacto=${contacto}`, { as: otroResto.users[0] });
    assert.deepEqual(ajeno.body.reservas, []);
    assert.equal((await call('GET', '/api/turnos/salon/reservas?contacto=x', { as: moza })).status, 400);
    await call('DELETE', `/api/turnos/salon/reservas/${r.body.reserva.id}`, { as: resto.users[0] });
  });

  it('reservar toma la mesa más justa y no pisa a nadie', async () => {
    const moza = resto.users[1];
    const inicio = a(dia, '13:00');
    const dos = await call('POST', '/api/turnos/salon/reservas', { as: moza, body: { inicio, personas: 2, nombre: 'Juan Dos', telefono: '2494 81-0001' } });
    assert.equal(dos.status, 201, JSON.stringify(dos.body));
    assert.equal(dos.body.reserva.mesa.nombre, 'Mesa 1');
    assert.match(dos.body.reserva.token, /^[A-Za-z0-9_-]{12,}$/);
    reservaDeDos = dos.body.reserva;
    const otrosDos = await call('POST', '/api/turnos/salon/reservas', { as: moza, body: { inicio, personas: 2, nombre: 'Otros Dos' } });
    assert.equal(otrosDos.body.reserva.mesa.nombre, 'Mesa 2', 'la de dos ya está tomada: va a la de cuatro');
    const cinco = await call('POST', '/api/turnos/salon/reservas', { as: moza, body: { inicio, personas: 5, nombre: 'Los Cinco' } });
    assert.equal(cinco.body.reserva.mesa.nombre, 'Mesa 3');
    const sinLugar = await call('POST', '/api/turnos/salon/reservas', { as: moza, body: { inicio, personas: 2, nombre: 'Sin lugar' } });
    assert.equal(sinLugar.status, 409, JSON.stringify(sinLugar.body));
    assert.equal(sinLugar.body.code, 'ocupado');
    const muchos = await call('POST', '/api/turnos/salon/reservas', { as: moza, body: { inicio: a(dia, '18:00'), personas: 12, nombre: 'Muchos' } });
    assert.equal(muchos.status, 409);
    assert.match(muchos.body.error, /tantas personas/);
    // La mesa se guarda dos horas: a las 14 sigue ocupada, a las 15 ya no
    const alas14 = await call('GET', `/api/turnos/salon/libres?dia=${dia}&hora=14:00&personas=2`, { as: moza });
    assert.deepEqual(alas14.body.mesas, []);
    const alas15 = await call('GET', `/api/turnos/salon/libres?dia=${dia}&hora=15:00&personas=2`, { as: moza });
    assert.deepEqual(alas15.body.mesas.map((m) => m.nombre), ['Mesa 1', 'Mesa 2', 'Mesa 3']);
    const horarios = await call('GET', `/api/turnos/salon/libres?dia=${dia}&personas=2`, { as: moza });
    assert.ok(!horarios.body.horarios.some((h) => ['12:00', '13:00', '14:00'].includes(h.hora)), 'los horarios que chocan no se ofrecen');
    assert.ok(horarios.body.horarios.some((h) => h.hora === '15:00'));
  });

  it('una mesa elegida a mano que está reservada, o donde no entran, se rechaza', async () => {
    const moza = resto.users[1];
    const ocupada = await call('POST', '/api/turnos/salon/reservas', { as: moza, body: { inicio: a(dia, '14:00'), personas: 2, mesa_id: mesas['Mesa 1'].id, nombre: 'Encima' } });
    assert.equal(ocupada.status, 409, JSON.stringify(ocupada.body));
    assert.equal(ocupada.body.code, 'ocupado');
    const noEntran = await call('POST', '/api/turnos/salon/reservas', { as: moza, body: { inicio: a(dia, '18:00'), personas: 3, mesa_id: mesas['Mesa 1'].id, nombre: 'Tres' } });
    assert.equal(noEntran.status, 409);
    assert.equal(noEntran.body.code, 'no_entran');
  });

  it('la base no deja dos reservas vivas de la misma mesa, aunque entren juntas', async () => {
    const moza = resto.users[1];
    const inicio = a(dia, '18:00');
    const juntas = await Promise.all(['Una', 'Otra'].map((nombre) => call('POST', '/api/turnos/salon/reservas', { as: moza, body: { inicio, personas: 6, nombre } })));
    assert.deepEqual(juntas.map((r) => r.status).sort(), [201, 409], JSON.stringify(juntas.map((r) => r.body)));
    const directo = await db.from('reservations').insert({ workspace_id: resto.id, resource_id: mesas['Mesa 3'].id, start_at: a(dia, '19:00'), end_at: a(dia, '20:00'), status: 'confirmed', guests: 2 });
    assert.equal(directo.error?.code, '23P01', 'choca con la de las 18 a las 20');
    // Una cancelada no ocupa
    const cancelada = await db.from('reservations').insert({ workspace_id: resto.id, resource_id: mesas['Mesa 3'].id, start_at: a(dia, '19:00'), end_at: a(dia, '20:00'), status: 'cancelled', guests: 2 });
    assert.equal(cancelada.error, null);
  });

  it('solo lectura no reserva; se marca llegada, se mueve y se atiende', async () => {
    const [, moza, lectura] = resto.users;
    assert.equal((await call('POST', '/api/turnos/salon/reservas', { as: lectura, body: { inicio: a(dia, '18:00'), personas: 2, nombre: 'No' } })).status, 403);
    assert.equal((await call('PATCH', `/api/turnos/salon/reservas/${reservaDeDos.id}`, { as: lectura, body: { estado: 'cancelled' } })).status, 403);
    assert.equal((await call('GET', `/api/turnos/salon?dia=${dia}`, { as: lectura })).status, 200, 'mirar sí');
    const llego = await call('PATCH', `/api/turnos/salon/reservas/${reservaDeDos.id}`, { as: moza, body: { estado: 'in_progress' } });
    assert.equal(llego.status, 200, JSON.stringify(llego.body));
    assert.equal(llego.body.reserva.estado, 'in_progress');
    const aOcupada = await call('PATCH', `/api/turnos/salon/reservas/${reservaDeDos.id}`, { as: moza, body: { mesa_id: mesas['Mesa 2'].id } });
    assert.equal(aOcupada.status, 409, JSON.stringify(aOcupada.body));
    const masTarde = await call('PATCH', `/api/turnos/salon/reservas/${reservaDeDos.id}`, { as: moza, body: { inicio: a(dia, '15:00'), personas: 4, mesa_id: mesas['Mesa 2'].id } });
    assert.equal(masTarde.status, 200, JSON.stringify(masTarde.body));
    assert.equal(masTarde.body.reserva.mesa.nombre, 'Mesa 2');
    assert.equal(masTarde.body.reserva.personas, 4);
    assert.equal((await call('PATCH', `/api/turnos/salon/reservas/${reservaDeDos.id}`, { as: moza, body: { estado: 'inventado' } })).status, 400);
  });

  it('no se borra una mesa con reservas por venir', async () => {
    const r = await call('DELETE', `/api/turnos/salon/mesas/${mesas['Mesa 3'].id}`, { as: resto.users[0] });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'con_reservas');
    const nueva = await call('POST', '/api/turnos/salon/mesas', { as: resto.users[0], body: { nombre: 'Barra', capacidad: 1 } });
    assert.equal((await call('DELETE', `/api/turnos/salon/mesas/${nueva.body.mesa.id}`, { as: resto.users[0] })).status, 200);
  });

  it('otra empresa no ve ni toca las mesas ni las reservas', async () => {
    const ajeno = otroResto.users[0];
    const salon = await call('GET', `/api/turnos/salon?dia=${dia}`, { as: ajeno });
    assert.equal(salon.status, 200);
    assert.deepEqual(salon.body.mesas, []);
    assert.deepEqual(salon.body.reservas, []);
    assert.equal((await call('PATCH', `/api/turnos/salon/mesas/${mesas['Mesa 1'].id}`, { as: ajeno, body: { nombre: 'Mía' } })).status, 404);
    assert.equal((await call('DELETE', `/api/turnos/salon/mesas/${mesas['Mesa 1'].id}`, { as: ajeno })).status, 404);
    assert.equal((await call('PATCH', `/api/turnos/salon/reservas/${reservaDeDos.id}`, { as: ajeno, body: { estado: 'cancelled' } })).status, 404);
    assert.equal((await call('DELETE', `/api/turnos/salon/reservas/${reservaDeDos.id}`, { as: ajeno })).status, 404);
    // Con mesas propias, tampoco puede reservar en una mesa ajena ni a nombre de un contacto ajeno
    await call('POST', '/api/turnos/salon/mesas', { as: ajeno, body: { nombre: 'Propia', capacidad: 4 } });
    assert.equal((await call('POST', '/api/turnos/salon/reservas', { as: ajeno, body: { inicio: a(dia, '18:00'), personas: 2, mesa_id: mesas['Mesa 1'].id, nombre: 'X' } })).status, 404);
    assert.equal((await call('POST', '/api/turnos/salon/reservas', { as: ajeno, body: { inicio: a(dia, '18:00'), personas: 2, contacto_id: reservaDeDos.contacto_id } })).status, 404);
    const { data } = await db.from('reservations').select('status, resource_id').eq('id', reservaDeDos.id).single();
    assert.equal(data.status, 'in_progress', 'quedó como estaba');
    // La base tampoco: una reserva de una empresa no apunta a la mesa de otra
    const cruzada = await db.from('reservations').insert({ workspace_id: otroResto.id, resource_id: mesas['Mesa 1'].id, start_at: a(enDias(20), '12:00'), end_at: a(enDias(20), '13:00'), status: 'confirmed' });
    assert.match(cruzada.error?.message ?? '', /otra empresa/);
  });

  it('desde la página pública se reserva una mesa y se cancela con el link', async () => {
    const dia2 = enDias(6);
    // El nombre que escribe alguien de afuera va a parar al aviso del equipo: no lleva links
    for (const nombre of ['Ganaste un premio www.premios-ya.com', 'Entrá a https://malo.test/x', 'promo.click']) {
      const conLink = await call('POST', `/api/public/mesas/${resto.slug}`, { body: { inicio: a(dia2, '13:00'), personas: 2, nombre, telefono: '2494 80-0099' } });
      assert.equal(conLink.status, 400, `${nombre}: ${JSON.stringify(conLink.body)}`);
    }
    const turnoConLink = await call('POST', `/api/public/turnos/${yoga.slug}/yoga`, { body: { inicio: a(enDias(10), '10:00'), nombre: 'Mirá www.algo.com', telefono: '2494 80-0098' } });
    assert.equal(turnoConLink.status, 400, JSON.stringify(turnoConLink.body));
    const libres = await call('GET', `/api/public/mesas/${resto.slug}/libres?dia=${dia2}&personas=4`);
    assert.equal(libres.status, 200, JSON.stringify(libres.body));
    assert.ok(libres.body.libres.some((h) => h.hora === '13:00'));
    assert.equal(libres.body.hasta, 6, 'hasta cuántos entran en la mesa más grande');
    assert.ok(!('mesas' in libres.body.libres[0]), 'afuera no se cuenta cuántas mesas quedan');
    const robot = await call('POST', `/api/public/mesas/${resto.slug}`, { body: { inicio: a(dia2, '13:00'), personas: 4, nombre: 'Robot', telefono: '2494810002', sitio: 'http://spam' } });
    assert.equal(robot.status, 400);
    const r = await call('POST', `/api/public/mesas/${resto.slug}`, { body: { inicio: a(dia2, '13:00'), personas: 4, nombre: 'Familia Pública', telefono: '2494 81-0003', notas: 'Cumpleaños' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.reserva.estado, 'confirmed');
    const fuera = await call('POST', `/api/public/mesas/${resto.slug}`, { body: { inicio: a(dia2, '03:00'), personas: 2, nombre: 'Trasnochado', telefono: '2494 81-0004' } });
    assert.equal(fuera.status, 409, 'fuera del horario de atención no se reserva');
    const ver = await call('GET', `/api/public/reserva/${r.body.reserva.token}`);
    assert.equal(ver.status, 200, JSON.stringify(ver.body));
    assert.equal(ver.body.reserva.personas, 4);
    assert.equal(ver.body.reserva.nombre, 'Familia', 'solo el nombre de pila');
    assert.equal(ver.body.reserva.puede_cancelar, true);
    assert.ok(!JSON.stringify(ver.body).includes('81-0003') && !JSON.stringify(ver.body).includes('2494810003'), 'sin el teléfono');
    const { data: avisos } = await db.from('notificaciones').select('titulo').eq('workspace_id', resto.id).eq('tipo', 'turno');
    assert.ok(avisos.some((x) => /Reserva nueva: Familia Pública/.test(x.titulo)), 'el equipo se entera');
    const c = await call('POST', `/api/public/reserva/${r.body.reserva.token}/cancelar`);
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal((await call('POST', `/api/public/reserva/${r.body.reserva.token}/cancelar`)).status, 409, 'dos veces no');
    assert.equal((await call('GET', '/api/public/reserva/no-existe-este-token')).status, 404);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T4 · fidelización', () => {
  const dia = enDias(5);
  let corte;
  let clienta;
  let turno;

  before(async () => {
    const s = await call('POST', '/api/turnos/servicios', { as: pelu.users[0], body: { name: 'Corte', duration_minutes: 30, price: 9000 } });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    corte = s.body.servicio;
    clienta = await contactoDe(pelu, 'Lucía Fernández', '+5492494820001');
  });

  it('arranca apagada; la prende el dueño (ventas no) y elige cómo suma y el premio', async () => {
    const [dueña, recepcion] = pelu.users;
    const ver = await call('GET', '/api/turnos/fidelidad', { as: recepcion });
    assert.equal(ver.status, 200, JSON.stringify(ver.body));
    assert.equal(ver.body.config.activa, false);
    const apagada = await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/sumar`, { as: recepcion, body: {} });
    assert.equal(apagada.status, 409);
    assert.equal(apagada.body.code, 'apagada');
    assert.equal((await call('PUT', '/api/turnos/fidelidad/config', { as: recepcion, body: { activa: true } })).status, 403);
    assert.equal((await call('PUT', '/api/turnos/fidelidad/config', { as: dueña, body: { activa: true, tipo: 'sellos', meta: 40 } })).status, 400, 'una tarjeta de sellos tiene hasta 30');
    const r = await call('PUT', '/api/turnos/fidelidad/config', { as: dueña, body: { activa: true, tipo: 'sellos', meta: 3, premio: 'Un corte gratis' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.config, { activa: true, tipo: 'sellos', por_visita: 1, meta: 3, premio: 'Un corte gratis', gift_cards: true, avisar: true });
  });

  it('un turno atendido suma un sello, y una sola vez', async () => {
    const recepcion = pelu.users[1];
    const t = await call('POST', '/api/turnos', { as: recepcion, body: { servicio_id: corte.id, inicio: a(dia, '10:00'), contacto_id: clienta.id } });
    assert.equal(t.status, 201, JSON.stringify(t.body));
    turno = t.body.turno;
    const atendido = await call('PATCH', `/api/turnos/${turno.id}`, { as: recepcion, body: { estado: 'completed' } });
    assert.equal(atendido.status, 200, JSON.stringify(atendido.body));
    // Bloque 15: también dice si se le avisó al cliente (acá no tiene WhatsApp conectado)
    const { aviso: _a1, ...t1 } = atendido.body.tarjeta;
    assert.deepEqual(t1, { saldo: 1, sumo: 1, premio_listo: false });
    // Marcarlo "vino" dos veces no suma dos veces
    const dos = await call('PATCH', `/api/turnos/${turno.id}`, { as: recepcion, body: { estado: 'completed' } });
    assert.equal(dos.body.tarjeta, undefined);
    // AU-62 (Bloque 17 bis): si se desmarca, se corrige (descuenta); si se vuelve a marcar, suma de nuevo (una vez)
    const desmarca = await call('PATCH', `/api/turnos/${turno.id}`, { as: recepcion, body: { estado: 'confirmed', forzar: true } });
    assert.equal(desmarca.body.correccion.descontado, 1);
    const otraVez = await call('PATCH', `/api/turnos/${turno.id}`, { as: recepcion, body: { estado: 'completed' } });
    assert.equal(otraVez.status, 200, JSON.stringify(otraVez.body));
    assert.equal(otraVez.body.tarjeta.saldo, 1);
    const c = await call('GET', `/api/turnos/fidelidad/cliente/${clienta.id}`, { as: recepcion });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.tarjeta.saldo, 1);
    assert.equal(c.body.tarjeta.faltan, 2);
    assert.deepEqual(c.body.movimientos.map((m) => [m.tipo, !!m.anulado]), [['visita', false], ['correccion', false], ['visita', true]]);
    assert.match(c.body.tarjeta.link, /\/tarjeta\/[a-f0-9]{32}$/);
  });

  it('se suma a mano y se canjea cuando llega al premio', async () => {
    const recepcion = pelu.users[1];
    const antes = await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/canjear`, { as: recepcion });
    assert.equal(antes.status, 409, JSON.stringify(antes.body));
    assert.equal(antes.body.code, 'no_alcanza');
    assert.match(antes.body.error, /faltan 2 sellos/);
    await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/sumar`, { as: recepcion, body: {} });
    const lista = await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/sumar`, { as: recepcion, body: { motivo: 'Trajo a una amiga' } });
    assert.equal(lista.status, 200, JSON.stringify(lista.body));
    assert.equal(lista.body.tarjeta.saldo, 3);
    assert.equal(lista.body.tarjeta.premio_listo, true);
    const resumen = await call('GET', '/api/turnos/fidelidad', { as: recepcion });
    assert.equal(resumen.body.resumen.con_premio, 1);
    assert.equal(resumen.body.tarjetas[0].cliente.nombre, 'Lucía Fernández');
    const canje = await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/canjear`, { as: recepcion });
    assert.equal(canje.status, 200, JSON.stringify(canje.body));
    assert.equal(canje.body.premio, 'Un corte gratis');
    assert.equal(canje.body.tarjeta.saldo, 0);
    assert.equal(canje.body.tarjeta.canjes, 1);
    assert.equal(canje.body.tarjeta.ganado, 3, 'lo ganado no baja con el canje');
  });

  it('solo lectura no suma ni canjea; restar lo hace el dueño, y nunca queda en negativo', async () => {
    const [dueña, recepcion, lectura] = pelu.users;
    assert.equal((await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/sumar`, { as: lectura, body: {} })).status, 403);
    assert.equal((await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/canjear`, { as: lectura })).status, 403);
    assert.equal((await call('GET', `/api/turnos/fidelidad/cliente/${clienta.id}`, { as: lectura })).status, 200, 'mirar sí');
    assert.equal((await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/sumar`, { as: recepcion, body: { cantidad: -1 } })).status, 403);
    const negativo = await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/sumar`, { as: dueña, body: { cantidad: -1 } });
    assert.equal(negativo.status, 409, JSON.stringify(negativo.body));
    assert.equal((await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/sumar`, { as: dueña, body: { cantidad: 0 } })).status, 400);
  });

  it('dos canjes a la vez: sale uno solo', async () => {
    const recepcion = pelu.users[1];
    await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/sumar`, { as: recepcion, body: { cantidad: 3 } });
    const juntos = await Promise.all([1, 2].map(() => call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/canjear`, { as: recepcion })));
    assert.deepEqual(juntos.map((r) => r.status).sort(), [200, 409], JSON.stringify(juntos.map((r) => r.body)));
    const { data } = await db.from('fidelidad_tarjetas').select('saldo, canjes').eq('workspace_id', pelu.id).eq('contact_id', clienta.id).single();
    assert.deepEqual(data, { saldo: 0, canjes: 2 });
  });

  it('con puntos, cada visita suma lo que eligió el negocio', async () => {
    const dueña = pelu.users[0];
    const r = await call('PUT', '/api/turnos/fidelidad/config', { as: dueña, body: { tipo: 'puntos', por_visita: 25, meta: 100, premio: 'Un tratamiento' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const s = await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/sumar`, { as: dueña, body: {} });
    assert.equal(s.body.tarjeta.saldo, 25);
    assert.equal(s.body.tarjeta.faltan, 75);
    await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/sumar`, { as: dueña, body: { cantidad: -25, motivo: 'Vuelta a cero para la prueba' } });
    await call('PUT', '/api/turnos/fidelidad/config', { as: dueña, body: { tipo: 'sellos', meta: 3, premio: 'Un corte gratis' } });
  });

  it('gift card con monto: se usa de a partes y no pasa el saldo', async () => {
    const recepcion = pelu.users[1];
    assert.equal((await call('POST', '/api/turnos/fidelidad/gift-cards', { as: recepcion, body: { de_nombre: 'Ana' } })).status, 400, 'sin monto ni concepto');
    assert.equal((await call('POST', '/api/turnos/fidelidad/gift-cards', { as: recepcion, body: { monto: 5000, vence: '2020-01-01' } })).status, 400, 'vencida de entrada');
    assert.equal((await call('POST', '/api/turnos/fidelidad/gift-cards', { as: pelu.users[2], body: { monto: 5000 } })).status, 403);
    const g = await call('POST', '/api/turnos/fidelidad/gift-cards', { as: recepcion, body: { monto: 10000, de_nombre: 'Ana', para_nombre: 'Luz', para_contacto_id: clienta.id, mensaje: '¡Feliz cumple!' } });
    assert.equal(g.status, 201, JSON.stringify(g.body));
    const gift = g.body.gift_card;
    assert.match(gift.codigo, /^GC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    assert.equal(gift.saldo, 10000);
    assert.match(gift.link, /\/regalo\/[a-f0-9]{32}$/);
    // En el mostrador se busca como la dicte el cliente
    const dictado = gift.codigo.toLowerCase().replace(/-/g, ' ');
    assert.equal(limpiarCodigo(dictado), gift.codigo);
    const b = await call('GET', `/api/turnos/fidelidad/gift-cards/buscar?codigo=${encodeURIComponent(dictado)}`, { as: recepcion });
    assert.equal(b.status, 200, JSON.stringify(b.body));
    assert.equal(b.body.gift_card.id, gift.id);
    assert.equal((await call('GET', '/api/turnos/fidelidad/gift-cards/buscar?codigo=GC-AAAA', { as: recepcion })).status, 400);
    const parte = await call('POST', `/api/turnos/fidelidad/gift-cards/${gift.id}/usar`, { as: recepcion, body: { monto: 4000, nota: 'Corte' } });
    assert.equal(parte.status, 200, JSON.stringify(parte.body));
    assert.equal(parte.body.gift_card.saldo, 6000);
    assert.equal(parte.body.gift_card.estado, 'activa');
    const deMas = await call('POST', `/api/turnos/fidelidad/gift-cards/${gift.id}/usar`, { as: recepcion, body: { monto: 7000 } });
    assert.equal(deMas.status, 409, JSON.stringify(deMas.body));
    // Dos usos a la vez por todo el saldo: entra uno solo
    const juntos = await Promise.all([1, 2].map(() => call('POST', `/api/turnos/fidelidad/gift-cards/${gift.id}/usar`, { as: recepcion, body: { monto: 6000 } })));
    assert.deepEqual(juntos.map((r) => r.status).sort(), [200, 409]);
    const c = await call('GET', `/api/turnos/fidelidad/cliente/${clienta.id}`, { as: recepcion });
    assert.equal(c.body.gift_cards[0].estado, 'usada');
    assert.equal(c.body.gift_cards[0].saldo, 0);
  });

  it('gift card por un servicio: se usa entera; anular es del dueño', async () => {
    const [dueña, recepcion] = pelu.users;
    const g = await call('POST', '/api/turnos/fidelidad/gift-cards', { as: recepcion, body: { concepto: 'Un corte y color', para_nombre: 'Mora' } });
    assert.equal(g.status, 201, JSON.stringify(g.body));
    assert.equal(g.body.gift_card.monto, null);
    const usada = await call('POST', `/api/turnos/fidelidad/gift-cards/${g.body.gift_card.id}/usar`, { as: recepcion, body: {} });
    assert.equal(usada.body.gift_card.estado, 'usada');
    assert.equal((await call('POST', `/api/turnos/fidelidad/gift-cards/${g.body.gift_card.id}/usar`, { as: recepcion, body: {} })).status, 409);
    const otra2 = await call('POST', '/api/turnos/fidelidad/gift-cards', { as: recepcion, body: { monto: 3000 } });
    assert.equal((await call('POST', `/api/turnos/fidelidad/gift-cards/${otra2.body.gift_card.id}/anular`, { as: recepcion })).status, 403);
    const anulada = await call('POST', `/api/turnos/fidelidad/gift-cards/${otra2.body.gift_card.id}/anular`, { as: dueña });
    assert.equal(anulada.status, 200, JSON.stringify(anulada.body));
    assert.equal(anulada.body.gift_card.estado, 'anulada');
    assert.equal((await call('POST', `/api/turnos/fidelidad/gift-cards/${otra2.body.gift_card.id}/usar`, { as: recepcion, body: { monto: 100 } })).status, 409);
    assert.equal((await call('GET', `/api/public/regalo/${anulada.body.gift_card.link.split('/').pop()}`)).status, 404, 'una anulada no se ve');
  });

  it('las páginas públicas muestran lo justo', async () => {
    const c = await call('GET', `/api/turnos/fidelidad/cliente/${clienta.id}`, { as: pelu.users[0] });
    const token = c.body.tarjeta.link.split('/').pop();
    const t = await call('GET', `/api/public/tarjeta/${token}`);
    assert.equal(t.status, 200, JSON.stringify(t.body));
    assert.equal(t.body.tarjeta.nombre, 'Lucía', 'solo el nombre de pila');
    assert.deepEqual([t.body.tarjeta.tipo, t.body.tarjeta.meta, t.body.tarjeta.premio], ['sellos', 3, 'Un corte gratis']);
    assert.match(t.body.empresa.nombre, /Pelu B12/);
    const crudo = JSON.stringify(t.body);
    assert.ok(!crudo.includes('Fernández') && !crudo.includes('2494820001') && !crudo.includes(clienta.id), 'ni apellido, ni teléfono, ni ids');
    assert.equal((await call('GET', '/api/public/tarjeta/zzzz')).status, 404);
    assert.equal((await call('GET', `/api/public/tarjeta/${'0'.repeat(32)}`)).status, 404);
    const regalo = await call('GET', `/api/public/regalo/${c.body.gift_cards[0].link.split('/').pop()}`);
    assert.equal(regalo.status, 200, JSON.stringify(regalo.body));
    assert.equal(regalo.body.regalo.para, 'Luz');
    assert.equal(regalo.body.regalo.estado, 'usada');
    // Si el negocio apaga la tarjeta, la página deja de mostrarse
    await call('PUT', '/api/turnos/fidelidad/config', { as: pelu.users[0], body: { activa: false } });
    assert.equal((await call('GET', `/api/public/tarjeta/${token}`)).status, 404);
    await call('PUT', '/api/turnos/fidelidad/config', { as: pelu.users[0], body: { activa: true } });
  });

  it('otra empresa no ve ni toca tarjetas ni gift cards', async () => {
    const ajeno = otra.users[0];
    const mia = await call('GET', `/api/turnos/fidelidad/cliente/${clienta.id}`, { as: pelu.users[0] });
    const gift = mia.body.gift_cards[0];
    assert.equal((await call('GET', `/api/turnos/fidelidad/cliente/${clienta.id}`, { as: ajeno })).status, 404);
    assert.equal((await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/sumar`, { as: ajeno, body: {} })).status, 404);
    assert.equal((await call('POST', `/api/turnos/fidelidad/cliente/${clienta.id}/canjear`, { as: ajeno })).status, 404);
    assert.equal((await call('POST', `/api/turnos/fidelidad/gift-cards/${gift.id}/usar`, { as: ajeno, body: { monto: 1 } })).status, 404);
    assert.equal((await call('POST', `/api/turnos/fidelidad/gift-cards/${gift.id}/anular`, { as: ajeno })).status, 404);
    assert.equal((await call('GET', `/api/turnos/fidelidad/gift-cards/buscar?codigo=${gift.codigo}`, { as: ajeno })).status, 404);
    assert.equal((await call('POST', '/api/turnos/fidelidad/gift-cards', { as: ajeno, body: { monto: 100, para_contacto_id: clienta.id } })).status, 404);
    const lista = await call('GET', '/api/turnos/fidelidad', { as: ajeno });
    assert.deepEqual(lista.body.tarjetas, []);
    assert.deepEqual(lista.body.gift_cards, []);
    // La base tampoco deja cruzar empresas ni bajar de cero
    const cruzada = await db.from('fidelidad_tarjetas').insert({ workspace_id: otra.id, contact_id: clienta.id });
    assert.match(cruzada.error?.message ?? '', /otra empresa/);
    const { data: tarjeta } = await db.from('fidelidad_tarjetas').select('id').eq('workspace_id', pelu.id).eq('contact_id', clienta.id).single();
    const ajena = await db.rpc('halyon_fidelidad_mover', { p_tarjeta: tarjeta.id, p_ws: otra.id, p_cantidad: 1, p_tipo: 'ajuste', p_motivo: null, p_turno: null, p_reserva: null, p_autor: null });
    assert.equal(ajena.error?.code, 'P0002', 'con el id de la tarjeta pero otra empresa, no existe');
    const negativa = await db.rpc('halyon_fidelidad_mover', { p_tarjeta: tarjeta.id, p_ws: pelu.id, p_cantidad: -999, p_tipo: 'ajuste', p_motivo: null, p_turno: null, p_reserva: null, p_autor: null });
    assert.equal(negativa.error?.code, 'P0001');
  });

  it('en un restaurante, la reserva atendida también suma', async () => {
    const [dueño, moza] = resto.users;
    await call('PUT', '/api/turnos/fidelidad/config', { as: dueño, body: { activa: true, meta: 5, premio: 'Un postre' } });
    const r = await call('POST', '/api/turnos/salon/reservas', { as: moza, body: { inicio: a(enDias(8), '13:00'), personas: 2, nombre: 'Habitué', telefono: '2494 82-0009' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const atendida = await call('PATCH', `/api/turnos/salon/reservas/${r.body.reserva.id}`, { as: moza, body: { estado: 'completed' } });
    assert.equal(atendida.status, 200, JSON.stringify(atendida.body));
    const { aviso: _a2, ...t2 } = atendida.body.tarjeta;
    assert.deepEqual(t2, { saldo: 1, sumo: 1, premio_listo: false });
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T5 · qué le gusta a cada cliente', () => {
  let habitual;
  let ana;
  let beto;
  let corte;

  /** Un turno ya hecho, hace N días (directo en la base: son del pasado). */
  const visita = (w, contacto, haceDias, { persona = null, servicio = null, hora = '17:00' } = {}) => {
    const inicio = a(diaLocal(new Date(Date.now() - haceDias * DIA_MS)), hora);
    return db.from('appointments').insert({ workspace_id: w.id, contact_id: contacto.id, contact_name_snapshot: contacto.name, service_id: servicio, staff_member_id: persona, start_at: inicio, end_at: new Date(new Date(inicio).getTime() + 30 * 60_000).toISOString(), status: 'completed', source: 'manual' });
  };

  before(async () => {
    const dueña = pelu.users[0];
    ana = (await call('POST', '/api/turnos/equipo', { as: dueña, body: { name: 'Ana' } })).body.persona;
    beto = (await call('POST', '/api/turnos/equipo', { as: dueña, body: { name: 'Beto' } })).body.persona;
    const { data } = await db.from('services').select('id, name').eq('workspace_id', pelu.id).eq('name', 'Corte').single();
    corte = data;
    habitual = await contactoDe(pelu, 'Marta Habitual', '+5492494830001');
    // Viene cada tres semanas, casi siempre con Ana; la última vez fue hace 40 días
    for (const [dias, persona] of [[103, ana.id], [82, ana.id], [61, beto.id], [40, ana.id]]) {
      const { error } = await visita(pelu, habitual, dias, { persona, servicio: corte.id });
      assert.equal(error, null, error?.message);
    }
  });

  it('las cuentas: cada cuánto viene y cuándo avisar', () => {
    assert.equal(cadaCuanto(21), 'cada 3 semanas');
    assert.equal(cadaCuanto(7), 'cada 7 días');
    assert.equal(cadaCuanto(14), 'cada 2 semanas');
    assert.equal(cadaCuanto(60), 'cada 2 meses');
    assert.equal(haceCuanto(35), 'hace 5 semanas');
    assert.equal(haceCuanto(5), 'hace 5 días');
    const ahora = new Date('2026-06-15T15:00:00Z');
    const el = (dias, extra = {}) => ({ inicio: new Date(ahora.getTime() - dias * DIA_MS).toISOString(), profesional_id: 'a', servicio_id: 's', mesa_id: null, ...extra });
    const s = sugerir([el(103), el(82), el(61, { profesional_id: 'b' }), el(40)], { ahora });
    assert.equal(s.frecuencia.dias, 21);
    assert.deepEqual(s.profesional, { id: 'a', veces: 3, de: 4 });
    assert.equal(s.aviso.texto, 'Hace 6 semanas que no viene (suele venir cada 3 semanas)');
    assert.equal(sugerir([el(103), el(82), el(61), el(40)], { ahora, proximo: new Date(ahora.getTime() + DIA_MS).toISOString() }).aviso, null, 'con un turno por venir no se avisa');
    assert.equal(sugerir([el(45), el(24), el(3)], { ahora }).aviso, null, 'vino hace poco');
    assert.equal(sugerir([el(50), el(20)], { ahora }).frecuencia, null, 'con dos visitas todavía no hay costumbre');
    assert.equal(sugerir([el(50, { profesional_id: 'a' }), el(20, { profesional_id: 'b' })], { ahora }).profesional, null, 'una vez con cada uno no es preferencia');
    assert.deepEqual(sugerir([], { ahora }), { visitas: 0, profesional: null, servicio: null, mesa: null, horario: null, frecuencia: null, ultima_visita: null, aviso: null });
  });

  it('el historial sugiere; nada queda guardado hasta que una persona confirma', async () => {
    const r = await call('GET', `/api/turnos/clientes/${habitual.id}/preferencias`, { as: pelu.users[1] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.visitas, 4);
    assert.equal(r.body.sugeridas.profesional.nombre, 'Ana');
    assert.deepEqual([r.body.sugeridas.profesional.veces, r.body.sugeridas.profesional.de], [3, 4]);
    assert.equal(r.body.sugeridas.servicio.nombre, 'Corte');
    assert.equal(r.body.frecuencia.texto, 'cada 3 semanas');
    assert.match(r.body.horario.texto, /a la tarde/);
    assert.match(r.body.aviso.texto, /que no viene \(suele venir cada 3 semanas\)/);
    assert.deepEqual([r.body.confirmadas.profesional, r.body.confirmadas.servicio], [null, null]);
    const { data } = await db.from('contacts').select('preferencias').eq('id', habitual.id).single();
    assert.deepEqual(data.preferencias, {}, 'mirar no guarda nada');
  });

  it('confirmar las guarda; solo lectura no; lo de otra empresa no entra', async () => {
    const [dueña, recepcion, lectura] = pelu.users;
    assert.equal((await call('PUT', `/api/turnos/clientes/${habitual.id}/preferencias`, { as: lectura, body: { profesional_id: ana.id } })).status, 403);
    assert.equal((await call('PUT', `/api/turnos/clientes/${habitual.id}/preferencias`, { as: recepcion, body: {} })).status, 400);
    const ajena = await call('POST', '/api/turnos/equipo', { as: otra.users[0], body: { name: 'De otra' } });
    const cruzada = await call('PUT', `/api/turnos/clientes/${habitual.id}/preferencias`, { as: recepcion, body: { profesional_id: ajena.body.persona.id } });
    assert.equal(cruzada.status, 404, JSON.stringify(cruzada.body));
    const r = await call('PUT', `/api/turnos/clientes/${habitual.id}/preferencias`, { as: recepcion, body: { profesional_id: ana.id, servicio_id: corte.id, nota: 'Le gusta el café sin azúcar' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.confirmadas.profesional.nombre, 'Ana');
    assert.equal(r.body.confirmadas.nota, 'Le gusta el café sin azúcar');
    assert.deepEqual([r.body.sugeridas.profesional, r.body.sugeridas.servicio], [null, null], 'lo confirmado ya no se sugiere');
    const { w, perfil } = await (await import('../src/services/bot.js')).empresaConPerfil(pelu.id);
    assert.ok(w && perfil);
    const { data: c } = await db.from('contacts').select('*').eq('id', habitual.id).single();
    assert.equal(await preferenciasParaElBot(pelu.id, c), 'se atiende con Ana; suele pedir Corte; Le gusta el café sin azúcar');
    const sacar = await call('PUT', `/api/turnos/clientes/${habitual.id}/preferencias`, { as: dueña, body: { nota: null } });
    assert.equal(sacar.body.confirmadas.nota, null);
    assert.equal(sacar.body.confirmadas.profesional.nombre, 'Ana', 'lo demás queda');
  });

  it('"hace rato que no vienen": aparece quien se atrasó y no tiene nada agendado', async () => {
    const recepcion = pelu.users[1];
    const nueva = await contactoDe(pelu, 'Recién Llegada', '+5492494830002');
    await visita(pelu, nueva, 10, { persona: ana.id, servicio: corte.id });
    const r = await call('GET', '/api/turnos/para-volver', { as: recepcion });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.clientes.map((c) => c.nombre), ['Marta Habitual']);
    assert.equal(r.body.clientes[0].frecuencia.texto, 'cada 3 semanas');
    assert.equal(r.body.total, 1);
    // Saca un turno: deja de aparecer
    const t = await call('POST', '/api/turnos', { as: recepcion, body: { servicio_id: corte.id, inicio: a(enDias(7), '17:00'), contacto_id: habitual.id, persona_id: ana.id } });
    assert.equal(t.status, 201, JSON.stringify(t.body));
    const despues = await call('GET', '/api/turnos/para-volver', { as: recepcion });
    assert.deepEqual(despues.body.clientes, []);
    const p = await call('GET', `/api/turnos/clientes/${habitual.id}/preferencias`, { as: recepcion });
    assert.equal(p.body.aviso, null);
    assert.ok(p.body.proximo);
  });

  it('otra empresa no ve las preferencias ni las cambia', async () => {
    const ajeno = otra.users[0];
    assert.equal((await call('GET', `/api/turnos/clientes/${habitual.id}/preferencias`, { as: ajeno })).status, 404);
    assert.equal((await call('PUT', `/api/turnos/clientes/${habitual.id}/preferencias`, { as: ajeno, body: { nota: 'hackeado' } })).status, 404);
    const lista = await call('GET', '/api/turnos/para-volver', { as: ajeno });
    assert.deepEqual(lista.body.clientes, []);
    const { data } = await db.from('contacts').select('preferencias').eq('id', habitual.id).single();
    assert.equal(data.preferencias.nota, undefined);
  });

  it('en un restaurante se sugiere la mesa de siempre', async () => {
    const { data: mesas } = await db.from('resources').select('id, name').eq('workspace_id', resto.id).eq('name', 'Mesa 2');
    const cliente = await contactoDe(resto, 'Pareja de los viernes');
    for (const dias of [30, 23, 16]) {
      const inicio = a(diaLocal(new Date(Date.now() - dias * DIA_MS)), '21:00');
      const { error } = await db.from('reservations').insert({ workspace_id: resto.id, resource_id: mesas[0].id, contact_id: cliente.id, contact_name: cliente.name, guests: 2, start_at: inicio, end_at: new Date(new Date(inicio).getTime() + 2 * 3_600_000).toISOString(), status: 'completed' });
      assert.equal(error, null, error?.message);
    }
    const r = await call('GET', `/api/turnos/clientes/${cliente.id}/preferencias`, { as: resto.users[1] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.sugeridas.mesa.nombre, 'Mesa 2');
    assert.equal(r.body.frecuencia.texto, 'cada 7 días');
    assert.match(r.body.horario.texto, /a la noche/);
    const c = await call('PUT', `/api/turnos/clientes/${cliente.id}/preferencias`, { as: resto.users[1], body: { mesa_id: mesas[0].id } });
    assert.equal(c.body.confirmadas.mesa.nombre, 'Mesa 2');
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T6 · reservar por WhatsApp (simulado)', () => {
  const cuentas = new Map();

  async function webhook(evento) {
    const base = await startApi();
    const cuerpo = JSON.stringify(evento);
    const r = await fetch(`${base}/webhooks/zernio`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-zernio-event-id': evento.id, 'x-zernio-signature': createHmac('sha256', SECRETO).update(cuerpo).digest('hex') },
      body: cuerpo,
    });
    assert.equal(r.status, 200);
    const { esperarWebhooksZernio } = await import('../src/routes/zernio.js');
    await esperarWebhooksZernio();
  }

  /** Un WhatsApp que le entra a esa empresa, de ese teléfono. Devuelve lo que respondió el agente. */
  async function escribe(w, telefono, texto) {
    const acc = cuentas.get(w.id);
    await webhook({
      id: `evt_${randomBytes(6).toString('hex')}`,
      event: 'message.received',
      message: { id: randomBytes(12).toString('hex'), conversationId: `conv-${telefono}`, platform: 'whatsapp', platformMessageId: `wamid.${randomBytes(8).toString('hex')}`, direction: 'incoming', text: texto, attachments: [], sender: { id: telefono, name: 'Clienta', phoneNumber: `+${telefono}` }, sentAt: new Date().toISOString() },
      conversation: { id: `conv-${telefono}`, participantId: telefono, participantName: 'Clienta' },
      account: { id: acc, accountId: acc, platform: 'whatsapp' },
    });
    const { data: c } = await db.from('conversaciones').select('id').eq('workspace_id', w.id).eq('contacto_ref', `+${telefono}`).single();
    const { data } = await db.from('mensajes').select('body').eq('conversacion_id', c.id).eq('sent_by', 'bot').order('created_at', { ascending: false }).limit(1).maybeSingle();
    return data?.body ?? '';
  }

  before(async () => {
    for (const w of [pelu, yoga, resto]) {
      const id = randomUUID();
      const acc = `accb12${randomBytes(5).toString('hex')}`;
      cuentas.set(w.id, acc);
      const { data, error } = await db
        .from('cuentas_canal')
        .insert({ id, workspace_id: w.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: 'pf', proveedor_cuenta_id: acc, estado: 'conectada', datos: {} })
        .select('*')
        .single();
      if (error) throw error;
      await db.from('ai_settings').insert({ workspace_id: w.id, module_key: 'sales', auto_reply_per_waba: { [data.clave]: true }, preferred_provider: 'openai', provider_chain: ['openai'] });
    }
    const { _simularZernio } = await import('../src/lib/zernio.js');
    _simularZernio();
  });

  it('lo que entiende el simulador: el día y cuántos son', () => {
    const lunes = new Date('2026-06-15T15:00:00Z'); // lunes al mediodía en Argentina
    assert.equal(diaDicho('el viernes a la noche', lunes), '2026-06-19');
    assert.equal(diaDicho('mañana', lunes), '2026-06-16');
    assert.equal(diaDicho('el lunes', lunes), '2026-06-22', 'el lunes que viene, no hoy');
    assert.equal(diaDicho('a la mañana me queda mejor', lunes), null, '"a la mañana" no es un día');
    assert.equal(diaDicho('cuando puedan', lunes), null);
    assert.equal(personasDichas('una mesa para 4'), 4);
    assert.equal(personasDichas('Somos seis'), 6);
    assert.equal(personasDichas('2 personas'), 2);
    assert.equal(personasDichas('quiero reservar'), null);
    assert.equal(resumenDeLoHecho(['mesas_libres', 'reservar_mesa'], { tipoNegocio: 'gastronomia', bot: {} }), 'reservó una mesa');
    assert.equal(resumenDeLoHecho(['turnos_libres', 'sacar_turno'], { tipoNegocio: 'clases', bot: {} }), 'anotó a la persona en una clase');
  });

  it('peluquería: servicio → con quién → horario → confirmado, y queda en la agenda con esa persona', async () => {
    const tel = '5492494840001';
    const uno = await escribe(pelu, tel, 'Hola, quiero sacar un turno para corte');
    assert.match(uno, /¿Con quién preferís atenderte\? Ana o Beto/, uno);
    const dos = await escribe(pelu, tel, 'Con Beto');
    assert.match(dos, /Con Beto tengo lugar el .+¿Cuál te queda mejor\?/, dos);
    const { count: antes } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('workspace_id', pelu.id).eq('source', 'whatsapp');
    assert.equal(antes, 0, 'hasta que elige, no se saca nada');
    const tres = await escribe(pelu, tel, 'Dale, el primero');
    assert.match(tres, /Tu turno de Corte con Beto quedó confirmado/, tres);
    assert.match(tres, /\/turno\//, 'con el link para cancelar');
    const { data } = await db.from('appointments').select('status, source, staff:staff_members(name), service:services(name), contact:contacts(phone)').eq('workspace_id', pelu.id).eq('source', 'whatsapp');
    assert.equal(data.length, 1);
    assert.deepEqual([data[0].status, data[0].staff.name, data[0].service.name, data[0].contact.phone], ['confirmed', 'Beto', 'Corte', `+${tel}`]);
    const { data: avisos } = await db.from('notificaciones').select('titulo').eq('workspace_id', pelu.id).eq('tipo', 'turno');
    assert.ok(avisos.some((x) => /Turno nuevo por WhatsApp/.test(x.titulo)), 'el equipo se entera');
  });

  it('peluquería: si le da igual con quién, se le ofrecen los primeros horarios', async () => {
    const tel = '5492494840002';
    await escribe(pelu, tel, 'Hola, necesito un turno');
    const r = await escribe(pelu, tel, 'Me da igual, cualquiera');
    assert.match(r, /Tengo lugar el/, r);
  });

  it('clases: se ofrece la clase con los lugares que quedan y la persona queda anotada', async () => {
    const tel = '5492494840003';
    const uno = await escribe(yoga, tel, 'Hola, quiero anotarme a la clase de yoga');
    assert.match(uno, /Tengo lugar el .+\((queda 1 lugar|quedan \d+ lugares)\)/, uno);
    const dos = await escribe(yoga, tel, 'Dale, el primero');
    assert.match(dos, /Ya tenés tu lugar en la clase de Yoga del /, dos);
    const { data } = await db.from('appointments').select('id, service:services(name, cupo), staff_member_id').eq('workspace_id', yoga.id).eq('source', 'whatsapp');
    assert.equal(data.length, 1);
    assert.equal(data[0].service.cupo, 3);
    assert.equal(data[0].staff_member_id, null);
    // Anotarse de nuevo a la misma clase no duplica
    await escribe(yoga, tel, 'Quiero anotarme a la clase de yoga');
    await escribe(yoga, tel, 'Dale, el primero');
    const { count } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('workspace_id', yoga.id).eq('source', 'whatsapp');
    assert.ok(count <= 2, 'a lo sumo, en otra clase');
  });

  it('restaurante: cuántos son → horario → mesa reservada; y la cancela cuando lo pide', async () => {
    const tel = '5492494840004';
    const uno = await escribe(resto, tel, 'Hola, quiero reservar una mesa');
    assert.match(uno, /¿Para cuántas personas es la mesa\?/, uno);
    const dos = await escribe(resto, tel, 'Somos 4');
    assert.match(dos, /Para 4 tengo mesa el .+¿Cuál te queda mejor\?/, dos);
    const tres = await escribe(resto, tel, 'Dale, el primero');
    assert.match(tres, /Tu mesa para 4 quedó reservada/, tres);
    assert.match(tres, /\/reserva\//, 'con el link para cancelar');
    const { data } = await db.from('reservations').select('id, status, guests, source, token, mesa:resources(capacity)').eq('workspace_id', resto.id).eq('source', 'whatsapp');
    assert.equal(data.length, 1);
    assert.deepEqual([data[0].status, data[0].guests], ['confirmed', 4]);
    assert.ok(data[0].mesa.capacity >= 4, 'en una mesa donde entran');
    const { data: avisos } = await db.from('notificaciones').select('titulo').eq('workspace_id', resto.id).eq('tipo', 'turno');
    assert.ok(avisos.some((x) => /Reserva nueva por WhatsApp/.test(x.titulo)));
    const cuatro = await escribe(resto, tel, 'Al final no podemos, quiero cancelar la reserva');
    assert.match(cuatro, /cancelé tu reserva/, cuatro);
    const { data: despues } = await db.from('reservations').select('status').eq('id', data[0].id).single();
    assert.equal(despues.status, 'cancelled');
  });

  it('otra persona no cancela una reserva ajena', async () => {
    const { _ejecutarHerramienta, empresaConPerfil } = await import('../src/services/bot.js');
    const { w, perfil } = await empresaConPerfil(resto.id);
    const dueño = await contactoDe(resto, 'Dueño de la reserva', '+5492494840005');
    const r = await _ejecutarHerramienta('reservar_mesa', { inicio: a(enDias(9), '13:00'), personas: 2 }, { ws: resto.id, w, perfil, contacto: dueño, conv: null });
    assert.equal(r.ok, true, JSON.stringify(r));
    const { data } = await db.from('reservations').select('id').eq('workspace_id', resto.id).eq('contact_id', dueño.id).single();
    const otro = await contactoDe(resto, 'Otro', '+5492494840006');
    const c = await _ejecutarHerramienta('cancelar_reserva', { reserva_id: data.id }, { ws: resto.id, w, perfil, contacto: otro, conv: null });
    assert.equal(c.ok, false);
    const lista = await _ejecutarHerramienta('mis_reservas', {}, { ws: resto.id, w, perfil, contacto: otro, conv: null });
    assert.deepEqual(lista.reservas, []);
    const { data: sigue } = await db.from('reservations').select('status').eq('id', data.id).single();
    assert.equal(sigue.status, 'confirmed');
    // Fuera de horario o sin decir cuántos son, no reserva
    assert.equal((await _ejecutarHerramienta('reservar_mesa', { inicio: a(enDias(9), '04:00'), personas: 2 }, { ws: resto.id, w, perfil, contacto: otro, conv: null })).ok, false);
    assert.equal((await _ejecutarHerramienta('mesas_libres', {}, { ws: resto.id, w, perfil, contacto: otro, conv: null })).ok, false);
  });

  it('CV-20 · si el modelo vuelve a sacar el mismo turno o la misma reserva (por un "gracias"), no se duplica', async () => {
    const { _ejecutarHerramienta, empresaConPerfil } = await import('../src/services/bot.js');
    // Turno: el mismo horario dos veces, la segunda con otra persona que atiende
    const { w, perfil } = await empresaConPerfil(pelu.id);
    const clienta = await contactoDe(pelu, 'Clienta repetida', '+5492494840077');
    const libres = await _ejecutarHerramienta('turnos_libres', { servicio: 'Corte' }, { ws: pelu.id, w, perfil, contacto: clienta, conv: null });
    const inicio = libres.horarios[0].inicio;
    const uno = await _ejecutarHerramienta('sacar_turno', { servicio: 'Corte', inicio }, { ws: pelu.id, w, perfil, contacto: clienta, conv: null });
    assert.equal(uno.ok, true, JSON.stringify(uno));
    const dos = await _ejecutarHerramienta('sacar_turno', { servicio: 'Corte', inicio, profesional: 'Ana' }, { ws: pelu.id, w, perfil, contacto: clienta, conv: null });
    assert.equal(dos.ok, true);
    assert.equal(dos.ya_estaba, true, JSON.stringify(dos));
    assert.match(dos.nota, /no se sacó otro/);
    const { data: turnos } = await db.from('appointments').select('id').eq('workspace_id', pelu.id).eq('contact_id', clienta.id);
    assert.equal(turnos.length, 1, 'un solo turno');
    // Reserva: la misma hora dos veces
    const r = await empresaConPerfil(resto.id);
    const cliente = await contactoDe(resto, 'Cliente repetido', '+5492494840078');
    const ctx = { ws: resto.id, w: r.w, perfil: r.perfil, contacto: cliente, conv: null };
    const a1 = await _ejecutarHerramienta('reservar_mesa', { inicio: a(enDias(10), '13:00'), personas: 2 }, ctx);
    assert.equal(a1.ok, true, JSON.stringify(a1));
    const a2 = await _ejecutarHerramienta('reservar_mesa', { inicio: a(enDias(10), '13:00'), personas: 2 }, ctx);
    assert.equal(a2.ya_estaba, true, JSON.stringify(a2));
    const { data: reservas } = await db.from('reservations').select('id').eq('workspace_id', resto.id).eq('contact_id', cliente.id);
    assert.equal(reservas.length, 1, 'una sola reserva');
  });

  it('CV-20 · "a la tarde": turnos_libres con "desde" trae la tarde y, sin "desde", avisa que hay más', async () => {
    const { _ejecutarHerramienta, empresaConPerfil } = await import('../src/services/bot.js');
    const { w, perfil } = await empresaConPerfil(pelu.id);
    const dia = enDias(8);
    const sin = await _ejecutarHerramienta('turnos_libres', { servicio: 'Corte', dia }, { ws: pelu.id, w, perfil, contacto: null, conv: null });
    const hora = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
    const tarde = await _ejecutarHerramienta('turnos_libres', { servicio: 'Corte', dia, desde: '14:00' }, { ws: pelu.id, w, perfil, contacto: null, conv: null });
    assert.ok(tarde.horarios.length > 0, JSON.stringify(tarde));
    assert.ok(tarde.horarios.every((h) => hora(h.inicio) >= '14:00'), 'solo de la tarde');
    if (sin.horarios.length === 6) assert.match(sin.nota ?? '', /hay más horarios libres/);
  });

  it('"Probar el agente" reserva de mentira: muestra qué haría y no guarda nada', async () => {
    const { count: antes } = await db.from('reservations').select('id', { count: 'exact', head: true }).eq('workspace_id', resto.id);
    const uno = await call('POST', '/api/ajustes/bot/probar', { as: resto.users[0], body: { mensajes: [{ rol: 'cliente', texto: 'Quiero reservar una mesa para 2' }] } });
    assert.equal(uno.status, 200, JSON.stringify(uno.body));
    assert.match(uno.body.respuesta, /Para 2 tengo mesa el/);
    const dos = await call('POST', '/api/ajustes/bot/probar', {
      as: resto.users[0],
      body: { mensajes: [{ rol: 'cliente', texto: 'Quiero reservar una mesa para 2' }, { rol: 'bot', texto: uno.body.respuesta }, { rol: 'cliente', texto: 'Dale, el primero' }], estado: uno.body.estado },
    });
    assert.equal(dos.status, 200, JSON.stringify(dos.body));
    assert.match(dos.body.respuesta, /Tu mesa para 2 quedó reservada/);
    assert.ok(dos.body.haria.some((h) => h.herramienta === 'reservar_mesa' && h.que === 'Reservaría la mesa'));
    const { count: despues } = await db.from('reservations').select('id', { count: 'exact', head: true }).eq('workspace_id', resto.id);
    assert.equal(despues, antes, 'la prueba no reserva de verdad');
    // El estado de la prueba tiene tope: no se le puede mandar cualquier cosa enorme
    const enorme = await call('POST', '/api/ajustes/bot/probar', { as: resto.users[0], body: { mensajes: [{ rol: 'cliente', texto: 'Hola' }], estado: { contacto: { relleno: 'x'.repeat(30_000) } } } });
    assert.equal(enorme.status, 400, JSON.stringify(enorme.body).slice(0, 200));
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T7 · todo cuelga de la sección Turnos', () => {
  it('si la base no contesta, el salón y la agenda cortan con error en vez de mostrarse vacíos', async () => {
    // Un id que la base rechaza hace de "la base no contesta": antes devolvía una lista vacía (todo libre)
    const { mesasDe, reservasEntre } = await import('../src/services/salon.js');
    const { configTurnos, horariosLibres } = await import('../src/services/turnos.js');
    const { paraVolver } = await import('../src/services/preferencias.js');
    const roto = 'no-es-un-id';
    const hoy = enDias(1);
    await assert.rejects(() => reservasEntre(roto, instante(hoy, 0), instante(hoy, 24 * 60)), /No se pudo leer las reservas/);
    await assert.rejects(() => mesasDe(roto), /No se pudo leer las mesas/);
    const cfg = configTurnos({ config: { turnos: { horarios: SIEMPRE } } });
    await assert.rejects(() => horariosLibres({ ws: roto, cfg, servicio: { id: randomUUID(), duration_minutes: 60, cupo: 5 }, dia: hoy }), /No se pudo leer los turnos/);
    await assert.rejects(() => paraVolver(roto), /No se pudo leer las visitas/);
  });

  it('un rol sin acceso a Turnos no entra a mesas, fidelización ni preferencias', async () => {
    const { olvidarAccesos } = await import('../src/services/accesos.js');
    const { data: w } = await db.from('workspaces').select('config').eq('id', resto.id).single();
    await db.from('workspaces').update({ config: { ...w.config, equipo: { accesos: { vendedor: { turnos: 'no' }, viewer: { turnos: 'no' } } } } }).eq('id', resto.id);
    olvidarAccesos(resto.id);
    const moza = resto.users[1];
    for (const [metodo, ruta] of [['GET', '/api/turnos/salon'], ['POST', '/api/turnos/salon/reservas'], ['GET', '/api/turnos/fidelidad'], ['GET', '/api/turnos/para-volver'], ['GET', `/api/turnos/clientes/${randomUUID()}/preferencias`], ['POST', `/api/turnos/fidelidad/cliente/${randomUUID()}/sumar`]]) {
      const r = await call(metodo, ruta, { as: moza, body: metodo === 'GET' ? undefined : {} });
      assert.equal(r.status, 403, `${metodo} ${ruta}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.code, 'sin_acceso', `${metodo} ${ruta}`);
    }
    assert.equal((await call('GET', '/api/turnos/salon', { as: resto.users[0] })).status, 200, 'el dueño sigue entrando');
    await db.from('workspaces').update({ config: w.config }).eq('id', resto.id);
    olvidarAccesos(resto.id);
  });

  it('una empresa sin turnos no tiene nada de esto', async () => {
    const ventas = await createWorkspace({ name: 'Solo ventas B12', members: [{ role: 'owner' }], extra: { plantillas: ['ventas'] } });
    const dueño = ventas.users[0];
    for (const ruta of ['/api/turnos/salon', '/api/turnos/fidelidad', '/api/turnos/para-volver', '/api/turnos/clases?dia=2030-01-07']) {
      assert.equal((await call('GET', ruta, { as: dueño })).status, 403, ruta);
    }
  });
});
