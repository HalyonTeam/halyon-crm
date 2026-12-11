// Charlas de prueba de las empresas demo (empresas-demo.mjs): escribir como el
// cliente en una cuenta de prueba y responder sin que salga nada afuera.
//  - Solo en cuentas de prueba: en una cuenta real (o en una "de ejemplo" sin
//    la marca de prueba) no se pueden meter mensajes falsos.
//  - Solo Halyon (Super Admin o modo soporte) y, en una demo, cualquiera de su
//    equipo (05/10, demo para clientes): en una empresa real nadie del equipo.
//  - El mensaje entra por el camino real: trabajo de fondo → mensaje-entrante
//    (contacto, aviso, bot).
//  - Anda sin ningún modo simulado de canales: acá NO se prende ZERNIO_MODE
//    (y la clave de Zernio queda vacía, así si algo intentara salir, falla).
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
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

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const soporte = (id) => ({ 'x-halyon-soporte': id });
let ws;
let otra;
let duena;
let vendedor;
let duenaReal;
let charlaOtra;
let wa; // WhatsApp de prueba
let ig; // Instagram de prueba
let real; // WhatsApp real (Zernio)
let ejemplo; // "de ejemplo" sin la marca de prueba
let charlaWa;
let charlaReal;
let charlaEjemplo;

async function cuenta(w, datos) {
  const id = randomUUID();
  const { data, error } = await db
    .from('cuentas_canal')
    .insert({ id, workspace_id: w, clave: datos.clave ?? `cuenta:${id}`, estado: 'conectada', ...datos })
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

async function charla(w, c, ref, texto = 'Hola') {
  const { data: m, error } = await db
    .from('mensajes')
    .insert({ workspace_id: w, channel: c.canal, direction: 'inbound', waba_phone: c.clave, contact_phone: ref, type: 'text', body: texto, status: 'received', sent_at: new Date().toISOString() })
    .select('conversacion_id')
    .single();
  if (error) throw error;
  return m.conversacion_id;
}

const mensajesDe = async (conv) => (await db.from('mensajes').select('id, direction, body, sent_by, external_id, raw').eq('conversacion_id', conv).order('created_at')).data ?? [];

before(async () => {
  ws = await createWorkspace({ name: 'Demo prueba', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { ai_features_enabled: true, plantillas: ['turnos'], config: { demo: true } } });
  otra = await createWorkspace({ name: 'Otra empresa', members: [{ role: 'owner' }] });
  [duena, vendedor] = ws.users;
  [duenaReal] = otra.users;
  // Una cuenta de prueba en una empresa REAL (no demo): su dueña tampoco puede escribir como el cliente
  const waOtra = await cuenta(otra.id, { canal: 'whatsapp', nombre: 'WhatsApp de prueba', clave: 'prueba:whatsapp', proveedor: 'simulado', datos: { prueba: true } });
  charlaOtra = await charla(otra.id, waOtra, '+5491100000911', 'Hola');
  wa = await cuenta(ws.id, { canal: 'whatsapp', nombre: 'WhatsApp de prueba', clave: 'prueba:whatsapp', proveedor: 'simulado', datos: { prueba: true } });
  ig = await cuenta(ws.id, { canal: 'instagram', nombre: 'Instagram de prueba', clave: 'prueba:instagram', proveedor: 'simulado', datos: { prueba: true } });
  real = await cuenta(ws.id, { canal: 'whatsapp', nombre: 'WhatsApp', proveedor: 'zernio', proveedor_cuenta_id: `acc-${randomBytes(4).toString('hex')}` });
  ejemplo = await cuenta(ws.id, { canal: 'whatsapp', nombre: 'WhatsApp de ejemplo', proveedor: 'simulado', datos: {} });
  charlaWa = await charla(ws.id, wa, '+5491100000901', 'Hola, ¿tienen turno el jueves?');
  charlaReal = await charla(ws.id, real, '+5492494000901', 'Hola');
  charlaEjemplo = await charla(ws.id, ejemplo, '+5492494000902', 'Hola');
  await db.from('ai_settings').insert({ workspace_id: ws.id, module_key: 'sales', auto_reply_per_waba: {}, preferred_provider: 'openai', provider_chain: ['openai'] });
});

after(async () => {
  for (const id of [ws.id, otra.id]) for (const t of ['trabajos', 'notificaciones', 'actividad', 'agent_runs', 'usage_events', 'cuentas_canal', 'ai_settings']) await db.from(t).delete().eq('workspace_id', id);
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await cleanup();
  await stopApi();
});

describe('Escribir como el cliente: quién y dónde', () => {
  it('en una empresa real nadie del equipo puede (ni la dueña); en una demo, también un vendedor', async () => {
    const r = await call('POST', `/api/conversaciones/${charlaOtra}/como-cliente`, { as: duenaReal, body: { texto: 'Soy un mensaje falso' } });
    assert.deepEqual([r.status, r.body.code], [403, 'solo_prueba']);
    const cr = await call('GET', '/api/conversaciones/prueba/cuentas', { as: duenaReal });
    assert.deepEqual(cr.body.cuentas, [], 'la dueña de una empresa real ni ve las cuentas de prueba');
    assert.equal((await mensajesDe(charlaOtra)).length, 1, 'no entró nada en la empresa real');
    const c = await call('GET', '/api/conversaciones/prueba/cuentas', { as: vendedor });
    assert.ok(c.body.cuentas.length > 0, 'en la demo, el vendedor ve las cuentas de prueba');
    const v = await call('GET', `/api/conversaciones/${charlaWa}`, { as: vendedor });
    assert.deepEqual(v.body.conversacion.prueba, { cuenta: 'WhatsApp de prueba', como_cliente: true }, 'y puede hablar como el cliente');
  });

  it('en una cuenta real no se pueden meter mensajes falsos, ni siendo Halyon', async () => {
    const r = await call('POST', `/api/conversaciones/${charlaReal}/como-cliente`, { as: maxi, headers: soporte(ws.id), body: { texto: 'Mensaje falso' } });
    assert.deepEqual([r.status, r.body.code], [403, 'no_es_de_prueba']);
    const e = await call('POST', `/api/conversaciones/${charlaEjemplo}/como-cliente`, { as: maxi, headers: soporte(ws.id), body: { texto: 'Mensaje falso' } });
    assert.equal(e.status, 403, 'una "de ejemplo" sin la marca de prueba tampoco');
    const n = await call('POST', '/api/conversaciones/prueba/nueva', { as: maxi, headers: soporte(ws.id), body: { cuenta_id: real.id, texto: 'Hola' } });
    assert.equal(n.status, 403, 'ni abrir una charla nueva en la cuenta real');
    assert.equal((await mensajesDe(charlaReal)).length, 1);
    assert.equal((await mensajesDe(charlaEjemplo)).length, 1);
    const v = await call('GET', `/api/conversaciones/${charlaReal}`, { as: maxi, headers: soporte(ws.id) });
    assert.equal(v.body.conversacion.prueba, undefined);
  });

  it('una charla de prueba de otra empresa no se toca', async () => {
    const r = await call('POST', `/api/conversaciones/${charlaWa}/como-cliente`, { as: maxi, headers: soporte(otra.id), body: { texto: 'Hola' } });
    assert.equal(r.status, 403);
  });
});

describe('Escribir como el cliente: entra por el camino real', () => {
  it('como soporte: entra como mensaje entrante y lo sigue la bandeja de trabajos', async () => {
    const c = await call('GET', '/api/conversaciones/prueba/cuentas', { as: maxi, headers: soporte(ws.id) });
    assert.deepEqual(c.body.cuentas.map((x) => x.nombre).sort(), ['Instagram de prueba', 'WhatsApp de prueba']);
    const v = await call('GET', `/api/conversaciones/${charlaWa}`, { as: maxi, headers: soporte(ws.id) });
    assert.deepEqual(v.body.conversacion.prueba, { cuenta: 'WhatsApp de prueba', como_cliente: true });

    const r = await call('POST', `/api/conversaciones/${charlaWa}/como-cliente`, { as: maxi, headers: soporte(ws.id), body: { texto: 'Me llamo Paula, mi mail es paula@ejemplo.com' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await esperarCharlasDePrueba();
    const ms = await mensajesDe(charlaWa);
    const ultimo = ms.at(-1);
    assert.equal(ultimo.direction, 'inbound');
    assert.equal(ultimo.body, 'Me llamo Paula, mi mail es paula@ejemplo.com');
    assert.equal(ultimo.sent_by, null, 'es del cliente, no del equipo');
    const { data: t } = await db.from('trabajos').select('tipo, estado, datos').eq('clave', `mensaje:${ultimo.id}`).single();
    assert.equal(t.tipo, 'prueba_mensaje');
    assert.equal(t.estado, 'hecho');
    assert.ok(t.datos.pasos.contacto && t.datos.pasos.aviso && t.datos.pasos.bot, 'pasó por contacto, aviso y bot (mensaje-entrante)');
    const { data: conv } = await db.from('conversaciones').select('contact_id, no_leidos').eq('id', charlaWa).single();
    assert.ok(conv.contact_id, 'como un mensaje real, la charla quedó con su contacto');
  });

  it('con el agente prendido, el agente contesta y la respuesta queda en la charla sin salir a ningún lado', async () => {
    await db.from('ai_settings').update({ auto_reply_per_waba: { [wa.clave]: true } }).eq('workspace_id', ws.id);
    const r = await call('POST', `/api/conversaciones/${charlaWa}/como-cliente`, { as: maxi, headers: soporte(ws.id), body: { texto: '¿Cuánto sale la manicura?' } });
    assert.equal(r.status, 201);
    await esperarCharlasDePrueba();
    const bot = (await mensajesDe(charlaWa)).filter((m) => m.sent_by === 'bot');
    assert.equal(bot.length, 1, 'el agente respondió una vez');
    assert.match(bot[0].external_id, /^prueba-/, 'con un id de prueba: no pasó por ningún proveedor');
    await db.from('ai_settings').update({ auto_reply_per_waba: {} }).eq('workspace_id', ws.id);
  });

  it('responder desde una cuenta de prueba queda en la charla (y como soporte no pide confirmar)', async () => {
    const r = await call('POST', `/api/conversaciones/${charlaWa}/mensajes`, { as: maxi, headers: soporte(ws.id), body: { texto: '¡Hola Paula! Sale $12.000.' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    // En una empresa demo, Halyon actúa como su dueño (login nuevo, 30/09): queda a nombre del dueño demo
    assert.equal(r.body.mensaje.autor, 'owner', 'queda a nombre del dueño demo');
    const d = await call('POST', `/api/conversaciones/${charlaWa}/mensajes`, { as: duena, body: { texto: 'Te esperamos el jueves' } });
    assert.equal(d.status, 201, 'la dueña también responde (no le llega a nadie)');
    const salientes = (await mensajesDe(charlaWa)).filter((m) => m.direction === 'outbound' && m.sent_by !== 'bot');
    assert.equal(salientes.length, 2);
    assert.ok(salientes.every((m) => /^prueba-/.test(m.external_id)));
  });

  it('las cuentas "de ejemplo" sin la marca siguen sin mandar nada', async () => {
    const r = await call('POST', `/api/conversaciones/${charlaEjemplo}/mensajes`, { as: duena, body: { texto: 'hola' } });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /cuenta de ejemplo/);
  });

  it('"Nueva charla de prueba" abre una charla con un cliente inventado, también por Instagram', async () => {
    const r = await call('POST', '/api/conversaciones/prueba/nueva', { as: maxi, headers: soporte(ws.id), body: { cuenta_id: ig.id, nombre: 'Lola Inventada', texto: 'Hola! ¿Hacen uñas esculpidas?' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await esperarCharlasDePrueba();
    const { data: conv } = await db.from('conversaciones').select('canal, cuenta, contacto_ref, contact:contacts(name, custom_fields)').eq('id', r.body.conversacion_id).single();
    assert.equal(conv.canal, 'instagram');
    assert.equal(conv.cuenta, ig.clave);
    assert.match(conv.contacto_ref, /^ig:prueba-/);
    assert.equal(conv.contact?.name, 'Lola Inventada', 'el contacto lo crea el camino real, con el nombre del perfil');
    const v = await call('GET', `/api/conversaciones/${r.body.conversacion_id}`, { as: maxi, headers: soporte(ws.id) });
    assert.equal(v.body.conversacion.prueba.como_cliente, true);
  });
});

describe('Super Admin: la empresa demo se marca', () => {
  it('la lista y la ficha dicen que es demo; las demás no', async () => {
    const f = await call('GET', `/api/super/empresas/${ws.id}`, { as: maxi });
    assert.equal(f.status, 200, JSON.stringify(f.body));
    assert.equal(f.body.empresa.demo, true);
    const o = await call('GET', `/api/super/empresas/${otra.id}`, { as: maxi });
    assert.equal(o.body.empresa.demo, false);
  });
});

describe('En producción, sin modos simulados', () => {
  it('una cuenta de prueba "manda" sin salir; una de ejemplo sigue frenada', () => {
    const codigo = `
      const { enviarTexto, CuentaNoConectada } = await import('./src/canales/index.js');
      const prueba = await enviarTexto({ cuenta: { proveedor: 'simulado', datos: { prueba: true } }, telefono: '+5491100000000' }, { texto: 'hola' });
      let frenada = false;
      try { await enviarTexto({ cuenta: { proveedor: 'simulado', datos: {} }, telefono: '+5491100000000' }, { texto: 'hola' }); } catch (e) { frenada = e instanceof CuentaNoConectada; }
      console.log(JSON.stringify({ id: prueba.externalId, frenada }));
    `;
    const env = { ...process.env, NODE_ENV: 'production' };
    for (const k of ['ZERNIO_MODE', 'KAPSO_MODE', 'INSTAGRAM_MODE', 'IA_MODE', 'EMAIL_MODE', 'GOOGLE_MODE', 'FIREBASE_AUTH_EMULATOR_HOST']) delete env[k];
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', codigo], { cwd: fileURLToPath(new URL('..', import.meta.url)), env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const salida = JSON.parse(r.stdout.trim().split('\n').at(-1));
    assert.match(salida.id, /^prueba-texto-/);
    assert.equal(salida.frenada, true);
  });
});
