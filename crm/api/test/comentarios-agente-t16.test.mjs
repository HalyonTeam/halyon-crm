// Tanda 16 · El agente responde comentarios de Instagram y Facebook. Con
// Zernio, la IA y los avisos simulados (nada sale a internet):
//  - el ajuste "Respuestas a comentarios" de cada cuenta (apagado, Pipo
//    propone, responde solo), solo para dueños y administradores;
//  - Pipo propone: queda un borrador que una persona publica, edita o descarta;
//  - responde solo: publica una vez, aunque el comentario se procese dos veces;
//  - quejas, insultos, spam y lo privado no se responden en público: quedan
//    para una persona (con la invitación al mensaje directo si corresponde);
//  - nunca a la propia cuenta, a sus propias respuestas ni dentro de un hilo;
//  - sin cupo de IA o con la IA apagada, no hace nada.
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.PUSH_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const SECRETO = process.env.ZERNIO_WEBHOOK_SECRET;
const { _enviadosSimulados, _simularZernio } = await import('../src/lib/zernio.js');
const { _pedidosIA } = await import('../src/services/ia.js');
const { atenderComentario, _pruebasComentarios } = await import('../src/services/comentarios-agente.js');

let ws;
let dueña;
let vende;
const cuentas = {};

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

function comentario(acc, { id = `cm${randomBytes(6).toString('hex')}`, texto = '¿Hacen envíos a Tandil?', propio = false, padre = null, plataforma = 'instagram' } = {}) {
  return {
    id: `evt_${randomBytes(6).toString('hex')}`,
    event: 'comment.received',
    comment: {
      id,
      platformPostId: 'post-t16',
      platform: plataforma,
      text: texto,
      author: propio ? { id: acc, username: 'mi.negocio', isOwnAccount: true } : { id: `autor${randomBytes(3).toString('hex')}`, username: 'juan.p', name: 'Juan Pérez' },
      createdAt: new Date().toISOString(),
      isReply: !!padre,
      parentCommentId: padre,
    },
    post: { platformPostId: 'post-t16', content: 'Nueva colección de otoño', permalink: 'https://instagram.com/p/t16' },
    account: { id: acc, accountId: acc, platform: plataforma, username: 'mi.negocio' },
  };
}

async function nuevaCuenta(clave, { modo = 'apagado', canal = 'instagram', empresa = ws } = {}) {
  const id = randomUUID();
  const acc = `acc${clave}${randomBytes(4).toString('hex')}`;
  const { error } = await db.from('cuentas_canal').insert({ id, workspace_id: empresa.id, canal, nombre: `${canal} ${clave}`, clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: 'pf', proveedor_cuenta_id: acc, estado: 'conectada', datos: { usuario: 'mi.negocio' }, comentarios_agente: modo });
  if (error) throw error;
  cuentas[clave] = { id, acc };
  return cuentas[clave];
}

/** Manda el comentario por el webhook y devuelve su fila. */
async function entra(clave, opciones = {}) {
  const ev = comentario(cuentas[clave].acc, opciones);
  assert.equal(await webhook(ev), 200);
  const { data } = await db.from('comentarios').select('*').eq('cuenta_id', cuentas[clave].id).eq('externo_id', ev.comment.id).single();
  return data;
}

const publicados = (externo) => _enviadosSimulados().filter((e) => e.comentario && e.commentId === externo);

before(async () => {
  ws = await createWorkspace({ name: 'Comentarios', members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Vende' }], extra: { ai_features_enabled: true } });
  [dueña, vende] = ws.users;
  _simularZernio();
  await nuevaCuenta('apagada');
  await nuevaCuenta('propone', { modo: 'propone' });
  await nuevaCuenta('solo', { modo: 'solo' });
});

after(async () => {
  _pruebasComentarios.simulador = null;
  await cleanup();
  await stopApi();
});

describe('El ajuste "Respuestas a comentarios"', () => {
  it('se ve por cuenta de Instagram y Facebook, apagado por defecto', async () => {
    const r = await call('GET', '/api/ajustes/bot', { as: dueña });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const porId = new Map(r.body.comentarios_por_cuenta.map((c) => [c.id, c.modo]));
    assert.equal(porId.get(cuentas.apagada.id), 'apagado');
    assert.equal(porId.get(cuentas.propone.id), 'propone');
    assert.equal(porId.get(cuentas.solo.id), 'solo');
  });

  it('lo cambia quien administra; ventas no, y una cuenta ajena tampoco', async () => {
    const otra = await nuevaCuenta('cambiar');
    const r = await call('PUT', '/api/ajustes/bot', { as: dueña, body: { comentarios_cuentas: { [otra.id]: 'propone' } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.comentarios_por_cuenta.find((c) => c.id === otra.id).modo, 'propone');
    const { data } = await db.from('cuentas_canal').select('comentarios_agente').eq('id', otra.id).single();
    assert.equal(data.comentarios_agente, 'propone');
    assert.equal((await call('PUT', '/api/ajustes/bot', { as: vende, body: { comentarios_cuentas: { [otra.id]: 'solo' } } })).status, 403);
    assert.equal((await call('PUT', '/api/ajustes/bot', { as: dueña, body: { comentarios_cuentas: { [randomUUID()]: 'solo' } } })).status, 404);
    assert.equal((await call('PUT', '/api/ajustes/bot', { as: dueña, body: { comentarios_cuentas: { [otra.id]: 'cualquiera' } } })).status, 400);
  });
});

describe('Apagado', () => {
  it('el agente no toca los comentarios', async () => {
    const c = await entra('apagada');
    assert.equal(c.agente_estado, null);
    assert.equal(c.estado, 'nuevo');
  });
});

describe('Pipo propone', () => {
  let c;
  it('queda un borrador corto para que lo publique una persona, y avisa', async () => {
    c = await entra('propone');
    assert.equal(c.agente_estado, 'borrador');
    assert.ok(c.agente_texto && c.agente_texto.length <= 300);
    assert.equal(c.estado, 'nuevo', 'sigue por responder');
    assert.equal(publicados(c.externo_id).length, 0, 'no publicó nada');
    const { data: aviso } = await db.from('notificaciones').select('titulo, link').eq('workspace_id', ws.id).eq('tipo', 'comentario_agente').ilike('titulo', 'Pipo propone%').order('created_at', { ascending: false }).limit(1).single();
    assert.equal(aviso.link, `/crm/chats?vista=comentarios&comentario=${c.id}`);
    // Lo que sabe el agente: la empresa y las reglas del comentario público
    const pedido = _pedidosIA().filter((p) => p.uso === 'bot_comentario').at(-1);
    assert.ok(pedido, 'usó la IA con su uso propio (cuenta en el cupo)');
    assert.match(pedido.mensajes[0].content, /COMENTARIO PÚBLICO en Instagram/);
    assert.match(pedido.mensajes.at(-1).content, /Hacen envíos a Tandil/);
    // La lista de Chats → Comentarios lo trae
    const l = await call('GET', '/api/comentarios?estado=pendientes', { as: vende });
    const enLista = l.body.comentarios.find((x) => x.id === c.id);
    assert.equal(enLista.agente_estado, 'borrador');
    assert.equal(enLista.agente_texto, c.agente_texto);
  });

  it('una persona lo edita y lo publica: sale una sola vez y queda como respuesta suya', async () => {
    const r = await call('POST', `/api/comentarios/${c.id}/borrador/publicar`, { as: vende, body: { texto: '¡Sí! Enviamos a Tandil en 48 h.' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.comentario.estado, 'respondido');
    assert.equal(r.body.comentario.agente_estado, 'publicado');
    const salidas = publicados(c.externo_id);
    assert.equal(salidas.length, 1);
    assert.equal(salidas[0].message, '¡Sí! Enviamos a Tandil en 48 h.');
    const { data: nuestra } = await db.from('comentarios').select('texto, por_agente, respondido_por').eq('workspace_id', ws.id).eq('propio', true).eq('padre_externo_id', c.externo_id).single();
    assert.deepEqual(nuestra, { texto: '¡Sí! Enviamos a Tandil en 48 h.', por_agente: false, respondido_por: vende.memberId });
    // Publicarlo otra vez no sale de nuevo
    const otra = await call('POST', `/api/comentarios/${c.id}/borrador/publicar`, { as: dueña, body: {} });
    assert.equal(otra.status, 409);
    assert.equal(publicados(c.externo_id).length, 1);
  });

  it('se puede descartar; y si una persona responde a mano, el borrador ya no queda', async () => {
    const d = await entra('propone', { texto: '¿Tienen local a la calle?' });
    assert.equal(d.agente_estado, 'borrador');
    const r = await call('POST', `/api/comentarios/${d.id}/borrador/descartar`, { as: vende });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.comentario.agente_estado, 'descartado');
    assert.equal(publicados(d.externo_id).length, 0);

    const e = await entra('propone', { texto: '¿Abren los domingos?' });
    assert.equal((await call('POST', `/api/comentarios/${e.id}/responder`, { as: vende, body: { texto: 'Sí, de 10 a 14' } })).status, 200);
    const { data } = await db.from('comentarios').select('agente_estado').eq('id', e.id).single();
    assert.equal(data.agente_estado, 'descartado');
  });

  it('solo lectura no publica ni descarta', async () => {
    const lector = await createWorkspace({ name: 'Lector', members: [{ role: 'viewer' }] });
    const f = await entra('propone', { texto: '¿Hacen factura A?' });
    assert.equal((await call('POST', `/api/comentarios/${f.id}/borrador/publicar`, { as: lector.users[0], body: {} })).status, 403);
    assert.equal((await call('POST', `/api/comentarios/${f.id}/borrador/descartar`, { as: lector.users[0] })).status, 403);
    // Ventas de otra empresa no lo encuentra
    const otra = await createWorkspace({ name: 'Otra', members: [{ role: 'owner' }] });
    assert.equal((await call('POST', `/api/comentarios/${f.id}/borrador/publicar`, { as: otra.users[0], body: {} })).status, 404);
    assert.equal(publicados(f.externo_id).length, 0);
  });
});

describe('Responde solo', () => {
  it('publica la respuesta una sola vez, aunque el comentario se procese dos veces', async () => {
    const c = await entra('solo', { texto: '¿Qué horarios tienen?' });
    assert.equal(c.agente_estado, 'publicado');
    assert.equal(c.estado, 'respondido');
    assert.equal(publicados(c.externo_id).length, 1);
    const { data: nuestra } = await db.from('comentarios').select('texto, por_agente, respondido_por').eq('workspace_id', ws.id).eq('propio', true).eq('padre_externo_id', c.externo_id).single();
    assert.equal(nuestra.por_agente, true);
    assert.equal(nuestra.respondido_por, null);
    // Otra vuelta (un reintento): no sale de nuevo
    const otra = await atenderComentario(c.id);
    assert.equal(otra.hizo, null);
    assert.equal(publicados(c.externo_id).length, 1);
    // El aviso de Zernio con nuestra propia respuesta no la atiende de nuevo
    const pedidosAntes = _pedidosIA().length;
    assert.equal(await webhook(comentario(cuentas.solo.acc, { id: `eco${randomBytes(4).toString('hex')}`, texto: nuestra.texto, propio: true, padre: c.externo_id })), 200);
    assert.equal(_pedidosIA().length, pedidosAntes, 'no le pregunta nada a la IA');
  });

  it('no contesta a la propia cuenta ni a una respuesta dentro de un hilo', async () => {
    const pedidosAntes = _pedidosIA().length;
    const enviadosAntes = _enviadosSimulados().length;
    const hilo = await entra('solo', { texto: 'Gracias!!', padre: 'cmPadre123' });
    assert.equal(hilo.agente_estado, null);
    const propio = comentario(cuentas.solo.acc, { texto: 'Hola a todos', propio: true });
    assert.equal(await webhook(propio), 200);
    assert.equal(_pedidosIA().length, pedidosAntes);
    assert.equal(_enviadosSimulados().length, enviadosAntes);
  });
});

describe('Lo que no va en público', () => {
  it('una queja queda para una persona, con la invitación al mensaje directo, sin gastar IA', async () => {
    const pedidosAntes = _pedidosIA().length;
    const c = await entra('solo', { texto: 'Pésimo, nunca me llegó el pedido' });
    assert.equal(c.agente_estado, 'para_persona');
    assert.match(c.agente_motivo, /queja/);
    assert.equal(c.agente_privado, true);
    assert.ok(c.agente_texto);
    assert.equal(c.estado, 'nuevo');
    assert.equal(publicados(c.externo_id).length, 0);
    assert.equal(_pedidosIA().length, pedidosAntes);
    const { data: aviso } = await db.from('notificaciones').select('titulo').eq('workspace_id', ws.id).eq('tipo', 'comentario_agente').ilike('titulo', '%necesita que lo veas vos').limit(1).maybeSingle();
    assert.ok(aviso);
  });

  it('insultos y spam: para una persona, sin invitar al privado', async () => {
    for (const texto of ['Son unos chantas', 'Ganá plata desde tu casa 👉 bit.ly/xyz']) {
      const c = await entra('solo', { texto });
      assert.equal(c.agente_estado, 'para_persona', texto);
      assert.equal(c.agente_privado, false);
      assert.equal(c.agente_texto, null);
      assert.equal(publicados(c.externo_id).length, 0);
    }
  });

  it('si pide algo privado (un precio a medida), no responde en público: sugiere el mensaje directo', async () => {
    const c = await entra('solo', { texto: '¿Cuánto me sale un presupuesto para mi local?' });
    assert.equal(c.agente_estado, 'para_persona');
    assert.equal(c.agente_privado, true);
    assert.match(c.agente_texto, /mensaje directo/);
    assert.equal(publicados(c.externo_id).length, 0);
  });

  it('si la IA escribe un dato privado (un teléfono que no es del negocio), no sale', async () => {
    _pruebasComentarios.simulador = () => ({ role: 'assistant', content: JSON.stringify({ tipo: 'responder', respuesta: 'Llamá a Juan al 11 5555 4444', invitar_privado: false }) });
    try {
      const c = await entra('solo', { texto: '¿Con quién hablo?' });
      assert.equal(c.agente_estado, 'para_persona');
      assert.match(c.agente_motivo, /datos que no son públicos/);
      assert.equal(publicados(c.externo_id).length, 0);
    } finally {
      _pruebasComentarios.simulador = null;
    }
  });

  it('con una empresa que no da precios, un precio que se le escapa no sale en público', async () => {
    _pruebasComentarios.simulador = () => ({ role: 'assistant', content: JSON.stringify({ tipo: 'responder', respuesta: 'Sale $25.000 el corte', invitar_privado: false }) });
    const sinPrecios = await createWorkspace({ name: 'Sin precios', members: [{ role: 'owner' }], extra: { ai_features_enabled: true, plantillas: ['ventas'], config: { bot: { sin_precios: true } } } });
    try {
      await nuevaCuenta('sinprecios', { modo: 'solo', empresa: sinPrecios });
      const c = await entra('sinprecios', { texto: 'Info del corte' });
      assert.equal(c.agente_estado, 'para_persona');
      assert.equal(publicados(c.externo_id).length, 0);
    } finally {
      _pruebasComentarios.simulador = null;
    }
  });
});

describe('Cupo y llave de la IA', () => {
  it('sin cupo de IA no hace nada (el comentario queda para el equipo como siempre)', async () => {
    const chica = await createWorkspace({ name: 'Sin cupo', members: [{ role: 'owner' }], extra: { ai_features_enabled: true, config: { ia: { tope_usd_mes: 1 } } } });
    await db.from('agent_runs').insert({ workspace_id: chica.id, use_case: 'prueba', provider: 'simulado', estimated_cost_usd: 1.5 });
    await nuevaCuenta('sincupo', { modo: 'solo', empresa: chica });
    const c = await entra('sincupo', { texto: '¿Hacen envíos?' });
    assert.equal(c.agente_estado, null);
    assert.equal(publicados(c.externo_id).length, 0);
    const r = await atenderComentario(c.id);
    assert.equal(r.motivo, 'sin_cupo');
  });

  it('con la IA de la empresa apagada, tampoco', async () => {
    const apagada = await createWorkspace({ name: 'IA apagada', members: [{ role: 'owner' }], extra: { ai_features_enabled: false } });
    await nuevaCuenta('iaapagada', { modo: 'solo', empresa: apagada });
    const c = await entra('iaapagada');
    assert.equal(c.agente_estado, null);
    assert.equal((await atenderComentario(c.id)).motivo, 'ia_apagada');
  });
});
