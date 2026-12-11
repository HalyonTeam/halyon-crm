// Bloque 16 bis · Un agente por número, un tema por vez y chats claros con
// varios números, más la cola y los envíos confiables (AU-22, AU-25, AU-26 y
// AU-35). IA, Zernio y mail simulados: no sale nada real ni se gasta.
//
// Empresas de la prueba:
//  - Estudio (solo turnos) con dos WhatsApp: "Turnos" (hereda todo) y
//    "Atención" (tarea: atención al cliente).
//  - Mixta (ventas y turnos) con un solo WhatsApp que hace todo.
process.env.IA_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.TRABAJOS_RENOVAR_MS = '80';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { supabase } = await import('../src/db.js');
const ia = await import('../src/services/ia.js');
const bot = await import('../src/services/bot.js');
const numero = await import('../src/services/bot-numero.js');
const trabajos = await import('../src/services/trabajos.js');
const zernio = await import('../src/lib/zernio.js');
const tel = await import('../src/services/telefono.js');
const { guardarMensajeZernio } = await import('../src/services/zernio-entrada.js');
const { asegurarContacto } = await import('../src/services/entrada-comun.js');
const { avisarAlCliente } = await import('../src/services/aviso-cliente.js');
const { unirConReserva } = await import('../src/services/reserva-whatsapp.js');
const { contactoPorTelefono } = await import('../src/services/turnos.js');

const ahora = () => new Date().toISOString();
const herramienta = (name, args = {}) => ({ role: 'assistant', content: null, tool_calls: [{ id: `t-${randomUUID().slice(0, 6)}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
/** Lo último que se le pidió a la IA simulada para ese uso. */
const ultimoPedido = (uso) => {
  const p = [...ia._pedidosIA()].reverse().find((x) => x.uso === uso);
  return p ? { texto: JSON.stringify(p.mensajes), sistema: p.mensajes[0]?.content ?? '', herramientas: p.herramientas } : null;
};
const pedidosDe = (uso) => ia._pedidosIA().filter((x) => x.uso === uso).length;

/** Mañana (o pasado) a las 12:00 de Argentina, en ISO. */
function mediodia(dias = 1) {
  const d = new Date(Date.now() + dias * 86_400_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 15, 0)).toISOString();
}

async function cuentaWhatsapp(ws, nombre) {
  const id = randomUUID();
  const clave = `cuenta:${id}`;
  const { error } = await db.from('cuentas_canal').insert({ id, workspace_id: ws, canal: 'whatsapp', nombre, clave, proveedor: 'zernio', proveedor_cuenta_id: `acc-${id.slice(0, 8)}`, estado: 'conectada', datos: { numero: '+54 9 2494 00-0000' } });
  assert.equal(error, null, error?.message);
  return { id, clave, nombre, acc: `acc-${id.slice(0, 8)}` };
}

/** Una charla con un mensaje del cliente. */
async function charla(ws, cuenta, ref, texto, { contacto = true } = {}) {
  let contactId = null;
  if (contacto) contactId = (await db.from('contacts').insert({ workspace_id: ws, name: `Cliente ${ref.slice(-4)}`, phone: ref }).select('id').single()).data.id;
  const { data: conv, error } = await db
    .from('conversaciones')
    .insert({ workspace_id: ws, canal: 'whatsapp', cuenta: cuenta.clave, contacto_ref: ref, contact_id: contactId, externa_id: `conv-sim-${randomUUID().slice(0, 8)}`, ultimo_entrante_at: ahora(), ultimo_mensaje_at: ahora(), ultimo_mensaje_direccion: 'inbound', ultimo_mensaje_texto: texto })
    .select('*')
    .single();
  assert.equal(error, null, error?.message);
  const mensajeId = await escribe(ws, conv, texto);
  return { conv, mensajeId, contactId };
}
async function escribe(ws, conv, texto) {
  const { data: m, error } = await db
    .from('mensajes')
    .insert({ workspace_id: ws, conversacion_id: conv.id, channel: 'whatsapp', direction: 'inbound', waba_phone: conv.cuenta, contact_phone: conv.contacto_ref, type: 'text', body: texto, sent_at: ahora() })
    .select('id')
    .single();
  assert.equal(error, null, error?.message);
  return m.id;
}
const delBot = async (convId) => (await db.from('mensajes').select('body').eq('conversacion_id', convId).eq('sent_by', 'bot').order('created_at')).data.map((m) => m.body);

let estudio; // turnos, dos números
let duena;
let vendedora;
let cTurnos;
let cAtencion;
let mixta; // ventas y turnos, un número
let cMixta;

before(async () => {
  estudio = await createWorkspace({ name: 'Estudio B16bis', members: [{ role: 'owner' }, { role: 'vendedor', name: 'Vale Agenda' }], extra: { plantillas: ['turnos'], primary_module: 'appointments', ai_features_enabled: true } });
  [duena, vendedora] = estudio.users;
  const todos = [['00:00', '23:59']];
  const cfg = await call('PUT', '/api/turnos/config', { as: duena, body: { horarios: { 0: todos, 1: todos, 2: todos, 3: todos, 4: todos, 5: todos, 6: todos }, anticipacion_horas: 1, intervalo: 60 } });
  assert.equal(cfg.status, 200, JSON.stringify(cfg.body));
  const s = await call('POST', '/api/turnos/servicios', { as: duena, body: { name: 'Corte', duration_minutes: 60 } });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  cTurnos = await cuentaWhatsapp(estudio.id, 'WhatsApp Turnos');
  cAtencion = await cuentaWhatsapp(estudio.id, 'WhatsApp Atención');
  await db.from('ai_settings').insert({ workspace_id: estudio.id, module_key: 'sales', auto_reply_per_waba: { [cTurnos.clave]: true, [cAtencion.clave]: true }, preferred_provider: 'openai', provider_chain: ['openai'] });

  mixta = await createWorkspace({ name: 'Mixta B16bis', members: [{ role: 'owner' }], extra: { plantillas: ['ventas', 'turnos'], ai_features_enabled: true } });
  const dm = mixta.users[0];
  const c2 = await call('PUT', '/api/turnos/config', { as: dm, body: { horarios: { 0: todos, 1: todos, 2: todos, 3: todos, 4: todos, 5: todos, 6: todos }, anticipacion_horas: 1, intervalo: 60 } });
  assert.equal(c2.status, 200, JSON.stringify(c2.body));
  await call('POST', '/api/turnos/servicios', { as: dm, body: { name: 'Asesoría', duration_minutes: 60 } });
  cMixta = await cuentaWhatsapp(mixta.id, 'WhatsApp');
  await db.from('ai_settings').insert({ workspace_id: mixta.id, module_key: 'sales', auto_reply_per_waba: { [cMixta.clave]: true }, preferred_provider: 'openai', provider_chain: ['openai'] });
});

after(async () => {
  bot._pruebasBot.simulador = null;
  numero._pruebasTema.simulador = null;
  for (const w of [estudio, mixta]) {
    for (const t of ['appointments', 'services', 'notificaciones', 'actividad', 'trabajos', 'cuentas_canal', 'ai_settings']) await db.from(t).delete().eq('workspace_id', w.id);
  }
  await cleanup();
  await stopApi();
});

// ─── BOT1 · Cada número con su agente ─────────────────────────────────────────

describe('BOT1 · cada número con su agente, que hereda la general hasta que se cambia', () => {
  it('sin nada propio, un número hereda todo: hace lo de la empresa, con las instrucciones, el saludo y el horario generales', () => {
    const perfil = { turnos: true, ventas: false, tipoNegocio: 'servicios', principal: 'turnos', plantillas: ['turnos'], bot: { cita: null }, embudo: { necesidades: [], campos: [], etapas: [] } };
    const e = numero.botEfectivo(perfil, {});
    assert.deepEqual(e.tareas, ['turnos']);
    assert.equal(e.todo, true);
    assert.equal(e.varias, false);
    assert.equal(e.prompt, null, 'instrucciones: las generales');
    assert.equal(e.saludo, null);
    assert.deepEqual(e.horario, { modo: 'siempre' });
    assert.equal(e.herramientas, null, 'todas las de sus tareas');
    assert.equal(e.propio, false);
    // Una tarea que la empresa no tiene no cuenta; si no queda ninguna, atención
    assert.deepEqual(numero.botEfectivo(perfil, { tareas: ['ventas'] }).tareas, ['atencion']);
    // Lo que no vale se descarta al guardar
    assert.deepEqual(numero.normalizarBotNumero({ tareas: ['nada'], prompt: '  ', herramientas: ['turnos', 'hackear'], horario: { modo: 'raro' } }), { herramientas: ['turnos'] });
  });

  it('la pantalla recibe cada número con lo suyo, lo que se puede elegir y el equipo para "Derivar a…"', async () => {
    const r = await call('GET', '/api/ajustes/bot', { as: duena });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.bot_por_cuenta.length, 2);
    const t = r.body.bot_por_cuenta.find((c) => c.id === cTurnos.id);
    assert.deepEqual(t.bot, {}, 'hereda todo');
    assert.deepEqual(t.tareas, ['turnos']);
    assert.equal(t.tareas_texto, 'Turnos');
    assert.deepEqual(r.body.tareas_disponibles.map((x) => x.id), ['turnos', 'atencion']);
    assert.ok(r.body.herramientas_disponibles.some((h) => h.id === 'turnos'));
    assert.ok(r.body.equipo.some((m) => m.id === vendedora.memberId));
  });

  it('se guarda lo propio de un número (tarea, saludo, horario, herramientas, a quién deriva) y null vuelve a lo general', async () => {
    const r = await call('PUT', `/api/ajustes/bot/numero/${cAtencion.id}`, { as: duena, body: { tareas: ['atencion'], saludo: 'Hola, te habla la recepción del Estudio' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const a = r.body.bot_por_cuenta.find((c) => c.id === cAtencion.id);
    assert.deepEqual(a.bot, { tareas: ['atencion'], saludo: 'Hola, te habla la recepción del Estudio' });
    assert.equal(a.tareas_texto, 'Atención al cliente');
    // Probar y volver a heredar un campo
    const r2 = await call('PUT', `/api/ajustes/bot/numero/${cAtencion.id}`, { as: duena, body: { prompt: 'PROMPT DE PRUEBA' } });
    assert.equal(r2.body.bot_por_cuenta.find((c) => c.id === cAtencion.id).bot.prompt, 'PROMPT DE PRUEBA');
    const r3 = await call('PUT', `/api/ajustes/bot/numero/${cAtencion.id}`, { as: duena, body: { prompt: null } });
    assert.equal(r3.body.bot_por_cuenta.find((c) => c.id === cAtencion.id).bot.prompt, undefined, 'vuelve a las generales');
    assert.equal(r3.body.bot_por_cuenta.find((c) => c.id === cAtencion.id).bot.saludo, 'Hola, te habla la recepción del Estudio', 'lo demás queda');
  });

  it('solo la dueña o quien administra; no se toca el WhatsApp de otra empresa ni se deriva a alguien de afuera', async () => {
    const v = await call('PUT', `/api/ajustes/bot/numero/${cTurnos.id}`, { as: vendedora, body: { tareas: ['turnos'] } });
    assert.equal(v.status, 403);
    const otra = await call('PUT', `/api/ajustes/bot/numero/${cMixta.id}`, { as: duena, body: { tareas: ['turnos'] } });
    assert.equal(otra.status, 404);
    const afuera = await call('PUT', `/api/ajustes/bot/numero/${cTurnos.id}`, { as: duena, body: { derivar_a: { turnos: mixta.users[0].memberId } } });
    assert.equal(afuera.status, 400);
    const malHorario = await call('PUT', `/api/ajustes/bot/numero/${cTurnos.id}`, { as: duena, body: { horario: { modo: 'propio', dias: [], desde: '10:00', hasta: '09:00' } } });
    assert.equal(malHorario.status, 400);
  });

  it('"Probar el agente" por número: sin instrucciones propias usa las generales; con propias, las del número (y su saludo)', async () => {
    const g = await call('PUT', '/api/ajustes/bot', { as: duena, body: { prompt: 'INSTRUCCIONES GENERALES DEL ESTUDIO' } });
    assert.equal(g.status, 200, JSON.stringify(g.body));
    const p1 = await call('POST', '/api/ajustes/bot/probar', { as: duena, body: { mensajes: [{ rol: 'cliente', texto: 'Hola' }], cuenta_id: cTurnos.id } });
    assert.equal(p1.status, 200, JSON.stringify(p1.body));
    assert.match(ultimoPedido('bot_ensayo').sistema, /INSTRUCCIONES GENERALES DEL ESTUDIO/);
    await call('PUT', `/api/ajustes/bot/numero/${cAtencion.id}`, { as: duena, body: { prompt: 'SOLO RECEPCIÓN' } });
    const p2 = await call('POST', '/api/ajustes/bot/probar', { as: duena, body: { mensajes: [{ rol: 'cliente', texto: 'Hola' }], cuenta_id: cAtencion.id } });
    assert.equal(p2.status, 200, JSON.stringify(p2.body));
    const s = ultimoPedido('bot_ensayo').sistema;
    assert.match(s, /SOLO RECEPCIÓN/);
    assert.doesNotMatch(s, /INSTRUCCIONES GENERALES DEL ESTUDIO/);
    assert.match(s, /te habla la recepción del Estudio/, 'el saludo del número');
    const ajena = await call('POST', '/api/ajustes/bot/probar', { as: duena, body: { mensajes: [{ rol: 'cliente', texto: 'Hola' }], cuenta_id: cMixta.id } });
    assert.equal(ajena.status, 404, 'no se prueba el número de otra empresa');
    await call('PUT', `/api/ajustes/bot/numero/${cAtencion.id}`, { as: duena, body: { prompt: null } });
    await call('PUT', '/api/ajustes/bot', { as: duena, body: { prompt: '' } });
  });

  it('herramientas por número: el de turnos saca turnos; el de atención no los saca (pasa el link)', async () => {
    const t = await call('POST', '/api/ajustes/bot/probar', { as: duena, body: { mensajes: [{ rol: 'cliente', texto: 'Quiero un turno de corte' }], cuenta_id: cTurnos.id } });
    assert.ok(t.body.herramientas.includes('sacar_turno'), JSON.stringify(t.body.herramientas));
    const a = await call('POST', '/api/ajustes/bot/probar', { as: duena, body: { mensajes: [{ rol: 'cliente', texto: 'Quiero un turno de corte' }], cuenta_id: cAtencion.id } });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.ok(!a.body.herramientas.some((h) => ['sacar_turno', 'turnos_libres', 'mover_turno', 'cancelar_turno'].includes(h)), JSON.stringify(a.body.herramientas));
    assert.ok(a.body.herramientas.includes('pasar_a_persona'), 'pasar a una persona va siempre');
    assert.match(a.body.respuesta, /reservar\//, 'pasa el link para sacarlo solo');
    assert.match(ultimoPedido('bot_ensayo').sistema, /Por este número no se sacan ni se cambian turnos/);
  });

  it('en una charla real del número de atención, aunque el modelo pida sacar un turno, no se saca', async () => {
    const { conv, mensajeId, contactId } = await charla(estudio.id, cAtencion, '+5492494777001', 'Sacame un turno para mañana a las 12');
    bot._pruebasBot.simulador = (m) => (m.at(-1).role === 'tool' ? { role: 'assistant', content: 'Te paso el link para sacarlo.' } : herramienta('sacar_turno', { servicio: 'Corte', inicio: mediodia(2) }));
    const r = await bot.atenderConBot({ workspaceId: estudio.id, conversacionId: conv.id, mensajeId, espera: 0 });
    bot._pruebasBot.simulador = null;
    assert.equal(r.respondio, true, JSON.stringify(r));
    assert.ok(!r.herramientas.includes('sacar_turno'));
    const { count } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('contact_id', contactId);
    assert.equal(count, 0);
  });

  it('horario del número: fuera de su horario no responde (la charla queda para el equipo)', async () => {
    const hoy = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' })).getDay();
    await call('PUT', `/api/ajustes/bot/numero/${cTurnos.id}`, { as: duena, body: { horario: { modo: 'propio', dias: [(hoy + 3) % 7], desde: '09:00', hasta: '18:00' } } });
    const { conv, mensajeId } = await charla(estudio.id, cTurnos, '+5492494777002', 'Hola');
    const r = await bot.atenderConBot({ workspaceId: estudio.id, conversacionId: conv.id, mensajeId, espera: 0 });
    assert.equal(r.motivo, 'fuera_de_horario');
    assert.deepEqual(await delBot(conv.id), []);
    await call('PUT', `/api/ajustes/bot/numero/${cTurnos.id}`, { as: duena, body: { horario: null } });
    // Las reglas del horario
    const negocio = { 1: [['09:00', '18:00']] };
    const lunes10 = new Date('2026-10-05T13:00:00Z'); // lunes 10:00 en Argentina
    const lunes20 = new Date('2026-10-05T23:00:00Z'); // lunes 20:00
    assert.equal(numero.dentroDelHorario({ modo: 'dentro' }, negocio, lunes10), true);
    assert.equal(numero.dentroDelHorario({ modo: 'fuera' }, negocio, lunes10), false);
    assert.equal(numero.dentroDelHorario({ modo: 'fuera' }, negocio, lunes20), true);
    assert.equal(numero.dentroDelHorario({ modo: 'propio', dias: [1], desde: '19:00', hasta: '23:00' }, null, lunes20), true);
    assert.equal(numero.dentroDelHorario({ modo: 'dentro' }, null, lunes20), true, 'sin horario del negocio cargado, responde');
  });
});

// ─── BOT2 · Un número que hace varias cosas sin mezclarlas ─────────────────

describe('BOT2 · un número con varias tareas trabaja un tema por vez', () => {
  let conv;
  it('con una sola tarea no gasta IA en detectar el tema', async () => {
    const antes = pedidosDe('bot_tema');
    const { conv: c, mensajeId } = await charla(estudio.id, cTurnos, '+5492494777003', 'Hola, quiero un turno');
    const r = await bot.atenderConBot({ workspaceId: estudio.id, conversacionId: c.id, mensajeId, espera: 0 });
    assert.equal(r.respondio, true, JSON.stringify(r));
    assert.equal(pedidosDe('bot_tema'), antes);
    const { data } = await db.from('conversaciones').select('tema').eq('id', c.id).single();
    assert.equal(data.tema, 'turnos', 'igual queda el tema para Chats');
  });

  it('detecta "turnos": solo ofrece las herramientas de turnos y guarda el tema en la charla', async () => {
    const x = await charla(mixta.id, cMixta, '+5492494777010', 'Hola, quiero sacar un turno para mañana');
    conv = x.conv;
    const r = await bot.atenderConBot({ workspaceId: mixta.id, conversacionId: conv.id, mensajeId: x.mensajeId, espera: 0 });
    assert.equal(r.respondio, true, JSON.stringify(r));
    assert.equal(r.tema, 'turnos');
    const p = ultimoPedido('bot_whatsapp');
    assert.ok(p.herramientas.includes('turnos_libres'), JSON.stringify(p.herramientas));
    assert.ok(!p.herramientas.includes('calificar'), 'sin herramientas de ventas');
    assert.match(p.sistema, /Tema de ahora: Turnos/);
    assert.ok(ultimoPedido('bot_tema'), 'le preguntó a la IA el tema');
    const { data } = await db.from('conversaciones').select('tema, tema_at').eq('id', conv.id).single();
    assert.equal(data.tema, 'turnos');
    assert.ok(data.tema_at);
  });

  it('cambia de tema cuando la persona cambia, y no arrastra lo anterior', async () => {
    const mensajeId = await escribe(mixta.id, conv, 'Otra cosa: ¿cuánto sale el plan para mi negocio?');
    const r = await bot.atenderConBot({ workspaceId: mixta.id, conversacionId: conv.id, mensajeId, espera: 0 });
    assert.equal(r.respondio, true, JSON.stringify(r));
    assert.equal(r.tema, 'ventas');
    const p = ultimoPedido('bot_whatsapp');
    assert.ok(p.herramientas.includes('calificar'), JSON.stringify(p.herramientas));
    assert.ok(!p.herramientas.some((h) => ['turnos_libres', 'sacar_turno'].includes(h)), 'sin herramientas de turnos');
    assert.match(p.sistema, /Tema de ahora: Ventas/);
    assert.match(p.sistema, /cambió de tema \(antes hablaban de turnos\)/);
    const { data } = await db.from('conversaciones').select('tema').eq('id', conv.id).single();
    assert.equal(data.tema, 'ventas');
  });

  it('lo decide la IA (simulada): si dice "turnos", manda eso aunque no haya palabras claras', async () => {
    numero._pruebasTema.simulador = () => ({ role: 'assistant', content: 'turnos' });
    const mensajeId = await escribe(mixta.id, conv, 'Dale, y lo otro?');
    const r = await bot.atenderConBot({ workspaceId: mixta.id, conversacionId: conv.id, mensajeId, espera: 0 });
    numero._pruebasTema.simulador = null;
    assert.equal(r.tema, 'turnos');
    const t = ultimoPedido('bot_tema');
    assert.match(t.texto, /Tema de antes: ventas/);
  });

  it('si la IA contesta algo que no sirve, sigue con el tema de antes', async () => {
    numero._pruebasTema.simulador = () => ({ role: 'assistant', content: 'no sé' });
    const mensajeId = await escribe(mixta.id, conv, 'ok');
    const r = await bot.atenderConBot({ workspaceId: mixta.id, conversacionId: conv.id, mensajeId, espera: 0 });
    numero._pruebasTema.simulador = null;
    assert.equal(r.tema, 'turnos');
  });

  it('"Probar el agente" muestra el tema y el cambio', async () => {
    const d = mixta.users[0];
    const p1 = await call('POST', '/api/ajustes/bot/probar', { as: d, body: { mensajes: [{ rol: 'cliente', texto: 'Quiero sacar un turno' }], cuenta_id: cMixta.id } });
    assert.equal(p1.status, 200, JSON.stringify(p1.body));
    assert.deepEqual(p1.body.tema, { id: 'turnos', nombre: 'Turnos', cambio: false });
    const p2 = await call('POST', '/api/ajustes/bot/probar', { as: d, body: { mensajes: [{ rol: 'cliente', texto: 'Quiero sacar un turno' }, { rol: 'bot', texto: p1.body.respuesta }, { rol: 'cliente', texto: '¿Cuánto sale el plan?' }], cuenta_id: cMixta.id, estado: p1.body.estado } });
    assert.equal(p2.status, 200, JSON.stringify(p2.body));
    assert.deepEqual(p2.body.tema, { id: 'ventas', nombre: 'Ventas', cambio: true });
  });
});

// ─── BOT3 · Chats claros con varios números ────────────────────────────────

describe('BOT3 · derivar según el número y filtros de Chats', () => {
  it('al pasar a una persona, la charla queda asignada a quien se eligió para ese número y ese tema', async () => {
    const r0 = await call('PUT', `/api/ajustes/bot/numero/${cTurnos.id}`, { as: duena, body: { derivar_a: { turnos: vendedora.memberId } } });
    assert.equal(r0.status, 200, JSON.stringify(r0.body));
    const { conv, mensajeId } = await charla(estudio.id, cTurnos, '+5492494777020', 'Quiero hablar con una persona por mi turno');
    bot._pruebasBot.simulador = (m) => (m.at(-1).role === 'tool' ? { role: 'assistant', content: 'Ya te paso con alguien.' } : herramienta('pasar_a_persona', { motivo: 'Pidió una persona' }));
    const r = await bot.atenderConBot({ workspaceId: estudio.id, conversacionId: conv.id, mensajeId, espera: 0 });
    bot._pruebasBot.simulador = null;
    assert.equal(r.derivada, true, JSON.stringify(r));
    const { data } = await db.from('conversaciones').select('derivada, asignada_a').eq('id', conv.id).single();
    assert.deepEqual(data, { derivada: true, asignada_a: vendedora.memberId });
    const { data: aviso } = await db.from('notificaciones').select('responsable').eq('workspace_id', estudio.id).eq('tipo', 'derivada').order('created_at', { ascending: false }).limit(1).single();
    assert.equal(aviso.responsable, vendedora.memberId, 'el aviso es para ella');
  });

  it('si la charla ya tenía a alguien, no se la saca', async () => {
    const { conv, mensajeId } = await charla(estudio.id, cTurnos, '+5492494777021', 'Quiero una persona');
    await db.from('conversaciones').update({ asignada_a: duena.memberId }).eq('id', conv.id);
    bot._pruebasBot.simulador = (m) => (m.at(-1).role === 'tool' ? { role: 'assistant', content: 'Ya te paso con alguien.' } : herramienta('pasar_a_persona', { motivo: 'Pidió una persona' }));
    await bot.atenderConBot({ workspaceId: estudio.id, conversacionId: conv.id, mensajeId, espera: 0 });
    bot._pruebasBot.simulador = null;
    const { data } = await db.from('conversaciones').select('asignada_a').eq('id', conv.id).single();
    assert.equal(data.asignada_a, duena.memberId);
  });

  it('otro número sin "Derivar a…" deriva como antes (sin asignar)', async () => {
    const { conv, mensajeId } = await charla(estudio.id, cAtencion, '+5492494777022', 'Quiero una persona');
    bot._pruebasBot.simulador = (m) => (m.at(-1).role === 'tool' ? { role: 'assistant', content: 'Ya te paso con alguien.' } : herramienta('pasar_a_persona', { motivo: 'Pidió una persona' }));
    await bot.atenderConBot({ workspaceId: estudio.id, conversacionId: conv.id, mensajeId, espera: 0 });
    bot._pruebasBot.simulador = null;
    const { data } = await db.from('conversaciones').select('derivada, asignada_a').eq('id', conv.id).single();
    assert.deepEqual(data, { derivada: true, asignada_a: null });
  });

  it('Chats: cada cuenta dice qué bot la atiende, hay temas para filtrar y el filtro por tema y por número funciona', async () => {
    const c = await call('GET', '/api/canales', { as: duena });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.deepEqual(c.body.cuentas.find((x) => x.id === cTurnos.id).bot_tareas, ['Turnos']);
    assert.deepEqual(c.body.cuentas.find((x) => x.id === cAtencion.id).bot_tareas, ['Atención al cliente']);
    assert.deepEqual(c.body.temas.map((t) => [t.id, t.nombre]), [['turnos', 'Turnos'], ['atencion', 'Consulta']]);
    // Una charla del número de atención que ya habló con el agente
    const { conv, mensajeId } = await charla(estudio.id, cAtencion, '+5492494777023', '¿Dónde están?');
    await bot.atenderConBot({ workspaceId: estudio.id, conversacionId: conv.id, mensajeId, espera: 0 });
    const turnos = await call('GET', '/api/conversaciones?grupo=chats&tema=turnos', { as: duena });
    assert.equal(turnos.status, 200);
    assert.ok(turnos.body.conversaciones.length > 0);
    assert.ok(turnos.body.conversaciones.every((x) => x.tema === 'turnos'));
    const consulta = await call('GET', '/api/conversaciones?grupo=chats&tema=atencion', { as: duena });
    assert.ok(consulta.body.conversaciones.some((x) => x.id === conv.id));
    assert.ok(consulta.body.conversaciones.every((x) => x.tema === 'atencion'));
    const porNumero = await call('GET', `/api/conversaciones?grupo=chats&cuenta=${encodeURIComponent(cAtencion.clave)}`, { as: duena });
    assert.ok(porNumero.body.conversaciones.every((x) => x.cuenta === cAtencion.clave));
    const raro = await call('GET', '/api/conversaciones?grupo=chats&tema=cualquiera', { as: duena });
    assert.equal(raro.status, 200, 'un tema que no existe no filtra ni rompe');
  });

  it('una empresa con un solo número y una tarea no ve temas para filtrar (queda igual de simple)', async () => {
    const solo = await createWorkspace({ name: 'Solo B16bis', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], ai_features_enabled: true } });
    const c = await cuentaWhatsapp(solo.id, 'WhatsApp');
    await db.from('ai_settings').insert({ workspace_id: solo.id, module_key: 'sales', auto_reply_per_waba: { [c.clave]: true }, preferred_provider: 'openai', provider_chain: ['openai'] });
    const r = await call('GET', '/api/canales', { as: solo.users[0] });
    assert.equal(r.body.temas.length, 1);
    const b = await call('GET', '/api/ajustes/bot', { as: solo.users[0] });
    assert.equal(b.body.bot_por_cuenta.length, 1);
    await db.from('cuentas_canal').delete().eq('workspace_id', solo.id);
    await db.from('ai_settings').delete().eq('workspace_id', solo.id);
  });
});

// ─── AU-22 · Un reintento no repite un mensaje ni una reserva ─────────────

describe('AU-22 · un reintento no repite la respuesta ni la acción', () => {
  it('si Zernio mandó la respuesta pero se perdió la contestación, el reintento no la manda otra vez', async () => {
    const { conv, mensajeId } = await charla(estudio.id, cTurnos, '+5492494777030', 'Hola');
    const guardado = {};
    const recuperar = () => ({ decision: guardado.decision ?? null, acciones: {}, anotarAccion: async () => {}, anotarDecision: async (d) => (guardado.decision = d) });
    const enviados = () => zernio._enviadosSimulados().filter((e) => e.conversationId === conv.externa_id).length;
    bot._pruebasBot.simulador = () => ({ role: 'assistant', content: '¡Hola! ¿En qué te ayudo?' });
    zernio._perderRespuestasZernio(1);
    const r1 = await bot.atenderConBot({ workspaceId: estudio.id, conversacionId: conv.id, mensajeId, espera: 0, recuperar: recuperar() });
    assert.equal(r1.motivo, 'error_envio', JSON.stringify(r1));
    assert.equal(enviados(), 1, 'salió una vez');
    assert.equal(guardado.decision.respuesta, '¡Hola! ¿En qué te ayudo?', 'lo decidido quedó guardado antes de mandar');
    // El reintento: no vuelve a pensar (la IA ni se llama) y manda con la misma clave
    bot._pruebasBot.simulador = () => {
      throw new Error('no debería pensar de nuevo');
    };
    const r2 = await bot.atenderConBot({ workspaceId: estudio.id, conversacionId: conv.id, mensajeId, espera: 0, recuperar: recuperar() });
    bot._pruebasBot.simulador = null;
    assert.equal(r2.respondio, true, JSON.stringify(r2));
    assert.equal(enviados(), 1, 'no salió dos veces');
    assert.deepEqual(await delBot(conv.id), ['¡Hola! ¿En qué te ayudo?']);
  });

  it('si el agente sacó el turno y después falló la IA, el reintento no saca otro', async () => {
    const { conv, mensajeId, contactId } = await charla(estudio.id, cTurnos, '+5492494777031', 'Dale, el de mañana a las 12');
    const acciones = {};
    const recuperar = { decision: null, acciones, anotarAccion: async (k, v) => (acciones[k] = v), anotarDecision: async () => {} };
    const inicio = mediodia(3);
    let fallar = true;
    bot._pruebasBot.simulador = (m) => {
      if (m.at(-1).role !== 'tool') return herramienta('sacar_turno', { servicio: 'Corte', inicio });
      if (fallar) throw new Error('OpenAI 500: falla simulada');
      return { role: 'assistant', content: '¡Listo! Quedó tu turno.' };
    };
    const r1 = await bot.atenderConBot({ workspaceId: estudio.id, conversacionId: conv.id, mensajeId, espera: 0, recuperar });
    assert.equal(r1.motivo, 'error_ia', JSON.stringify(r1));
    assert.equal(Object.keys(acciones).length, 1, 'la acción hecha quedó anotada');
    fallar = false;
    const r2 = await bot.atenderConBot({ workspaceId: estudio.id, conversacionId: conv.id, mensajeId, espera: 0, recuperar });
    bot._pruebasBot.simulador = null;
    assert.equal(r2.respondio, true, JSON.stringify(r2));
    const { count } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('contact_id', contactId).is('deleted_at', null);
    assert.equal(count, 1, 'un solo turno');
  });

  it('el aviso al cliente (confirmación de una reserva) con la misma clave sale una sola vez', async () => {
    const { conv, contactId } = await charla(estudio.id, cTurnos, '+5492494777032', 'Hola');
    const antes = zernio._enviadosSimulados().filter((e) => e.conversationId === conv.externa_id).length;
    const clave = `appointments:${randomUUID()}:confirmacion`;
    const a = await avisarAlCliente({ ws: estudio.id, contactId, telefono: conv.contacto_ref, texto: 'Quedó confirmado', idempotencia: clave });
    const b = await avisarAlCliente({ ws: estudio.id, contactId, telefono: conv.contacto_ref, texto: 'Quedó confirmado', idempotencia: clave });
    assert.equal(a.enviado, 'texto');
    assert.equal(b.enviado, 'texto');
    assert.equal(zernio._enviadosSimulados().filter((e) => e.conversationId === conv.externa_id).length - antes, 1);
  });
});

// ─── AU-25 · Una charla a la vez ───────────────────────────────────────────

describe('AU-25 · los mensajes de una misma charla se atienden de a uno y en orden', () => {
  it('el texto espera a que termine el audio de antes (y lo escucha); otra charla va en paralelo', async () => {
    const grupo = `conv:${randomUUID()}`;
    const otroGrupo = `conv:${randomUUID()}`;
    const orden = [];
    let audioListo = false;
    let textoVioAudio = null;
    trabajos.registrarManejador('prueba_b16bis', async (t) => {
      orden.push(`${t.datos.que}:empieza`);
      if (t.datos.que === 'audio') {
        await new Promise((r) => setTimeout(r, 250));
        audioListo = true;
      }
      if (t.datos.que === 'texto') textoVioAudio = audioListo;
      orden.push(`${t.datos.que}:termina`);
    });
    const k = randomUUID().slice(0, 8);
    await trabajos.encolar({ tipo: 'prueba_b16bis', clave: `b16bis:${k}:audio`, workspaceId: estudio.id, grupo, datos: { que: 'audio' } });
    await new Promise((r) => setTimeout(r, 20));
    await trabajos.encolar({ tipo: 'prueba_b16bis', clave: `b16bis:${k}:texto`, workspaceId: estudio.id, grupo, datos: { que: 'texto' } });
    await trabajos.encolar({ tipo: 'prueba_b16bis', clave: `b16bis:${k}:otra`, workspaceId: estudio.id, grupo: otroGrupo, datos: { que: 'otra' } });
    await trabajos.procesarTrabajos();
    assert.equal(textoVioAudio, true, 'el texto se atendió después del audio');
    assert.ok(orden.indexOf('texto:empieza') > orden.indexOf('audio:termina'), orden.join(' '));
    assert.ok(orden.indexOf('otra:empieza') < orden.indexOf('audio:termina'), 'la otra charla no esperó');
    const { data } = await db.from('trabajos').select('estado').like('clave', `b16bis:${k}:%`);
    assert.deepEqual(data.map((x) => x.estado), ['hecho', 'hecho', 'hecho']);
  });

  it('el agente no adivina un audio que no se pudo escuchar', () => {
    const reglas = bot.reglasFijas({ ventas: false, turnos: true, tipoNegocio: 'servicios', principal: 'turnos', plantillas: ['turnos'], bot: { cita: null }, embudo: { necesidades: [], campos: [], etapas: [] } }, { name: 'X' });
    assert.match(reglas, /nota de voz sin transcripción\], no adivines/);
    assert.equal(bot.lineaMensaje({ type: 'audio' }), '[nota de voz sin transcripción]');
  });
});

// ─── AU-26 · Un trabajo trabado no se retoma mientras el anterior sigue vivo ─

describe('AU-26 · la toma de un trabajo tiene dueño, se renueva y los pasos no fallan en silencio', () => {
  it('mientras trabaja renueva su toma (nadie lo retoma estando vivo)', async () => {
    const clave = `b16bis:${randomUUID().slice(0, 8)}:largo`;
    let antes = null;
    let despues = null;
    trabajos.registrarManejador('prueba_b16bis_largo', async (t) => {
      antes = (await db.from('trabajos').select('tomado_hasta, tomado_por').eq('id', t.id).single()).data;
      await new Promise((r) => setTimeout(r, 400));
      despues = (await db.from('trabajos').select('tomado_hasta, tomado_por').eq('id', t.id).single()).data;
    });
    await trabajos.encolar({ tipo: 'prueba_b16bis_largo', clave, workspaceId: estudio.id });
    await trabajos.procesarTrabajos();
    assert.ok(antes.tomado_por, 'tiene dueño');
    assert.equal(despues.tomado_por, antes.tomado_por);
    assert.ok(new Date(despues.tomado_hasta) > new Date(antes.tomado_hasta), 'renovó la toma');
    assert.equal((await db.from('trabajos').select('estado').eq('clave', clave).single()).data.estado, 'hecho');
  });

  it('si otro procesador lo retomó, el primero no sigue ni lo marca como hecho', async () => {
    const clave = `b16bis:${randomUUID().slice(0, 8)}:retomado`;
    let siguio = false;
    trabajos.registrarManejador('prueba_b16bis_retomado', async (t, { marcarPaso }) => {
      // "Otro" lo retomó: cambió el dueño de la toma
      await db.from('trabajos').update({ tomado_por: randomUUID() }).eq('id', t.id);
      await marcarPaso('uno');
      siguio = true;
    });
    await trabajos.encolar({ tipo: 'prueba_b16bis_retomado', clave, workspaceId: estudio.id });
    await trabajos.procesarTrabajos();
    assert.equal(siguio, false, 'se cortó en el paso');
    const { data } = await db.from('trabajos').select('estado, datos').eq('clave', clave).single();
    assert.equal(data.estado, 'en_curso', 'queda en manos del otro');
    assert.equal(data.datos.pasos?.uno, undefined, 'no anotó nada encima');
    await db.from('trabajos').delete().eq('clave', clave);
  });

  it('si no se pudo anotar un paso (la base falló), no sigue como si nada: se reintenta más tarde', async () => {
    const clave = `b16bis:${randomUUID().slice(0, 8)}:paso`;
    let siguio = false;
    trabajos.registrarManejador('prueba_b16bis_paso', async (_t, { marcarPaso }) => {
      const original = supabase.from;
      let una = true;
      supabase.from = function (tabla) {
        const b = original.call(this, tabla);
        if (tabla === 'trabajos' && una) {
          una = false;
          b.update = () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: null, error: { message: 'caída simulada' } }) }), select: async () => ({ data: null, error: { message: 'caída simulada' } }) }) });
        }
        return b;
      };
      try {
        await marcarPaso('uno');
      } finally {
        supabase.from = original;
      }
      siguio = true;
    });
    await trabajos.encolar({ tipo: 'prueba_b16bis_paso', clave, workspaceId: estudio.id });
    await trabajos.procesarTrabajos();
    assert.equal(siguio, false);
    const { data } = await db.from('trabajos').select('estado, ultimo_error').eq('clave', clave).single();
    assert.equal(data.estado, 'pendiente');
    assert.match(data.ultimo_error, /No se pudo anotar el paso uno/);
    await db.from('trabajos').delete().eq('clave', clave);
  });
});

// ─── AU-35 · El mismo teléfono escrito distinto ────────────────────────────

describe('AU-35 · la charla se une al contacto aunque el teléfono venga escrito distinto', () => {
  it('las formas de escribir un celular argentino son el mismo teléfono; uno de otro país, no', () => {
    const iguales = ['+5492494123456', '+54 9 2494 12-3456', '+542494123456', '5492494123456', '02494 15 123456', '2494 15-123456', '2494123456', '(0249) 4123456'];
    for (const t of iguales) assert.equal(tel.claveDeTelefono(t), 'AR:2494123456', t);
    assert.equal(tel.claveDeTelefono('011 15 5555-1234'), 'AR:1155551234');
    assert.equal(tel.claveDeTelefono('+54 9 11 5555 1234'), 'AR:1155551234');
    assert.equal(tel.claveDeTelefono('+1 212 555 0123'), '+12125550123');
    assert.equal(tel.mismoTelefono('+1 212 555 0123', '+5491125550123'), false, 'mismos últimos dígitos, otro país');
    assert.equal(tel.claveDeTelefono('ig:123456789'), null);
    assert.equal(tel.claveDeTelefono('123'), null);
  });

  it('reserva por la página con el número escrito a mano y después escribe por WhatsApp: un solo contacto, y el agente encuentra el turno', async () => {
    // Reservó en la página (así lo escribió) y se creó el contacto
    const c = await contactoPorTelefono(estudio.id, { nombre: 'Rocío Web', telefono: '02494 15 654321', origen: 'directo' });
    assert.equal(c.nuevo, true);
    const ini = mediodia(4);
    const { data: turno } = await db.from('appointments').insert({ workspace_id: estudio.id, contact_id: c.id, contact_name_snapshot: 'Rocío Web', contact_phone_snapshot: '02494 15 654321', start_at: ini, end_at: new Date(new Date(ini).getTime() + 3_600_000).toISOString(), status: 'confirmed', source: 'web' }).select('id').single();
    // Escribe por WhatsApp, sin código (como manda WhatsApp: +549…)
    const ev = {
      event: 'message.received',
      message: { platform: 'whatsapp', platformMessageId: `wamid.B16BIS${randomUUID().slice(0, 8)}`, direction: 'incoming', text: 'Hola, ¿a qué hora era mi turno?', attachments: [], sender: { id: '5492494654321', name: 'Rocío', phoneNumber: '+5492494654321' }, sentAt: ahora(), conversationId: `zc-${randomUUID().slice(0, 6)}` },
      conversation: { participantId: '5492494654321' },
      account: { accountId: cTurnos.acc },
    };
    const g = await guardarMensajeZernio(ev);
    assert.ok(g, 'se guardó');
    assert.equal(g.contactId, c.id, 'el mensaje ya queda con el contacto de la página');
    const id = await asegurarContacto({ workspaceId: estudio.id, conversacionId: g.conversacionId, contactoRef: g.contactoRef, perfil: 'Rocío' });
    assert.equal(id, c.id, 'no crea otro contacto');
    const { count } = await db.from('contacts').select('id', { count: 'exact', head: true }).eq('workspace_id', estudio.id).ilike('phone', '%654321');
    assert.equal(count, 1);
    // El agente busca "mis turnos" por el contacto de la charla y lo encuentra
    const { data: conv } = await db.from('conversaciones').select('*').eq('id', g.conversacionId).single();
    assert.equal(conv.contact_id, c.id);
    const { data: w } = await db.from('workspaces').select('*').eq('id', estudio.id).single();
    const r = await bot._ejecutarHerramienta('mis_turnos', {}, { ws: estudio.id, w, conv, contacto: { id: c.id, name: 'Rocío Web' }, perfil: null });
    assert.ok(r.turnos?.some((x) => x.turno_id === turno.id), JSON.stringify(r));
  });

  it('una charla nueva que ya tenía contacto sin unir (de antes) se une en vez de crear otro', async () => {
    const { data: c } = await db.from('contacts').insert({ workspace_id: estudio.id, name: 'Contacto viejo', phone: '2494 33-4455' }).select('id').single();
    const { data: conv } = await db.from('conversaciones').insert({ workspace_id: estudio.id, canal: 'whatsapp', cuenta: cAtencion.clave, contacto_ref: '+5492494334455' }).select('id').single();
    const id = await asegurarContacto({ workspaceId: estudio.id, conversacionId: conv.id, contactoRef: '+5492494334455', perfil: 'Juan' });
    assert.equal(id, c.id);
  });

  it('un número de otro país con los mismos últimos dígitos no se une: es otro contacto', async () => {
    const { data: extranjero } = await db.from('contacts').insert({ workspace_id: estudio.id, name: 'Cliente de afuera', phone: '+1 212 777 8899' }).select('id').single();
    const { data: conv } = await db.from('conversaciones').insert({ workspace_id: estudio.id, canal: 'whatsapp', cuenta: cAtencion.clave, contacto_ref: '+5491127778899' }).select('id').single();
    const id = await asegurarContacto({ workspaceId: estudio.id, conversacionId: conv.id, contactoRef: '+5491127778899', perfil: 'Otro' });
    assert.ok(id);
    assert.notEqual(id, extranjero.id);
  });

  it('el código de la reserva se acepta aunque en la página hayan escrito el teléfono distinto', async () => {
    const { conv, contactId } = await charla(estudio.id, cTurnos, '+5492494778899', 'hola');
    const ini = mediodia(5);
    const codigo = `T-${'B16XYZ'.replace(/[01IO]/g, 'A')}`;
    const { data: turno, error } = await db.from('appointments').insert({ workspace_id: estudio.id, contact_id: contactId, contact_name_snapshot: 'Pau', contact_phone_snapshot: '2494 77-8899', start_at: ini, end_at: new Date(new Date(ini).getTime() + 3_600_000).toISOString(), status: 'confirmed', source: 'web', codigo, token: randomUUID().slice(0, 12) }).select('id').single();
    assert.equal(error, null, error?.message);
    const mensajeId = await escribe(estudio.id, conv, `Hola! Reservé, mi código es ${codigo}`);
    const r = await unirConReserva({ id: mensajeId, workspace_id: estudio.id, conversacion_id: conv.id, contact_phone: conv.contacto_ref, body: `Hola! Reservé, mi código es ${codigo}` });
    assert.equal(r?.unida, true, JSON.stringify(r));
    const { data } = await db.from('appointments').select('conversacion_id').eq('id', turno.id).single();
    assert.equal(data.conversacion_id, conv.id);
  });
});
