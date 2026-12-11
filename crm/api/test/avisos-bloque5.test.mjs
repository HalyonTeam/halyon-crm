// Bloque 5 de la etapa 4 · Avisos en el celular y la compu (A5.2 a A5.5).
// Con Zernio y los avisos push simulados (nada sale a internet):
//  - un mensaje nuevo por webhook le llega a cada dispositivo de quien puede
//    ver Chats, una sola vez aunque se procese dos veces;
//  - quien apagó "comentarios" no los recibe; un rol sin Chats no recibe
//    mensajes; ventas que ve "lo suyo" no recibe lo de otra persona;
//  - por dispositivo, horario de silencio, "solo lo mío" y "Probar".
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.PUSH_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const { _enviadosPush, esServicioDeAvisos, MAX_DISPOSITIVOS, paraLaPantallaBloqueada } = await import('../src/lib/push.js');
const { charlasQueVe, enSilencio, esperarAvisos, avisarMensajeNuevo, quienRecibe } = await import('../src/services/avisos-push.js');
const { avisar } = await import('../src/services/notificaciones.js');
const { olvidarVisibilidad } = await import('../src/services/permisos.js');

const SECRETO = process.env.ZERNIO_WEBHOOK_SECRET;
const ACC = `accwa${randomBytes(5).toString('hex')}`;
const ACC_IG = `accig${randomBytes(5).toString('hex')}`;
let ws;
let dueña;
let vende;
let otro;
let sinChats;
const disp = {};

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
  await esperarAvisos();
  return r.status;
}
const evId = () => `evt_${randomBytes(6).toString('hex')}`;

function mensaje({ texto = 'Hola, ¿tienen turno para mañana?', telefono = '5492494111222' } = {}) {
  const mid = `wamid.${randomBytes(8).toString('hex')}`;
  return {
    mid,
    ev: {
      id: evId(),
      event: 'message.received',
      message: {
        id: randomBytes(12).toString('hex'),
        conversationId: `conv-${telefono}`,
        platform: 'whatsapp',
        platformMessageId: mid,
        direction: 'incoming',
        text: texto,
        attachments: [],
        sender: { id: telefono, name: 'Carla Gómez', phoneNumber: `+${telefono}` },
        sentAt: new Date().toISOString(),
      },
      conversation: { id: `conv-${telefono}`, participantId: telefono, participantName: 'Carla Gómez' },
      account: { id: ACC, accountId: ACC, platform: 'whatsapp' },
    },
  };
}

function comentario() {
  return {
    id: evId(),
    event: 'comment.received',
    comment: { id: `cm${randomBytes(6).toString('hex')}`, platformPostId: 'post9', platform: 'instagram', text: '¿Precio?', author: { id: 'a1', username: 'juan.p', name: 'Juan Pérez' }, createdAt: new Date().toISOString() },
    post: { platformPostId: 'post9', content: 'Promo' },
    account: { id: ACC_IG, accountId: ACC_IG, platform: 'instagram', username: 'mi.negocio' },
  };
}

/** A quién le llegó un evento: { memberId: cantidad de dispositivos }. */
function llegadas(clave) {
  const out = {};
  for (const e of _enviadosPush.filter((x) => x.datos.clave === clave)) out[e.member_id] = (out[e.member_id] ?? 0) + 1;
  return out;
}
const claveDe = (prefijo) => _enviadosPush.filter((x) => x.datos.clave.startsWith(prefijo)).at(-1)?.datos.clave;

async function anotar(u, nombre) {
  const r = await call('POST', '/api/yo/avisos/dispositivos', {
    as: u,
    body: { endpoint: `https://push.simulado.test/${randomBytes(8).toString('hex')}`, keys: { p256dh: randomBytes(32).toString('base64url'), auth: randomBytes(12).toString('base64url') }, nombre },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.dispositivo.id;
}

before(async () => {
  ws = await createWorkspace({
    name: 'Avisos B5',
    members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Vende' }, { role: 'vendedor', name: 'Otro' }, { role: 'vendedor', name: 'Cadete' }],
    extra: { config: { equipo: { roles_personalizados: [{ id: 'sin-chats', nombre: 'Sin chats', base: 'vendedor', secciones: { charlas: 'no' } }] } } },
  });
  [dueña, vende, otro, sinChats] = ws.users;
  await db.from('team_members').update({ rol_personalizado: 'sin-chats' }).eq('id', sinChats.memberId);
  for (const [canal, acc] of [['whatsapp', ACC], ['instagram', ACC_IG]]) {
    const id = randomUUID();
    const { error } = await db
      .from('cuentas_canal')
      .insert({ id, workspace_id: ws.id, canal, nombre: canal, clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: 'pf', proveedor_cuenta_id: acc, estado: 'conectada', datos: {} });
    if (error) throw error;
  }
  const { _simularZernio } = await import('../src/lib/zernio.js');
  _simularZernio();
});

after(async () => {
  await db.from('conversaciones').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('Mi cuenta → Notificaciones (A5.3)', () => {
  it('cada persona ve los tipos que puede recibir según su rol', async () => {
    const d = await call('GET', '/api/yo/avisos', { as: dueña });
    assert.equal(d.status, 200, JSON.stringify(d.body));
    assert.equal(d.body.push.disponible, true);
    assert.ok(d.body.push.clave_publica);
    assert.ok(d.body.tipos.some((t) => t.id === 'canal'), 'la dueña recibe lo de las cuentas');
    const v = await call('GET', '/api/yo/avisos', { as: vende });
    assert.ok(!v.body.tipos.some((t) => t.id === 'canal'), 'ventas no recibe lo de las cuentas');
    const c = await call('GET', '/api/yo/avisos', { as: sinChats });
    assert.ok(!c.body.tipos.some((t) => t.id === 'mensaje'), 'un rol sin Chats no ve "mensajes nuevos"');
  });

  it('anota dispositivos (y rechaza datos inválidos)', async () => {
    disp.compu = await anotar(dueña, 'Chrome en Mac');
    disp.celu = await anotar(dueña, 'Chrome en Android');
    disp.vende = await anotar(vende, 'Chrome en Android');
    disp.otro = await anotar(otro, 'Safari en iPhone');
    disp.sinChats = await anotar(sinChats, 'Chrome en Windows');
    const mal = await call('POST', '/api/yo/avisos/dispositivos', { as: vende, body: { endpoint: 'no-es-una-url', keys: {} } });
    assert.equal(mal.status, 400);
    const d = await call('GET', '/api/yo/avisos', { as: dueña });
    assert.equal(d.body.dispositivos.length, 2);
    assert.ok(!JSON.stringify(d.body).includes('push.simulado.test'), 'no muestra la dirección completa');
  });

  it('nadie cambia ni quita el dispositivo de otra persona', async () => {
    assert.equal((await call('PATCH', `/api/yo/avisos/dispositivos/${disp.compu}`, { as: vende, body: { apagados: ['mensaje'] } })).status, 404);
    assert.equal((await call('DELETE', `/api/yo/avisos/dispositivos/${disp.compu}`, { as: vende })).status, 404);
  });
});

describe('mensaje nuevo con la app cerrada (A5.2, A5.5)', () => {
  let mensajeId;
  it('llega a cada dispositivo de quien ve Chats, no a un rol sin Chats', async () => {
    const { mid, ev } = mensaje();
    assert.equal(await webhook(ev), 200);
    const { data: m } = await db.from('mensajes').select('id').eq('workspace_id', ws.id).eq('external_id', mid).single();
    mensajeId = m.id;
    const l = llegadas(`mensaje:${m.id}`);
    assert.equal(l[dueña.memberId], 2, 'a la compu y al celu de la dueña');
    assert.equal(l[vende.memberId], 1);
    assert.equal(l[otro.memberId], 1);
    assert.equal(l[sinChats.memberId], undefined, 'el rol sin Chats no lo recibe');
    const aviso = _enviadosPush.find((x) => x.datos.clave === `mensaje:${m.id}`).datos;
    assert.match(aviso.titulo, /Carla Gómez · WhatsApp/);
    assert.equal(aviso.cuerpo, 'Hola, ¿tienen turno para mañana?');
    assert.match(aviso.link, /\/crm\/chats\?charla=/);
    assert.ok(aviso.numero >= 1, 'lleva el número de charlas sin leer para el ícono');
  });

  it('si el evento se procesa dos veces, llega una sola vez', async () => {
    const antes = _enviadosPush.length;
    await avisarMensajeNuevo(mensajeId);
    await esperarAvisos();
    assert.equal(_enviadosPush.length, antes);
    const { count } = await db.from('avisos_enviados').select('clave', { count: 'exact', head: true }).eq('clave', `mensaje:${mensajeId}`);
    assert.equal(count, 3, 'un renglón por persona');
  });

  it('un dispositivo con "mensajes" apagado no lo recibe; los demás sí', async () => {
    const r = await call('PATCH', `/api/yo/avisos/dispositivos/${disp.celu}`, { as: dueña, body: { apagados: ['mensaje'] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { mid, ev } = mensaje({ texto: 'Otra consulta' });
    await webhook(ev);
    const { data: m } = await db.from('mensajes').select('id').eq('external_id', mid).single();
    const recibidos = _enviadosPush.filter((x) => x.datos.clave === `mensaje:${m.id}` && x.member_id === dueña.memberId).map((x) => x.dispositivo);
    assert.deepEqual(recibidos, [disp.compu]);
  });
});

describe('preferencias y permisos (A5.3, A5.5)', () => {
  it('quien apagó "comentarios" no los recibe', async () => {
    const r = await call('PUT', '/api/yo/avisos', { as: vende, body: { tipos: { comentario: false } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.preferencias.tipos.comentario, false);
    assert.equal(await webhook(comentario()), 200);
    const l = llegadas(claveDe('comentario:'));
    assert.equal(l[vende.memberId], undefined, 'apagó los comentarios');
    assert.equal(l[otro.memberId], 1, 'a otro vendedor sí le llega');
  });

  it('una charla asignada le avisa solo a esa persona, y sus mensajes también', async () => {
    const { data: conv } = await db.from('conversaciones').select('id').eq('workspace_id', ws.id).limit(1).single();
    const r = await call('PATCH', `/api/conversaciones/${conv.id}`, { as: dueña, body: { asignada_a: otro.memberId } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await esperarAvisos();
    const asignada = _enviadosPush.filter((x) => x.datos.tipo === 'charla' && x.datos.link.includes(conv.id));
    assert.deepEqual([...new Set(asignada.map((x) => x.member_id))], [otro.memberId]);
    assert.match(asignada[0].datos.titulo, /te pasó la charla/);

    const { mid, ev } = mensaje({ texto: '¿Me confirmás?' });
    await webhook(ev);
    const { data: m } = await db.from('mensajes').select('id').eq('external_id', mid).single();
    assert.deepEqual(Object.keys(llegadas(`mensaje:${m.id}`)), [otro.memberId]);
  });

  it('ventas que ve "lo suyo" no recibe avisos de lo que es de otra persona', async () => {
    const { data: w } = await db.from('workspaces').select('config').eq('id', ws.id).single();
    await db.from('workspaces').update({ config: { ...w.config, equipo: { ...w.config.equipo, vendedor_ve: 'lo_suyo' } } }).eq('id', ws.id);
    olvidarVisibilidad(ws.id);
    await avisar({ workspaceId: ws.id, tipo: 'derivada', titulo: 'Pide hablar con una persona', link: '/crm/chats', responsable: otro.memberId });
    await esperarAvisos();
    const l = llegadas(claveDe('aviso:'));
    assert.equal(l[vende.memberId], undefined, 'no es suya');
    assert.equal(l[otro.memberId], 1, 'es de ella');
    assert.equal(l[dueña.memberId], 2, 'la dueña ve todo (en sus dos dispositivos)');
  });

  it('"solo lo mío" y el horario de silencio', async () => {
    await call('PUT', '/api/yo/avisos', { as: otro, body: { solo_mio: true } });
    const ahora = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    const [h] = ahora.split(':').map(Number);
    const hh = (n) => String((n + 24) % 24).padStart(2, '0');
    await call('PUT', '/api/yo/avisos', { as: dueña, body: { silencio: { desde: `${hh(h - 1)}:00`, hasta: `${hh(h + 1)}:00` } } });
    await avisar({ workspaceId: ws.id, tipo: 'turno', titulo: 'Turno nuevo: Ana', link: '/crm/turnos' });
    await esperarAvisos();
    const l = llegadas(claveDe('aviso:'));
    assert.equal(l[otro.memberId], undefined, 'solo lo suyo: un turno de nadie no le llega');
    assert.equal(l[dueña.memberId], undefined, 'está en su horario de silencio');
    assert.equal(l[vende.memberId], 1);
    // La campana igual lo guarda
    const { count } = await db.from('notificaciones').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id).eq('titulo', 'Turno nuevo: Ana');
    assert.equal(count, 1);
  });

  it('el silencio puede cruzar la medianoche', () => {
    const a = (hhmm) => new Date(`2026-09-28T${hhmm}:00-03:00`);
    assert.equal(enSilencio({ desde: '22:00', hasta: '08:00' }, a('23:30')), true);
    assert.equal(enSilencio({ desde: '22:00', hasta: '08:00' }, a('07:59')), true);
    assert.equal(enSilencio({ desde: '22:00', hasta: '08:00' }, a('12:00')), false);
    assert.equal(enSilencio({ desde: '13:00', hasta: '14:00' }, a('13:10')), true);
    assert.equal(enSilencio(null, a('13:10')), false);
  });

  it('las cuentas caídas solo les llegan a dueños y administradores', async () => {
    await call('PUT', '/api/yo/avisos', { as: dueña, body: { silencio: null } });
    await avisar({ workspaceId: ws.id, tipo: 'whatsapp', titulo: 'WhatsApp se desconectó', link: '/crm/ajustes?seccion=canales' });
    await esperarAvisos();
    const envio = _enviadosPush.filter((x) => x.datos.clave === claveDe('aviso:'));
    assert.deepEqual([...new Set(envio.map((x) => x.member_id))], [dueña.memberId]);
    assert.equal(envio[0].datos.tipo, 'canal');
  });
});

describe('cuidados de los avisos (pasada de control)', () => {
  it('un dispositivo solo puede ser de un servicio de avisos de verdad', () => {
    for (const bien of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-by3p.notify.windows.com/w/?token=1', 'https://web.push.apple.com/abc']) {
      assert.equal(esServicioDeAvisos(bien), true, bien);
    }
    // Ni direcciones internas, ni otro puerto, ni sin https, ni nombres que se le parecen
    for (const mal of ['https://10.0.0.5:8443/x', 'https://10.0.0.5/x', 'https://localhost/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://fcm.googleapis.com.otro.test/x', 'https://otrogoogleapis.com/x', 'https://alguien@fcm.googleapis.com/x', 'no es una dirección', '']) {
      assert.equal(esServicioDeAvisos(mal), false, mal);
    }
  });

  it('en la pantalla bloqueada no van links ni teléfonos enteros', async () => {
    assert.equal(paraLaPantallaBloqueada('+5491100000456 · WhatsApp', { telefonos: true }), 'un número terminado en 0456 · WhatsApp');
    assert.equal(paraLaPantallaBloqueada('Sofía Díaz · WhatsApp', { telefonos: true }), 'Sofía Díaz · WhatsApp');
    assert.equal(paraLaPantallaBloqueada('Martes 29 de septiembre, 15:00. Meet: https://meet.google.com/abc-defg-hij'), 'Martes 29 de septiembre, 15:00');
    assert.equal(paraLaPantallaBloqueada('Pago $ 12.500.000 el 2026-10-02', { telefonos: true }), 'Pago $ 12.500.000 el 2026-10-02', 'los montos y las fechas no se tocan');
    assert.equal(paraLaPantallaBloqueada(null), '');
    // De punta a punta: un aviso con link de Meet y un contacto sin nombre
    const clave = `control:${randomUUID()}`;
    await avisar({ workspaceId: ws.id, tipo: 'reunion', clave, titulo: 'El agente agendó una reunión con +54 9 249 400-0456', cuerpo: 'Jueves 1 de octubre, 10:30. Meet: https://meet.google.com/abc-defg-hij', link: '/crm/agenda' });
    await esperarAvisos();
    const enviado = _enviadosPush.filter((x) => /un número terminado en 0456/.test(x.datos.titulo)).at(-1)?.datos;
    assert.ok(enviado, 'el aviso salió');
    assert.doesNotMatch(`${enviado.titulo} ${enviado.cuerpo}`, /meet\.google|https?:|400-0456/);
    // En la campana de adentro del CRM sí queda entero
    const { data: campana } = await db.from('notificaciones').select('titulo, cuerpo').eq('workspace_id', ws.id).ilike('titulo', '%400-0456%').limit(1).maybeSingle();
    assert.match(campana?.cuerpo ?? '', /meet\.google\.com/);
  });

  it('al cerrar sesión, ese navegador deja de recibir avisos (y nadie da de baja el de otra persona)', async () => {
    const dos = await createWorkspace({ name: 'Compu compartida', members: [{ role: 'owner' }, { role: 'vendedor' }] });
    const [lucia, otra] = dos.users;
    const endpoint = `https://push.simulado.test/${randomBytes(8).toString('hex')}`;
    const alta = await call('POST', '/api/yo/avisos/dispositivos', { as: lucia, body: { endpoint, keys: { p256dh: randomBytes(32).toString('base64url'), auth: randomBytes(12).toString('base64url') }, nombre: 'Compu del local' } });
    assert.equal(alta.status, 201, JSON.stringify(alta.body));
    const ajeno = await call('POST', '/api/yo/avisos/salir', { as: otra, body: { endpoint } });
    assert.equal(ajeno.status, 200);
    assert.equal(ajeno.body.quitados, 0, 'otra persona no lo da de baja');
    const salir = await call('POST', '/api/yo/avisos/salir', { as: lucia, body: { endpoint } });
    assert.equal(salir.status, 200, JSON.stringify(salir.body));
    assert.equal(salir.body.quitados, 1);
    const { count } = await db.from('dispositivos_push').select('id', { count: 'exact', head: true }).eq('endpoint', endpoint);
    assert.equal(count, 0);
    assert.equal((await call('POST', '/api/yo/avisos/salir', { as: lucia, body: {} })).status, 400);
  });

  it('el número del ícono es el de las charlas que esa persona ve', () => {
    const charlas = [{ asignada_a: null }, { asignada_a: 'ana' }, { asignada_a: 'beto' }, { asignada_a: 'beto' }];
    const loSuyo = { equipo: { vendedor_ve: 'lo_suyo' } };
    assert.equal(charlasQueVe({ id: 'jefa', role: 'owner' }, loSuyo, charlas), 4, 'la dueña, todas');
    assert.equal(charlasQueVe({ id: 'ana', role: 'vendedor' }, loSuyo, charlas), 2, 'la suya y la de nadie');
    // 14/10: la misma regla que el globito de Chats (A4): lo suyo y lo de nadie aunque vea todo
    assert.equal(charlasQueVe({ id: 'ana', role: 'vendedor' }, {}, charlas), 2, 'aunque ventas vea todo, el número es lo suyo y lo de nadie');
    const sinChats = { equipo: { roles_personalizados: [{ id: 'r1', nombre: 'Cadete', base: 'vendedor', secciones: { charlas: 'no' } }] } };
    assert.equal(charlasQueVe({ id: 'c', role: 'vendedor', rol_personalizado: 'r1' }, sinChats, charlas), 0);
  });

  it('con "solo lo suyo", la reunión de la oportunidad de otra persona no le avisa', () => {
    const equipo = [{ id: 'jefa', role: 'owner' }, { id: 'ana', role: 'vendedor' }, { id: 'beto', role: 'vendedor' }];
    const quienes = (evento) => quienRecibe(equipo, { equipo: { vendedor_ve: 'lo_suyo' } }, evento).map((x) => x.miembro.id);
    assert.deepEqual(quienes({ tipo: 'turno', seccion: 'agenda', responsable: 'ana' }), ['jefa', 'ana']);
    assert.deepEqual(quienes({ tipo: 'turno', seccion: 'agenda', responsable: null }), ['jefa', 'ana', 'beto'], 'si la oportunidad no es de nadie, a todos');
  });

  it('al sacar a alguien del equipo se borran sus dispositivos', async () => {
    const eq = await createWorkspace({ name: 'Equipo que cambia', members: [{ role: 'owner' }, { role: 'vendedor' }] });
    const [jefa, seVa] = eq.users;
    await anotar(seVa, 'Su celular');
    await anotar(jefa, 'La compu');
    const r = await call('DELETE', `/api/team/${seVa.memberId}`, { as: jefa });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { data } = await db.from('dispositivos_push').select('member_id').eq('workspace_id', eq.id);
    assert.deepEqual(data.map((d) => d.member_id), [jefa.memberId]);
  });

  it('la campana sigue la misma regla: un rol sin Chats no ve los avisos de charlas ni los de cuentas', async () => {
    const marca = randomBytes(3).toString('hex');
    await avisar({ workspaceId: ws.id, tipo: 'derivada', titulo: `Charla para alguien ${marca}`, cuerpo: 'Pidió hablar con una persona', link: '/crm/chats' });
    await avisar({ workspaceId: ws.id, tipo: 'whatsapp', titulo: `Se desconectó una cuenta ${marca}`, link: '/crm/ajustes?seccion=canales' });
    await avisar({ workspaceId: ws.id, tipo: 'tarea', para: sinChats.memberId, titulo: `Tarea tuya ${marca}`, link: '/crm/tareas' });
    await esperarAvisos();
    const titulos = async (u) => ((await call('GET', '/api/notificaciones', { as: u })).body.avisos ?? []).map((a) => a.titulo).filter((t) => t.includes(marca));
    assert.deepEqual((await titulos(dueña)).sort(), [`Charla para alguien ${marca}`, `Se desconectó una cuenta ${marca}`], 'la dueña ve los del equipo');
    assert.deepEqual(await titulos(vende), [`Charla para alguien ${marca}`], 'ventas ve la charla, no lo de las cuentas');
    assert.deepEqual(await titulos(sinChats), [`Tarea tuya ${marca}`], 'el rol sin Chats ve solo lo suyo');
  });

  it(`como mucho ${MAX_DISPOSITIVOS} dispositivos por persona: al sumar otro se va el más viejo`, async () => {
    const sola = await createWorkspace({ name: 'Muchos dispositivos', members: [{ role: 'owner' }] });
    const ids = [];
    for (let i = 0; i < MAX_DISPOSITIVOS + 2; i++) ids.push(await anotar(sola.users[0], `Navegador ${i}`));
    const { data } = await db.from('dispositivos_push').select('id').eq('member_id', sola.users[0].memberId);
    assert.equal(data.length, MAX_DISPOSITIVOS);
    const quedan = new Set(data.map((d) => d.id));
    assert.ok(!quedan.has(ids[0]) && !quedan.has(ids[1]), 'se fueron los dos primeros');
    assert.ok(quedan.has(ids.at(-1)));
  });
});

describe('Probar y dispositivos que ya no existen', () => {
  it('"Probar" le manda un aviso a la persona aunque tenga todo apagado', async () => {
    await call('PUT', '/api/yo/avisos', { as: vende, body: { tipos: { sistema: false } } });
    const r = await call('POST', '/api/yo/avisos/prueba', { as: vende });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(Object.keys(llegadas(claveDe('prueba:'))), [vende.memberId]);
    const sin = await createWorkspace({ name: 'Sin dispositivos', members: [{ role: 'owner' }] });
    assert.equal((await call('POST', '/api/yo/avisos/prueba', { as: sin.users[0] })).status, 409);
  });

  it('si el navegador sacó el permiso, el dispositivo se borra solo', async () => {
    const r = await call('POST', '/api/yo/avisos/dispositivos', { as: vende, body: { endpoint: 'https://push.simulado.test/vencido/1', keys: { p256dh: 'p'.repeat(40), auth: 'a'.repeat(16) }, nombre: 'Viejo' } });
    assert.equal(r.status, 201);
    await call('POST', '/api/yo/avisos/prueba', { as: vende });
    const { data } = await db.from('dispositivos_push').select('id').eq('id', r.body.dispositivo.id).maybeSingle();
    assert.equal(data, null);
  });
});
