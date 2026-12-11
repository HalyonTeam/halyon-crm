// CV-218 · Lo que se dice en los comentarios (13/10). Con Zernio, la IA y los
// avisos simulados (nada sale a internet):
//  - palabras gatillo ("INFO"): mensaje privado del negocio y respuesta pública
//    opcional, sin IA y aunque el agente de comentarios esté apagado;
//  - "Escribirle por privado": a lo que pide algo privado le escribe por
//    privado con el mensaje del negocio (una queja, nunca);
//  - las instrucciones propias de los comentarios llegan al agente;
//  - el Laboratorio guarda todo (dueños y administradores) y prueba un
//    comentario sin publicar nada.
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
const { completarMensaje, gatilloDe, configComentarios } = await import('../src/services/comentarios-agente.js');

let ws;
let duena;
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

async function nuevaCuenta(clave, modo) {
  const id = randomUUID();
  const acc = `acc${clave}${randomBytes(4).toString('hex')}`;
  const { error } = await db.from('cuentas_canal').insert({ id, workspace_id: ws.id, canal: 'instagram', nombre: `IG ${clave}`, clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: 'pf', proveedor_cuenta_id: acc, estado: 'conectada', datos: { usuario: 'mi.negocio' }, comentarios_agente: modo });
  if (error) throw error;
  cuentas[clave] = { id, acc };
}

async function entra(clave, texto) {
  const acc = cuentas[clave].acc;
  const id = `cm${randomBytes(6).toString('hex')}`;
  const ev = {
    id: `evt_${randomBytes(6).toString('hex')}`,
    event: 'comment.received',
    comment: { id, platformPostId: 'post-218', platform: 'instagram', text: texto, author: { id: `autor${randomBytes(3).toString('hex')}`, username: 'juan.p', name: 'Juan Pérez' }, createdAt: new Date().toISOString(), isReply: false, parentCommentId: null },
    post: { platformPostId: 'post-218', content: 'Promo de octubre', permalink: 'https://instagram.com/p/218' },
    account: { id: acc, accountId: acc, platform: 'instagram', username: 'mi.negocio' },
  };
  assert.equal(await webhook(ev), 200);
  const { data } = await db.from('comentarios').select('*').eq('cuenta_id', cuentas[clave].id).eq('externo_id', id).single();
  return data;
}

const enviados = (externo) => _enviadosSimulados().filter((e) => e.comentario && String(e.ruta).includes(`/${externo}`) || (e.comentario && e.commentId === externo));
const privados = (externo) => _enviadosSimulados().filter((e) => e.comentario && String(e.ruta).endsWith(`/${externo}/private-reply`));
const publicas = (externo) => _enviadosSimulados().filter((e) => e.comentario && e.commentId === externo && !String(e.ruta).endsWith('/private-reply'));

const AJUSTES = {
  instrucciones: 'Mencioná que en octubre hay 2x1 en cortes.',
  privado: { activo: true, texto: '¡Hola {nombre}! Te escribimos por tu comentario. ¿Qué te gustaría saber?' },
  gatillos: [{ palabras: ['INFO', 'catálogo'], publica: '¡Listo {nombre}, te escribimos por privado!', privado: 'Hola {nombre}, acá tenés toda la info: https://estudio.example.com' }],
};

before(async () => {
  ws = await createWorkspace({ name: 'Gatillos', members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Vende' }], extra: { ai_features_enabled: true } });
  [duena, vende] = ws.users;
  _simularZernio();
  await nuevaCuenta('apagada', 'apagado');
  await nuevaCuenta('solo', 'solo');
  await nuevaCuenta('propone', 'propone');
});

after(async () => {
  await db.from('comentarios').delete().eq('workspace_id', ws.id);
  await db.from('cuentas_canal').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('CV-218 · las reglas', () => {
  it('la palabra gatillo va entera, sin mayúsculas ni acentos', () => {
    const { gatillos } = configComentarios({ config: { comentarios: AJUSTES } });
    assert.equal(gatilloDe('Info por favor!', gatillos)?.palabra, 'INFO');
    assert.equal(gatilloDe('me pasás el catalogo?', gatillos)?.palabra, 'catálogo');
    assert.equal(gatilloDe('mandame el informe', gatillos), null, '"informe" no es "info"');
    assert.equal(gatilloDe('hola', gatillos), null);
  });

  it('completa el nombre (solo el primero), el usuario y la red', () => {
    assert.equal(completarMensaje('¡Hola {nombre}! Vimos tu comentario en {red}, {usuario}.', { nombre: 'Juan Pérez', usuario: 'juan.p', red: 'Instagram' }), '¡Hola Juan! Vimos tu comentario en Instagram, @juan.p.');
    assert.equal(completarMensaje('¡Hola {nombre}! ¿Cómo va?', {}), '¡Hola! ¿Cómo va?');
  });
});

describe('CV-218 · el Laboratorio guarda y prueba', () => {
  it('solo dueños y administradores; valida lo que se guarda', async () => {
    assert.equal((await call('PUT', '/api/ajustes/comentarios', { as: vende, body: AJUSTES })).status, 403);
    assert.equal((await call('PUT', '/api/ajustes/comentarios', { as: duena, body: { gatillos: [{ palabras: ['x'], privado: '' }] } })).status, 400);
    const r = await call('PUT', '/api/ajustes/comentarios', { as: duena, body: AJUSTES });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.comentarios.gatillos.length, 1);
    assert.ok(r.body.comentarios.gatillos[0].id, 'cada gatillo con su id');
    const v = await call('GET', '/api/ajustes/comentarios', { as: duena });
    assert.equal(v.body.comentarios.privado.activo, true);
    assert.equal(v.body.comentarios.instrucciones, AJUSTES.instrucciones);
  });

  it('probar un comentario: con la palabra gatillo, sin publicar ni gastar IA', async () => {
    const antes = _enviadosSimulados().length;
    const iaAntes = _pedidosIA().length;
    const r = await call('POST', '/api/ajustes/comentarios/probar', { as: duena, body: { texto: 'INFO' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.tipo, 'gatillo');
    assert.match(r.body.privado, /Hola Sofía, acá tenés toda la info/);
    assert.match(r.body.publica, /te escribimos por privado/);
    assert.equal(_enviadosSimulados().length, antes, 'no se mandó nada');
    assert.equal(_pedidosIA().length, iaAntes, 'sin IA');
    const p = await call('POST', '/api/ajustes/comentarios/probar', { as: duena, body: { texto: '¿Cuánto sale el corte?' } });
    assert.equal(p.body.tipo, 'privado');
    assert.match(p.body.privado, /Te escribimos por tu comentario/);
  });
});

describe('CV-218 · en los comentarios de verdad', () => {
  it('palabra gatillo con el agente apagado: sale el privado y después la respuesta pública, sin IA', async () => {
    const iaAntes = _pedidosIA().length;
    const c = await entra('apagada', 'Info!!');
    const { data } = await db.from('comentarios').select('estado, agente_estado, agente_motivo, respuesta_privada_at').eq('id', c.id).single();
    assert.equal(data.agente_estado, 'publicado');
    assert.match(data.agente_motivo, /Palabra gatillo/);
    assert.ok(data.respuesta_privada_at);
    assert.equal(data.estado, 'respondido');
    const dm = privados(c.externo_id);
    assert.equal(dm.length, 1);
    assert.equal(dm[0].message, 'Hola Juan, acá tenés toda la info: https://estudio.example.com');
    const pub = publicas(c.externo_id);
    assert.equal(pub.length, 1);
    assert.equal(pub[0].message, '¡Listo Juan, te escribimos por privado!');
    assert.equal(_pedidosIA().length, iaAntes, 'no gastó IA');
  });

  it('sin palabra gatillo y con el agente apagado, no toca nada', async () => {
    const c = await entra('apagada', 'Qué lindo trabajo');
    assert.equal(c.agente_estado, null);
    assert.equal(enviados(c.externo_id).length, 0);
  });

  it('responde solo + escribirle por privado: a un precio le escribe por privado y lo invita en público', async () => {
    const c = await entra('solo', '¿Cuánto sale el corte?');
    const { data } = await db.from('comentarios').select('agente_estado, agente_privado, respuesta_privada_at').eq('id', c.id).single();
    assert.equal(data.agente_estado, 'publicado');
    assert.equal(data.agente_privado, true);
    assert.ok(data.respuesta_privada_at);
    assert.equal(privados(c.externo_id)[0].message, '¡Hola Juan! Te escribimos por tu comentario. ¿Qué te gustaría saber?');
    assert.equal(publicas(c.externo_id).length, 1, 'la invitación en público');
  });

  it('las instrucciones de los comentarios llegan al agente', async () => {
    await entra('solo', '¿Hacen envíos a Tandil?');
    const sistema = _pedidosIA().at(-1)?.mensajes?.[0]?.content ?? JSON.stringify(_pedidosIA().at(-1) ?? {});
    assert.match(sistema, /2x1 en cortes/);
  });

  it('una queja nunca recibe el privado automático: queda para una persona', async () => {
    const c = await entra('solo', 'Pésimo, me cobraron dos veces');
    const { data } = await db.from('comentarios').select('agente_estado, respuesta_privada_at').eq('id', c.id).single();
    assert.equal(data.agente_estado, 'para_persona');
    assert.equal(data.respuesta_privada_at, null);
    assert.equal(privados(c.externo_id).length, 0);
  });

  it('con "Pipo propone", un precio no se manda solo por privado: queda para una persona', async () => {
    const c = await entra('propone', '¿Cuánto sale el color?');
    const { data } = await db.from('comentarios').select('agente_estado').eq('id', c.id).single();
    assert.equal(data.agente_estado, 'para_persona');
    assert.equal(privados(c.externo_id).length, 0);
  });

  it('con el privado apagado, como siempre: la invitación queda para una persona', async () => {
    await call('PUT', '/api/ajustes/comentarios', { as: duena, body: { privado: { activo: false, texto: '' } } });
    const c = await entra('solo', '¿Cuánto sale la manicura?');
    const { data } = await db.from('comentarios').select('agente_estado').eq('id', c.id).single();
    assert.equal(data.agente_estado, 'para_persona');
    assert.equal(privados(c.externo_id).length, 0);
  });
});
