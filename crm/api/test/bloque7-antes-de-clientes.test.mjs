// Bloque 7 de la etapa 4 · Antes de sumar clientes de afuera (A11).
//  - Pausar el agente frena también lo que tenía pendiente: si la IA falló y el
//    mensaje quedó para reintentar, al reintentarlo con el agente pausado (en la
//    charla o para ese número) no responde nada.
//  - Si Google Calendar no se puede leer, los turnos no lo toman como horario
//    libre: no se ofrecen horarios (ni en la página pública) y no se puede
//    reservar sin "forzar". Lo ocupado en Google tampoco se ofrece.
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.GOOGLE_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const SECRETO = process.env.ZERNIO_WEBHOOK_SECRET;
const ACC = `accb7${randomBytes(5).toString('hex')}`;
let ws;
let dueña;
let cuenta;

async function webhook(evento) {
  const base = await startApi();
  const cuerpo = JSON.stringify(evento);
  const r = await fetch(`${base}/webhooks/zernio`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-zernio-event-id': evento.id, 'x-zernio-signature': createHmac('sha256', SECRETO).update(cuerpo).digest('hex') },
    body: cuerpo,
  });
  const { esperarWebhooksZernio } = await import('../src/routes/zernio.js');
  await esperarWebhooksZernio();
  return r.status;
}

function mensaje(telefono, texto) {
  const mid = `wamid.${randomBytes(8).toString('hex')}`;
  return {
    id: `evt_${randomBytes(6).toString('hex')}`,
    event: 'message.received',
    message: { id: randomBytes(12).toString('hex'), conversationId: `conv-${telefono}`, platform: 'whatsapp', platformMessageId: mid, direction: 'incoming', text: texto, attachments: [], sender: { id: telefono, name: 'Clienta', phoneNumber: `+${telefono}` }, sentAt: new Date().toISOString() },
    conversation: { id: `conv-${telefono}`, participantId: telefono, participantName: 'Clienta' },
    account: { id: ACC, accountId: ACC, platform: 'whatsapp' },
  };
}

const respuestasDelBot = async (convId) => (await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', convId).eq('sent_by', 'bot')).count;

/** El mensaje de esa clienta quedó para reintentar (la IA falló); se lo deja listo para ahora. */
async function pendienteDe(telefono) {
  const { data: c } = await db.from('conversaciones').select('id').eq('workspace_id', ws.id).eq('contacto_ref', `+${telefono}`).single();
  const { data: m } = await db.from('mensajes').select('id').eq('conversacion_id', c.id).eq('direction', 'inbound').order('created_at', { ascending: false }).limit(1).single();
  const { data: t } = await db.from('trabajos').select('id, estado, datos').eq('clave', `mensaje:${m.id}`).maybeSingle();
  return { charla: c.id, trabajo: t };
}

before(async () => {
  ws = await createWorkspace({ name: 'Antes de clientes', members: [{ role: 'owner', name: 'Dueña' }], extra: { ai_features_enabled: true } });
  [dueña] = ws.users;
  const id = randomUUID();
  const { data, error } = await db
    .from('cuentas_canal')
    .insert({ id, workspace_id: ws.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: 'pf', proveedor_cuenta_id: ACC, estado: 'conectada', datos: {} })
    .select('*')
    .single();
  if (error) throw error;
  cuenta = data;
  await db.from('ai_settings').insert({ workspace_id: ws.id, module_key: 'sales', auto_reply_per_waba: { [cuenta.clave]: true }, preferred_provider: 'openai', provider_chain: ['openai'] });
  const { _simularZernio } = await import('../src/lib/zernio.js');
  _simularZernio();
});

after(async () => {
  const { _simularOcupadoEnGoogle } = await import('../src/services/reuniones.js');
  _simularOcupadoEnGoogle([]);
  await db.from('trabajos').delete().eq('workspace_id', ws.id);
  await db.from('appointments').delete().eq('workspace_id', ws.id);
  await db.from('conversaciones').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('pausar el agente frena lo pendiente (A11)', () => {
  it('el agente contesta cuando todo anda', async () => {
    await webhook(mensaje('5492494700001', 'Hola, ¿cuánto sale?'));
    const { charla } = await pendienteDe('5492494700001');
    assert.equal(await respuestasDelBot(charla), 1);
  });

  it('pausado en la charla, el reintento no responde', async () => {
    const ia = await import('../src/services/ia.js');
    ia._fallarIA(5);
    await webhook(mensaje('5492494700002', 'Hola, quería consultar'));
    ia._fallarIA(0);
    const { charla, trabajo } = await pendienteDe('5492494700002');
    assert.equal(trabajo.estado, 'pendiente', 'quedó para reintentar');
    assert.equal(await respuestasDelBot(charla), 0);
    const p = await call('PATCH', `/api/conversaciones/${charla}`, { as: dueña, body: { bot_pausado: true } });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    await db.from('trabajos').update({ proximo_at: new Date().toISOString() }).eq('id', trabajo.id);
    const { procesarTrabajos } = await import('../src/services/trabajos.js');
    await procesarTrabajos();
    const { data: despues } = await db.from('trabajos').select('estado').eq('id', trabajo.id).single();
    assert.equal(despues.estado, 'hecho', 'el trabajo se cierra');
    assert.equal(await respuestasDelBot(charla), 0, 'el agente no respondió');
  });

  it('con el agente apagado para ese número, el reintento tampoco responde', async () => {
    const ia = await import('../src/services/ia.js');
    ia._fallarIA(5);
    await webhook(mensaje('5492494700003', 'Buenas'));
    ia._fallarIA(0);
    const { charla, trabajo } = await pendienteDe('5492494700003');
    assert.equal(trabajo.estado, 'pendiente');
    await db.from('ai_settings').update({ auto_reply_per_waba: { [cuenta.clave]: false } }).eq('workspace_id', ws.id);
    await db.from('trabajos').update({ proximo_at: new Date().toISOString() }).eq('id', trabajo.id);
    const { procesarTrabajos } = await import('../src/services/trabajos.js');
    await procesarTrabajos();
    assert.equal(await respuestasDelBot(charla), 0);
    await db.from('ai_settings').update({ auto_reply_per_waba: { [cuenta.clave]: true } }).eq('workspace_id', ws.id);
  });
});

describe('turnos y Google Calendar (A11)', () => {
  let servicio;
  let dia;

  before(async () => {
    await db.from('workspaces').update({ appointments_enabled: true, plantillas: ['turnos'] }).eq('id', ws.id);
    const s = await call('POST', '/api/turnos/servicios', { as: dueña, body: { name: 'Consulta', duration_minutes: 60 } });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    servicio = s.body.servicio;
    // Un día hábil de acá a una semana
    // En hora argentina: de noche, la hora universal ya es el día siguiente (y podía caer un sábado)
    const enAr = (x) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(x);
    const d = new Date(`${enAr(new Date(Date.now() + 7 * 86_400_000))}T12:00:00-03:00`);
    // Ni fin de semana ni feriado (el 3/10/2026 caía el lunes 12, feriado, y no había horarios)
    const { feriadoDe } = await import('../src/services/feriados.js');
    while ([0, 6].includes(d.getUTCDay()) || feriadoDe(enAr(d))) d.setUTCDate(d.getUTCDate() + 1);
    dia = enAr(d);
  });

  it('lo ocupado en Google no se ofrece', async () => {
    const { _simularOcupadoEnGoogle } = await import('../src/services/reuniones.js');
    const libresAntes = await call('GET', `/api/turnos/libres?servicio=${servicio.id}&dia=${dia}`, { as: dueña });
    assert.equal(libresAntes.status, 200, JSON.stringify(libresAntes.body));
    const primero = libresAntes.body.libres[0];
    assert.ok(primero, 'hay horarios libres');
    const fin = new Date(new Date(primero.inicio).getTime() + 60 * 60_000).toISOString();
    _simularOcupadoEnGoogle([{ inicio: primero.inicio, fin }]);
    const libres = await call('GET', `/api/turnos/libres?servicio=${servicio.id}&dia=${dia}`, { as: dueña });
    assert.ok(!libres.body.libres.some((h) => h.inicio === primero.inicio), 'el horario ocupado en Google no aparece');
    _simularOcupadoEnGoogle([]);
  });

  it('si Google no se puede leer, no se ofrecen horarios ni se reserva sin forzar', async () => {
    const { _simularOcupadoEnGoogle } = await import('../src/services/reuniones.js');
    _simularOcupadoEnGoogle({ error: true });
    const libres = await call('GET', `/api/turnos/libres?servicio=${servicio.id}&dia=${dia}`, { as: dueña });
    assert.equal(libres.status, 200);
    assert.deepEqual(libres.body.libres, []);
    assert.equal(libres.body.agenda_desconocida, true, 'la pantalla avisa por qué');
    const inicio = new Date(`${dia}T13:00:00.000Z`).toISOString();
    const r = await call('POST', '/api/turnos', { as: dueña, body: { servicio_id: servicio.id, inicio, nombre: 'Ana', telefono: '+5492494700009' } });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    const forzado = await call('POST', '/api/turnos', { as: dueña, body: { servicio_id: servicio.id, inicio, nombre: 'Ana', telefono: '+5492494700009', forzar: true } });
    assert.ok(forzado.status < 300, `con "forzar" la persona puede agendar igual: ${JSON.stringify(forzado.body)}`);
    _simularOcupadoEnGoogle([]);
  });
});
