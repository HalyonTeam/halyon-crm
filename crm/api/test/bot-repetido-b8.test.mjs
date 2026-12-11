// B8 · el agente a veces repetía el mismo mensaje (docs/crm-prueba-luna.md: 2 de
// 114 respuestas con el modelo actual y 16 con Luna). No era el texto de una
// vuelta con herramientas (ese queda solo en el historial): el modelo escribía
// la respuesta entera dos veces en el mismo mensaje, casi siempre el primer
// saludo. Ahora el agente la junta antes de mandar (sinRepetir), en la charla de
// verdad y en "Probar el agente". IA y Zernio simulados: no sale nada real.
process.env.IA_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const bot = await import('../src/services/bot.js');
const { sinRepetir } = bot;
const ahora = () => new Date().toISOString();

describe('B8 · sinRepetir: el mensaje entero dos veces', () => {
  it('el mismo saludo dos veces, separado por un renglón (lo que hizo el modelo actual)', () => {
    const uno = 'Hola, soy el asistente de Estudio Sol. ¿Qué servicio querés sacar?';
    assert.equal(sinRepetir(`${uno}\n${uno}`), uno);
    const con = '¡Hola! Soy el asistente de Estudio Sol 😊 ¿Qué servicio querés reservar?';
    assert.equal(sinRepetir(`${con}\n${con}`), con);
  });

  it('dos veces pegado, sin salto de renglón', () => {
    const uno = '¡Hola! Soy el asistente de Casa Yoga. ¿Qué clase te interesa?';
    assert.equal(sinRepetir(`${uno} ${uno}`), uno);
  });

  it('la segunda vez reescrita (arranca igual): queda la primera', () => {
    const t =
      '¡Hola! Soy el asistente de Casa Yoga. Tenemos clases de yoga, pilates reformer y entrenamiento funcional en Tandil; ¿qué tipo de actividad te interesa comparar?\n¡Hola! Soy el asistente de Casa Yoga. Tenemos yoga, pilates reformer y entrenamiento funcional en Tandil. ¿Qué actividad estás buscando?';
    assert.equal(sinRepetir(t), t.split('\n')[0]);
  });

  it('un renglón que repite el final de lo anterior', () => {
    const t = '¡Hola! Soy el asistente de Estudio Sol. ¿Qué servicio querés consultar? Los precios varían según el servicio.\n¿Qué servicio querés consultar? Los precios varían según el servicio.';
    assert.equal(sinRepetir(t), t.split('\n')[0]);
  });

  it('restos como "(visitor)" o un punto suelto no llegan al cliente', () => {
    const t =
      '¡Hola! Soy el asistente de Casa Yoga. La clase suelta sale $6.000. ¿Cuál te interesa? http://localhost:5173/reservar/casa-yoga\n(visitor)\n\n¡Hola! Soy el asistente de Casa Yoga. La clase suelta sale $6.000 para yoga. ¿Cuál te interesa?';
    assert.equal(sinRepetir(t), '¡Hola! Soy el asistente de Casa Yoga. La clase suelta sale $6.000. ¿Cuál te interesa? http://localhost:5173/reservar/casa-yoga');
    const punto = 'Solo puedo ayudarte con consultas sobre las clases de Casa Yoga.\n.\nSolo puedo ayudarte con consultas sobre las clases de Casa Yoga.';
    assert.equal(sinRepetir(punto), 'Solo puedo ayudarte con consultas sobre las clases de Casa Yoga.');
  });
});

describe('B8 · sinRepetir: lo que no está repetido queda igual', () => {
  const quedaIgual = [
    '¡Listo! Tu turno de Corte con Sofi quedó confirmado para el miércoles 19:00. Si no podés venir, cancelalo acá: http://localhost:5173/c/abc',
    'Para después de las 18 tengo:\n- Miércoles 19:00 con Sofi\n- Jueves 18:30 con Sofi\n- Viernes 19:00 con Ana\n¿Cuál te queda mejor?',
    'Tengo lugar el lunes 19:00 con Sofi para corte y brushing.\nTengo lugar el martes 19:00 con Sofi para corte y brushing.',
    'Hola, ¿cómo estás?\n\nContame qué necesitás y te ayudo.',
    'Dale 😊',
    '',
  ];
  for (const t of quedaIgual) {
    it(`no toca: ${JSON.stringify(t.slice(0, 40))}`, () => assert.equal(sinRepetir(t), t.trim()));
  }
});

describe('B8 · el agente manda el mensaje una sola vez', () => {
  let bw;
  let bcuenta;
  const REPETIDO = 'Hola, soy el asistente de la prueba. ¿En qué te puedo ayudar?';
  const delBot = async (convId) => (await db.from('mensajes').select('body').eq('conversacion_id', convId).eq('sent_by', 'bot')).data.map((m) => m.body);
  const herramienta = (name, args = {}) => ({ role: 'assistant', content: null, tool_calls: [{ id: `t-${randomUUID().slice(0, 6)}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
  const nuevaCharla = async (ref) => {
    const { data: c } = await db.from('contacts').insert({ workspace_id: bw.id, name: `Cliente ${ref}`, phone: ref }).select('id').single();
    const { data: conv } = await db
      .from('conversaciones')
      .insert({ workspace_id: bw.id, canal: 'whatsapp', cuenta: bcuenta, contacto_ref: ref, contact_id: c.id, externa_id: `conv-sim-${randomUUID().slice(0, 8)}`, ultimo_entrante_at: ahora(), ultimo_mensaje_at: ahora(), ultimo_mensaje_direccion: 'inbound', ultimo_mensaje_texto: 'Hola' })
      .select('*')
      .single();
    const { data: m } = await db
      .from('mensajes')
      .insert({ workspace_id: bw.id, conversacion_id: conv.id, channel: 'whatsapp', direction: 'inbound', waba_phone: bcuenta, contact_phone: ref, type: 'text', body: 'Hola', sent_at: ahora() })
      .select('id')
      .single();
    return { conv, mensajeId: m.id };
  };

  before(async () => {
    bw = await createWorkspace({ name: 'Bot B8', members: [{ role: 'owner' }], extra: { ai_features_enabled: true } });
    const id = randomUUID();
    bcuenta = `cuenta:${id}`;
    await db.from('cuentas_canal').insert({ id, workspace_id: bw.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: bcuenta, proveedor: 'zernio', proveedor_cuenta_id: `acc-${id.slice(0, 6)}`, estado: 'conectada' });
    await db.from('ai_settings').insert({ workspace_id: bw.id, module_key: 'sales', auto_reply_per_waba: { [bcuenta]: true }, preferred_provider: 'openai', provider_chain: ['openai'] });
  });
  after(async () => {
    bot._pruebasBot.simulador = null;
    for (const t of ['notificaciones', 'actividad', 'cuentas_canal', 'ai_settings']) await db.from(t).delete().eq('workspace_id', bw.id);
    await cleanup();
    await stopApi();
  });

  it('en la charla: el modelo escribe el saludo dos veces y sale una sola vez', async () => {
    const { conv, mensajeId } = await nuevaCharla('+5492494668001');
    bot._pruebasBot.simulador = () => ({ role: 'assistant', content: `${REPETIDO}\n${REPETIDO}` });
    const r = await bot.atenderConBot({ workspaceId: bw.id, conversacionId: conv.id, mensajeId, espera: 0 });
    bot._pruebasBot.simulador = null;
    assert.equal(r.respondio, true, JSON.stringify(r));
    assert.equal(r.respuesta, REPETIDO);
    assert.deepEqual(await delBot(conv.id), [REPETIDO], 'un solo mensaje, sin el texto dos veces');
  });

  it('en la charla: el texto de la vuelta con herramientas no se manda, solo el final (sin repetir)', async () => {
    const { conv, mensajeId } = await nuevaCharla('+5492494668002');
    let vuelta = 0;
    bot._pruebasBot.simulador = () => {
      vuelta++;
      if (vuelta === 1) return { ...herramienta('registrar_datos', { ciudad: 'Tandil' }), content: REPETIDO };
      return { role: 'assistant', content: `${REPETIDO}\n\n${REPETIDO}` };
    };
    const r = await bot.atenderConBot({ workspaceId: bw.id, conversacionId: conv.id, mensajeId, espera: 0 });
    bot._pruebasBot.simulador = null;
    assert.equal(r.respondio, true, JSON.stringify(r));
    assert.deepEqual(await delBot(conv.id), [REPETIDO]);
  });

  it('en "Probar el agente": la misma respuesta, una sola vez', async () => {
    bot._pruebasBot.simulador = () => ({ role: 'assistant', content: `${REPETIDO}\n(visitor)\n${REPETIDO}` });
    const r = await bot.ensayarBot({ ws: bw.id, mensajes: [{ rol: 'cliente', texto: 'Hola' }] });
    bot._pruebasBot.simulador = null;
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.respuesta, REPETIDO);
  });
});

describe('Bot-3 · links a la página mal escritos', () => {
  it('corrige el link al más parecido, deja los demás y conserva ?fijo=1', () => {
    const base = 'https://app.example.com/reservar/estudio-sol';
    const v = [`${base}/limpieza-facial`, `${base}/corte-y-brushing`];
    assert.equal(bot.corregirLinksCon(`Sacalo acá: ${base}/lijpieza-facial.`, v, base), `Sacalo acá: ${base}/limpieza-facial.`);
    assert.equal(bot.corregirLinksCon(`Acá ${base}/cualquier-cosa-rara`, v, base), `Acá ${base}`);
    assert.equal(bot.corregirLinksCon(`Fijo: ${base}?fijo=1`, v, base), `Fijo: ${base}?fijo=1`);
    assert.equal(bot.corregirLinksCon('Mirá https://google.com', v, base), 'Mirá https://google.com');
  });
});
