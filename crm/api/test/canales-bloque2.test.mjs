// Bloque 2 de la etapa 4 · Canales (con el Zernio simulado):
//  - WhatsApp se conecta eligiendo "con la app WhatsApp Business" o "solo por el CRM".
//  - La salud de cada cuenta: recibiendo, último mensaje y aviso si hace 36 h que no entra nada.
//  - Dos WhatsApp: escribir primero eligiendo desde qué número; el agente por cuenta.
//  - Plantillas de cada número, por la capa de canales (sin Kapso).
//  - Guardar el contacto de una charla de Facebook (antes solo andaba en Instagram).
process.env.ZERNIO_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { _enviadosSimulados, _simularZernio } = await import('../src/lib/zernio.js');
const ACC1 = `accwa1${randomBytes(4).toString('hex')}`;
const ACC2 = `accwa2${randomBytes(4).toString('hex')}`;
let ws;
let dueña;
let otra;
let wa1;
let wa2;

async function cuenta(acc, nombre, numero) {
  const id = randomUUID();
  const { data, error } = await db
    .from('cuentas_canal')
    .insert({ id, workspace_id: ws.id, canal: 'whatsapp', nombre, clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: `pf-${acc}`, proveedor_cuenta_id: acc, estado: 'conectada', conectada_at: new Date(Date.now() - 5 * 86_400_000).toISOString(), datos: { numero } })
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

before(async () => {
  _simularZernio();
  ws = await createWorkspace({ name: 'Canales B2', members: [{ role: 'owner' }] });
  dueña = ws.users[0];
  otra = await createWorkspace({ name: 'Otra B2', members: [{ role: 'owner' }] });
  wa1 = await cuenta(ACC1, 'WhatsApp Ventas', '+54 9 11 5555-0101');
  wa2 = await cuenta(ACC2, 'WhatsApp Soporte', '+54 9 11 5555-0202');
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Canales · Bloque 2', () => {
  it('WhatsApp se conecta eligiendo con la app o solo por el CRM', async () => {
    const solo = await call('POST', '/api/canales/conectar', { as: dueña, body: { canal: 'whatsapp', modo: 'solo_crm', nombre: 'WhatsApp Bot' } });
    assert.equal(solo.status, 200, JSON.stringify(solo.body));
    assert.equal(new URL(solo.body.url).searchParams.get('onboarding'), 'api', 'solo por el CRM: sin la app');
    assert.equal(solo.body.cuenta.modo, 'solo_crm');
    const app = await call('POST', '/api/canales/conectar', { as: dueña, body: { canal: 'whatsapp', modo: 'coexistencia' } });
    assert.equal(app.status, 200);
    assert.equal(new URL(app.body.url).searchParams.get('onboarding'), 'business_app', 'con la app: coexistencia (directo al código para escanear)');
    assert.equal(app.body.cuenta.id, solo.body.cuenta.id, 'reusa la que quedó a medio conectar');
    assert.equal(app.body.cuenta.modo, 'coexistencia');
    await db.from('cuentas_canal').delete().eq('id', solo.body.cuenta.id);
  });

  it('la salud avisa si hace más de 36 h que no entra nada', async () => {
    const vieja = new Date(Date.now() - 40 * 3_600_000).toISOString();
    await db.from('mensajes').insert([
      { workspace_id: ws.id, channel: 'whatsapp', direction: 'inbound', waba_phone: wa1.clave, contact_phone: '+5491100000001', type: 'text', body: 'hola', created_at: vieja, sent_at: vieja },
      { workspace_id: ws.id, channel: 'whatsapp', direction: 'inbound', waba_phone: wa2.clave, contact_phone: '+5491100000002', type: 'text', body: 'hola', created_at: new Date().toISOString(), sent_at: new Date().toISOString() },
    ]);
    const r = await call('GET', '/api/canales', { as: dueña });
    assert.equal(r.status, 200);
    const s1 = r.body.cuentas.find((c) => c.id === wa1.id).salud;
    const s2 = r.body.cuentas.find((c) => c.id === wa2.id).salud;
    assert.equal(s1.autorizada, true);
    assert.equal(s1.vinculada, true);
    assert.equal(s1.recibiendo, false);
    assert.match(s1.aviso, /36 horas/);
    assert.equal(s2.recibiendo, true);
    assert.equal(s2.aviso, null);
    assert.ok(s2.ultimo_recibido);
    assert.ok('cuentas_por_canal' in r.body);
  });

  it('escribir primero desde el WhatsApp elegido (y no desde otro de otra empresa)', async () => {
    _simularZernio();
    const plantilla = { nombre: 'seguimiento', idioma: 'es_AR', parametros: ['Ana'] };
    const r = await call('POST', '/api/conversaciones/nueva', { as: dueña, body: { telefono: '+54 9 11 4444-0001', plantilla, cuenta: wa2.id } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.conversacion.cuenta, wa2.clave, 'la charla queda en el número elegido');
    assert.equal(_enviadosSimulados().at(-1).accountId, ACC2, 'salió por ese número');

    const principal = await call('POST', '/api/conversaciones/nueva', { as: dueña, body: { telefono: '+54 9 11 4444-0002', plantilla } });
    assert.equal(principal.status, 201);
    assert.equal(principal.body.conversacion.cuenta, wa1.clave, 'sin elegir: el principal');

    const ajena = await call('POST', '/api/conversaciones/nueva', { as: otra.users[0], body: { telefono: '+54 9 11 4444-0003', plantilla, cuenta: wa2.id } });
    assert.equal(ajena.status, 404, 'no se puede mandar desde el WhatsApp de otra empresa');
  });

  it('el agente se prende por cuenta', async () => {
    const r = await call('PUT', '/api/ajustes/bot', { as: dueña, body: { bot_cuentas: { [wa2.id]: true } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const porCuenta = Object.fromEntries(r.body.bot_por_cuenta.map((c) => [c.id, c.prendido]));
    assert.deepEqual(porCuenta, { [wa1.id]: false, [wa2.id]: true });
    const { data: cfg } = await db.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', ws.id).eq('module_key', 'sales').single();
    assert.equal(cfg.auto_reply_per_waba[wa2.clave], true);
    assert.notEqual(cfg.auto_reply_per_waba[wa1.clave], true);
    const lista = await call('GET', '/api/canales', { as: dueña });
    assert.equal(lista.body.cuentas.find((c) => c.id === wa2.id).bot, true);
    const ajena = await call('PUT', '/api/ajustes/bot', { as: otra.users[0], body: { bot_cuentas: { [wa2.id]: true } } });
    assert.equal(ajena.status, 404, 'no se prende el agente de un número de otra empresa');
  });

  it('cada número tiene sus plantillas, por la capa de canales', async () => {
    const e = await call('GET', `/api/whatsapp/plantillas/estado?cuenta=${wa2.id}`, { as: dueña });
    assert.equal(e.status, 200, JSON.stringify(e.body));
    assert.equal(e.body.conectado, true);
    assert.equal(e.body.cuenta.id, wa2.id);
    const pedida = await call('POST', '/api/whatsapp/plantillas/pedir', { as: dueña, body: { titulo: 'Aviso de envío', tipo: 'aviso', texto: 'Hola {{1}}, tu pedido ya salió. ¡Gracias!', ejemplos: ['Ana'], cuenta: wa2.id } });
    assert.equal(pedida.status, 201, JSON.stringify(pedida.body));
    assert.ok(pedida.body.propias.some((p) => p.nombre === 'aviso_de_envio' && p.estado === 'en_revision'));
    const aprobadas = await call('GET', `/api/whatsapp/plantillas?cuenta=${encodeURIComponent(wa2.clave)}`, { as: dueña });
    assert.equal(aprobadas.status, 200);
    assert.ok(aprobadas.body.plantillas.some((p) => p.nombre === 'seguimiento'));
    assert.ok(!aprobadas.body.plantillas.some((p) => p.nombre === 'aviso_de_envio'), 'la que está en revisión no se ofrece');
  });

  it('guardar el contacto de una charla de Facebook', async () => {
    const psid = `${Date.now()}`;
    const { data: conv } = await db.from('conversaciones').insert({ workspace_id: ws.id, canal: 'facebook', cuenta: `cuenta:${randomUUID()}`, contacto_ref: `fb:${psid}` }).select('id').single();
    // CV-08: con lo que Pipo detectó en la charla (negocio, ciudad, rubro, mail)
    const r = await call('POST', `/api/conversaciones/${conv.id}/contacto`, { as: dueña, body: { nombre: 'Pedro de Facebook', negocio: 'Pedro Cafés', ciudad: 'Tandil', rubro: 'Cafetería', email: 'pedro@cafes.test' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { data: c } = await db.from('contacts').select('custom_fields, source, company, ciudad, rubro, email').eq('id', r.body.conversacion.contact_id).single();
    assert.equal(c.custom_fields.facebook_psid, psid);
    assert.equal(c.source, 'facebook');
    assert.deepEqual([c.company, c.ciudad, c.rubro, c.email], ['Pedro Cafés', 'Tandil', 'Cafetería', 'pedro@cafes.test']);
    // Otra charla con la misma persona encuentra el mismo contacto
    const { data: conv2 } = await db.from('conversaciones').insert({ workspace_id: ws.id, canal: 'facebook', cuenta: `cuenta:${randomUUID()}`, contacto_ref: `fb:${psid}` }).select('id').single();
    const r2 = await call('POST', `/api/conversaciones/${conv2.id}/contacto`, { as: dueña, body: { nombre: 'Pedro' } });
    assert.equal(r2.body.conversacion.contact_id, r.body.conversacion.contact_id);
  });
});
