// Estado del agente en cada charla (CV-09) y "Que vuelva a responder ya" (CV-20).
//  - Cada estado que devuelve GET /api/conversaciones/:id/bot, con las mismas
//    reglas que usa el agente (canal, IA, bot del número, pausa, derivación,
//    horario y 30 minutos después de que respondió alguien del equipo).
//  - Los botones según quién pregunta: prender el agente es de dueños y
//    administradores; que vuelva a responder, de quien puede escribir.
//  - "Que vuelva a responder ya" levanta el silencio: el agente contesta el
//    siguiente mensaje del cliente (camino real, con la IA simulada).
//  - Otra empresa no ve ni toca nada.
import { randomBytes, randomUUID } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
delete process.env.ZERNIO_MODE;
process.env.ZERNIO_API_KEY = '';
process.env.IA_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { esperarCharlasDePrueba } = await import('../src/services/charla-prueba.js');
const { motivoParaNoResponder, cuandoVuelve, PERSONA_RECIENTE_MS } = await import('../src/services/bot.js');
const { proximoDentroDelHorario, dentroDelHorario } = await import('../src/services/bot-numero.js');

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const soporte = (id) => ({ 'x-halyon-soporte': id });
let ws;
let otra;
let duena;
let admin;
let vendedor;
let lector;
let duenaOtra;
let wa;
let ig;
let charlaWa;
let charlaIg;

async function cuenta(w, datos) {
  const id = randomUUID();
  const { data, error } = await db.from('cuentas_canal').insert({ id, workspace_id: w, estado: 'conectada', proveedor: 'simulado', ...datos }).select('*').single();
  if (error) throw error;
  return data;
}

async function charla(w, c, ref, texto = 'Hola') {
  const { data: m, error } = await db
    .from('mensajes')
    .insert({ workspace_id: w, channel: c.canal, direction: 'inbound', waba_phone: c.clave, contact_phone: ref, type: 'text', body: texto, status: 'received', sent_at: new Date().toISOString() })
    .select('id, conversacion_id')
    .single();
  if (error) throw error;
  return m.conversacion_id;
}

/** Una respuesta de alguien del equipo en la charla, hace `min` minutos. */
async function respondioElEquipo(conv, min = 0, sentBy = `miembro:${duena.memberId}`) {
  const cuando = new Date(Date.now() - min * 60_000).toISOString();
  const { error } = await db.from('mensajes').insert({ workspace_id: ws.id, channel: 'whatsapp', direction: 'outbound', waba_phone: wa.clave, contact_phone: '+5491100000701', type: 'text', body: 'Te respondo yo', status: 'sent', sent_by: sentBy, sent_at: cuando, created_at: cuando });
  if (error) throw error;
}

const estado = async (conv, como = duena, headers = undefined) => {
  const r = await call('GET', `/api/conversaciones/${conv}/bot`, { as: como, headers });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.bot;
};
const accion = (conv, a, como = duena, headers = undefined) => call('POST', `/api/conversaciones/${conv}/bot`, { as: como, headers, body: { accion: a } });
const botPrendido = (valor) => db.from('ai_settings').update({ auto_reply_per_waba: valor ? { [wa.clave]: true } : {} }).eq('workspace_id', ws.id);
const limpiarCharla = () => db.from('conversaciones').update({ bot_pausado: false, bot_pausado_por: null, derivada: false, derivada_motivo: null, bot_reanudado_at: null }).eq('id', charlaWa);
const borrarRespuestasDelEquipo = () => db.from('mensajes').delete().eq('conversacion_id', charlaWa).eq('direction', 'outbound');
const ultimoEntrante = async (conv) => (await db.from('mensajes').select('id').eq('conversacion_id', conv).eq('direction', 'inbound').order('created_at', { ascending: false }).limit(1).single()).data.id;

before(async () => {
  ws = await createWorkspace({ name: 'Demo bot', members: [{ role: 'owner' }, { role: 'admin' }, { role: 'vendedor' }, { role: 'viewer' }], extra: { ai_features_enabled: true, plantillas: ['turnos'], config: { demo: true } } });
  otra = await createWorkspace({ name: 'Otra', members: [{ role: 'owner' }] });
  [duena, admin, vendedor, lector] = ws.users;
  [duenaOtra] = otra.users;
  wa = await cuenta(ws.id, { canal: 'whatsapp', nombre: 'WhatsApp de prueba', clave: 'prueba:whatsapp', datos: { prueba: true } });
  ig = await cuenta(ws.id, { canal: 'instagram', nombre: 'Instagram de prueba', clave: 'prueba:instagram', datos: { prueba: true } });
  charlaWa = await charla(ws.id, wa, '+5491100000701', 'Hola, ¿tienen turno?');
  charlaIg = await charla(ws.id, ig, 'ig:prueba-cv09', 'buenas tardes');
  await db.from('ai_settings').insert({ workspace_id: ws.id, module_key: 'sales', auto_reply_per_waba: {}, preferred_provider: 'openai', provider_chain: ['openai'] });
});

after(async () => {
  for (const id of [ws.id, otra.id]) for (const t of ['trabajos', 'notificaciones', 'actividad', 'agent_runs', 'usage_events', 'cuentas_canal', 'ai_settings']) await db.from(t).delete().eq('workspace_id', id);
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await cleanup();
  await stopApi();
});

describe('Estado del agente: cada caso', () => {
  it('Instagram (05/10): el agente también atiende los mensajes directos, con su propio interruptor', async () => {
    const b = await estado(charlaIg);
    assert.equal(b.estado, 'apagado');
    assert.equal(b.texto, 'El agente está apagado en esta cuenta');
    assert.deepEqual(b.accion, { id: 'prender', texto: 'Prenderlo' });
    // Prender el de Instagram no prende el de WhatsApp (y al revés)
    const { data: antes } = await db.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', ws.id).single();
    await db.from('ai_settings').update({ auto_reply_per_waba: { [ig.clave]: true } }).eq('workspace_id', ws.id);
    assert.equal((await estado(charlaIg)).estado, 'responde');
    assert.equal((await estado(charlaIg)).texto, 'El agente responde en esta cuenta');
    assert.equal((await estado(charlaWa)).estado, 'apagado');
    await db.from('ai_settings').update({ auto_reply_per_waba: antes.auto_reply_per_waba }).eq('workspace_id', ws.id);
  });

  it('apagado en el número: "Prenderlo" solo para dueño y administrador', async () => {
    await botPrendido(false);
    const d = await estado(charlaWa, duena);
    assert.equal(d.estado, 'apagado');
    assert.equal(d.texto, 'El agente está apagado en este número');
    assert.deepEqual(d.accion, { id: 'prender', texto: 'Prenderlo' });
    assert.equal((await estado(charlaWa, admin)).accion?.id, 'prender');
    assert.equal((await estado(charlaWa, vendedor)).accion, null, 'un vendedor no ve el botón');
    assert.equal((await estado(charlaWa, lector)).accion, null, 'solo lectura tampoco');
    const r = await accion(charlaWa, 'prender', vendedor);
    assert.equal(r.status, 403, 'y la API no lo deja aunque lo fuerce');
    const { data: cfg } = await db.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', ws.id).single();
    assert.notEqual(cfg.auto_reply_per_waba[wa.clave], true);
  });

  it('"Prenderlo" prende el agente de ese número y pasa a "El agente responde en este número"', async () => {
    const r = await accion(charlaWa, 'prender', duena);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.bot.estado, 'responde');
    assert.equal(r.body.bot.texto, 'El agente responde en este número');
    assert.equal(r.body.bot.prendido, true);
    const { data: cfg } = await db.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', ws.id).single();
    assert.equal(cfg.auto_reply_per_waba[wa.clave], true);
  });

  it('en Instagram se prende desde la charla (05/10), solo en esa cuenta', async () => {
    const { data: antes } = await db.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', ws.id).single();
    const r = await accion(charlaIg, 'prender', duena);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { data: despues } = await db.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', ws.id).single();
    assert.equal(despues.auto_reply_per_waba[ig.clave], true);
    assert.equal(despues.auto_reply_per_waba[wa.clave], antes.auto_reply_per_waba[wa.clave]);
    await db.from('ai_settings').update({ auto_reply_per_waba: antes.auto_reply_per_waba }).eq('workspace_id', ws.id);
  });

  it('IA de la empresa apagada', async () => {
    await db.from('workspaces').update({ ai_features_enabled: false }).eq('id', ws.id);
    const b = await estado(charlaWa);
    assert.equal(b.estado, 'ia_apagada');
    await db.from('workspaces').update({ ai_features_enabled: true }).eq('id', ws.id);
  });

  it('pausado en esta charla: "Que vuelva a responder" la destraba', async () => {
    await db.from('conversaciones').update({ bot_pausado: true, bot_pausado_por: 'Lucía' }).eq('id', charlaWa);
    const b = await estado(charlaWa, vendedor);
    assert.equal(b.estado, 'pausado');
    assert.equal(b.texto, 'Pausado en esta charla (lo pausó Lucía)');
    assert.deepEqual(b.accion, { id: 'reanudar', texto: 'Que vuelva a responder' });
    assert.equal((await estado(charlaWa, lector)).accion, null, 'solo lectura no ve el botón');
    assert.equal((await accion(charlaWa, 'reanudar', lector)).status, 403);
    const r = await accion(charlaWa, 'reanudar', vendedor);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.bot.estado, 'responde');
    const { data: c } = await db.from('conversaciones').select('bot_pausado, bot_reanudado_at').eq('id', charlaWa).single();
    assert.equal(c.bot_pausado, false);
    assert.ok(c.bot_reanudado_at, 'deja la marca: lo que respondió el equipo mientras estaba pausado no lo calla');
  });

  it('pasado a una persona: "Que vuelva a responder"', async () => {
    await db.from('conversaciones').update({ derivada: true, derivada_motivo: 'Pidió hablar con una persona' }).eq('id', charlaWa);
    const b = await estado(charlaWa);
    assert.equal(b.estado, 'derivada');
    assert.equal(b.texto, 'Pasado a una persona');
    assert.equal(b.accion?.id, 'reanudar');
    const r = await accion(charlaWa, 'reanudar');
    assert.equal(r.body.bot.estado, 'responde');
    const { data: c } = await db.from('conversaciones').select('derivada, derivada_motivo').eq('id', charlaWa).single();
    assert.deepEqual(c, { derivada: false, derivada_motivo: null });
  });

  it('fuera del horario del agente: dice a qué hora vuelve', async () => {
    // Un horario propio que nunca incluye "ahora": solo el día de pasado mañana
    const pasado = new Date(Date.now() + 2 * 86_400_000);
    const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short' }).format(pasado));
    await db.from('cuentas_canal').update({ bot: { horario: { modo: 'propio', dias: [dia], desde: '09:00', hasta: '18:00' } } }).eq('id', wa.id);
    const b = await estado(charlaWa);
    assert.equal(b.estado, 'fuera_de_horario');
    assert.match(b.texto, /^Fuera del horario del agente \(vuelve el \S+ a las 09:00\)$/);
    assert.ok(b.hasta);
    await db.from('cuentas_canal').update({ bot: {} }).eq('id', wa.id);
  });

  it('respondió alguien del equipo: "Callado hasta las HH:MM" con "Que vuelva a responder ya"', async () => {
    await limpiarCharla();
    await respondioElEquipo(charlaWa, 5);
    const b = await estado(charlaWa, vendedor);
    assert.equal(b.estado, 'callado');
    assert.match(b.texto, /^Callado hasta las \d{2}:\d{2} porque respondió alguien del equipo$/);
    const faltan = new Date(b.hasta).getTime() - Date.now();
    assert.ok(faltan > 24 * 60_000 && faltan <= 25 * 60_000 + 5000, `vuelve 25 minutos después (${faltan} ms)`);
    assert.deepEqual(b.accion, { id: 'reanudar_ya', texto: 'Que vuelva a responder ya' });
    assert.equal((await estado(charlaWa, lector)).accion, null);
    // La misma regla que usa el agente
    assert.equal(await motivoParaNoResponder({ conversacionId: charlaWa, mensajeId: await ultimoEntrante(charlaWa) }), 'respondio_una_persona');
  });

  it('lo que responde la app del celular (sent_by app) también lo calla; pasados 30 minutos, vuelve', async () => {
    await borrarRespuestasDelEquipo();
    await respondioElEquipo(charlaWa, 31, 'app');
    assert.equal((await estado(charlaWa)).estado, 'responde', 'hace más de 30 minutos: ya no calla');
    await respondioElEquipo(charlaWa, 1, 'app');
    assert.equal((await estado(charlaWa)).estado, 'callado');
    await borrarRespuestasDelEquipo();
  });

  it('"Que vuelva a responder ya" levanta el silencio; una respuesta nueva del equipo lo vuelve a callar', async () => {
    await respondioElEquipo(charlaWa, 2);
    assert.equal((await accion(charlaWa, 'reanudar_ya', lector)).status, 403, 'solo lectura no puede');
    const r = await accion(charlaWa, 'reanudar_ya', vendedor);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.bot.estado, 'responde');
    assert.equal(await motivoParaNoResponder({ conversacionId: charlaWa, mensajeId: await ultimoEntrante(charlaWa) }), null, 'el agente ya no se calla por esa respuesta');
    await new Promise((res) => setTimeout(res, 20));
    await respondioElEquipo(charlaWa, 0);
    assert.equal((await estado(charlaWa)).estado, 'callado', 'lo que el equipo responda después sí lo calla');
    await borrarRespuestasDelEquipo();
    await limpiarCharla();
  });
});

describe('Estado del agente: otra empresa', () => {
  it('no ve ni toca el agente de una charla ajena', async () => {
    const r = await call('GET', `/api/conversaciones/${charlaWa}/bot`, { as: duenaOtra });
    assert.equal(r.status, 404);
    for (const a of ['prender', 'reanudar', 'reanudar_ya']) assert.equal((await accion(charlaWa, a, duenaOtra)).status, 404);
  });
});

describe('"Que vuelva a responder ya", de punta a punta (charla de prueba, IA simulada)', () => {
  it('con el agente callado no contesta; después de "Que vuelva a responder ya", contesta el siguiente mensaje', async () => {
    await botPrendido(true);
    await borrarRespuestasDelEquipo();
    await limpiarCharla();
    const bot = async () => (await db.from('mensajes').select('id').eq('conversacion_id', charlaWa).eq('sent_by', 'bot')).data.length;
    // Maxi responde con el cuadro en Responder (sale como el negocio)
    const resp = await call('POST', `/api/conversaciones/${charlaWa}/mensajes`, { as: maxi, headers: soporte(ws.id), body: { texto: 'Hola, ¿en qué te ayudo?' } });
    assert.equal(resp.status, 201, JSON.stringify(resp.body));
    const antes = await bot();
    await call('POST', `/api/conversaciones/${charlaWa}/como-cliente`, { as: maxi, headers: soporte(ws.id), body: { texto: 'tenía una reserva para mañana?' } });
    await esperarCharlasDePrueba();
    assert.equal(await bot(), antes, 'el agente se quedó callado (respondió una persona)');
    assert.equal((await estado(charlaWa, maxi, soporte(ws.id))).estado, 'callado');

    const r = await accion(charlaWa, 'reanudar_ya', maxi, soporte(ws.id));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await call('POST', `/api/conversaciones/${charlaWa}/como-cliente`, { as: maxi, headers: soporte(ws.id), body: { texto: 'hola? quería saber si tengo turno' } });
    await esperarCharlasDePrueba();
    assert.equal(await bot(), antes + 1, 'ahora el agente contestó una vez');
    await botPrendido(false);
  });
});

describe('Horario del agente: cuándo vuelve', () => {
  const ar = (iso) => new Date(`${iso}-03:00`);
  const negocio = { 0: [], 1: [['09:00', '13:00'], ['16:00', '20:00']], 2: [['09:00', '20:00']], 3: [], 4: [], 5: [], 6: [] };
  it('"dentro": a la siguiente franja del mismo día, o al día siguiente', () => {
    // 2026-10-05 es lunes
    assert.equal(proximoDentroDelHorario({ modo: 'dentro' }, negocio, ar('2026-10-05T14:00:00')).toISOString(), ar('2026-10-05T16:00:00').toISOString());
    assert.equal(proximoDentroDelHorario({ modo: 'dentro' }, negocio, ar('2026-10-05T21:00:00')).toISOString(), ar('2026-10-06T09:00:00').toISOString());
    assert.equal(proximoDentroDelHorario({ modo: 'dentro' }, negocio, ar('2026-10-06T21:00:00')).toISOString(), ar('2026-10-12T09:00:00').toISOString());
  });
  it('"fuera": cuando cierra el negocio', () => {
    assert.equal(proximoDentroDelHorario({ modo: 'fuera' }, negocio, ar('2026-10-05T10:00:00')).toISOString(), ar('2026-10-05T13:00:00').toISOString());
  });
  it('"propio" y ya dentro', () => {
    const propio = { modo: 'propio', dias: [3], desde: '10:00', hasta: '12:00' };
    assert.equal(proximoDentroDelHorario(propio, null, ar('2026-10-05T10:00:00')).toISOString(), ar('2026-10-07T10:00:00').toISOString());
    const ahora = ar('2026-10-07T11:00:00');
    assert.equal(dentroDelHorario(propio, null, ahora), true);
    assert.equal(proximoDentroDelHorario(propio, null, ahora), ahora);
  });
  it('el texto: hoy, mañana o el día', () => {
    const ahora = ar('2026-10-05T14:00:00');
    assert.equal(cuandoVuelve(ar('2026-10-05T16:00:00'), ahora), 'a las 16:00');
    assert.equal(cuandoVuelve(ar('2026-10-06T09:00:00'), ahora), 'mañana a las 09:00');
    assert.equal(cuandoVuelve(ar('2026-10-08T09:30:00'), ahora), 'el jueves a las 09:30');
    assert.equal(PERSONA_RECIENTE_MS, 30 * 60_000);
  });
});

describe('Horarios de un día para el agente: "a la tarde" (arreglo de la prueba de punta a punta)', async () => {
  const { horariosDelDia, desdeHora } = await import('../src/services/bot-agenda.js');
  // Un jueves de 9 a 19, cada 30 minutos (como Luz de Luna)
  const dia = Array.from({ length: 20 }, (_, i) => ({ inicio: new Date(`2026-10-01T${String(9 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}:00-03:00`).toISOString() }));
  const hora = (h) => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' }).format(new Date(h.inicio));

  it('sin "desde" muestra los primeros y avisa que ese día hay más (antes el agente decía que a la tarde no había)', () => {
    const r = horariosDelDia(dia);
    assert.deepEqual(r.horarios.map(hora), ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30']);
    assert.match(r.nota, /hay más horarios libres, hasta las 18:30/);
    assert.match(r.nota, /desde/);
  });
  it('con "desde" 14:00 trae la tarde', () => {
    const r = horariosDelDia(dia, { desde: desdeHora('14:00') });
    assert.equal(hora(r.horarios[0]), '14:00');
    assert.equal(r.horarios.length, 6);
  });
  it('si desde esa hora no hay, dice cuándo sí', () => {
    const r = horariosDelDia(dia.slice(0, 4), { desde: '14:00' });
    assert.deepEqual(r.horarios, []);
    assert.match(r.nota, /Desde las 14:00 no hay lugar ese día; antes sí \(de 09:00 a 10:30\)/);
  });
  it('sin más horarios que los que se muestran, no hay nota', () => {
    assert.equal(horariosDelDia(dia.slice(0, 3)).nota, null);
  });
  it('"desde" acepta 15, 15:30 y 15 h', () => {
    assert.equal(desdeHora('15'), '15:00');
    assert.equal(desdeHora('15:30'), '15:30');
    assert.equal(desdeHora('15 h'), '15:00');
    assert.equal(desdeHora('tarde'), null);
    assert.equal(desdeHora('25:00'), null);
    assert.equal(desdeHora(undefined), null);
  });
});
