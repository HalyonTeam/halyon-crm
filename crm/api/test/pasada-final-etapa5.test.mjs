// Pasada final de control de la etapa 5 (30/09): lo que se encontró al
// revisar todo junto antes de publicar la beta. Cada prueba falla con el
// código de antes del arreglo.
//  1. Las páginas públicas no dejan averiguar si un teléfono ya es cliente:
//     un horario lleno contesta "sin lugar" u "ocupado" antes de mirar el tope
//     por teléfono (clases fijas y reserva de turnos).
//  2. Avisar al cliente desde un turno con un texto propio pide poder escribir
//     en Chats (y ver esa charla, con "solo lo suyo").
//  3. "Listo, ya los vi" desde soporte (sin persona del equipo) no marca nada
//     para todo el equipo.
//  4. Pipo no muestra propiedades que cuelgan de una oportunidad de otro
//     vendedor, ni el título de una reunión ajena, a quien ve solo lo suyo.
//  5. El número de operación de un canje o de una gift card vale solo para
//     su tarjeta.
//  6. El link del alumno fijo no muestra una nota interna del equipo.
//  7. Wallet: la clase de Google es una por empresa (no por nombre) y la
//     contraseña de la clave de Apple no va en la línea de comando.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { randomBytes, randomUUID } from 'node:crypto';
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.GOOGLE_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { diaLocal, instante, diaDeLaSemana } = await import('../src/services/turnos.js');

const DIA_MS = 86_400_000;
const TODOS = [['08:00', '21:00']];
const SIEMPRE = { 0: TODOS, 1: TODOS, 2: TODOS, 3: TODOS, 4: TODOS, 5: TODOS, 6: TODOS };
const HORAS = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, ['18:00']]));
const enDias = (n) => diaLocal(new Date(Date.now() + n * DIA_MS));
const a = (dia, hhmm) => instante(dia, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))).toISOString();
const ip = () => `10.30.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const publico = (metodo, ruta, body) => call(metodo, ruta, { body, headers: { 'x-forwarded-for': ip() } });
const tel = () => `249 4${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`;
const creadas = [];

after(async () => {
  for (const id of creadas) {
    for (const t of ['fidelidad_movimientos', 'gift_card_movimientos', 'gift_cards', 'fidelidad_tarjetas', 'inscripciones_fijas_horarios', 'appointments', 'inscripciones_fijas', 'reuniones', 'projects', 'leads', 'services', 'mensajes', 'conversaciones', 'notificaciones', 'actividad', 'contacts']) {
      await db.from(t).delete().eq('workspace_id', id);
    }
  }
  await cleanup();
  await stopApi();
});

describe('1 · las páginas públicas no dicen si un teléfono ya es cliente', () => {
  let yoga;
  let pelu;
  let clase;
  let corte;
  const D1 = enDias(3);

  before(async () => {
    yoga = await createWorkspace({ name: 'Yoga pasada', extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', config: { turnos: { tipo: 'clases', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0, dias_adelante: 60 } } } });
    creadas.push(yoga.id);
    let r = await call('POST', '/api/turnos/servicios', { as: yoga.users[0], body: { name: 'Yoga', duration_minutes: 60, cupo: 2, horarios_fijos: HORAS } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    clase = r.body.servicio;
    r = await call('PUT', '/api/turnos/config', { as: yoga.users[0], body: { planes: [{ nombre: '1 vez', veces: 1 }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));

    pelu = await createWorkspace({ name: 'Pelu pasada', extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', config: { turnos: { tipo: 'servicios', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0, dias_adelante: 60 } } } });
    creadas.push(pelu.id);
    r = await call('POST', '/api/turnos/servicios', { as: pelu.users[0], body: { name: 'Corte', duration_minutes: 60 } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    corte = r.body.servicio;
    r = await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { tope_reservas: 1 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  });

  it('clases fijas: con el horario lleno, el que ya es alumno y uno nuevo reciben lo mismo ("sin lugar")', async () => {
    const plan = (await publico('GET', `/api/public/turnos/${yoga.slug}/fijos`)).body.planes[0];
    const pedir = (telefono, nombre) => publico('POST', `/api/public/turnos/${yoga.slug}/fijos`, { plan_id: plan.id, horarios: [{ servicio: clase.slug, dia: diaDeLaSemana(D1), hora: '18:00' }], nombre, telefono });
    const alumno = tel();
    assert.equal((await pedir(alumno, 'Ana Alumna')).status, 201);
    assert.equal((await pedir(tel(), 'Beto Alumno')).status, 201, 'la clase de 2 queda llena');
    const yaEs = await pedir(alumno, 'Ana Alumna');
    const nuevo = await pedir(tel(), 'Carla Curiosa');
    assert.equal(yaEs.status, 409);
    assert.equal(yaEs.body.code, 'sin_lugar', 'antes decía "tope" solo si el teléfono ya era alumno');
    assert.deepEqual({ status: yaEs.status, code: yaEs.body.code, error: yaEs.body.error }, { status: nuevo.status, code: nuevo.body.code, error: nuevo.body.error });
  });

  it('reserva de turnos: con el horario ocupado, el que ya tiene turno y uno nuevo reciben lo mismo ("ocupado")', async () => {
    const inicio = a(enDias(4), '10:00');
    const reservar = (telefono, nombre) => publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { inicio, nombre, telefono });
    const cliente = tel();
    const r = await reservar(cliente, 'Dani Cliente');
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const yaTiene = await reservar(cliente, 'Dani Cliente');
    const nuevo = await reservar(tel(), 'Eva Curiosa');
    assert.equal(yaTiene.body.code, 'ocupado', 'antes decía "tope" solo si el teléfono ya tenía turnos');
    assert.deepEqual({ status: yaTiene.status, code: yaTiene.body.code, error: yaTiene.body.error }, { status: nuevo.status, code: nuevo.body.code, error: nuevo.body.error });
    // Con un horario libre, el tope por teléfono sigue andando (mensaje genérico D4-8)
    const otro = await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { inicio: a(enDias(4), '12:00'), nombre: 'Dani Cliente', telefono: cliente });
    assert.equal(otro.body.code, 'tope');
  });
});

describe('2 y 3 · avisar al cliente y "ya los vi"', () => {
  let est;
  let duena;
  let operador;
  let vendedora;
  let turno;
  before(async () => {
    est = await createWorkspace({
      name: 'Estudio pasada',
      members: [{ role: 'owner' }, { role: 'operador' }, { role: 'vendedor' }],
      extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', config: { turnos: { tipo: 'servicios', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0 }, equipo: { vendedor_ve: 'lo_suyo', accesos: { operador: { charlas: 'no' } } } } },
    });
    creadas.push(est.id);
    [duena, operador, vendedora] = est.users;
    const s = await call('POST', '/api/turnos/servicios', { as: duena, body: { name: 'Masaje', duration_minutes: 60 } });
    const { data: c } = await db.from('contacts').insert({ workspace_id: est.id, name: 'Flor Cliente', phone: '+5492494777001' }).select('id').single();
    const { data: t } = await db.from('appointments').insert({ workspace_id: est.id, service_id: s.body.servicio.id, contact_id: c.id, contact_name_snapshot: 'Flor Cliente', contact_phone_snapshot: '+5492494777001', start_at: a(enDias(5), '10:00'), end_at: a(enDias(5), '11:00'), status: 'confirmed', source: 'web' }).select('id').single();
    turno = t.id;
    // Su charla de WhatsApp es de la dueña (asignada) y está dentro de las 24 h
    await db.from('conversaciones').insert({ workspace_id: est.id, canal: 'whatsapp', cuenta: 'wa-pasada', contacto_ref: '+5492494777001', contact_id: c.id, asignada_a: duena.memberId, ultimo_entrante_at: new Date().toISOString() });
  });

  const avisar = (as, body) => call('POST', `/api/turnos/${turno}/avisar`, { as, body });

  it('sin Chats, un texto propio no sale (antes salía cualquier texto por la charla del cliente)', async () => {
    const r = await avisar(operador, { tipo: 'confirmacion', texto: 'Hola, soy yo con un texto cualquiera' });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.code, 'sin_chats');
    // El aviso armado (sin cambiar el texto) sigue igual: no es un 403
    const armado = await avisar(operador, { tipo: 'confirmacion' });
    assert.notEqual(armado.status, 403);
  });

  it('con "solo lo suyo", tampoco en la charla de otra persona; la dueña sí puede cambiar el texto', async () => {
    const r = await avisar(vendedora, { tipo: 'confirmacion', texto: 'Texto propio de la vendedora' });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    const d = await avisar(duena, { tipo: 'confirmacion', texto: 'Texto propio de la dueña' });
    assert.notEqual(d.status, 403, JSON.stringify(d.body));
  });

  it('"Listo, ya los vi" desde soporte (sin persona del equipo) no marca nada para el equipo', async () => {
    const { data: nuevo } = await db.from('appointments').insert({ workspace_id: est.id, contact_name_snapshot: 'Entró recién', start_at: a(enDias(6), '10:00'), end_at: a(enDias(6), '11:00'), status: 'requested', source: 'web', sobreturno: true }).select('id, visto_at').single();
    assert.equal(nuevo.visto_at, null);
    const { handleVisto } = await import('../src/routes/turnos-entrantes.js');
    const req = Object.assign(Readable.from([Buffer.from('{}')]), { headers: { 'content-type': 'application/json' }, method: 'POST' });
    let status;
    const res = { setHeader() {}, writeHead(s) { status = s; return this; }, end() {}, headersSent: false };
    await handleVisto(req, res, {}, new URL('http://x/api/turnos/nuevos/visto'), { role: 'owner', workspaceId: est.id, memberId: null, superAdmin: true });
    assert.equal(status, 200);
    const { data } = await db.from('appointments').select('visto_at').eq('id', nuevo.id).single();
    assert.equal(data.visto_at, null, 'sigue sin ver para el equipo');
  });
});

describe('4 · Pipo y "solo lo suyo"', () => {
  let inmo;
  let vendA;
  let vendB;
  let ctxDe;
  before(async () => {
    inmo = await createWorkspace({
      name: 'Inmo pasada',
      members: [{ role: 'owner' }, { role: 'vendedor', name: 'Ana' }, { role: 'vendedor', name: 'Beto' }],
      extra: { plantillas: ['inmobiliaria'], sales_enabled: true, ai_features_enabled: true, config: { equipo: { vendedor_ve: 'lo_suyo' } } },
    });
    creadas.push(inmo.id);
    [, vendA, vendB] = inmo.users;
    const { data: lead } = await db.from('leads').insert({ workspace_id: inmo.id, title: 'Consulta de Beto', stage: 'nuevo', assigned_to: vendB.memberId }).select('id').single();
    await db.from('projects').insert([
      { workspace_id: inmo.id, name: 'Depto de Beto Centro', stage: 'publicada', lead_id: lead.id, rubro_data: { operacion: 'venta', direccion: 'Belgrano 100, Centro' } },
      { workspace_id: inmo.id, name: 'Depto libre Centro', stage: 'publicada', rubro_data: { operacion: 'venta', direccion: 'Mitre 200, Centro' } },
    ]);
    const { empresaConPerfil } = await import('../src/services/bot.js');
    const { w, perfil } = await empresaConPerfil(inmo.id);
    ctxDe = (u) => ({ ws: inmo.id, w, perfil, user: { role: u.role, workspaceId: inmo.id, memberId: u.memberId }, accesos: null, modulos: {} });
  });

  it('buscar en la cartera no le muestra a Ana la propiedad que sale de una oportunidad de Beto', async () => {
    const { ejecutarDelRubro } = await import('../src/services/pipo-rubro.js');
    const deAna = await ejecutarDelRubro('buscar_propiedades', { texto: 'centro' }, ctxDe(vendA));
    assert.deepEqual(deAna.propiedades.map((p) => p.nombre), ['Depto libre Centro']);
    const deBeto = await ejecutarDelRubro('buscar_propiedades', { texto: 'centro' }, ctxDe(vendB));
    assert.deepEqual(deBeto.propiedades.map((p) => p.nombre).sort(), ['Depto de Beto Centro', 'Depto libre Centro']);
  });

  it('proponer una cita encima de otra no le dice a Ana el título de la reunión ajena (a la dueña sí)', async () => {
    // Dentro de una semana, salvo que caiga en feriado (el 12/10 lo era): ahí, el próximo día que se trabaje
    const { cerradoEl, configTurnos } = await import('../src/services/turnos.js');
    const cfg = configTurnos(ctxDe(vendA).w);
    let n = 7;
    while (cerradoEl(cfg, enDias(n))) n++;
    const dia = enDias(n);
    await db.from('reuniones').insert({ workspace_id: inmo.id, titulo: 'Visita con Cliente Secreto', inicio: a(dia, '15:00'), fin: a(dia, '16:00'), estado: 'agendada' });
    const { proponerAccion } = await import('../src/services/pipo-acciones.js');
    const deAna = await proponerAccion('proponer_cita', { fecha_hora: `${dia}T15:30` }, ctxDe(vendA));
    assert.match(JSON.stringify(deAna), /ya hay otra visita/);
    assert.doesNotMatch(JSON.stringify(deAna), /Cliente Secreto/);
    const deDuena = await proponerAccion('proponer_cita', { fecha_hora: `${dia}T15:30` }, ctxDe(inmo.users[0]));
    assert.match(JSON.stringify(deDuena), /Cliente Secreto/);
  });
});

describe('5 · el número de operación vale solo para su tarjeta', () => {
  let est;
  let duena;
  let ana;
  let beto;
  before(async () => {
    est = await createWorkspace({ name: 'Fidelidad pasada', extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', config: { turnos: { tipo: 'servicios', horarios: SIEMPRE }, fidelidad: { activa: true, tipo: 'sellos', meta: 2, premio: 'Un café' } } } });
    creadas.push(est.id);
    duena = est.users[0];
    const { data: cs } = await db.from('contacts').insert([{ workspace_id: est.id, name: 'Ana Sellos' }, { workspace_id: est.id, name: 'Beto Sellos' }]).select('id, name');
    [ana, beto] = [cs.find((c) => c.name === 'Ana Sellos'), cs.find((c) => c.name === 'Beto Sellos')];
    await db.from('fidelidad_tarjetas').insert([{ workspace_id: est.id, contact_id: ana.id, saldo: 2, ganado: 2 }, { workspace_id: est.id, contact_id: beto.id, saldo: 2, ganado: 2 }]);
  });

  it('un canje con el número de otro canje no se da por hecho: responde que ya se usó', async () => {
    const operacion = randomUUID();
    const r1 = await call('POST', `/api/turnos/fidelidad/cliente/${ana.id}/canjear`, { as: duena, body: { operacion } });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    const repetido = await call('POST', `/api/turnos/fidelidad/cliente/${ana.id}/canjear`, { as: duena, body: { operacion } });
    assert.equal(repetido.body.repetido, true, 'el reintento del mismo canje sigue igual');
    const ajeno = await call('POST', `/api/turnos/fidelidad/cliente/${beto.id}/canjear`, { as: duena, body: { operacion } });
    assert.equal(ajeno.status, 409, 'antes contestaba "ok, repetido" y no descontaba nada');
    assert.equal(ajeno.body.code, 'operacion_ajena');
    const { data: t } = await db.from('fidelidad_tarjetas').select('saldo').eq('workspace_id', est.id).eq('contact_id', beto.id).single();
    assert.equal(t.saldo, 2);
  });

  it('una gift card con el número de otra tampoco', async () => {
    const { data: gs } = await db.from('gift_cards').insert([{ workspace_id: est.id, codigo: `GC-A-${randomBytes(3).toString('hex')}`, monto: 100, saldo: 100 }, { workspace_id: est.id, codigo: `GC-B-${randomBytes(3).toString('hex')}`, monto: 100, saldo: 100 }]).select('id');
    const operacion = randomUUID();
    const r1 = await call('POST', `/api/turnos/fidelidad/gift-cards/${gs[0].id}/usar`, { as: duena, body: { monto: 10, operacion } });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    const ajeno = await call('POST', `/api/turnos/fidelidad/gift-cards/${gs[1].id}/usar`, { as: duena, body: { monto: 10, operacion } });
    assert.equal(ajeno.status, 409);
    assert.equal(ajeno.body.code, 'operacion_ajena');
  });
});

describe('6 · el link del alumno fijo no muestra notas internas', () => {
  it('una falta marcada por el equipo con su nota llega sin la nota; la del alumno, con la suya', async () => {
    const yoga = await createWorkspace({ name: 'Yoga link', extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', config: { turnos: { tipo: 'clases', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0 } } } });
    creadas.push(yoga.id);
    const s = await call('POST', '/api/turnos/servicios', { as: yoga.users[0], body: { name: 'Yoga', duration_minutes: 60, cupo: 3, horarios_fijos: HORAS } });
    const D = enDias(3);
    const f = await call('POST', '/api/turnos/fijas', { as: yoga.users[0], body: { nombre: 'Gala Fija', telefono: tel(), horarios: [{ servicio_id: s.body.servicio.id, dia: diaDeLaSemana(D), hora: '18:00' }] } });
    assert.equal(f.status, 201, JSON.stringify(f.body));
    const { data: fila } = await db.from('inscripciones_fijas').select('id, token').eq('id', f.body.fija.id).single();
    const falta = (dia, motivo) => db.from('appointments').insert({ workspace_id: yoga.id, service_id: s.body.servicio.id, contact_name_snapshot: 'Gala Fija', start_at: a(dia, '18:00'), end_at: a(dia, '19:00'), status: 'cancelled', cancellation_reason: motivo, source: 'manual', inscripcion_id: fila.id, inscripcion_inicio: a(dia, '18:00') });
    await falta(D, 'Nota interna: debe dos meses');
    await falta(enDias(10), 'Avisó que falta');
    const r = await publico('GET', `/api/public/fijo/${fila.token}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const faltas = r.body.fija.clases.filter((c) => c.estado === 'falta');
    assert.equal(faltas.length, 2);
    assert.doesNotMatch(JSON.stringify(r.body), /debe dos meses/);
    assert.ok(faltas.some((c) => c.motivo === 'Avisó que falta'));
  });
});

describe('7 · Wallet', () => {
  it('Google: la clase es por empresa (dos negocios con el mismo nombre no comparten tarjeta)', async () => {
    const { datosDelPase, paseGoogle } = await import('../src/services/wallet.js');
    const env = { GOOGLE_WALLET_ISSUER_ID: '3388000000012345678' };
    const pase = (id) => paseGoogle(datosDelPase({ w: { id, name: 'Estudio Sol', brand_color: '#B4235A' }, tarjeta: { token: randomBytes(16).toString('hex'), saldo: 1 }, cfg: { meta: 10, tipo: 'sellos', premio: 'x' }, nombre: 'Sofía' }), env);
    assert.notEqual(pase(randomUUID()).clase.id, pase(randomUUID()).clase.id);
  });

  it('Apple: firma con una clave con contraseña, que no va en la línea de comando de openssl', async (t) => {
    const fuente = readFileSync(new URL('../src/services/wallet.js', import.meta.url), 'utf8');
    assert.doesNotMatch(fuente, /`pass:\$\{/, 'la contraseña no se arma como argumento');
    let dir;
    try {
      dir = mkdtempSync(join(tmpdir(), 'pasada-'));
      execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-passout', 'pass:clave-de-prueba', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '1', '-subj', '/CN=pass.test'], { stdio: 'ignore' });
    } catch {
      t.skip('sin openssl en esta compu');
      return;
    }
    const { datosDelPase, pkpass } = await import('../src/services/wallet.js');
    const datos = datosDelPase({ w: { id: randomUUID(), name: 'Estudio Sol' }, tarjeta: { token: 'b'.repeat(32), saldo: 3 }, cfg: { meta: 10, tipo: 'sellos', premio: 'Un corte' }, nombre: 'Sofía' });
    const env = { APPLE_WALLET_PASS_TYPE_ID: 'pass.team.halyon.test', APPLE_WALLET_TEAM_ID: 'ABCDE12345', APPLE_WALLET_CERT: readFileSync(join(dir, 'c.pem'), 'utf8'), APPLE_WALLET_KEY: readFileSync(join(dir, 'k.pem'), 'utf8'), APPLE_WALLET_WWDR: readFileSync(join(dir, 'c.pem'), 'utf8'), APPLE_WALLET_KEY_PASS: 'clave-de-prueba' };
    const zip = await pkpass(datos, env);
    rmSync(dir, { recursive: true, force: true });
    assert.equal(zip.readUInt32LE(0), 0x04034b50);
    assert.ok(zip.toString('latin1').includes('signature'));
  });
});
