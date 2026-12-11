// Bloque 17 bis · Clases fijas y planes por semana (CL1) y operar una clase
// entera con el tope configurable (AU-50):
//  - Anotarse fijo: los lugares quedan tomados en cada clase de sus días, y el
//    negocio lo ve en la clase y en la ficha.
//  - Cupo: una clase fija no se pasa del cupo (tampoco en la base, con dos a la vez).
//  - Feriados y cierres: esa semana no hay clase y no se cuenta nada.
//  - Faltas: el alumno avisa con su link y el lugar se libera solo esa vez.
//  - Baja: libera desde la semana siguiente.
//  - Planes y la página pública: el pedido entra "para confirmar".
//  - El agente y Pipo saben de las clases fijas (respetando los permisos).
//  - AU-50: tope de reservas por persona que elige el negocio; mover o
//    cancelar la clase entera avisando a los anotados.
// Zernio, IA y mail simulados: no sale nada de verdad.
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.GOOGLE_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const { diaLocal, instante, diaDeLaSemana } = await import('../src/services/turnos.js');
const { domingoDe, sumarDias, hastaDeLaBaja } = await import('../src/services/clases-fijas.js');

const DIA_MS = 86_400_000;
const SECRETO = process.env.ZERNIO_WEBHOOK_SECRET;
const TODOS = [['08:00', '21:00']];
const SIEMPRE = { 0: TODOS, 1: TODOS, 2: TODOS, 3: TODOS, 4: TODOS, 5: TODOS, 6: TODOS };
const enDias = (n) => diaLocal(new Date(Date.now() + n * DIA_MS));
const a = (dia, hhmm) => instante(dia, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))).toISOString();
const ip = () => `10.17.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const publico = (metodo, ruta, body) => call(metodo, ruta, { body, headers: { 'x-forwarded-for': ip() } });
const HORAS = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, ['09:00', '18:00']]));

let yoga;
let duena;
let lectura;
let clase;
let pilates;
let acc;
const PLANES = [
  { nombre: '1 vez por semana', veces: 1, precio: 20000 },
  { nombre: '2 veces por semana', veces: 2, precio: 32000, detalle: 'Por mes' },
];

// El día de la primera clase fija: en 3 días (lejos de la anticipación y de hoy)
const D1 = enDias(3);
const DOW = diaDeLaSemana(D1);
const D2 = sumarDias(D1, 7);
const D3 = sumarDias(D1, 14);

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

/** Un WhatsApp que le entra a Casa Yoga desde ese teléfono (sin el +). */
async function escribe(telefono, texto) {
  await webhook({
    id: `evt_${randomBytes(6).toString('hex')}`,
    event: 'message.received',
    message: { id: randomBytes(12).toString('hex'), conversationId: `conv-${telefono}`, platform: 'whatsapp', platformMessageId: `wamid.${randomBytes(8).toString('hex')}`, direction: 'incoming', text: texto, attachments: [], sender: { id: telefono, name: 'Alumna', phoneNumber: `+${telefono}` }, sentAt: new Date().toISOString() },
    conversation: { id: `conv-${telefono}`, participantId: telefono, participantName: 'Alumna' },
    account: { id: acc, accountId: acc, platform: 'whatsapp' },
  });
}

before(async () => {
  yoga = await createWorkspace({
    name: 'Yoga Fijas',
    members: [{ role: 'owner' }, { role: 'viewer' }],
    extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', ai_features_enabled: true, config: { turnos: { tipo: 'clases', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0, dias_adelante: 60 } } },
  });
  [duena, lectura] = yoga.users;
  let r = await call('POST', '/api/turnos/servicios', { as: duena, body: { name: 'Yoga', duration_minutes: 60, cupo: 2, horarios_fijos: HORAS } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  clase = r.body.servicio;
  r = await call('POST', '/api/turnos/servicios', { as: duena, body: { name: 'Pilates', duration_minutes: 60, cupo: 3, horarios_fijos: HORAS } });
  pilates = r.body.servicio;
  const id = randomUUID();
  acc = `accfij${randomBytes(5).toString('hex')}`;
  await db.from('cuentas_canal').insert({ id, workspace_id: yoga.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: 'pf', proveedor_cuenta_id: acc, estado: 'conectada', datos: { numero: '+54 9 249 400-0888' } });
  const { _simularZernio } = await import('../src/lib/zernio.js');
  _simularZernio();
});

after(async () => {
  if (yoga) {
    for (const t of ['trabajos', 'clases_sesiones', 'inscripciones_fijas_horarios', 'appointments', 'inscripciones_fijas', 'fidelidad_tarjetas', 'services', 'mensajes', 'conversaciones', 'cuentas_canal', 'notificaciones', 'actividad', 'contacts']) {
      await db.from(t).delete().eq('workspace_id', yoga.id);
    }
  }
  await cleanup();
  await stopApi();
});

const anotarFijo = (body, as = duena) => call('POST', '/api/turnos/fijas', { as, body });
const suelto = (inicio, nombre, telefono) => call('POST', '/api/turnos', { as: duena, body: { servicio_id: clase.id, inicio, nombre, ...(telefono ? { telefono } : {}) } });
const clasesDe = async (dia) => (await call('GET', `/api/turnos/clases?dia=${dia}`, { as: duena })).body.clases;
const yogaDe = async (dia, hora = '18:00') => (await clasesDe(dia)).find((c) => c.nombre === 'Yoga' && c.hora === hora);

let fijaAna;

describe('CL1 · planes y tope configurable (AU-50)', () => {
  it('el negocio arma sus planes (con precio informativo) y el tope por defecto es 10 en clases', async () => {
    const r = await call('PUT', '/api/turnos/config', { as: duena, body: { planes: PLANES } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const planes = r.body.config.planes;
    assert.equal(planes.length, 2);
    assert.ok(planes.every((p) => p.id && p.activo), 'cada plan con su id');
    assert.equal(planes[1].detalle, 'Por mes');
    assert.equal(r.body.config.tope_reservas, 10, 'clases: 10 por defecto');
    // Guardar de nuevo con los mismos ids no los cambia (las inscripciones los siguen encontrando)
    const otra = await call('PUT', '/api/turnos/config', { as: duena, body: { planes } });
    assert.deepEqual(otra.body.config.planes.map((p) => p.id), planes.map((p) => p.id));
    // Solo lectura no arma planes
    assert.equal((await call('PUT', '/api/turnos/config', { as: lectura, body: { planes: [] } })).status, 403);
    // Un plan inválido no pasa
    assert.equal((await call('PUT', '/api/turnos/config', { as: duena, body: { planes: [{ nombre: 'x', veces: 9 }] } })).status, 400);
  });

  it('en turnos de a uno el tope por defecto es 3, y cada negocio lo cambia', async () => {
    const pelu = await createWorkspace({ name: 'Pelu tope', extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, config: { turnos: { tipo: 'servicios', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0 } } } });
    const r = await call('GET', '/api/turnos/config', { as: pelu.users[0] });
    assert.equal(r.body.config.tope_reservas, 3);
    const g = await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { tope_reservas: 5 } });
    assert.equal(g.body.config.tope_reservas, 5);
    assert.equal((await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { tope_reservas: 0 } })).status, 400);
    await db.from('workspaces').delete().eq('id', pelu.id);
  });
});

describe('CL1 · anotarse fijo toma el lugar en cada clase de sus días', () => {
  it('el negocio anota fijo a Ana: su lugar queda tomado en esa clase todas las semanas', async () => {
    const plan = (await call('GET', '/api/turnos/config', { as: duena })).body.config.planes[0];
    const r = await anotarFijo({ nombre: 'Ana Fija', telefono: '249 411 0001', plan_id: plan.id, horarios: [{ servicio_id: clase.id, dia: DOW, hora: '18:00' }] });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    fijaAna = r.body.fija;
    assert.equal(fijaAna.estado, 'activa');
    assert.equal(fijaAna.plan.nombre, plan.nombre);
    assert.match(fijaAna.texto, /a las 18/);
    for (const dia of [D1, D2, D3]) {
      const c = await yogaDe(dia);
      assert.equal(c.lugares, 1, `${dia}: queda 1 de 2`);
      assert.deepEqual(c.fijos.map((f) => f.nombre), ['Ana Fija'], 'se ve quién viene fijo');
    }
    // Otro día (sin Ana) sigue con 2
    assert.equal((await yogaDe(sumarDias(D1, 1))).lugares, 2);
    // El plan de 1 vez pide un solo horario
    const mal = await anotarFijo({ nombre: 'Doble', plan_id: plan.id, horarios: [{ servicio_id: clase.id, dia: DOW, hora: '09:00' }, { servicio_id: clase.id, dia: DOW, hora: '18:00' }] });
    assert.equal(mal.status, 400);
    // Un horario que no es de la clase no se puede elegir
    assert.equal((await anotarFijo({ nombre: 'Rara', horarios: [{ servicio_id: clase.id, dia: DOW, hora: '07:00' }] })).status, 400);
    // Solo lectura no anota
    assert.equal((await anotarFijo({ nombre: 'X', horarios: [{ servicio_id: clase.id, dia: DOW, hora: '09:00' }] }, lectura)).status, 403);
  });

  it('se ve en la ficha del alumno (sus clases fijas y sus próximas clases)', async () => {
    const r = await call('GET', `/api/turnos/fijas?contacto=${fijaAna.contacto.id}`, { as: duena });
    assert.equal(r.body.fijas.length, 1);
    const p = await call('GET', `/api/turnos/fijas/${fijaAna.id}/proximas`, { as: duena });
    const suyas = p.body.clases.filter((c) => c.estado === 'va').map((c) => c.inicio);
    assert.ok(suyas.includes(a(D1, '18:00')) && suyas.includes(a(D2, '18:00')), JSON.stringify(p.body.clases));
  });

  it('con Ana fija, entra un suelto y el siguiente ya no (la página y la carga manual lo respetan)', async () => {
    const b = await suelto(a(D1, '18:00'), 'Beto Suelto');
    assert.equal(b.status, 201, JSON.stringify(b.body));
    assert.equal((await yogaDe(D1)).lugares, 0);
    const c = await suelto(a(D1, '18:00'), 'Caro Suelta');
    assert.equal(c.status, 409, 'la clase está llena con Ana fija y Beto');
    const libres = await call('GET', `/api/public/turnos/${yoga.slug}/${clase.slug}/libres?dia=${D1}`, { headers: { 'x-forwarded-for': ip() } });
    assert.ok(!libres.body.libres.some((h) => h.hora === '18:00'), 'la página no ofrece la clase llena');
  });

  it('la base no deja pasarse del cupo contando a los fijos (aunque la API se saltee la revisión)', async () => {
    const { error } = await db.from('appointments').insert({ workspace_id: yoga.id, service_id: clase.id, start_at: a(D2, '18:00'), end_at: a(D2, '19:00'), status: 'confirmed', contact_name_snapshot: 'Uno' });
    assert.equal(error, null, 'con Ana fija queda 1 lugar en la otra semana');
    const { error: e2 } = await db.from('appointments').insert({ workspace_id: yoga.id, service_id: clase.id, start_at: a(D2, '18:00'), end_at: a(D2, '19:00'), status: 'confirmed', contact_name_snapshot: 'Dos' });
    assert.equal(e2?.code, '23P01', 'el tercero no entra');
  });

  it('una clase fija no se pasa del cupo: si alguna de las próximas semanas está llena, no deja elegir ese día', async () => {
    const lugares = (await call('GET', '/api/turnos/fijas/lugares', { as: duena })).body.horarios.find((h) => h.servicio_id === clase.id && h.dia === DOW && h.hora === '18:00');
    assert.equal(lugares.lugares, 0, 'D1 y D2 están llenos: no queda lugar fijo');
    const r = await anotarFijo({ nombre: 'Dani Fija', horarios: [{ servicio_id: clase.id, dia: DOW, hora: '18:00' }] });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'sin_lugar');
    assert.match(r.body.error, /No hay lugar fijo el/);
    assert.equal((await call('GET', '/api/turnos/fijas?ver=todas', { as: duena })).body.fijas.filter((x) => x.nombre === 'Dani Fija').length, 0, 'no quedó guardada a medias');
    // Otro horario con lugar, sí
    const ok = await anotarFijo({ nombre: 'Dani Fija', horarios: [{ servicio_id: pilates.id, dia: DOW, hora: '18:00' }] });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
  });

  it('quien viene fijo no se anota suelto a su propia clase', async () => {
    const r = await call('POST', '/api/turnos', { as: duena, body: { servicio_id: clase.id, inicio: a(D3, '18:00'), contacto_id: fijaAna.contacto.id } });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'ya_anotado');
  });

  it('una clase con alumnos fijos no se da de baja ni se le saca ese horario', async () => {
    const baja = await call('PATCH', `/api/turnos/servicios/${pilates.id}`, { as: duena, body: { active: false } });
    assert.equal(baja.status, 409);
    assert.match(baja.body.error, /alumno fijo/);
    const sinHora = await call('PATCH', `/api/turnos/servicios/${pilates.id}`, { as: duena, body: { horarios_fijos: { ...HORAS, [DOW]: ['09:00'] } } });
    assert.equal(sinHora.status, 409);
    assert.equal(sinHora.body.code, 'con_fijos');
  });
});

describe('CL1 · feriados, faltas y baja', () => {
  it('feriado o cierre: esa semana no hay clase, no se guarda el lugar y no se descuenta nada', async () => {
    const r = await call('PUT', '/api/turnos/config', { as: duena, body: { cierres: [{ desde: D3, motivo: 'Vacaciones de prueba' }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await yogaDe(D3), undefined, 'ese día no hay clase');
    const p = await call('GET', `/api/turnos/fijas/${fijaAna.id}/proximas?dias=21`, { as: duena });
    const ese = p.body.clases.find((c) => c.inicio === a(D3, '18:00'));
    assert.equal(ese?.estado, 'cerrado');
    const { count } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('inscripcion_id', fijaAna.id);
    assert.equal(count, 0, 'no se creó ni se descontó nada');
    await call('PUT', '/api/turnos/config', { as: duena, body: { cierres: [] } });
  });

  it('el alumno avisa que falta con su link: el lugar se libera solo esa vez', async () => {
    const token = fijaAna.link.split('/fijo/')[1];
    const ver = await publico('GET', `/api/public/fijo/${token}`);
    assert.equal(ver.status, 200, JSON.stringify(ver.body));
    assert.equal(ver.body.fija.nombre, 'Ana', 'solo el nombre de pila');
    const d2 = ver.body.fija.clases.find((c) => c.inicio === a(D2, '18:00'));
    assert.equal(d2.puede_faltar, true);
    const falta = await publico('POST', `/api/public/fijo/${token}/falta`, { inicio: a(D2, '18:00') });
    assert.equal(falta.status, 200, JSON.stringify(falta.body));
    const c2 = await yogaDe(D2);
    assert.ok(!c2.fijos.some((f) => f.nombre === 'Ana Fija'), 'esa clase ya no la cuenta');
    assert.equal(c2.lugares, 1, 'se liberó su lugar (queda el suelto de antes)');
    assert.deepEqual((await yogaDe(D1)).fijos.map((f) => f.nombre), ['Ana Fija'], 'las otras semanas sigue');
    // Avisar dos veces no duplica
    assert.equal((await publico('POST', `/api/public/fijo/${token}/falta`, { inicio: a(D2, '18:00') })).status, 200);
    const { count } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('inscripcion_id', fijaAna.id).eq('status', 'cancelled');
    assert.equal(count, 1);
    // Una clase que no es suya, no
    assert.equal((await publico('POST', `/api/public/fijo/${token}/falta`, { inicio: a(D2, '09:00') })).status, 400);
    // Al final va: si hay lugar, vuelve
    const vuelve = await publico('POST', `/api/public/fijo/${token}/falta`, { inicio: a(D2, '18:00'), deshacer: true });
    assert.equal(vuelve.status, 200, JSON.stringify(vuelve.body));
    assert.equal((await yogaDe(D2)).lugares, 0);
  });

  it('si al final va pero ya le tomaron el lugar, se le dice', async () => {
    const token = fijaAna.link.split('/fijo/')[1];
    assert.equal((await publico('POST', `/api/public/fijo/${token}/falta`, { inicio: a(D2, '18:00') })).status, 200);
    assert.equal((await suelto(a(D2, '18:00'), 'Eva Suelta')).status, 201, 'alguien tomó el lugar libre');
    const vuelve = await publico('POST', `/api/public/fijo/${token}/falta`, { inicio: a(D2, '18:00'), deshacer: true });
    assert.equal(vuelve.status, 409);
    assert.equal(vuelve.body.code, 'sin_lugar');
  });

  it('el negocio marca la clase de un fijo: vino, no vino o que avisó que falta', async () => {
    const r = await call('POST', `/api/turnos/fijas/${fijaAna.id}/clase`, { as: duena, body: { inicio: a(D1, '18:00') } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.turno.inscripcion_id, fijaAna.id);
    assert.equal(r.body.turno.status, 'confirmed');
    const c = await yogaDe(D1);
    assert.ok(c.turnos.includes(r.body.turno.id) && !c.fijos.some((f) => f.nombre === 'Ana Fija'), 'ahora es un turno propio, sin contarla dos veces');
    assert.equal(c.lugares, 0);
    // Pedirlo de nuevo devuelve el mismo
    const otra = await call('POST', `/api/turnos/fijas/${fijaAna.id}/clase`, { as: duena, body: { inicio: a(D1, '18:00') } });
    assert.equal(otra.body.turno.id, r.body.turno.id);
    // Una clase que no es suya, no
    assert.equal((await call('POST', `/api/turnos/fijas/${fijaAna.id}/clase`, { as: duena, body: { inicio: a(D1, '09:00') } })).status, 400);
  });

  it('la baja libera los lugares desde la semana siguiente', async () => {
    const hoy = diaLocal(new Date());
    assert.equal(hastaDeLaBaja(hoy), domingoDe(hoy));
    const g = await anotarFijo({ nombre: 'Gabi Baja', horarios: [{ servicio_id: pilates.id, dia: DOW, hora: '09:00' }] });
    assert.equal(g.status, 201, JSON.stringify(g.body));
    const token = g.body.fija.link.split('/fijo/')[1];
    const baja = await publico('POST', `/api/public/fijo/${token}/baja`);
    assert.equal(baja.status, 200, JSON.stringify(baja.body));
    assert.equal(baja.body.estado, 'baja');
    assert.equal(baja.body.hasta, domingoDe(hoy));
    // Las clases de la semana que viene ya no la cuentan
    const semanaQueViene = sumarDias(domingoDe(hoy), ((DOW + 6) % 7) + 1);
    const c = (await clasesDe(semanaQueViene)).find((x) => x.nombre === 'Pilates' && x.hora === '09:00');
    assert.ok(!c.fijos.some((f) => f.nombre === 'Gabi Baja'));
    // Dos veces no
    assert.equal((await publico('POST', `/api/public/fijo/${token}/baja`)).status, 409);
    // El negocio también la puede dar de baja (con la misma regla)
    const h = await anotarFijo({ nombre: 'Hugo Baja', horarios: [{ servicio_id: pilates.id, dia: (DOW + 1) % 7, hora: '09:00' }] });
    const b2 = await call('POST', `/api/turnos/fijas/${h.body.fija.id}/baja`, { as: duena, body: {} });
    assert.equal(b2.status, 200);
    assert.equal(b2.body.fija.estado, 'baja');
    assert.equal(b2.body.fija.hasta, domingoDe(hoy));
  });
});

describe('CL1 · la página pública: planes, pedido para confirmar y "Escribinos"', () => {
  let pedido;
  it('muestra los planes, los días con lugar fijo y cómo escribirle al negocio (su WhatsApp)', async () => {
    const r = await publico('GET', `/api/public/turnos/${yoga.slug}/fijos`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.planes.length, 2);
    assert.ok(r.body.horarios.length > 0);
    const lleno = r.body.horarios.find((h) => h.servicio === clase.slug && h.dia === DOW && h.hora === '18:00');
    assert.equal(lleno.lugares, 0, 'el horario lleno se ve sin lugar');
    assert.equal(r.body.contacto.whatsapp, '5492494000888', 'el WhatsApp del negocio, no el de Halyon');
    const emp = await publico('GET', `/api/public/turnos/${yoga.slug}`);
    assert.equal(emp.body.planes.length, 2, 'la página sabe que hay planes');
  });

  it('el alumno pide un plan con sus días: entra "para confirmar" y lo ve el equipo en lo nuevo', async () => {
    const plan = (await publico('GET', `/api/public/turnos/${yoga.slug}/fijos`)).body.planes.find((p) => p.veces === 2);
    const dias = [(DOW + 2) % 7, (DOW + 4) % 7];
    const mal = await publico('POST', `/api/public/turnos/${yoga.slug}/fijos`, { plan_id: plan.id, horarios: [{ servicio: clase.slug, dia: dias[0], hora: '18:00' }], nombre: 'Flor Pedido', telefono: '249 411 0055' });
    assert.equal(mal.status, 400, 'el plan de 2 pide 2 horarios');
    const lleno = await publico('POST', `/api/public/turnos/${yoga.slug}/fijos`, { plan_id: plan.id, horarios: [{ servicio: clase.slug, dia: DOW, hora: '18:00' }, { servicio: clase.slug, dia: dias[1], hora: '18:00' }], nombre: 'Flor Pedido', telefono: '249 411 0055' });
    assert.equal(lleno.status, 409, 'un horario lleno no se puede elegir');
    const r = await publico('POST', `/api/public/turnos/${yoga.slug}/fijos`, { plan_id: plan.id, horarios: dias.map((d) => ({ servicio: clase.slug, dia: d, hora: '18:00' })), nombre: 'Flor Pedido', telefono: '249 411 0055' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    pedido = r.body.fija;
    assert.equal(pedido.estado, 'pendiente');
    assert.match(pedido.codigo, /^F-[A-Z0-9]{6}$/);
    assert.match(pedido.whatsapp.link, /wa\.me\/5492494000888/);
    // Un pedido pendiente ya guarda el lugar
    const lug = (await call('GET', '/api/turnos/fijas/lugares', { as: duena })).body.horarios.find((h) => h.servicio_id === clase.id && h.dia === dias[0] && h.hora === '18:00');
    assert.equal(lug.lugares, 1);
    const nuevos = await call('GET', '/api/turnos/nuevos', { as: duena });
    const item = nuevos.body.items.find((x) => x.tipo === 'fija');
    assert.ok(item, JSON.stringify(nuevos.body.items));
    assert.match(item.que, /2 veces por semana/);
    // Otro pedido del mismo teléfono no pasa (mensaje genérico, D4-8)
    const otra = await publico('POST', `/api/public/turnos/${yoga.slug}/fijos`, { plan_id: plan.id, horarios: dias.map((d) => ({ servicio: pilates.slug, dia: d, hora: '09:00' })), nombre: 'Flor Pedido', telefono: '2494110055' });
    assert.equal(otra.status, 409);
    assert.equal(otra.body.code, 'tope');
  });

  it('escribe por WhatsApp con su código: la charla queda unida y se le dice que lo recibimos (sin "confirmado")', async () => {
    await escribe('5492494110055', `Hola! Pedí el plan. Mi código es ${pedido.codigo}.`);
    const { data } = await db.from('inscripciones_fijas').select('conversacion_id, estado').eq('codigo', pedido.codigo).single();
    assert.ok(data.conversacion_id);
    assert.equal(data.estado, 'pendiente');
    const { _enviadosSimulados } = await import('../src/lib/zernio.js');
    const texto = _enviadosSimulados().map((e) => e.message ?? e.text ?? JSON.stringify(e)).join('\n');
    assert.match(texto, /Recibimos tu pedido/);
  });

  it('el negocio lo confirma y se le avisa por esa charla', async () => {
    const lista = (await call('GET', '/api/turnos/fijas?ver=pendientes', { as: duena })).body.fijas;
    const f = lista.find((x) => x.nombre === 'Flor Pedido');
    const r = await call('PATCH', `/api/turnos/fijas/${f.id}`, { as: duena, body: { estado: 'activa' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.fija.estado, 'activa');
    assert.equal(r.body.aviso?.enviado, 'texto');
    // No se confirma dos veces
    assert.equal((await call('PATCH', `/api/turnos/fijas/${f.id}`, { as: duena, body: { estado: 'activa' } })).status, 409);
  });

  it('el negocio puede rechazar un pedido: deja de ocupar', async () => {
    const plan = (await publico('GET', `/api/public/turnos/${yoga.slug}/fijos`)).body.planes.find((p) => p.veces === 1);
    const r = await publico('POST', `/api/public/turnos/${yoga.slug}/fijos`, { plan_id: plan.id, horarios: [{ servicio: pilates.slug, dia: (DOW + 3) % 7, hora: '18:00' }], nombre: 'Rocío Rechazo', telefono: '249 411 0066' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const f = (await call('GET', '/api/turnos/fijas?ver=pendientes', { as: duena })).body.fijas.find((x) => x.nombre === 'Rocío Rechazo');
    const rech = await call('PATCH', `/api/turnos/fijas/${f.id}`, { as: duena, body: { estado: 'rechazada', motivo: 'Ese horario lo cerramos' } });
    assert.equal(rech.body.fija.estado, 'rechazada');
    const lug = (await call('GET', '/api/turnos/fijas/lugares', { as: duena })).body.horarios.find((h) => h.servicio_id === pilates.id && h.dia === (DOW + 3) % 7 && h.hora === '18:00');
    assert.equal(lug.lugares, 3);
  });

  it('"Escribinos": sin WhatsApp conectado usa el teléfono de la página, o su mail', async () => {
    const { contactoDelNegocio } = await import('../src/routes/clases-fijas.js');
    const base = { id: randomUUID(), config: { pagina: { telefono: '249 400 1234' } } };
    assert.deepEqual(await contactoDelNegocio(base), { telefono: '2494001234' });
    assert.deepEqual(await contactoDelNegocio({ id: randomUUID(), config: { pagina: { mail: 'hola@casayoga.test' } } }), { mail: 'hola@casayoga.test' });
    assert.deepEqual(await contactoDelNegocio({ id: randomUUID(), config: { pagina: { whatsapp: '249 400 5555' } } }), { whatsapp: '5492494005555' });
  });
});

describe('CL1 · el agente y Pipo saben de las clases fijas', () => {
  it('el agente: "¿a qué clases vengo fijo?" y "¿cuántos lugares quedan?"', async () => {
    const { ejecutarAgenda } = await import('../src/services/bot-agenda.js');
    const { data: w } = await db.from('workspaces').select('*').eq('id', yoga.id).single();
    const { data: c } = await db.from('contacts').select('id, name, phone').eq('id', fijaAna.contacto.id).single();
    const r = await ejecutarAgenda('mis_clases_fijas', {}, { ws: yoga.id, w, contacto: c });
    assert.equal(r.ok, true);
    assert.equal(r.clases_fijas.length, 1);
    assert.match(r.clases_fijas[0].dias, /18/);
    assert.match(r.clases_fijas[0].link_para_avisar_o_darse_de_baja, /\/fijo\//);
    const l = await ejecutarAgenda('lugares_fijos', { clase: 'yoga' }, { ws: yoga.id, w, contacto: c });
    assert.equal(l.ok, true);
    assert.ok(l.horarios.some((h) => h.lugares_fijos === 0), 'dice cuáles están llenos');
    assert.match(l.link_para_anotarse_fijo, /\?fijo=1/);
    // Otra persona no ve las de Ana
    const nadie = await ejecutarAgenda('mis_clases_fijas', {}, { ws: yoga.id, w, contacto: { id: randomUUID(), name: 'Otra' } });
    assert.equal(nadie.clases_fijas.length, 0);
  });

  it('Pipo: a qué clases viene fijo un alumno y quiénes vienen fijos, solo con acceso a Clases', async () => {
    const { ejecutarDelRubro, herramientasDelRubro } = await import('../src/services/pipo-rubro.js');
    const { perfilDe } = await import('../src/services/plantillas.js');
    const { data: w } = await db.from('workspaces').select('*').eq('id', yoga.id).single();
    const perfil = perfilDe(w);
    assert.ok(herramientasDelRubro(perfil, null).some((h) => h.function.name === 'clases_fijas'));
    const r = await ejecutarDelRubro('clases_fijas', { alumno: 'ana' }, { ws: yoga.id, w, perfil, accesos: null, modulos: {}, user: duena });
    assert.equal(r.ok, true);
    assert.equal(r.alumnos[0].alumno, 'Ana Fija');
    assert.ok(!JSON.stringify(r).includes('411'), 'sin teléfonos');
    const porClase = await ejecutarDelRubro('clases_fijas', { clase: 'yoga' }, { ws: yoga.id, w, perfil, accesos: null, modulos: {}, user: duena });
    assert.ok(porClase.clases.some((c) => c.vienen_fijos.includes('Ana Fija')));
    // Sin acceso a Turnos, no se ofrece ni se ejecuta
    assert.ok(!herramientasDelRubro(perfil, { turnos: 'no' }).some((h) => h.function.name === 'clases_fijas'));
    const no = await ejecutarDelRubro('clases_fijas', {}, { ws: yoga.id, w, perfil, accesos: { turnos: 'no' }, modulos: {}, user: duena });
    assert.equal(no.ok, false);
  });
});

describe('AU-50 · tope configurable y la clase entera', () => {
  it('el tope por persona en la página lo elige el negocio (10 en clases) y las clases fijas no cuentan', async () => {
    await call('PUT', '/api/turnos/config', { as: duena, body: { tope_reservas: 2 } });
    const tel = '249 411 0777';
    const dia = sumarDias(D1, 1);
    const r1 = await publico('POST', `/api/public/turnos/${yoga.slug}/${pilates.slug}`, { inicio: a(dia, '09:00'), nombre: 'Tope Uno', telefono: tel });
    const r2 = await publico('POST', `/api/public/turnos/${yoga.slug}/${pilates.slug}`, { inicio: a(dia, '18:00'), nombre: 'Tope Uno', telefono: tel });
    assert.equal(r1.status, 201, JSON.stringify(r1.body));
    assert.equal(r2.status, 201, JSON.stringify(r2.body));
    const r3 = await publico('POST', `/api/public/turnos/${yoga.slug}/${pilates.slug}`, { inicio: a(sumarDias(dia, 1), '09:00'), nombre: 'Tope Uno', telefono: tel });
    assert.equal(r3.status, 409);
    assert.equal(r3.body.code, 'tope');
    // Ana tiene clases fijas y una clase de fijo pasada a turno: no le cuentan
    await call('PUT', '/api/turnos/config', { as: duena, body: { tope_reservas: 1 } });
    const ana = await publico('POST', `/api/public/turnos/${yoga.slug}/${pilates.slug}`, { inicio: a(sumarDias(dia, 2), '09:00'), nombre: 'Ana Fija', telefono: '249 411 0001' });
    assert.equal(ana.status, 201, JSON.stringify(ana.body));
    await call('PUT', '/api/turnos/config', { as: duena, body: { tope_reservas: 10 } });
  });

  it('cancelar la clase entera: se cancela para sueltos y fijos, deja de ofrecerse y avisa (24 h texto; si no, lo explica)', async () => {
    const dia = sumarDias(D1, 2);
    const h = '09:00';
    // Una fija ese día y hora, un suelto que escribió hace poco y otro que no
    const f = await anotarFijo({ nombre: 'Iris Fija', horarios: [{ servicio_id: pilates.id, dia: diaDeLaSemana(dia), hora: h }] });
    assert.equal(f.status, 201, JSON.stringify(f.body));
    await escribe('5492494110088', 'Hola, me quiero anotar');
    const { data: conv } = await db.from('conversaciones').select('contact_id').eq('workspace_id', yoga.id).ilike('contacto_ref', '%2494110088').single();
    const conCharla = await call('POST', '/api/turnos', { as: duena, body: { servicio_id: pilates.id, inicio: a(dia, h), contacto_id: conv.contact_id } });
    assert.equal(conCharla.status, 201, JSON.stringify(conCharla.body));
    assert.equal((await call('POST', '/api/turnos', { as: duena, body: { servicio_id: pilates.id, inicio: a(dia, h), nombre: 'Juan Sin Charla', telefono: '249 411 0099' } })).status, 201);
    const r = await call('POST', '/api/turnos/clases/sesion', { as: duena, body: { servicio_id: pilates.id, inicio: a(dia, h), accion: 'cancelar', motivo: 'La profe está enferma', avisar: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.anotados, 3);
    assert.equal(r.body.avisados, 1, 'al que escribió hace poco le sale el texto');
    assert.equal(r.body.sin_aviso.length, 2);
    assert.ok(r.body.sin_aviso.every((x) => /24 horas|plantilla|teléfono/.test(x.explicacion)), JSON.stringify(r.body.sin_aviso));
    const c = (await clasesDe(dia)).find((x) => x.nombre === 'Pilates' && x.hora === h);
    assert.equal(c.sesion?.estado, 'cancelada');
    const libres = await call('GET', `/api/public/turnos/${yoga.slug}/${pilates.slug}/libres?dia=${dia}`, { headers: { 'x-forwarded-for': ip() } });
    assert.ok(!libres.body.libres.some((x) => x.hora === h), 'la clase cancelada no se ofrece');
    const { data: turnos } = await db.from('appointments').select('status, cancellation_reason').eq('workspace_id', yoga.id).eq('start_at', a(dia, h)).eq('service_id', pilates.id);
    assert.ok(turnos.length === 3 && turnos.every((t) => t.status === 'cancelled' && t.cancellation_reason === 'La profe está enferma'));
    // Dos veces no
    assert.equal((await call('POST', '/api/turnos/clases/sesion', { as: duena, body: { servicio_id: pilates.id, inicio: a(dia, h), accion: 'cancelar' } })).status, 409);
    // Solo lectura no
    assert.equal((await call('POST', '/api/turnos/clases/sesion', { as: lectura, body: { servicio_id: pilates.id, inicio: a(dia, '18:00'), accion: 'cancelar' } })).status, 403);
  });

  it('mover la clase entera: todos (sueltos y fijos) pasan al horario nuevo, si entran', async () => {
    const dia = sumarDias(D1, 3);
    const f = await anotarFijo({ nombre: 'Juli Fija', horarios: [{ servicio_id: pilates.id, dia: diaDeLaSemana(dia), hora: '18:00' }] });
    assert.equal(f.status, 201, JSON.stringify(f.body));
    assert.equal((await call('POST', '/api/turnos', { as: duena, body: { servicio_id: pilates.id, inicio: a(dia, '18:00'), nombre: 'Kike Suelto' } })).status, 201);
    // A las 09 del mismo día ya hay 2 anotados: con 3 de cupo, los 2 de las 18 no entran
    for (const n of ['Lu', 'Mo']) assert.equal((await call('POST', '/api/turnos', { as: duena, body: { servicio_id: pilates.id, inicio: a(dia, '09:00'), nombre: n } })).status, 201);
    const noEntran = await call('POST', '/api/turnos/clases/sesion', { as: duena, body: { servicio_id: pilates.id, inicio: a(dia, '18:00'), accion: 'mover', nuevo_inicio: a(dia, '09:00') } });
    assert.equal(noEntran.status, 409);
    assert.equal(noEntran.body.code, 'no_entran');
    const r = await call('POST', '/api/turnos/clases/sesion', { as: duena, body: { servicio_id: pilates.id, inicio: a(dia, '18:00'), accion: 'mover', nuevo_inicio: a(dia, '20:00'), avisar: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.anotados, 2);
    const clases = await clasesDe(dia);
    const nueva = clases.find((x) => x.nombre === 'Pilates' && x.hora === '20:00');
    assert.ok(nueva, 'la clase aparece a la hora nueva');
    assert.equal(nueva.turnos.length, 2);
    assert.equal(nueva.movida_de, a(dia, '18:00'));
    assert.equal(clases.find((x) => x.nombre === 'Pilates' && x.hora === '18:00')?.sesion?.estado, 'movida');
    // La semana siguiente, Juli sigue fija a las 18
    assert.ok((await clasesDe(sumarDias(dia, 7))).find((x) => x.nombre === 'Pilates' && x.hora === '18:00').fijos.some((x) => x.nombre === 'Juli Fija'));
  });
});
