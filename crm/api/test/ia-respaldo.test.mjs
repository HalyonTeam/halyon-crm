// El modelo de respaldo (Maxi, 06/10): si el modelo elegido llega al límite
// de la cuenta de OpenAI, contesta al instante el de respaldo (gpt-5.4-mini).
// OpenAI se simula interceptando solo sus pedidos (la base sigue de verdad).
process.env.OPENAI_API_KEY = 'clave-de-prueba';
delete process.env.IA_MODE;
delete process.env.IA_MODELO_RESPALDO;

import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { db } from './helpers.mjs';

const { chat } = await import('../src/services/ia.js');
const { modeloDeRespaldo } = await import('../src/ia/config.js');

const original = globalThis.fetch;
const pedidos = [];
function simularOpenAI(responder) {
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.openai.com')) {
      const cuerpo = JSON.parse(init.body);
      pedidos.push(cuerpo.model);
      return responder(cuerpo);
    }
    return original(url, init);
  };
}
const ok = (texto) => new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: texto } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200, headers: { 'content-type': 'application/json' } });
const limite = () => new Response(JSON.stringify({ error: { message: 'Rate limit reached for gpt-6-luna on tokens per day (TPD)', code: 'rate_limit_exceeded' } }), { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '30' } });

after(async () => {
  globalThis.fetch = original;
  await db.from('agent_runs').delete().eq('use_case', 'prueba_respaldo');
});

describe('IA: modelo de respaldo', () => {
  it('por defecto es gpt-5.4-mini; "no" lo apaga', () => {
    assert.equal(modeloDeRespaldo({}), 'gpt-5.4-mini');
    assert.equal(modeloDeRespaldo({ IA_MODELO_RESPALDO: 'no' }), null);
    assert.equal(modeloDeRespaldo({ IA_MODELO_RESPALDO: 'gpt-5.4-nano' }), 'gpt-5.4-nano');
  });

  it('al límite, contesta el de respaldo al instante (sin esperar los 30 s)', async () => {
    pedidos.length = 0;
    simularOpenAI((c) => (c.model === 'gpt-5.4-mini' ? ok('Hola desde el respaldo') : limite()));
    const t0 = Date.now();
    const m = await chat({ workspaceId: null, uso: 'prueba_respaldo', mensajes: [{ role: 'user', content: 'hola' }], modelo: 'gpt-6-luna' });
    assert.equal(m.content, 'Hola desde el respaldo');
    assert.deepEqual(pedidos, ['gpt-6-luna', 'gpt-5.4-mini']);
    assert.ok(Date.now() - t0 < 5000, 'no esperó lo que pedía OpenAI');
  });

  it('sin límite, el de siempre', async () => {
    pedidos.length = 0;
    simularOpenAI(() => ok('Hola'));
    const m = await chat({ workspaceId: null, uso: 'prueba_respaldo', mensajes: [{ role: 'user', content: 'hola' }], modelo: 'gpt-6-luna' });
    assert.equal(m.content, 'Hola');
    assert.deepEqual(pedidos, ['gpt-6-luna']);
  });
});
