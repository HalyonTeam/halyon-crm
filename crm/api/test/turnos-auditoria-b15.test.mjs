// Bloque 15 · arreglos de turnos y clases que salieron de la auditoría del 29/09
// (docs/crm-auditorias-consolidado-2026-09-29.md):
//  AU-39 Marcar "vino" (o "no vino") en una clase no libera el lugar ni saca al alumno.
//  AU-40 No se da de baja una clase con anotados en sesiones por venir.
//  AU-41 Reprogramar "con quien esté libre" asigna a quien está libre (como al crear).
//  AU-42 Mover o reactivar una inscripción no anota dos veces al mismo alumno.
//  AU-89 Un pedido pendiente que escribió por WhatsApp no queda "confirmado".
//  AU-35 La charla de WhatsApp queda con el mismo cliente que la reserva.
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
const { feriadoDe } = await import('../src/services/feriados.js');

const DIA_MS = 86_400_000;
const TODOS = [['08:00', '20:00']];
const SIEMPRE = { 0: TODOS, 1: TODOS, 2: TODOS, 3: TODOS, 4: TODOS, 5: TODOS, 6: TODOS };
const enDias = (n) => diaLocal(new Date(Date.now() + n * DIA_MS));
// El n-ésimo día sin feriado: cada n da un día distinto (antes, con un feriado en el
// medio, habil(3) y habil(4) caían el mismo día y las pruebas chocaban entre sí)
const habil = (n) => {
  for (let i = 1, k = 0; i < n + 60; i++) if (!feriadoDe(enDias(i)) && ++k === n) return enDias(i);
  return enDias(n);
};
const a = (dia, hhmm) => instante(dia, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))).toISOString();
const ip = () => `10.16.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

let pelu;
let yoga;
let corte;
let clase;
let ana;
let beto;
let acc;

const empresa = (nombre, turnos) =>
  createWorkspace({
    name: nombre,
    members: [{ role: 'owner' }],
    extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', ai_features_enabled: true, config: { turnos: { feriados_abiertos: [], ...turnos } } },
  });

before(async () => {
  pelu = await empresa('Pelu AU', { tipo: 'servicios', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0, dias_adelante: 60, confirmacion: 'manual' });
  yoga = await empresa('Yoga AU', { tipo: 'clases', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0, dias_adelante: 60 });
  corte = (await call('POST', '/api/turnos/servicios', { as: pelu.users[0], body: { name: 'Corte', duration_minutes: 60 } })).body.servicio;
  ana = (await call('POST', '/api/turnos/equipo', { as: pelu.users[0], body: { name: 'Ana' } })).body.persona;
  beto = (await call('POST', '/api/turnos/equipo', { as: pelu.users[0], body: { name: 'Beto' } })).body.persona;
  const r = await call('POST', '/api/turnos/servicios', { as: yoga.users[0], body: { name: 'Yoga', duration_minutes: 60, cupo: 2, horarios_fijos: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, ['09:00', '18:00']])) } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  clase = r.body.servicio;
  const id = randomUUID();
  acc = `accau${randomBytes(5).toString('hex')}`;
  await db.from('cuentas_canal').insert({ id, workspace_id: pelu.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: 'pf', proveedor_cuenta_id: acc, estado: 'conectada', datos: { numero: '+54 9 249 400-0777' } });
  const { _simularZernio } = await import('../src/lib/zernio.js');
  _simularZernio();
});

after(async () => {
  for (const w of [pelu, yoga].filter(Boolean)) {
    for (const t of ['trabajos', 'fidelidad_tarjetas', 'appointments', 'services', 'staff_members', 'mensajes', 'conversaciones', 'cuentas_canal', 'notificaciones', 'actividad']) {
      await db.from(t).delete().eq('workspace_id', w.id);
    }
  }
  await cleanup();
  await stopApi();
});

const anotar = (inicio, nombre) => call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio, nombre } });

describe('AU-39 · tomar asistencia no libera el lugar de la clase', () => {
  it('con la clase llena, marcar "vino" y "no vino" no deja anotar a otro y los alumnos siguen en la lista', async () => {
    const dia = habil(3);
    const inicio = a(dia, '09:00');
    const uno = await anotar(inicio, 'Alumna Uno');
    const dos = await anotar(inicio, 'Alumna Dos');
    assert.equal(dos.status, 201, JSON.stringify(dos.body));
    assert.equal((await call('PATCH', `/api/turnos/${uno.body.turno.id}`, { as: yoga.users[0], body: { estado: 'completed' } })).status, 200);
    assert.equal((await call('PATCH', `/api/turnos/${dos.body.turno.id}`, { as: yoga.users[0], body: { estado: 'no_show' } })).status, 200);
    const libres = await call('GET', `/api/turnos/libres?servicio=${clase.id}&dia=${dia}`, { as: yoga.users[0] });
    assert.ok(!libres.body.libres.some((h) => h.inicio === inicio), 'la de las 9 sigue completa');
    const otra = await anotar(inicio, 'Alumna Tres');
    assert.equal(otra.status, 409, 'no entra una tercera');
    // La base tampoco deja pasar una tercera (0043)
    const { error } = await db.from('appointments').insert({ workspace_id: yoga.id, service_id: clase.id, contact_name_snapshot: 'Directo a la base', start_at: inicio, end_at: new Date(new Date(inicio).getTime() + 3_600_000).toISOString(), status: 'confirmed', source: 'manual' });
    assert.equal(error?.code, '23P01', 'la base cuenta a los que vinieron y a los que faltaron');
    const clases = await call('GET', `/api/turnos/clases?dia=${dia}`, { as: yoga.users[0] });
    const sesion = clases.body.clases.find((c) => c.inicio === inicio);
    assert.equal(sesion.lugares, 0);
    assert.deepEqual([...sesion.turnos].sort(), [uno.body.turno.id, dos.body.turno.id].sort(), 'los dos siguen en la lista');
  });
});

describe('AU-42 · el mismo alumno no queda anotado dos veces', () => {
  it('mover o reactivar a una clase donde ya está da "ya anotado"', async () => {
    const dia = habil(4);
    const { data: c } = await db.from('contacts').insert({ workspace_id: yoga.id, name: 'Alumna Repetida' }).select('id').single();
    const m = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio: a(dia, '09:00'), contacto_id: c.id } });
    const t = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio: a(dia, '18:00'), contacto_id: c.id } });
    assert.equal(t.status, 201, JSON.stringify(t.body));
    const mover = await call('PATCH', `/api/turnos/${m.body.turno.id}`, { as: yoga.users[0], body: { inicio: a(dia, '18:00') } });
    assert.equal(mover.status, 409, JSON.stringify(mover.body));
    assert.equal(mover.body.code, 'ya_anotado');
    // Se cancela la de las 18, se la vuelve a anotar, y reactivar la cancelada no la duplica
    await call('PATCH', `/api/turnos/${t.body.turno.id}`, { as: yoga.users[0], body: { estado: 'cancelled' } });
    const otraVez = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: clase.id, inicio: a(dia, '18:00'), contacto_id: c.id } });
    assert.equal(otraVez.status, 201, JSON.stringify(otraVez.body));
    const reactivar = await call('PATCH', `/api/turnos/${t.body.turno.id}`, { as: yoga.users[0], body: { estado: 'confirmed' } });
    assert.equal(reactivar.status, 409, JSON.stringify(reactivar.body));
    assert.equal(reactivar.body.code, 'ya_anotado');
    const { count } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('contact_id', c.id).eq('start_at', a(dia, '18:00')).neq('status', 'cancelled');
    assert.equal(count, 1);
  });
});

describe('AU-40 · no se da de baja una clase con anotados por venir', () => {
  it('apagarla, borrarla o sacarle el cupo avisa a cuántos afecta; sin anotados, sí', async () => {
    const r = await call('POST', '/api/turnos/servicios', { as: yoga.users[0], body: { name: 'Pilates', duration_minutes: 60, cupo: 5, horarios_fijos: { [diaDeLaSemana(habil(6))]: ['10:00'] } } });
    const pilates = r.body.servicio;
    const t = await call('POST', '/api/turnos', { as: yoga.users[0], body: { servicio_id: pilates.id, inicio: a(habil(6), '10:00'), nombre: 'Alumna Pilates' } });
    assert.equal(t.status, 201, JSON.stringify(t.body));
    for (const [metodo, body] of [['PATCH', { active: false }], ['PATCH', { cupo: null }], ['DELETE', undefined]]) {
      const x = await call(metodo, `/api/turnos/servicios/${pilates.id}`, { as: yoga.users[0], body });
      assert.equal(x.status, 409, `${metodo} ${JSON.stringify(body)}: ${JSON.stringify(x.body)}`);
      assert.equal(x.body.code, 'con_anotados');
      assert.match(x.body.error, /1 persona anotada/);
    }
    await call('PATCH', `/api/turnos/${t.body.turno.id}`, { as: yoga.users[0], body: { estado: 'cancelled' } });
    assert.equal((await call('PATCH', `/api/turnos/servicios/${pilates.id}`, { as: yoga.users[0], body: { active: false } })).status, 200);
  });
});

describe('AU-41 · reprogramar "con quien esté libre"', () => {
  it('guarda a quien está libre a esa hora, como al crear', async () => {
    const dia = habil(5);
    // Ana está ocupada a las 12; el turno que se mueve estaba con Ana a las 10
    await call('POST', '/api/turnos', { as: pelu.users[0], body: { servicio_id: corte.id, inicio: a(dia, '12:00'), persona_id: ana.id, nombre: 'Ocupa a Ana' } });
    const t = await call('POST', '/api/turnos', { as: pelu.users[0], body: { servicio_id: corte.id, inicio: a(dia, '10:00'), persona_id: ana.id, nombre: 'Se mueve' } });
    const r = await call('PATCH', `/api/turnos/${t.body.turno.id}`, { as: pelu.users[0], body: { inicio: a(dia, '12:00'), persona_id: null } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.turno.staff_member_id, beto.id, 'queda con Beto, que estaba libre');
  });
});

describe('AU-89 · un pedido pendiente que escribió por WhatsApp sigue "para confirmar"', () => {
  it('se le avisa que se recibió, pero no queda como confirmado; y la charla queda con el mismo cliente', async () => {
    const tel = '5492494890001';
    const pub = await call('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { body: { inicio: a(habil(7), '15:00'), nombre: 'Lucía Pendiente', telefono: `+${tel}` }, headers: { 'x-forwarded-for': ip() } });
    assert.equal(pub.status, 201, JSON.stringify(pub.body));
    assert.equal(pub.body.turno.estado, 'pending_confirmation');
    const base = await startApi();
    const evento = {
      id: `evt_${randomBytes(6).toString('hex')}`,
      event: 'message.received',
      message: { id: randomBytes(12).toString('hex'), conversationId: `conv-${tel}`, platform: 'whatsapp', platformMessageId: `wamid.${randomBytes(8).toString('hex')}`, direction: 'incoming', text: pub.body.turno.whatsapp.texto, attachments: [], sender: { id: tel, name: 'Lucía', phoneNumber: `+${tel}` }, sentAt: new Date().toISOString() },
      conversation: { id: `conv-${tel}`, participantId: tel, participantName: 'Lucía' },
      account: { id: acc, accountId: acc, platform: 'whatsapp' },
    };
    const cuerpo = JSON.stringify(evento);
    await fetch(`${base}/webhooks/zernio`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-zernio-event-id': evento.id, 'x-zernio-signature': createHmac('sha256', process.env.ZERNIO_WEBHOOK_SECRET).update(cuerpo).digest('hex') }, body: cuerpo });
    const { esperarWebhooksZernio } = await import('../src/routes/zernio.js');
    await esperarWebhooksZernio();
    const { data: t } = await db.from('appointments').select('id, status, conversacion_id, whatsapp_at, contact_id').eq('codigo', pub.body.turno.codigo).single();
    assert.equal(t.status, 'pending_confirmation');
    assert.ok(t.conversacion_id, 'quedó unido a la charla');
    assert.equal(t.whatsapp_at, null, 'no quedó como "Confirmado por WhatsApp"');
    const { data: msj } = await db.from('mensajes').select('body').eq('conversacion_id', t.conversacion_id).eq('direction', 'outbound');
    assert.match(msj[0].body, /Recibimos tu pedido/);
    const nuevos = await call('GET', '/api/turnos/nuevos', { as: pelu.users[0] });
    const item = nuevos.body.items.find((x) => x.id === t.id);
    assert.equal(item.whatsapp, false, 'la lista no dice "ya le confirmamos"');
    assert.equal(item.escribio, true, 'pero sí que escribió por WhatsApp');
    const { data: conv } = await db.from('conversaciones').select('contact_id').eq('id', t.conversacion_id).single();
    assert.equal(conv.contact_id, t.contact_id, 'la charla y el turno son del mismo cliente (AU-35)');
    // Al confirmarlo el equipo, se le manda la confirmación por esa charla y recién ahí queda confirmado
    const ok = await call('PATCH', `/api/turnos/${t.id}`, { as: pelu.users[0], body: { estado: 'confirmed' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.confirmacion?.enviado, 'texto');
    assert.ok(ok.body.turno.whatsapp_at, 'ahora sí: confirmado por WhatsApp');
    const { data: todos } = await db.from('mensajes').select('body').eq('conversacion_id', t.conversacion_id).eq('direction', 'outbound').order('created_at');
    assert.match(todos.at(-1).body, /Quedó confirmado tu turno de Corte/);
  });
});
