// CV-23 · cuando el agente pasa la charla al equipo, no se desconecta del todo:
// si el cliente vuelve a escribir y nadie del equipo respondió, le dice una
// sola vez que ya están avisados (sin IA) y avisa al equipo. Cuando alguien
// responde o toca "La tomo yo", no dice nada más. IA y Zernio simulados.
process.env.IA_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const bot = await import('../src/services/bot.js');
const ahora = () => new Date().toISOString();

describe('CV-23 · charla pasada a una persona', () => {
  let bw;
  let cuenta;
  let llamadasIA = 0;
  const delBot = async (convId) => (await db.from('mensajes').select('body').eq('conversacion_id', convId).eq('sent_by', 'bot').order('created_at')).data.map((m) => m.body);
  const escribe = async (conv, ref, body) =>
    (await db.from('mensajes').insert({ workspace_id: bw.id, conversacion_id: conv.id, channel: 'whatsapp', direction: 'inbound', waba_phone: cuenta, contact_phone: ref, type: 'text', body, sent_at: ahora() }).select('id').single()).data.id;
  const charlaDerivada = async (ref) => {
    const { data: c } = await db.from('contacts').insert({ workspace_id: bw.id, name: `Cliente ${ref}`, phone: ref }).select('id').single();
    const { data: conv } = await db
      .from('conversaciones')
      .insert({ workspace_id: bw.id, canal: 'whatsapp', cuenta, contacto_ref: ref, contact_id: c.id, externa_id: `conv-sim-${randomUUID().slice(0, 8)}`, ultimo_entrante_at: ahora(), ultimo_mensaje_at: ahora(), ultimo_mensaje_direccion: 'inbound', derivada: true, derivada_motivo: 'Preguntó si puede llevar torta', derivada_at: new Date(Date.now() - 60_000).toISOString() })
      .select('*')
      .single();
    return conv;
  };

  before(async () => {
    bw = await createWorkspace({ name: 'Bot CV23', members: [{ role: 'owner' }], extra: { ai_features_enabled: true } });
    const id = randomUUID();
    cuenta = `cuenta:${id}`;
    await db.from('cuentas_canal').insert({ id, workspace_id: bw.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: cuenta, proveedor: 'zernio', proveedor_cuenta_id: `acc-${id.slice(0, 6)}`, estado: 'conectada' });
    await db.from('ai_settings').insert({ workspace_id: bw.id, module_key: 'sales', auto_reply_per_waba: { [cuenta]: true }, preferred_provider: 'openai', provider_chain: ['openai'] });
    bot._pruebasBot.simulador = () => {
      llamadasIA++;
      return { role: 'assistant', content: 'No debería usar la IA' };
    };
  });
  after(async () => {
    bot._pruebasBot.simulador = null;
    for (const t of ['notificaciones', 'actividad', 'cuentas_canal', 'ai_settings']) await db.from(t).delete().eq('workspace_id', bw.id);
    await cleanup();
    await stopApi();
  });

  it('el cliente vuelve a escribir: "ya están avisados" una sola vez, sin IA, y aviso al equipo', async () => {
    const ref = '+5492494669001';
    const conv = await charlaDerivada(ref);
    const r = await bot.atenderConBot({ workspaceId: bw.id, conversacionId: conv.id, mensajeId: await escribe(conv, ref, '¿qué pasó?'), espera: 0 });
    assert.equal(r.respondio, true, JSON.stringify(r));
    assert.equal(r.respuesta, bot.RESPUESTA_YA_AVISADOS);
    // Otra vez: no lo repite
    const r2 = await bot.atenderConBot({ workspaceId: bw.id, conversacionId: conv.id, mensajeId: await escribe(conv, ref, 'hola??'), espera: 0 });
    assert.equal(r2.respondio, false);
    assert.deepEqual(await delBot(conv.id), [bot.RESPUESTA_YA_AVISADOS]);
    assert.equal(llamadasIA, 0, 'no gasta IA');
    const { data: avisos } = await db.from('notificaciones').select('titulo').eq('workspace_id', bw.id).eq('tipo', 'derivada');
    assert.ok(avisos.some((a) => /volvió a escribir/.test(a.titulo)), JSON.stringify(avisos));
  });

  it('si alguien del equipo ya respondió, el agente no dice nada', async () => {
    const ref = '+5492494669002';
    const conv = await charlaDerivada(ref);
    await db.from('mensajes').insert({ workspace_id: bw.id, conversacion_id: conv.id, channel: 'whatsapp', direction: 'outbound', waba_phone: cuenta, contact_phone: ref, type: 'text', body: 'Hola, sí podés traer la torta', sent_by: 'app', sent_at: ahora() });
    const r = await bot.atenderConBot({ workspaceId: bw.id, conversacionId: conv.id, mensajeId: await escribe(conv, ref, 'genial gracias'), espera: 0 });
    assert.equal(r.respondio, false);
    assert.equal(r.motivo, 'derivada');
    assert.deepEqual(await delBot(conv.id), []);
  });

  it('con "La tomo yo" (agente en pausa) no dice nada', async () => {
    const ref = '+5492494669003';
    const conv = await charlaDerivada(ref);
    await db.from('conversaciones').update({ derivada: false, bot_pausado: true }).eq('id', conv.id);
    const r = await bot.atenderConBot({ workspaceId: bw.id, conversacionId: conv.id, mensajeId: await escribe(conv, ref, 'hola'), espera: 0 });
    assert.equal(r.respondio, false);
    assert.deepEqual(await delBot(conv.id), []);
  });
});
