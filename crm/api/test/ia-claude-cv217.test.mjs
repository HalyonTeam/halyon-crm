// CV-217 (13/10) · Claude como segunda IA de texto: se traduce ida y vuelta
// al formato de siempre, se cobra con sus precios, el Super Admin elige cuál
// contesta primero y, si la principal falla, contesta la otra sola.
// OpenAI se simula interceptando sus pedidos y Claude con un cliente falso
// (la base sigue de verdad; nunca se escribe el ajuste general de la IA).
import { randomBytes } from 'node:crypto';
process.env.OPENAI_API_KEY = 'clave-de-prueba';
process.env.ANTHROPIC_API_KEY = 'clave-de-prueba';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.ZERNIO_MODE = 'simulado';
delete process.env.IA_MODE;
delete process.env.IA_MODELO_RESPALDO;
delete process.env.IA_PROVEEDOR_TEXTO;

import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { chat, _usarProveedorDeTexto } = await import('../src/services/ia.js');
const { aMensajesClaude, deRespuestaClaude, _usarClaudeDePrueba } = await import('../src/ia/anthropic.js');
const { configIA, costoPorTokens, eleccionDelProveedor } = await import('../src/ia/config.js');

const USO = 'prueba_cv217';
const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };

// ─── OpenAI y Claude de mentira ─────────────────────────────────────────────
const original = globalThis.fetch;
const aOpenAI = [];
function simularOpenAI(responder) {
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.openai.com')) {
      const cuerpo = JSON.parse(init.body);
      aOpenAI.push(cuerpo.model);
      return responder(cuerpo);
    }
    return original(url, init);
  };
}
const respuesta = (status, cuerpo, headers = {}) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json', ...headers } });
const okOpenAI = (texto) => respuesta(200, { choices: [{ message: { role: 'assistant', content: texto } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
const caidaOpenAI = () => respuesta(503, { error: { message: 'Servicio caído' } }, { 'retry-after': '0' });
const limiteOpenAI = () => respuesta(429, { error: { message: 'Rate limit reached', code: 'rate_limit_exceeded' } }, { 'retry-after': '0' });

const aClaude = [];
function simularClaude(responder) {
  _usarClaudeDePrueba({
    messages: {
      create: async (cuerpo, opciones) => {
        aClaude.push({ cuerpo, opciones });
        return responder(cuerpo);
      },
    },
  });
}
const okClaude = (content, usage = { input_tokens: 100, output_tokens: 20 }) => ({ id: 'msg_x', type: 'message', role: 'assistant', content, stop_reason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage });
const errorClaude = (status, tipo) => Anthropic.APIError.generate(status, { type: 'error', error: { type: tipo, message: `${tipo} de prueba` } }, `${tipo} de prueba`, new Headers());

const hola = [{ role: 'user', content: 'hola' }];
let casa;
const ultimoRun = async () => (await db.from('agent_runs').select('provider, model, input_tokens, output_tokens, cached_tokens, estimated_cost_usd, success').eq('workspace_id', casa.id).eq('use_case', USO).order('created_at', { ascending: false }).limit(1).single()).data;

before(async () => {
  casa = await createWorkspace({ name: 'Casa IA CV217', extra: { ai_features_enabled: true, config: { ia: { tope_usd_mes: 5 } } } });
});

beforeEach(() => {
  aOpenAI.length = 0;
  aClaude.length = 0;
  _usarProveedorDeTexto('');
  process.env.ANTHROPIC_API_KEY = 'clave-de-prueba';
});

after(async () => {
  globalThis.fetch = original;
  _usarClaudeDePrueba(null);
  _usarProveedorDeTexto(null);
  await db.from('usage_events').delete().eq('workspace_id', casa.id);
  await db.from('agent_runs').delete().eq('workspace_id', casa.id);
  await cleanup();
  await stopApi();
});

describe('CV-217 · la traducción al formato de Claude', () => {
  it('el sistema va aparte; las herramientas usadas y sus resultados quedan en bloques; nunca arranca con la IA', () => {
    const { system, messages } = aMensajesClaude(
      [
        { role: 'system', content: 'Sos el agente de Pelu.' },
        { role: 'system', content: 'Hoy es lunes.' },
        { role: 'assistant', content: '¡Hola! ¿En qué te ayudo?' },
        { role: 'user', content: 'Quiero un turno y saber el precio' },
        { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: 'ver_turnos', arguments: '{"dia":"2026-10-14"}' } }, { id: 't2', type: 'function', function: { name: 'ver_precio', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 't1', content: '10:00 y 11:00' },
        { role: 'tool', tool_call_id: 't2', content: '$9.000' },
        { role: 'system', content: 'Ya no podés usar herramientas.' },
      ],
      { json: true },
    );
    assert.match(system, /^Sos el agente de Pelu\.\n\nHoy es lunes\./);
    assert.match(system, /solo con un objeto JSON/);
    assert.deepEqual(messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant', 'user']);
    assert.equal(messages[0].content[0].text, '(Comienzo de la charla)');
    assert.deepEqual(messages[3].content.map((b) => [b.type, b.id, b.name, b.input]), [
      ['tool_use', 't1', 'ver_turnos', { dia: '2026-10-14' }],
      ['tool_use', 't2', 'ver_precio', {}],
    ]);
    // Los dos resultados en un solo mensaje, y el aviso del sistema al final del mismo turno
    assert.deepEqual(messages[4].content.map((b) => b.type), ['tool_result', 'tool_result', 'text']);
    assert.deepEqual(messages[4].content.slice(0, 2).map((b) => [b.tool_use_id, b.content]), [['t1', '10:00 y 11:00'], ['t2', '$9.000']]);
    assert.match(messages[4].content[2].text, /Ya no podés usar herramientas/);
  });

  it('las fotos van como imagen (en base64 o por link)', () => {
    const { messages } = aMensajesClaude([{ role: 'user', content: [{ type: 'text', text: '¿Qué es?' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }, { type: 'image_url', image_url: { url: 'https://x.test/a.jpg' } }] }]);
    assert.deepEqual(messages[0].content.slice(1), [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
      { type: 'image', source: { type: 'url', url: 'https://x.test/a.jpg' } },
    ]);
  });

  it('la respuesta vuelve como siempre: texto, herramientas y el consumo con el caché adentro', () => {
    const r = deRespuestaClaude({
      content: [{ type: 'thinking', thinking: '...' }, { type: 'text', text: 'Te busco los turnos' }, { type: 'tool_use', id: 'tu_1', name: 'ver_turnos', input: { dia: 'hoy' } }],
      stop_reason: 'tool_use',
      usage: { input_tokens: 50, output_tokens: 30, cache_read_input_tokens: 900, cache_creation_input_tokens: 100 },
    });
    assert.equal(r.mensaje.content, 'Te busco los turnos');
    assert.deepEqual(r.mensaje.tool_calls, [{ id: 'tu_1', type: 'function', function: { name: 'ver_turnos', arguments: '{"dia":"hoy"}' } }]);
    assert.deepEqual(r.consumo, { entrada: 1050, salida: 30, cacheada: 900, escrita: 100 });
    assert.equal(r.cortada, false);
    assert.equal(deRespuestaClaude({ content: [{ type: 'text', text: '```json\n{"a":1}\n```' }], stop_reason: 'end_turn' }, { json: true }).mensaje.content, '{"a":1}');
    assert.equal(deRespuestaClaude({ content: [], stop_reason: 'max_tokens' }).cortada, true);
    assert.equal(deRespuestaClaude({ content: [], stop_reason: 'refusal' }).rechazo, true);
  });
});

describe('CV-217 · modelos y precios de Claude', () => {
  it('lo complejo va al modelo grande; lo demás, al rápido; un modelo de Claude pedido con OpenAI vuelve al de OpenAI', () => {
    const cfg = configIA({});
    assert.equal(eleccionDelProveedor('anthropic', { modelo: cfg.modelos.complejo }, cfg).modelo, 'claude-sonnet-5-5');
    assert.equal(eleccionDelProveedor('anthropic', { modelo: cfg.modelos.normal }, cfg).modelo, 'claude-haiku-5-5');
    assert.equal(eleccionDelProveedor('openai', { modelo: 'claude-haiku-5-5' }, cfg).modelo, cfg.modelos.normal);
    assert.equal(eleccionDelProveedor('openai', { modelo: cfg.modelos.complejo }, cfg).modelo, cfg.modelos.complejo);
  });

  it('se cobra con sus precios, el caché leído más barato y el escrito más caro', () => {
    assert.equal(Number(costoPorTokens('claude-haiku-5-5', 1e6, 1e6).toFixed(6)), 0.6);
    // 1M de entrada: 500 mil leídos del caché, 100 mil escritos y 400 mil normales
    assert.equal(Number(costoPorTokens('claude-haiku-5-5', 1e6, 0, 500_000, 100_000).toFixed(6)), 0.0575);
    assert.equal(Number(costoPorTokens('claude-sonnet-5-5', 1e6, 1e6).toFixed(6)), 12);
  });
});

describe('CV-217 · una IA principal y la otra de respaldo', () => {
  it('con OpenAI de principal, si se cae, contesta Claude y queda anotado como Claude', async () => {
    simularOpenAI(() => caidaOpenAI());
    simularClaude(() => okClaude([{ type: 'text', text: 'Hola desde Claude' }], { input_tokens: 40, output_tokens: 12, cache_read_input_tokens: 60 }));
    const m = await chat({ workspaceId: casa.id, uso: USO, mensajes: hola });
    assert.equal(m.content, 'Hola desde Claude');
    assert.ok(aOpenAI.length >= 1);
    assert.equal(aClaude.length, 1);
    assert.equal(aClaude[0].cuerpo.model, 'claude-haiku-5-5');
    assert.deepEqual(aClaude[0].cuerpo.output_config, { effort: 'low' });
    const run = await ultimoRun();
    assert.deepEqual([run.provider, run.model, run.input_tokens, run.output_tokens, run.cached_tokens, run.success], ['anthropic', 'claude-haiku-5-5', 100, 12, 60, true]);
  });

  it('con Claude de principal contesta Claude (con las herramientas traducidas) y OpenAI no se usa', async () => {
    _usarProveedorDeTexto('anthropic');
    simularOpenAI(() => okOpenAI('no debería'));
    simularClaude(() => okClaude([{ type: 'tool_use', id: 'tu_9', name: 'buscar_producto', input: { texto: 'focaccia' } }]));
    const herramientas = [{ type: 'function', function: { name: 'buscar_producto', description: 'Busca en el catálogo', parameters: { type: 'object', properties: { texto: { type: 'string' } } } } }];
    const m = await chat({ workspaceId: casa.id, uso: USO, mensajes: [{ role: 'system', content: 'Sos el agente.' }, ...hola], herramientas });
    assert.deepEqual(m.tool_calls, [{ id: 'tu_9', type: 'function', function: { name: 'buscar_producto', arguments: '{"texto":"focaccia"}' } }]);
    assert.equal(aOpenAI.length, 0);
    assert.equal(aClaude[0].cuerpo.system, 'Sos el agente.');
    assert.deepEqual(aClaude[0].cuerpo.tools, [{ name: 'buscar_producto', description: 'Busca en el catálogo', input_schema: herramientas[0].function.parameters }]);
    assert.equal((await ultimoRun()).provider, 'anthropic');
  });

  it('con Claude de principal saturado, contesta OpenAI', async () => {
    _usarProveedorDeTexto('anthropic');
    simularOpenAI(() => okOpenAI('Hola desde OpenAI'));
    simularClaude(() => {
      throw errorClaude(429, 'rate_limit_error');
    });
    const m = await chat({ workspaceId: casa.id, uso: USO, mensajes: hola });
    assert.equal(m.content, 'Hola desde OpenAI');
    assert.equal(aClaude.length, 1);
    assert.equal(aOpenAI.length, 1);
    assert.equal((await ultimoRun()).provider, 'openai');
  });

  it('Claude elegido pero sin su clave: contesta OpenAI sin intentar Claude', async () => {
    _usarProveedorDeTexto('anthropic');
    delete process.env.ANTHROPIC_API_KEY;
    simularOpenAI(() => okOpenAI('Hola'));
    simularClaude(() => okClaude([{ type: 'text', text: 'no debería' }]));
    const m = await chat({ workspaceId: casa.id, uso: USO, mensajes: hola });
    assert.equal(m.content, 'Hola');
    assert.equal(aClaude.length, 0);
  });

  it('un pedido mal armado (400) no pasa a la otra IA; si las dos están saturadas, el aviso claro de siempre', async () => {
    _usarProveedorDeTexto('anthropic');
    simularOpenAI(() => okOpenAI('no debería'));
    simularClaude(() => {
      throw errorClaude(400, 'invalid_request_error');
    });
    await assert.rejects(chat({ workspaceId: casa.id, uso: USO, mensajes: hola }), /Claude 400/);
    assert.equal(aOpenAI.length, 0);

    _usarProveedorDeTexto('openai');
    aClaude.length = 0;
    aOpenAI.length = 0;
    simularOpenAI(() => limiteOpenAI());
    simularClaude(() => {
      throw errorClaude(429, 'rate_limit_error');
    });
    await assert.rejects(chat({ workspaceId: casa.id, uso: USO, mensajes: hola }), (e) => e.code === 'IA_SATURADA');
    // OpenAI con su modelo de respaldo, después Claude
    assert.deepEqual(aOpenAI, [configIA().modelos.normal, 'gpt-5.4-mini']);
    assert.equal(aClaude.length, 1);
  });
});

describe('CV-217 · el interruptor del Super Admin', () => {
  it('se ve qué IA está conectada (sin las claves); solo el Super Admin cambia; Claude sin clave no se puede elegir', async () => {
    _usarProveedorDeTexto(null);
    const comun = await createWorkspace({ name: 'Común CV217' });
    const g = await call('GET', '/api/super/ia', { as: maxi });
    assert.equal(g.status, 200, JSON.stringify(g.body));
    assert.equal(g.body.openai.conectada, true);
    assert.equal(g.body.anthropic.conectada, true);
    assert.equal(g.body.anthropic.modelo, 'claude-haiku-5-5');
    assert.ok(!JSON.stringify(g.body).includes('clave-de-prueba'), 'nunca se muestran las claves');
    assert.equal((await call('GET', '/api/super/ia', { as: comun.users[0] })).status, 403);
    assert.equal((await call('PUT', '/api/super/ia', { as: comun.users[0], body: { principal: 'anthropic' } })).status, 403);
    assert.equal((await call('PUT', '/api/super/ia', { as: maxi, body: { principal: 'gemini' } })).status, 400);
    delete process.env.ANTHROPIC_API_KEY;
    const sin = await call('PUT', '/api/super/ia', { as: maxi, body: { principal: 'anthropic' } });
    assert.equal(sin.status, 409);
    assert.equal(sin.body.code, 'ia_sin_clave');
  });
});
