// Bloque 15 de la etapa 5 · Turnos y Clases para lanzar.
//  T1  El tipo de negocio se elige una vez (registro o alta); después lo cambia Halyon.
//  T3  Contactos del rubro: próximo turno y visitas en la lista.
//  T4  Wallet de Google y Apple: apagado sin credenciales; el pase se arma bien.
//  T5  Avisar el sello por WhatsApp; "vino" automático (apagado por defecto).
//  T6  Tarjetas y gift cards con búsqueda y filtros; los que más vienen.
//  T10 Feriados de Argentina, cierres y vacaciones: página, bot y carga manual.
//  T11/T12 Lo que entra sin ver (contador) y marcar visto.
//  T14 Guardar como cliente desde la reserva.
//  T15 El WhatsApp del cliente con su código une la reserva y se confirma solo;
//      avisar cambio o cancelación (24 h o plantilla, o se explica).
//  D4-5 Montos de gift cards tapados a quien no ve montos.
//  D4-8 Mensaje genérico en la reserva pública.
// Zernio, IA y mail simulados: no sale nada de verdad.
import { createHmac, generateKeyPairSync, createVerify, randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.GOOGLE_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const { diaLocal, instante, codigoEnTexto, nuevoCodigo } = await import('../src/services/turnos.js');
const { cerradoEl, feriadoDe, FERIADOS_AR, normalizarCierres, proximosFeriados } = await import('../src/services/feriados.js');
const { textoConfirmacion, textoCancelacion, textoSello, queEs, cuandoTexto } = await import('../src/services/aviso-cliente.js');
const { walletDisponible, datosDelPase, linkGoogle, pkpass, zipSimple } = await import('../src/services/wallet.js');
const { marcarVinoSolos } = await import('../src/services/vino-solo.js');
const { olvidarPermisos } = await import('../src/services/permisos.js');
const { completarRegistro } = await import('../src/services/registro.js');
const { TOPE_PUBLICO } = await import('../src/routes/turnos.js');

const SECRETO = process.env.ZERNIO_WEBHOOK_SECRET;
const DIA_MS = 86_400_000;
const TODOS = [['08:00', '20:00']];
const SIEMPRE = { 0: TODOS, 1: TODOS, 2: TODOS, 3: TODOS, 4: TODOS, 5: TODOS, 6: TODOS };
const enDias = (n) => diaLocal(new Date(Date.now() + n * DIA_MS));
/** Un día por venir que no es feriado, desde n días. */
// El n-ésimo día sin feriado: cada n da un día distinto (antes, con un feriado en el
// medio, habil(3) y habil(4) caían el mismo día y las pruebas chocaban entre sí)
const habil = (n) => {
  for (let i = 1, k = 0; i < n + 60; i++) if (!feriadoDe(enDias(i)) && ++k === n) return enDias(i);
  return enDias(n);
};
const a = (dia, hhmm) => instante(dia, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))).toISOString();
const ip = () => `10.15.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const publico = (metodo, ruta, body) => call(metodo, ruta, { body, headers: { 'x-forwarded-for': ip() } });
const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };

let pelu; // turnos de a uno, con fidelidad
let sinTipo; // turnos sin tipo elegido
let yoga; // clases
let resto; // mesas
let otra; // aislamiento
let corte; // servicio de pelu
let clase; // clase de yoga
const creadasAparte = [];
const cuentas = new Map();

const empresa = (nombre, turnos, members, extra = {}) =>
  createWorkspace({
    name: nombre,
    members,
    extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', ai_features_enabled: true, config: { turnos: { feriados_abiertos: [], ...turnos }, ...extra } },
  });

before(async () => {
  pelu = await empresa(
    'Pelu B15',
    { tipo: 'servicios', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0, dias_adelante: 120 },
    [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Recepción' }, { role: 'viewer', name: 'Lectura' }],
    { fidelidad: { activa: true, meta: 3, premio: 'Un corte gratis' }, pagina: { whatsapp: '249 400-0999' } },
  );
  await db.from('team_members').insert({ workspace_id: pelu.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
  sinTipo = await empresa('Sin tipo B15', { horarios: SIEMPRE }, [{ role: 'owner' }]);
  yoga = await empresa('Yoga B15', { tipo: 'clases', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0, dias_adelante: 120 }, [{ role: 'owner' }]);
  resto = await empresa('Resto B15', { tipo: 'gastronomia', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0, dias_adelante: 120 }, [{ role: 'owner' }, { role: 'vendedor' }]);
  otra = await empresa('Otra B15', { tipo: 'servicios', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0 }, [{ role: 'owner' }]);

  const s = await call('POST', '/api/turnos/servicios', { as: pelu.users[0], body: { name: 'Corte', duration_minutes: 60 } });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  corte = s.body.servicio;
  const c = await call('POST', '/api/turnos/servicios', { as: yoga.users[0], body: { name: 'Yoga', duration_minutes: 60, cupo: 5, horarios_fijos: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, ['18:00']])) } });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  clase = c.body.servicio;
  const m = await call('POST', '/api/turnos/salon/mesas', { as: resto.users[0], body: { nombre: 'Mesa 1', capacidad: 4 } });
  assert.equal(m.status, 201, JSON.stringify(m.body));
  await call('POST', '/api/turnos/servicios', { as: otra.users[0], body: { name: 'Corte', duration_minutes: 60 } });

  // Un WhatsApp conectado (Zernio simulado) en la peluquería y el restaurante
  for (const w of [pelu, resto]) {
    const id = randomUUID();
    const acc = `accb15${randomBytes(5).toString('hex')}`;
    cuentas.set(w.id, acc);
    const { error } = await db.from('cuentas_canal').insert({ id, workspace_id: w.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: 'pf', proveedor_cuenta_id: acc, estado: 'conectada', datos: { numero: '+54 9 249 400-0555' } });
    if (error) throw error;
  }
  const { _simularZernio } = await import('../src/lib/zernio.js');
  _simularZernio();
});

after(async () => {
  for (const w of [pelu, sinTipo, yoga, resto, otra, ...creadasAparte].filter(Boolean)) {
    for (const t of ['trabajos', 'gift_cards', 'fidelidad_tarjetas', 'appointments', 'reservations', 'resources', 'services', 'staff_members', 'ai_settings', 'mensajes', 'conversaciones', 'cuentas_canal', 'notificaciones', 'actividad', 'contacts', 'team_members', 'registros']) {
      await db.from(t).delete().eq('workspace_id', w.id);
    }
  }
  for (const w of creadasAparte) await db.from('workspaces').delete().eq('id', w.id);
  await cleanup();
  await stopApi();
});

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

/** Un WhatsApp que le entra a esa empresa desde ese teléfono (sin el +). */
async function escribe(w, telefono, texto) {
  const acc = cuentas.get(w.id);
  await webhook({
    id: `evt_${randomBytes(6).toString('hex')}`,
    event: 'message.received',
    message: { id: randomBytes(12).toString('hex'), conversationId: `conv-${telefono}`, platform: 'whatsapp', platformMessageId: `wamid.${randomBytes(8).toString('hex')}`, direction: 'incoming', text: texto, attachments: [], sender: { id: telefono, name: 'Clienta', phoneNumber: `+${telefono}` }, sentAt: new Date().toISOString() },
    conversation: { id: `conv-${telefono}`, participantId: telefono, participantName: 'Clienta' },
    account: { id: acc, accountId: acc, platform: 'whatsapp' },
  });
  const { data } = await db.from('conversaciones').select('id').eq('workspace_id', w.id).eq('contacto_ref', `+${telefono}`).single();
  return data.id;
}

const salientes = async (conversacionId) => (await db.from('mensajes').select('body, sent_by, type').eq('conversacion_id', conversacionId).eq('direction', 'outbound').order('created_at')).data ?? [];

// ═════════════════════════════════════════════════════════════════════════
describe('Piezas sueltas', () => {
  it('el código del mensaje se encuentra aunque venga en minúsculas o entre palabras', () => {
    assert.equal(codigoEnTexto('Hola! Saqué turno. Mi código es T-7K4M9Q.'), 'T-7K4M9Q');
    assert.equal(codigoEnTexto('r-abcdef'), 'R-ABCDEF');
    assert.equal(codigoEnTexto('RESERVE una mesa'), null, 'una palabra no es un código');
    assert.equal(codigoEnTexto('XT-ABCDEF'), null);
    assert.match(nuevoCodigo('T'), /^T-[A-HJ-NP-Z2-9]{6}$/);
  });

  it('feriados: vienen cargados y en orden; cierran salvo que el negocio abra', () => {
    assert.deepEqual([...FERIADOS_AR].map((f) => f.fecha), [...FERIADOS_AR].map((f) => f.fecha).sort());
    assert.equal(feriadoDe('2026-10-12').nombre, 'Día de la Diversidad Cultural');
    assert.equal(new Date('2026-10-12T12:00:00Z').getUTCDay(), 1, 'el 12 de octubre de 2026 es lunes');
    assert.ok(feriadoDe('2026-11-09'), 'el 9 de noviembre (decreto 1103/2026)');
    assert.equal(cerradoEl({ cierres: [], feriadosAbiertos: [] }, '2026-10-12').tipo, 'feriado');
    assert.equal(cerradoEl({ cierres: [], feriadosAbiertos: ['2026-10-12'] }, '2026-10-12'), null, 'abre ese feriado');
    assert.equal(cerradoEl({ cierres: [{ desde: '2027-01-10', hasta: '2027-01-20', motivo: 'Vacaciones' }], feriadosAbiertos: [] }, '2027-01-15').motivo, 'Vacaciones');
    assert.equal(cerradoEl({ cierres: [], feriadosAbiertos: [] }, '2026-10-13'), null);
    assert.deepEqual(normalizarCierres([{ desde: '2026-12-31', hasta: '2026-12-20' }, { desde: 'mal' }], '2026-09-29'), [{ desde: '2026-12-20', hasta: '2026-12-31', motivo: 'Cerrado' }], 'se da vuelta y se descarta lo roto');
    assert.ok(proximosFeriados('2026-09-29', 3).every((f) => f.fecha >= '2026-09-29'));
  });

  it('los textos para el cliente: con su nombre, el día y la hora, y sin nombrar al proveedor', () => {
    const inicio = '2026-10-15T13:00:00.000Z';
    assert.equal(cuandoTexto(inicio), 'el jueves 15 de octubre a las 10:00');
    const t = textoConfirmacion({ nombre: 'Sofía Pérez', negocio: 'Estudio Sol', que: queEs({ tipo: 'turno', servicio: 'Corte' }), inicio });
    assert.match(t, /^¡Hola Sofía! Quedó confirmado tu turno de Corte el jueves 15 de octubre a las 10:00 en Estudio Sol/);
    assert.match(textoCancelacion({ nombre: '', negocio: 'Casa Yoga', que: queEs({ tipo: 'turno', servicio: 'Yoga', clase: true }), inicio }), /^Hola, te escribimos de Casa Yoga: se canceló tu lugar en Yoga/);
    assert.match(textoSello({ nombre: 'Ana', negocio: 'E', sumo: 1, unidad: 'sello', saldo: 3, meta: 3, premio: 'Un corte', link: 'l' }), /ya tenés tu premio/);
    for (const x of [t]) assert.doesNotMatch(x, /zernio|kapso/i);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T1 · el tipo de negocio se elige una vez', () => {
  it('la dueña ve su tipo y no lo puede cambiar; se le dice que escriba a Halyon', async () => {
    const ver = await call('GET', '/api/turnos/config', { as: pelu.users[0] });
    assert.equal(ver.status, 200, JSON.stringify(ver.body));
    assert.equal(ver.body.config.tipo, 'servicios');
    assert.equal(ver.body.tipo_elegido, true);
    assert.equal(ver.body.puede_cambiar_tipo, false);
    const r = await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { tipo: 'clases' } });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'tipo_fijo');
    assert.match(r.body.error, /escribinos/);
    // Mandar el mismo tipo no es un cambio
    assert.equal((await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { tipo: 'servicios' } })).status, 200);
  });

  it('el Super Admin sí lo cambia (desde la empresa o desde su panel)', async () => {
    const ver = await call('GET', '/api/turnos/config', { as: maxi });
    assert.equal(ver.body.puede_cambiar_tipo, true);
    const r = await call('PUT', '/api/turnos/config', { as: maxi, body: { tipo: 'clases' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.config.tipo, 'clases');
    const p = await call('PATCH', `/api/super/empresas/${pelu.id}`, { as: maxi, body: { tipo_negocio: 'servicios' } });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.empresa.tipo_negocio, 'servicios');
    const { data } = await db.from('workspaces').select('config').eq('id', pelu.id).single();
    assert.equal(data.config.turnos.tipo, 'servicios');
    assert.equal(data.config.turnos.horarios['1'][0][0], '08:00', 'no se pisó el resto de la configuración');
  });

  it('una empresa que todavía no eligió, elige una sola vez', async () => {
    const ver = await call('GET', '/api/turnos/config', { as: sinTipo.users[0] });
    assert.equal(ver.body.tipo_elegido, false);
    assert.equal(ver.body.puede_cambiar_tipo, true);
    assert.equal((await call('PUT', '/api/turnos/config', { as: sinTipo.users[0], body: { tipo: 'clases' } })).status, 200);
    assert.equal((await call('PUT', '/api/turnos/config', { as: sinTipo.users[0], body: { tipo: 'servicios' } })).status, 409);
  });

  it('se elige en el alta del Super Admin y en el registro propio', async () => {
    const alta = await call('POST', '/api/super/empresas', { as: maxi, body: { nombre: `Yoga alta ${randomBytes(3).toString('hex')}`, plantillas: ['turnos'], tipo_negocio: 'clases', ia: false, dueno: { nombre: 'Dueña', email: `alta-${randomBytes(3).toString('hex')}@test.halyon` } } });
    assert.equal(alta.status, 201, JSON.stringify(alta.body));
    creadasAparte.push({ id: alta.body.empresa.id });
    assert.equal(alta.body.empresa.tipo_negocio, 'clases');
    const uid = `test-reg-${randomBytes(4).toString('hex')}`;
    const reg = await completarRegistro({ persona: { uid, email: `${uid}@test.halyon`, email_verified: true }, datos: { nombre: 'Lu', negocio: `Pilates ${uid}`, plantilla: 'turnos', tipo_negocio: 'clases' } });
    creadasAparte.push({ id: reg.id });
    const { data } = await db.from('workspaces').select('config').eq('id', reg.id).single();
    assert.equal(data.config.turnos.tipo, 'clases');
    const { data: r } = await db.from('registros').select('tipo_negocio').eq('workspace_id', reg.id).single();
    assert.equal(r.tipo_negocio, 'clases');
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T10 · feriados, cierres y vacaciones', () => {
  const feriado = proximosFeriados(enDias(1), 5).find((f) => f.fecha <= enDias(110))?.fecha;

  it('un feriado no se ofrece (panel, página y días) salvo que el negocio abra', async () => {
    assert.ok(feriado, 'hay un feriado en los próximos meses');
    const libres = await call('GET', `/api/turnos/libres?servicio=${corte.id}&dia=${feriado}`, { as: pelu.users[0] });
    assert.deepEqual(libres.body.libres, []);
    assert.match(libres.body.cerrado, /^Feriado: /);
    const pub = await publico('GET', `/api/public/turnos/${pelu.slug}/${corte.slug}/libres?dia=${feriado}`);
    assert.deepEqual(pub.body.libres, []);
    const cfg = await call('GET', '/api/turnos/config', { as: pelu.users[0] });
    assert.ok(cfg.body.feriados.some((f) => f.fecha === feriado), 'la configuración trae la lista para elegir');
    const abre = await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { feriados_abiertos: [feriado] } });
    assert.equal(abre.status, 200, JSON.stringify(abre.body));
    assert.deepEqual(abre.body.config.feriados_abiertos, [feriado]);
    const ahora = await call('GET', `/api/turnos/libres?servicio=${corte.id}&dia=${feriado}`, { as: pelu.users[0] });
    assert.ok(ahora.body.libres.length > 0, 'abrió ese feriado');
    assert.equal(ahora.body.cerrado, undefined);
    assert.equal((await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { feriados_abiertos: ['2026-10-13'] } })).status, 400, 'un día que no es feriado no entra');
    await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { feriados_abiertos: [] } });
  });

  it('vacaciones: ni la página, ni el agente, ni la carga manual sin forzar; forzado sí', async () => {
    const desde = habil(20);
    const medio = enDias(21);
    const r = await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { cierres: [{ desde: enDias(22), hasta: desde, motivo: 'Vacaciones' }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.config.cierres, [{ desde, hasta: enDias(22), motivo: 'Vacaciones' }], 'se ordena');
    const libres = await call('GET', `/api/turnos/libres?servicio=${corte.id}&dia=${medio}`, { as: pelu.users[0] });
    assert.deepEqual(libres.body.libres, []);
    assert.equal(libres.body.cerrado, 'Vacaciones');
    const dias = await publico('GET', `/api/public/turnos/${pelu.slug}/${corte.slug}/dias?desde=${desde}`);
    assert.equal(dias.body.dias[0].libres, 0);
    assert.equal(dias.body.dias[0].cerrado, 'Vacaciones');
    const res = await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { inicio: a(medio, '10:00'), nombre: 'Vacaciones Pública', telefono: '2494 81-0001' });
    assert.equal(res.status, 409, JSON.stringify(res.body));
    const manual = await call('POST', '/api/turnos', { as: pelu.users[1], body: { servicio_id: corte.id, inicio: a(medio, '10:00'), nombre: 'Sin forzar' } });
    assert.equal(manual.status, 409, 'la carga manual también lo respeta');
    const forzado = await call('POST', '/api/turnos', { as: pelu.users[1], body: { servicio_id: corte.id, inicio: a(medio, '10:00'), nombre: 'A propósito', forzar: true } });
    assert.equal(forzado.status, 201, JSON.stringify(forzado.body));
    // El agente usa las mismas reglas que la página
    const { horariosLibres, configTurnos } = await import('../src/services/turnos.js');
    const { data: w } = await db.from('workspaces').select('config, plantillas').eq('id', pelu.id).single();
    assert.deepEqual(await horariosLibres({ ws: pelu.id, cfg: configTurnos(w), servicio: corte, dia: medio, publico: true }), []);
    assert.equal((await call('PUT', '/api/turnos/config', { as: pelu.users[1], body: { cierres: [] } })).status, 403, 'ventas no toca los horarios');
  });

  it('las clases y las mesas también cierran', async () => {
    const dia = habil(30);
    const antes = await call('GET', `/api/turnos/libres?servicio=${clase.id}&dia=${dia}`, { as: yoga.users[0] });
    assert.equal(antes.body.libres.length, 1);
    await call('PUT', '/api/turnos/config', { as: yoga.users[0], body: { cierres: [{ desde: dia, motivo: 'Cerramos por mudanza' }] } });
    const despues = await call('GET', `/api/turnos/libres?servicio=${clase.id}&dia=${dia}`, { as: yoga.users[0] });
    assert.deepEqual(despues.body.libres, []);
    assert.equal(despues.body.cerrado, 'Cerramos por mudanza');
    const mesasAntes = await publico('GET', `/api/public/mesas/${resto.slug}/libres?dia=${dia}&personas=2`);
    assert.ok(mesasAntes.body.libres.length > 0);
    await call('PUT', '/api/turnos/config', { as: resto.users[0], body: { cierres: [{ desde: dia, hasta: dia }] } });
    const mesas = await publico('GET', `/api/public/mesas/${resto.slug}/libres?dia=${dia}&personas=2`);
    assert.deepEqual(mesas.body.libres, []);
    await call('PUT', '/api/turnos/config', { as: resto.users[0], body: { cierres: [] } });
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T11/T12 · lo que entra sin ver', () => {
  let web;

  it('lo que entra por la página queda sin ver y con código; lo que carga el equipo, no', async () => {
    const dia = habil(3);
    const r = await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { inicio: a(dia, '11:00'), nombre: 'Nueva Pública', telefono: '2494 82-0001' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.turno.codigo, /^T-/);
    // T15: la página lleva a mandar un WhatsApp al número conectado, con el mensaje y el código
    assert.equal(r.body.turno.whatsapp.numero, '5492494000555');
    assert.match(decodeURIComponent(r.body.turno.whatsapp.link), new RegExp(`Mi código es ${r.body.turno.codigo}`));
    await call('POST', '/api/turnos', { as: pelu.users[1], body: { servicio_id: corte.id, inicio: a(dia, '12:00'), nombre: 'Cargado a mano' } });
    const n = await call('GET', '/api/turnos/nuevos', { as: pelu.users[1] });
    assert.equal(n.status, 200, JSON.stringify(n.body));
    assert.ok(n.body.items.some((x) => x.nombre === 'Nueva Pública' && x.tipo === 'turno' && x.que === 'Corte'));
    assert.ok(!n.body.items.some((x) => x.nombre === 'Cargado a mano'), 'lo del equipo nace visto');
    web = n.body.items.find((x) => x.nombre === 'Nueva Pública');
    assert.equal((await call('GET', '/api/turnos/nuevos', { as: otra.users[0] })).body.total, 0, 'otra empresa no ve nada');
  });

  it('quien lo toca, lo vio; "visto" marca uno o todo; solo lectura mira pero no marca', async () => {
    const antes = (await call('GET', '/api/turnos/nuevos', { as: pelu.users[0] })).body.total;
    await call('PATCH', `/api/turnos/${web.id}`, { as: pelu.users[1], body: { notas: 'Viene con la hija' } });
    assert.equal((await call('GET', '/api/turnos/nuevos', { as: pelu.users[0] })).body.total, antes - 1);
    await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { inicio: a(habil(4), '11:00'), nombre: 'Otra Pública', telefono: '2494 82-0002' });
    assert.equal((await call('GET', '/api/turnos/nuevos', { as: pelu.users[2] })).status, 200);
    assert.equal((await call('POST', '/api/turnos/nuevos/visto', { as: pelu.users[2], body: {} })).status, 403);
    assert.equal((await call('POST', '/api/turnos/nuevos/visto', { as: otra.users[0], body: {} })).status, 200);
    assert.ok((await call('GET', '/api/turnos/nuevos', { as: pelu.users[0] })).body.total > 0, 'otra empresa no le marca nada');
    // AU-51 (Bloque 17 bis): "Listo, ya los vi" es de cada persona
    const deLaDuena = (await call('GET', '/api/turnos/nuevos', { as: pelu.users[0] })).body.total;
    assert.equal((await call('POST', '/api/turnos/nuevos/visto', { as: pelu.users[1], body: {} })).status, 200);
    assert.equal((await call('GET', '/api/turnos/nuevos', { as: pelu.users[1] })).body.total, 0);
    assert.equal((await call('GET', '/api/turnos/nuevos', { as: pelu.users[0] })).body.total, deLaDuena, 'a la dueña le sigue contando');
    assert.equal((await call('POST', '/api/turnos/nuevos/visto', { as: pelu.users[0], body: {} })).status, 200);
    assert.equal((await call('GET', '/api/turnos/nuevos', { as: pelu.users[0] })).body.total, 0);
  });

  it('las reservas de mesa también cuentan', async () => {
    const r = await publico('POST', `/api/public/mesas/${resto.slug}`, { inicio: a(habil(5), '12:00'), personas: 2, nombre: 'Mesa Pública', telefono: '2494 83-0001' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.reserva.codigo, /^R-/);
    const n = await call('GET', '/api/turnos/nuevos', { as: resto.users[1] });
    assert.equal(n.body.items[0].tipo, 'reserva');
    assert.equal(n.body.items[0].que, 'Mesa para 2');
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('D4-8 · mensaje genérico en la reserva pública', () => {
  it('con 3 turnos por venir no se dice que ese teléfono ya es cliente', async () => {
    const tel = '2494 84-0001';
    for (const [i, hora] of ['09:00', '10:00', '11:00'].entries()) {
      const r = await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { inicio: a(habil(40 + i), hora), nombre: 'Muchas', telefono: tel });
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }
    const r = await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { inicio: a(habil(44), '09:00'), nombre: 'Muchas', telefono: tel });
    assert.equal(r.status, 409);
    assert.equal(r.body.error, TOPE_PUBLICO);
    assert.doesNotMatch(r.body.error, /\d|por venir|ya tenés/);
    await call('POST', '/api/turnos/nuevos/visto', { as: pelu.users[0], body: {} });
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T15 · todo pasa por WhatsApp', () => {
  let turno;
  const tel = '5492494850001';

  it('el WhatsApp con el código une el turno con la charla y se le confirma solo (sin plantilla ni bot)', async () => {
    const r = await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { inicio: a(habil(6), '15:00'), nombre: 'Sofía WhatsApp', telefono: `+${tel}` });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const conv = await escribe(pelu, tel, r.body.turno.whatsapp.texto);
    const { data: t } = await db.from('appointments').select('id, conversacion_id, whatsapp_at, contact_id').eq('workspace_id', pelu.id).eq('codigo', r.body.turno.codigo).single();
    turno = t;
    assert.equal(t.conversacion_id, conv);
    assert.ok(t.whatsapp_at, 'quedó confirmado por WhatsApp');
    const out = await salientes(conv);
    assert.equal(out.length, 1, JSON.stringify(out));
    assert.equal(out[0].sent_by, 'sistema');
    assert.equal(out[0].type, 'text', 'texto libre: la ventana de 24 h está abierta');
    assert.match(out[0].body, /^¡Hola Sofía! Quedó confirmado tu turno de Corte/);
    // Si vuelve a mandar el mismo código, no se le confirma dos veces
    await escribe(pelu, tel, r.body.turno.whatsapp.texto);
    assert.equal((await salientes(conv)).filter((m) => /Quedó confirmado/.test(m.body)).length, 1);
  });

  it('el código de otra persona, desde otro teléfono, no le cuenta nada', async () => {
    // Otra hora que la de arriba: con un feriado en el medio, habil(6) y habil(7) pueden caer el mismo día
    const r = await publico('POST', `/api/public/turnos/${pelu.slug}/${corte.slug}`, { inicio: a(habil(7), '16:00'), nombre: 'Dueña del turno', telefono: '2494 85-0002' });
    assert.ok(r.body.turno, JSON.stringify(r.body));
    const conv = await escribe(pelu, '5492494859999', `Hola, mi código es ${r.body.turno.codigo}`);
    const { data: t } = await db.from('appointments').select('conversacion_id, whatsapp_at').eq('workspace_id', pelu.id).eq('codigo', r.body.turno.codigo).single();
    assert.equal(t.conversacion_id, null);
    assert.equal(t.whatsapp_at, null);
    assert.ok(!(await salientes(conv)).some((m) => /Dueña|Corte/.test(m.body ?? '')));
  });

  it('avisar un cambio: dentro de las 24 h sale como texto y queda en la charla', async () => {
    const ver = await call('GET', `/api/turnos/${turno.id}/avisar?tipo=cambio`, { as: pelu.users[1] });
    assert.equal(ver.status, 200, JSON.stringify(ver.body));
    assert.equal(ver.body.ventana_abierta, true);
    assert.match(ver.body.texto, /cambiamos tu turno de Corte/);
    const r = await call('POST', `/api/turnos/${turno.id}/avisar`, { as: pelu.users[1], body: { tipo: 'cambio' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.enviado, 'texto');
    const out = await salientes(turno.conversacion_id);
    assert.match(out.at(-1).body, /cambiamos tu turno/);
    const { data: act } = await db.from('actividad').select('detalle').eq('workspace_id', pelu.id).eq('tipo', 'aviso_cliente');
    assert.ok(act.some((x) => x.detalle.aviso === 'cambio'));
  });

  it('fuera de las 24 h y sin plantilla aprobada no sale nada y se explica; solo lectura no avisa', async () => {
    const m = await call('POST', '/api/turnos', { as: pelu.users[1], body: { servicio_id: corte.id, inicio: a(habil(8), '10:00'), nombre: 'Nunca escribió', telefono: '2494 85-0003' } });
    const r = await call('POST', `/api/turnos/${m.body.turno.id}/avisar`, { as: pelu.users[1], body: { tipo: 'cancelacion' } });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'fuera_24h');
    assert.match(r.body.error, /24 horas/);
    assert.match(r.body.texto, /se canceló tu turno de Corte/, 'el texto vuelve para copiarlo');
    assert.equal((await call('POST', `/api/turnos/${m.body.turno.id}/avisar`, { as: pelu.users[2], body: { tipo: 'cambio' } })).status, 403);
    assert.equal((await call('POST', `/api/turnos/${m.body.turno.id}/avisar`, { as: otra.users[0], body: { tipo: 'cambio' } })).status, 404);
  });

  it('en el restaurante: la reserva se une y se confirma igual', async () => {
    const telR = '5492494860001';
    const r = await publico('POST', `/api/public/mesas/${resto.slug}`, { inicio: a(habil(9), '13:00'), personas: 4, nombre: 'Mesa WhatsApp', telefono: `+${telR}` });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const conv = await escribe(resto, telR, r.body.reserva.whatsapp.texto);
    const { data } = await db.from('reservations').select('conversacion_id, whatsapp_at').eq('workspace_id', resto.id).eq('codigo', r.body.reserva.codigo).single();
    assert.equal(data.conversacion_id, conv);
    assert.ok(data.whatsapp_at);
    assert.match((await salientes(conv))[0].body, /tu reserva para 4 personas/);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T14 · guardar como cliente desde la reserva', () => {
  it('una reserva cargada solo con el nombre pasa a tener su cliente', async () => {
    const r = await call('POST', '/api/turnos/salon/reservas', { as: resto.users[1], body: { inicio: a(habil(10), '20:00'), personas: 2, nombre: 'Sin ficha' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.reserva.contacto_id, null);
    const c = await call('POST', `/api/turnos/salon/reservas/${r.body.reserva.id}/contacto`, { as: resto.users[1] });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.equal(c.body.contacto.name, 'Sin ficha');
    const { data } = await db.from('reservations').select('contact_id').eq('id', r.body.reserva.id).single();
    assert.equal(data.contact_id, c.body.contacto.id);
    const otra2 = await call('POST', `/api/turnos/salon/reservas/${r.body.reserva.id}/contacto`, { as: resto.users[1] });
    assert.equal(otra2.body.ya_era, true);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T5 · avisar el sello y "vino" automático', () => {
  it('al marcar que vino, suma y se le avisa por WhatsApp si escribió en las últimas 24 h', async () => {
    const tel = '5492494870001';
    const conv = await escribe(pelu, tel, 'Hola! mañana voy');
    const { data: c } = await db.from('conversaciones').select('contact_id').eq('id', conv).single();
    const t = await call('POST', '/api/turnos', { as: pelu.users[1], body: { servicio_id: corte.id, inicio: a(enDias(0), '08:00'), contacto_id: c.contact_id, forzar: true } });
    assert.equal(t.status, 201, JSON.stringify(t.body));
    const r = await call('PATCH', `/api/turnos/${t.body.turno.id}`, { as: pelu.users[1], body: { estado: 'completed' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.tarjeta.saldo, 1);
    assert.equal(r.body.tarjeta.aviso.enviado, 'texto');
    assert.match((await salientes(conv)).at(-1).body, /Sumaste 1 sello en tu tarjeta de .*: tenés 1 de 3/);
  });

  it('sin charla en las 24 h no sale, y se dice; con el aviso apagado, ni se intenta', async () => {
    const t = await call('POST', '/api/turnos', { as: pelu.users[1], body: { servicio_id: corte.id, inicio: a(enDias(0), '08:00'), nombre: 'Sin charla', telefono: '2494 87-0002', forzar: true } });
    const r = await call('PATCH', `/api/turnos/${t.body.turno.id}`, { as: pelu.users[1], body: { estado: 'completed' } });
    assert.equal(r.body.tarjeta.aviso.enviado, false);
    assert.equal(r.body.tarjeta.aviso.motivo, 'fuera_24h');
    await call('PUT', '/api/turnos/fidelidad/config', { as: pelu.users[0], body: { avisar: false } });
    const t2 = await call('POST', '/api/turnos', { as: pelu.users[1], body: { servicio_id: corte.id, inicio: a(enDias(0), '08:00'), nombre: 'Sin aviso', telefono: '2494 87-0003', forzar: true } });
    const r2 = await call('PATCH', `/api/turnos/${t2.body.turno.id}`, { as: pelu.users[1], body: { estado: 'completed' } });
    assert.equal(r2.body.tarjeta.aviso, null);
    await call('PUT', '/api/turnos/fidelidad/config', { as: pelu.users[0], body: { avisar: true } });
  });

  it('"vino" automático: apagado no toca nada; prendido marca los turnos pasados y suma', async () => {
    const { data: contacto } = await db.from('contacts').insert({ workspace_id: pelu.id, name: 'Vino Sola', phone: '+5492494870009' }).select('id').single();
    const fin = new Date(Date.now() - 3 * 3_600_000);
    const fila = (min) => ({ workspace_id: pelu.id, service_id: corte.id, contact_id: contacto.id, start_at: new Date(fin.getTime() - 60 * 60_000 - min * 60_000).toISOString(), end_at: new Date(fin.getTime() - min * 60_000).toISOString(), status: 'confirmed', source: 'manual', sobreturno: true, visto_at: new Date().toISOString() });
    const { data: t, error } = await db.from('appointments').insert(fila(0)).select('id').single();
    assert.equal(error, null, error?.message);
    assert.equal(await marcarVinoSolos(new Date(), { workspaceId: pelu.id }), 0, 'apagado por defecto');
    const cfg = await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { auto_vino: true } });
    assert.equal(cfg.body.config.auto_vino, true);
    assert.equal(await marcarVinoSolos(new Date(), { workspaceId: pelu.id }), 1);
    const { data } = await db.from('appointments').select('status').eq('id', t.id).single();
    assert.equal(data.status, 'completed');
    const tarjeta = await call('GET', `/api/turnos/fidelidad/cliente/${contacto.id}`, { as: pelu.users[0] });
    assert.equal(tarjeta.body.tarjeta.saldo, 1);
    assert.equal(await marcarVinoSolos(new Date(), { workspaceId: pelu.id }), 0, 'una sola vez');
    await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { auto_vino: false } });
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T6 y D4-5 · tarjetas y gift cards con filtros; montos tapados', () => {
  let gifts;

  before(async () => {
    const [ana, beto] = await Promise.all(['Ana Filtro', 'Beto Filtro'].map((name) => db.from('contacts').insert({ workspace_id: pelu.id, name, phone: `+549249488${Math.floor(1000 + Math.random() * 8999)}` }).select('id').single().then((r) => r.data)));
    for (let i = 0; i < 3; i++) await call('POST', `/api/turnos/fidelidad/cliente/${ana.id}/sumar`, { as: pelu.users[0], body: {} });
    await call('POST', `/api/turnos/fidelidad/cliente/${beto.id}/sumar`, { as: pelu.users[0], body: {} });
    // Ana vino 3 veces (atendidas), Beto una
    const pasado = (d) => ({ workspace_id: pelu.id, service_id: corte.id, start_at: new Date(Date.now() - d * DIA_MS).toISOString(), end_at: new Date(Date.now() - d * DIA_MS + 3_600_000).toISOString(), status: 'completed', source: 'manual', sobreturno: true, visto_at: new Date().toISOString() });
    await db.from('appointments').insert([10, 20, 30].map((d) => ({ ...pasado(d), contact_id: ana.id })).concat([{ ...pasado(15), contact_id: beto.id }]));
    const g1 = await call('POST', '/api/turnos/fidelidad/gift-cards', { as: pelu.users[0], body: { monto: 20000, para_nombre: 'Carla Regalo' } });
    const g2 = await call('POST', '/api/turnos/fidelidad/gift-cards', { as: pelu.users[0], body: { concepto: 'Un corte', para_nombre: 'Dani Regalo' } });
    await call('POST', `/api/turnos/fidelidad/gift-cards/${g2.body.gift_card.id}/usar`, { as: pelu.users[0], body: {} });
    gifts = [g1.body.gift_card, g2.body.gift_card];
  });

  it('se busca y se filtra: por nombre, con el premio listo, gift cards usadas o por código', async () => {
    const q = await call('GET', '/api/turnos/fidelidad?q=Beto%20Filtro', { as: pelu.users[0] });
    assert.equal(q.status, 200, JSON.stringify(q.body));
    assert.deepEqual(q.body.tarjetas.map((t) => t.cliente.nombre), ['Beto Filtro']);
    const premio = await call('GET', '/api/turnos/fidelidad?tarjetas=premio', { as: pelu.users[0] });
    assert.ok(premio.body.tarjetas.length >= 1 && premio.body.tarjetas.every((t) => t.premio_listo));
    const usadas = await call('GET', '/api/turnos/fidelidad?gifts=usada', { as: pelu.users[0] });
    assert.deepEqual(usadas.body.gift_cards.map((g) => g.codigo), [gifts[1].codigo]);
    const codigo = await call('GET', `/api/turnos/fidelidad?q=${gifts[0].codigo}`, { as: pelu.users[0] });
    assert.deepEqual(codigo.body.gift_cards.map((g) => g.id), [gifts[0].id]);
    assert.ok(codigo.body.resumen.tarjetas >= 2, 'el resumen es de todo, no solo de lo filtrado');
  });

  it('los clientes que más vienen', async () => {
    const r = await call('GET', '/api/turnos/fidelidad', { as: pelu.users[0] });
    const top = r.body.los_que_mas_vienen;
    const ana = top.find((x) => x.nombre === 'Ana Filtro');
    const beto = top.find((x) => x.nombre === 'Beto Filtro');
    assert.equal(ana.visitas, 3);
    assert.ok(top.indexOf(ana) < top.indexOf(beto), 'primero el que más viene');
  });

  it('D4-5: quien no ve montos ve la gift card sin monto ni saldo', async () => {
    const { data: w } = await db.from('workspaces').select('config').eq('id', pelu.id).single();
    await db.from('workspaces').update({ config: { ...w.config, equipo: { ...(w.config.equipo ?? {}), permisos: { vendedor: { montos: false } } } } }).eq('id', pelu.id);
    olvidarPermisos(pelu.id);
    const r = await call('GET', '/api/turnos/fidelidad', { as: pelu.users[1] });
    const g = r.body.gift_cards.find((x) => x.id === gifts[0].id);
    assert.equal(g.monto, null);
    assert.equal(g.saldo, null);
    assert.equal(g.montos_ocultos, true);
    assert.equal(r.body.gift_cards.find((x) => x.id === gifts[1].id).concepto, 'Un corte', 'la de un servicio se ve igual');
    const dueña = await call('GET', '/api/turnos/fidelidad', { as: pelu.users[0] });
    assert.equal(dueña.body.gift_cards.find((x) => x.id === gifts[0].id).monto, 20000);
    const buscar = await call('GET', `/api/turnos/fidelidad/gift-cards/buscar?codigo=${gifts[0].codigo}`, { as: pelu.users[1] });
    assert.equal(buscar.body.gift_card.saldo, null, 'tampoco en el mostrador');
    await db.from('workspaces').update({ config: w.config }).eq('id', pelu.id);
    olvidarPermisos(pelu.id);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T3 · contactos del rubro', () => {
  it('la lista trae el próximo turno y las visitas de cada cliente', async () => {
    const r = await call('GET', '/api/contacts?con=turnos', { as: pelu.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const ana = r.body.contacts.find((c) => c.name === 'Ana Filtro');
    assert.equal(ana.turnos.visitas, 3);
    assert.ok(ana.turnos.ultima_visita);
    const sofia = r.body.contacts.find((c) => c.name === 'Sofía WhatsApp');
    assert.ok(sofia.turnos.proximo, 'tiene un turno por venir');
    const sinParam = await call('GET', '/api/contacts', { as: pelu.users[0] });
    assert.equal(sinParam.body.contacts[0].turnos, undefined, 'ventas e inmobiliaria no cambian');
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T4 · Google Wallet y Apple Wallet', () => {
  it('sin credenciales no hay botones y las rutas no existen', async () => {
    assert.deepEqual(walletDisponible({}), { google: false, apple: false });
    const { data: t } = await db.from('fidelidad_tarjetas').select('token').eq('workspace_id', pelu.id).limit(1).single();
    const r = await publico('GET', `/api/public/tarjeta/${t.token}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.tarjeta.wallet, { google: null, apple: null });
    assert.equal((await publico('GET', `/api/public/tarjeta/${t.token}/google`)).status, 404);
    assert.equal((await publico('GET', `/api/public/tarjeta/${t.token}/apple`)).status, 404);
  });

  const datos = datosDelPase({ w: { name: 'Estudio Sol', brand_color: '#B4235A' }, tarjeta: { token: 'a'.repeat(32), saldo: 4 }, cfg: { meta: 10, tipo: 'sellos', premio: 'Un corte' }, nombre: 'Sofía' });

  it('Google: el link "Guardar" lleva un pase firmado con los sellos', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const env = { GOOGLE_WALLET_ISSUER_ID: '3388000000012345678', GOOGLE_WALLET_SA_EMAIL: 'wallet@mi-proyecto.iam.gserviceaccount.com', GOOGLE_WALLET_SA_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
    assert.equal(walletDisponible(env).google, true);
    const link = linkGoogle(datos, env);
    const jwt = link.replace('https://pay.google.com/gp/v/save/', '');
    const [h, p, f] = jwt.split('.');
    assert.ok(createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(f, 'base64url')), 'firma válida');
    const cuerpo = JSON.parse(Buffer.from(p, 'base64url').toString());
    assert.equal(cuerpo.typ, 'savetowallet');
    assert.equal(cuerpo.payload.loyaltyObjects[0].loyaltyPoints.balance.string, '4 de 10');
    assert.equal(cuerpo.payload.loyaltyClasses[0].hexBackgroundColor, '#B4235A');
  });

  it('Apple: el .pkpass tiene el pase, el manifiesto y la firma', async (t) => {
    let dir;
    try {
      dir = mkdtempSync(join(tmpdir(), 'b15-'));
      execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '1', '-subj', '/CN=pass.test'], { stdio: 'ignore' });
    } catch {
      t.skip('sin openssl en esta compu');
      return;
    }
    const env = { APPLE_WALLET_PASS_TYPE_ID: 'pass.team.halyon.test', APPLE_WALLET_TEAM_ID: 'ABCDE12345', APPLE_WALLET_CERT: readFileSync(join(dir, 'c.pem'), 'utf8'), APPLE_WALLET_KEY: readFileSync(join(dir, 'k.pem'), 'utf8'), APPLE_WALLET_WWDR: readFileSync(join(dir, 'c.pem'), 'utf8') };
    const zip = await pkpass(datos, env);
    rmSync(dir, { recursive: true, force: true });
    assert.equal(zip.readUInt32LE(0), 0x04034b50, 'es un zip');
    const texto = zip.toString('latin1');
    for (const n of ['pass.json', 'manifest.json', 'signature', 'icon.png']) assert.ok(texto.includes(n), n);
    assert.ok(texto.includes('"4 de 10"'));
    assert.equal(zipSimple([['a.txt', Buffer.from('hola')]]).readUInt32LE(0), 0x04034b50);
  });
});
