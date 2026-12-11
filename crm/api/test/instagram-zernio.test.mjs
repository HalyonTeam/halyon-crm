// Instagram por Zernio (fase 2): mensajes directos, comentarios, la pantalla
// Canales y la bandeja separada en Chats y Correo. Con el Zernio simulado.
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const SECRETO = process.env.ZERNIO_WEBHOOK_SECRET;
const ACC = `accig${randomBytes(5).toString('hex')}`;
const IGSID = `17841${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
let ws;
let dueña;
let vendedor;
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
const evId = () => `evt_${randomBytes(6).toString('hex')}`;

function dm({ texto = 'Hola! Vi la publicación, ¿cuánto sale?', conversacion = 'igconv1' } = {}) {
  return {
    id: evId(),
    event: 'message.received',
    message: {
      id: randomBytes(12).toString('hex'),
      conversationId: conversacion,
      platform: 'instagram',
      platformMessageId: `mid.${randomBytes(8).toString('hex')}`,
      direction: 'incoming',
      text: texto,
      attachments: [],
      sender: { id: IGSID, name: 'Sofi Martínez', username: 'sofi.mtz' },
      sentAt: new Date().toISOString(),
      isRead: false,
    },
    conversation: { id: conversacion, participantId: IGSID, participantName: 'Sofi Martínez', participantUsername: 'sofi.mtz' },
    account: { id: ACC, accountId: ACC, platform: 'instagram' },
  };
}

function comentario({ id = `cm${randomBytes(6).toString('hex')}`, texto = '¿Hacen envíos?', propio = false, padre = null } = {}) {
  return {
    id: evId(),
    event: 'comment.received',
    comment: {
      id,
      postId: null,
      platformPostId: 'post123',
      platform: 'instagram',
      text: texto,
      author: propio ? { id: ACC, username: 'mi.negocio', isOwnAccount: true } : { id: 'autor1', username: 'juan.p', name: 'Juan Pérez' },
      createdAt: new Date().toISOString(),
      isReply: !!padre,
      parentCommentId: padre,
    },
    post: { id: null, platformPostId: 'post123', content: 'Nueva colección de otoño', imageUrl: null, permalink: 'https://instagram.com/p/abc' },
    account: { id: ACC, accountId: ACC, platform: 'instagram', username: 'mi.negocio' },
  };
}

before(async () => {
  ws = await createWorkspace({ name: 'Instagram', members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Vende' }] });
  [dueña, vendedor] = ws.users;
  const id = randomUUID();
  const { data, error } = await db
    .from('cuentas_canal')
    .insert({ id, workspace_id: ws.id, canal: 'instagram', nombre: 'Instagram', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: 'pfig', proveedor_cuenta_id: ACC, estado: 'conectada', datos: { usuario: 'mi.negocio' } })
    .select('*')
    .single();
  if (error) throw error;
  cuenta = data;
  const { _simularZernio } = await import('../src/lib/zernio.js');
  _simularZernio();
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Instagram por Zernio: mensajes directos', () => {
  it('un mensaje directo arma la charla de Instagram y el contacto con su usuario', async () => {
    assert.equal(await webhook(dm()), 200);
    const { data: c } = await db.from('conversaciones').select('*').eq('workspace_id', ws.id).eq('contacto_ref', `ig:${IGSID}`).single();
    assert.equal(c.canal, 'instagram');
    assert.equal(c.cuenta, cuenta.clave);
    assert.equal(c.externa_id, 'igconv1');
    const { data: contacto } = await db.from('contacts').select('name, instagram, phone, source, custom_fields').eq('workspace_id', ws.id).eq('custom_fields->>instagram_psid', IGSID).single();
    assert.deepEqual({ ...contacto, custom_fields: contacto.custom_fields.instagram_psid }, { name: 'Sofi Martínez', instagram: 'sofi.mtz', phone: null, source: 'instagram', custom_fields: IGSID });
  });

  it('un mensaje de Facebook (Messenger) arma su charla y el contacto con origen Facebook', async () => {
    const accFb = `accfb${randomBytes(5).toString('hex')}`;
    const psid = `26${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
    const idFb = randomUUID();
    const otra = await createWorkspace({ name: 'Facebook', members: [{ role: 'owner' }] });
    await db.from('cuentas_canal').insert({ id: idFb, workspace_id: otra.id, canal: 'facebook', nombre: 'Facebook', clave: `cuenta:${idFb}`, proveedor: 'zernio', proveedor_cuenta_id: accFb, estado: 'conectada' });
    const ev = dm({ texto: '¿Trabajan con inmobiliarias?', conversacion: 'fbconv1' });
    ev.message.platform = 'facebook';
    ev.message.sender = { id: psid, name: 'Rubén Gatti' };
    ev.conversation = { id: 'fbconv1', participantId: psid, participantName: 'Rubén Gatti' };
    ev.account = { id: accFb, accountId: accFb, platform: 'facebook' };
    assert.equal(await webhook(ev), 200);
    const { data: c } = await db.from('conversaciones').select('canal, cuenta, contact_id').eq('workspace_id', otra.id).eq('contacto_ref', `fb:${psid}`).single();
    assert.deepEqual({ canal: c.canal, cuenta: c.cuenta }, { canal: 'facebook', cuenta: `cuenta:${idFb}` });
    assert.ok(c.contact_id, 'la charla tiene contacto');
    const { data: contacto } = await db.from('contacts').select('name, source, phone').eq('id', c.contact_id).single();
    assert.deepEqual(contacto, { name: 'Rubén Gatti', source: 'facebook', phone: null });
  });

  it('la respuesta desde el CRM sale por Zernio en esa conversación', async () => {
    const { data: c } = await db.from('conversaciones').select('id').eq('workspace_id', ws.id).eq('contacto_ref', `ig:${IGSID}`).single();
    const r = await call('POST', `/api/conversaciones/${c.id}/mensajes`, { as: dueña, body: { texto: 'Hola Sofi! Sale $25.000' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const { _enviadosSimulados } = await import('../src/lib/zernio.js');
    const enviado = _enviadosSimulados().at(-1);
    assert.deepEqual({ conv: enviado.conversationId, cuenta: enviado.accountId, texto: enviado.message }, { conv: 'igconv1', cuenta: ACC, texto: 'Hola Sofi! Sale $25.000' });
  });
});

describe('Instagram por Zernio: el agente en los mensajes directos (05/10)', () => {
  let otra;
  let cuentaIg;
  const acc = `accigbot${randomBytes(4).toString('hex')}`;
  const psid = `17842${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
  const mensajeA = (texto, conv) => {
    const ev = dm({ texto, conversacion: conv });
    ev.message.sender = { id: psid, name: 'Caro Ruiz', username: 'caro.ruiz' };
    ev.conversation = { id: conv, participantId: psid, participantName: 'Caro Ruiz', participantUsername: 'caro.ruiz' };
    ev.account = { id: acc, accountId: acc, platform: 'instagram' };
    return ev;
  };
  const delBot = async (convId) => (await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', convId).eq('sent_by', 'bot')).count;

  before(async () => {
    otra = await createWorkspace({ name: 'Instagram con agente', members: [{ role: 'owner' }], extra: { ai_features_enabled: true } });
    const id = randomUUID();
    const { data, error } = await db
      .from('cuentas_canal')
      .insert({ id, workspace_id: otra.id, canal: 'instagram', nombre: 'Instagram', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: 'pfigbot', proveedor_cuenta_id: acc, estado: 'conectada' })
      .select('*')
      .single();
    if (error) throw error;
    cuentaIg = data;
    await db.from('ai_settings').insert({ workspace_id: otra.id, module_key: 'sales', auto_reply_per_waba: {}, preferred_provider: 'openai', provider_chain: ['openai'] });
  });

  after(async () => {
    for (const tabla of ['trabajos', 'notificaciones', 'actividad', 'agent_runs', 'usage_events', 'ai_settings']) await db.from(tabla).delete().eq('workspace_id', otra.id);
  });

  it('apagado en esa cuenta, no contesta', async () => {
    assert.equal(await webhook(mensajeA('Hola, ¿tienen turno mañana?', 'igbot1')), 200);
    const { data: c } = await db.from('conversaciones').select('id').eq('workspace_id', otra.id).eq('contacto_ref', `ig:${psid}`).single();
    assert.equal(await delBot(c.id), 0);
  });

  it('prendido en esa cuenta, contesta por Instagram en la misma conversación', async () => {
    await db.from('ai_settings').update({ auto_reply_per_waba: { [cuentaIg.clave]: true } }).eq('workspace_id', otra.id);
    const { _enviadosSimulados } = await import('../src/lib/zernio.js');
    const antes = _enviadosSimulados().length;
    assert.equal(await webhook(mensajeA('Hola! ¿Cuánto sale?', 'igbot1')), 200);
    const { data: c } = await db.from('conversaciones').select('id').eq('workspace_id', otra.id).eq('contacto_ref', `ig:${psid}`).single();
    assert.equal(await delBot(c.id), 1, 'el agente respondió una vez');
    const enviado = _enviadosSimulados().slice(antes).at(-1);
    assert.deepEqual({ conv: enviado?.conversationId, cuenta: enviado?.accountId }, { conv: 'igbot1', cuenta: acc });
  });

  it('Automatizaciones lista la cuenta de Instagram con su interruptor', async () => {
    const r = await call('GET', '/api/ajustes/bot', { as: otra.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const ig = r.body.bot_por_cuenta.find((c) => c.id === cuentaIg.id);
    assert.deepEqual({ canal: ig?.canal, prendido: ig?.prendido, detalle: ig?.detalle }, { canal: 'instagram', prendido: true, detalle: 'Instagram' });
    const apagar = await call('PUT', '/api/ajustes/bot', { as: otra.users[0], body: { bot_cuentas: { [cuentaIg.id]: false } } });
    assert.equal(apagar.status, 200, JSON.stringify(apagar.body));
    const { data: cfg } = await db.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', otra.id).single();
    assert.equal(cfg.auto_reply_per_waba[cuentaIg.clave], false);
  });
});

describe('Instagram por Zernio: comentarios', () => {
  let delPost;

  it('un comentario entra aparte de los mensajes y se lista con la publicación', async () => {
    assert.equal(await webhook(comentario({ id: 'cmA' })), 200);
    const r = await call('GET', '/api/comentarios', { as: vendedor });
    assert.equal(r.status, 200);
    delPost = r.body.comentarios.find((c) => c.externo_id === 'cmA');
    assert.ok(delPost);
    assert.deepEqual({ texto: delPost.texto, autor: delPost.autor_usuario, post: delPost.post_texto, estado: delPost.estado }, { texto: '¿Hacen envíos?', autor: 'juan.p', post: 'Nueva colección de otoño', estado: 'nuevo' });
    const n = await call('GET', '/api/conversaciones/no-leidas', { as: dueña });
    assert.equal(n.body.comentarios, 1);
  });

  it('se responde en público y queda debajo del comentario', async () => {
    const r = await call('POST', `/api/comentarios/${delPost.id}/responder`, { as: vendedor, body: { texto: 'Sí, a todo el país 🚚' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const l = await call('GET', '/api/comentarios?estado=todos', { as: vendedor });
    const c = l.body.comentarios.find((x) => x.id === delPost.id);
    assert.equal(c.estado, 'respondido');
    assert.deepEqual(c.respuestas.map((x) => x.texto), ['Sí, a todo el país 🚚']);
    // Y el aviso de Zernio con nuestra propia respuesta no aparece como comentario nuevo
    assert.equal(await webhook(comentario({ id: 'cmPropio', texto: 'Sí, a todo el país 🚚', propio: true, padre: 'cmA' })), 200);
    const otra = await call('GET', '/api/comentarios?estado=pendientes', { as: vendedor });
    assert.equal(otra.body.comentarios.some((x) => x.externo_id === 'cmPropio' || x.id === delPost.id), false);
  });

  it('el mensaje privado se manda una sola vez por comentario', async () => {
    assert.equal(await webhook(comentario({ id: 'cmB', texto: 'Precio?' })), 200);
    const { data: b } = await db.from('comentarios').select('id').eq('workspace_id', ws.id).eq('externo_id', 'cmB').single();
    const r = await call('POST', `/api/comentarios/${b.id}/responder`, { as: vendedor, body: { texto: 'Te escribo por privado', privado: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.comentario.respuesta_privada_at);
    const otra = await call('POST', `/api/comentarios/${b.id}/responder`, { as: vendedor, body: { texto: 'Otra vez', privado: true } });
    assert.equal(otra.status, 409);
  });

  it('se puede ocultar un comentario, y solo lectura no puede responder', async () => {
    assert.equal(await webhook(comentario({ id: 'cmC', texto: 'spam spam' })), 200);
    const { data: c } = await db.from('comentarios').select('id').eq('workspace_id', ws.id).eq('externo_id', 'cmC').single();
    const r = await call('POST', `/api/comentarios/${c.id}/ocultar`, { as: dueña, body: { ocultar: true } });
    assert.equal(r.status, 200);
    const ocultos = await call('GET', '/api/comentarios?estado=ocultos', { as: dueña });
    assert.deepEqual(ocultos.body.comentarios.map((x) => x.externo_id), ['cmC']);
    const lector = await createWorkspace({ name: 'Lectura', members: [{ role: 'viewer' }] });
    const intento = await call('POST', `/api/comentarios/${c.id}/responder`, { as: lector.users[0], body: { texto: 'hola' } });
    assert.ok([403, 404].includes(intento.status));
  });
});

describe('Canales y bandejas', () => {
  it('conectar Instagram por Zernio: link, confirmación y lista (solo dueños y administradores)', async () => {
    const no = await call('POST', '/api/canales/conectar', { as: vendedor, body: { canal: 'instagram' } });
    assert.equal(no.status, 403);
    const r = await call('POST', '/api/canales/conectar', { as: dueña, body: { canal: 'instagram', nombre: 'Instagram tienda' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    // En local, la ventana simulada de la API hace de ventana de Meta
    assert.match(r.body.url, /\/dev\/zernio\/conectar\?.*plataforma=instagram/);
    // Zernio todavía no la tiene: pide terminar
    const antes = await call('POST', `/api/canales/${r.body.cuenta.id}/confirmar`, { as: dueña });
    assert.equal(antes.status, 409);
    const { _simularZernio } = await import('../src/lib/zernio.js');
    _simularZernio({ cuentas: [{ _id: `accnueva${randomBytes(4).toString('hex')}`, platform: 'instagram', username: 'tienda.ok', displayName: 'Tienda', isActive: true }] });
    const ok = await call('POST', `/api/canales/${r.body.cuenta.id}/confirmar`, { as: dueña });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual({ estado: ok.body.cuenta.estado, detalle: ok.body.cuenta.detalle, nombre: ok.body.cuenta.nombre }, { estado: 'conectada', detalle: '@tienda.ok', nombre: 'Instagram tienda' });
    const lista = await call('GET', '/api/canales', { as: vendedor });
    assert.deepEqual(lista.body.cuentas.map((c) => c.nombre).sort(), ['Instagram', 'Instagram tienda']);
    assert.equal(lista.body.puede_conectar, false);
    assert.equal(JSON.stringify(lista.body).includes('accnueva'), false, 'no muestra los ids de Zernio');
    // Si se vence, "Reconectar" usa la misma cuenta (no suma otra)
    await db.from('cuentas_canal').update({ estado: 'vencida' }).eq('id', r.body.cuenta.id);
    const re = await call('POST', '/api/canales/conectar', { as: dueña, body: { canal: 'instagram', cuenta: r.body.cuenta.id } });
    assert.equal(re.status, 200, JSON.stringify(re.body));
    assert.equal(re.body.cuenta.id, r.body.cuenta.id);
    const reOk = await call('POST', `/api/canales/${r.body.cuenta.id}/confirmar`, { as: dueña });
    assert.equal(reOk.body.cuenta.estado, 'conectada');
    const ajena = await createWorkspace({ name: 'Ajena canales', members: [{ role: 'owner' }] });
    const otra = await call('POST', '/api/canales/conectar', { as: ajena.users[0], body: { canal: 'instagram', cuenta: r.body.cuenta.id } });
    assert.equal(otra.status, 404, 'no reconecta cuentas de otra empresa');
    const fuera = await call('DELETE', `/api/canales/${r.body.cuenta.id}`, { as: dueña });
    assert.equal(fuera.status, 200);
    const despues = await call('GET', '/api/canales', { as: dueña });
    assert.equal(despues.body.cuentas.length, 1);
  });

  it('Chats y Correo van por separado, y se filtra por cuenta', async () => {
    await db.from('mensajes').insert({ workspace_id: ws.id, channel: 'email', direction: 'inbound', waba_phone: 'info@ejemplo.com', contact_phone: 'cliente@ejemplo.com', type: 'text', body: 'Consulta por mail', status: 'received', sent_at: new Date().toISOString(), raw: { subject: 'Consulta', from: 'Ana Pérez <cliente@ejemplo.com>' } });
    const chats = await call('GET', '/api/conversaciones?grupo=chats', { as: dueña });
    assert.deepEqual([...new Set(chats.body.conversaciones.map((c) => c.canal))], ['instagram']);
    const correo = await call('GET', '/api/conversaciones?grupo=correo', { as: dueña });
    assert.deepEqual([...new Set(correo.body.conversaciones.map((c) => c.canal))], ['email']);
    // Sin contacto, la lista muestra el nombre del "De" del mail y el asunto
    assert.deepEqual({ nombre: correo.body.conversaciones[0].nombre_sugerido, asunto: correo.body.conversaciones[0].asunto }, { nombre: 'Ana Pérez', asunto: 'Consulta' });
    const porCuenta = await call('GET', `/api/conversaciones?grupo=chats&cuenta=${encodeURIComponent(cuenta.clave)}`, { as: dueña });
    assert.equal(porCuenta.body.conversaciones.length, 1);
    const otraCuenta = await call('GET', '/api/conversaciones?grupo=chats&cuenta=cuenta:otra', { as: dueña });
    assert.equal(otraCuenta.body.conversaciones.length, 0);
    const n = await call('GET', '/api/conversaciones/no-leidas', { as: dueña });
    assert.ok(n.body.correo >= 1);
    assert.ok('chats' in n.body && 'por_cuenta' in n.body);
  });
});
