// Bloque 4 de la etapa 4 · Chats y Pipo.
//  - Proponer una respuesta (y resumir) nunca manda nada: queda como borrador
//    en la app; no se guarda ningún mensaje saliente ni sale nada por el canal.
//  - Abrir a Pipo no gasta IA: su pantalla de inicio sale de Hoy, que no usa IA.
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { _enviadosSimulados, _simularZernio } = await import('../src/lib/zernio.js');
let ws;
let duena;
let conv;

before(async () => {
  _simularZernio();
  ws = await createWorkspace({ name: 'Pipo B4', members: [{ role: 'owner' }], extra: { ai_features_enabled: true } });
  duena = ws.users[0];
  const id = randomUUID();
  await db.from('cuentas_canal').insert({ id, workspace_id: ws.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_cuenta_id: 'acc-pipo', estado: 'conectada' });
  const ahora = new Date().toISOString();
  const { data } = await db
    .from('conversaciones')
    .insert({ workspace_id: ws.id, canal: 'whatsapp', cuenta: `cuenta:${id}`, contacto_ref: '+5491100001234', ultimo_entrante_at: ahora, ultimo_mensaje_at: ahora, ultimo_mensaje_direccion: 'inbound', ultimo_mensaje_texto: 'Hola, ¿cuánto sale la página web?' })
    .select('id')
    .single();
  conv = data.id;
  await db.from('mensajes').insert({ workspace_id: ws.id, conversacion_id: conv, channel: 'whatsapp', direction: 'inbound', waba_phone: `cuenta:${id}`, contact_phone: '+5491100001234', type: 'text', body: 'Hola, ¿cuánto sale la página web?', sent_at: ahora });
});

after(async () => {
  await cleanup();
  await stopApi();
});

const salientes = async () => (await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', conv).eq('direction', 'outbound')).count;
const usosDeIA = async () => (await db.from('agent_runs').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id)).count;

describe('Pipo en Chats (CH-4, CP-5)', () => {
  it('proponer una respuesta y resumir no mandan nada', async () => {
    const antes = await salientes();
    const s = await call('POST', `/api/conversaciones/${conv}/sugerir`, { as: duena });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    assert.ok(typeof s.body.texto === 'string' && s.body.texto.length > 0, 'propone un texto');
    const r = await call('POST', `/api/conversaciones/${conv}/analizar`, { as: duena });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await salientes(), antes, 'no se guardó ningún mensaje saliente');
    assert.equal(_enviadosSimulados().length, 0, 'no salió nada por WhatsApp');
  });
});

describe('abrir a Pipo no gasta IA (CP-4)', () => {
  it('la pantalla de inicio sale de Hoy, sin usar la IA', async () => {
    const antes = await usosDeIA();
    const h = await call('GET', '/api/hoy', { as: duena });
    assert.equal(h.status, 200);
    assert.ok(h.body.esperan.some((c) => c.id === conv), 'Hoy trae la charla que espera respuesta');
    assert.equal(await usosDeIA(), antes, 'no se registró ningún uso de IA');
  });
});
