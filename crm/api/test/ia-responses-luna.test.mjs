// Capa de IA · segunda prueba de Luna (30/09): nivel de razonamiento por
// modelo y por uso, y el camino por la Responses API para los modelos que
// solo aceptan herramientas con razonamiento por ahí (GPT-6 Luna y gpt-5.4-mini).
//  - La elección: "modelo:nivel" en IA_MODELO e IA_MODELOS_POR_USO.
//  - El cuerpo que se manda por cada API (con lugar para el razonamiento).
//  - La vuelta: la respuesta de la Responses API llega al CRM como un mensaje
//    de Chat Completions, y el razonamiento cifrado vuelve con los resultados.
//  - De punta a punta con chat() y un OpenAI de mentira (sin gastar).
process.env.IA_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const cfgIA = await import('../src/ia/config.js');
const openai = await import('../src/ia/openai.js');
const ia = await import('../src/services/ia.js');
const { evaluarCaso } = await import('../src/services/laboratorio.js');

const HERR = [ia.herramienta('turnos_libres', 'Busca horarios', { servicio: { type: 'string' } }, ['servicio'])];

describe('elección de modelo y razonamiento', () => {
  it('"modelo:nivel" en IA_MODELO y en IA_MODELOS_POR_USO', () => {
    const cfg = cfgIA.configIA({ IA_MODELO: 'gpt-6-luna:low', IA_MODELOS_POR_USO: 'asistente=gpt-5.4-mini,resumen=gpt-6-luna:medium,otro=complejo' });
    assert.equal(cfg.modelos.normal, 'gpt-6-luna', 'el nombre del modelo queda limpio (precios, registro)');
    assert.deepEqual(cfgIA.eleccionPara('bot_whatsapp', cfg), { modelo: 'gpt-6-luna', razonamiento: 'low' });
    assert.deepEqual(cfgIA.eleccionPara('asistente', cfg), { modelo: 'gpt-5.4-mini', razonamiento: null });
    assert.deepEqual(cfgIA.eleccionPara('resumen', cfg), { modelo: 'gpt-6-luna', razonamiento: 'medium' });
    assert.equal(cfgIA.eleccionPara('otro', cfg).modelo, cfgIA.MODELO_COMPLEJO_POR_DEFECTO);
    assert.equal(cfgIA.modeloPara('resumen', cfg), 'gpt-6-luna');
    // Visión usa el normal con su nivel
    assert.deepEqual(cfgIA.eleccionPara('pipo_adjunto', cfg, 'vision'), { modelo: 'gpt-6-luna', razonamiento: 'low' });
  });

  it('IA_RAZONAMIENTO da el nivel del modelo normal; sin nada, el de la tabla', () => {
    assert.equal(cfgIA.eleccionPara('x', cfgIA.configIA({ IA_MODELO: 'gpt-6-luna', IA_RAZONAMIENTO: 'medium' })).razonamiento, 'medium');
    const sinNada = cfgIA.eleccionPara('x', cfgIA.configIA({}));
    assert.equal(sinNada.modelo, cfgIA.MODELO_POR_DEFECTO);
    assert.equal(cfgIA.nivelDeRazonamiento(sinNada.modelo, sinNada.razonamiento), cfgIA.capacidadesDe(cfgIA.MODELO_POR_DEFECTO).razonamiento);
  });

  it('por defecto: Luna; detectar datos piensa low; con IA_MODELO=gpt-5.4-mini vuelve lo de antes', () => {
    assert.equal(cfgIA.MODELO_POR_DEFECTO, 'gpt-6-luna');
    const nada = cfgIA.configIA({});
    assert.deepEqual(cfgIA.eleccionPara('completar_solo', nada), { modelo: 'gpt-6-luna', razonamiento: 'low' });
    assert.deepEqual(cfgIA.eleccionPara('analizar_charla', nada), { modelo: 'gpt-6-luna', razonamiento: null });
    // Una variable manda sobre el nivel por uso
    assert.equal(cfgIA.eleccionPara('completar_solo', cfgIA.configIA({ IA_MODELO: 'gpt-6-luna:none' })).razonamiento, 'none');
    assert.equal(cfgIA.eleccionPara('completar_solo', cfgIA.configIA({ IA_MODELOS_POR_USO: 'completar_solo=normal:medium' })).razonamiento, 'medium');
    // Volver atrás: el agente y Pipo quedan exactamente como antes (none por Chat Completions)
    const antes = cfgIA.configIA({ IA_MODELO: 'gpt-5.4-mini' });
    const bot = cfgIA.eleccionPara('bot_whatsapp', antes);
    assert.equal(bot.modelo, 'gpt-5.4-mini');
    assert.equal(openai.pedidoTexto(bot.modelo, { mensajes: [{ role: 'user', content: 'hola' }], herramientas: HERR, razonamiento: bot.razonamiento }, antes).api, 'chat');
  });

  it('un nivel que el modelo no acepta no rompe la IA: se usa el de la tabla', () => {
    // Luna no acepta 'minimal' (400 de OpenAI, verificado el 30/09)
    assert.equal(cfgIA.nivelDeRazonamiento('gpt-6-luna', 'minimal'), 'none');
    assert.equal(cfgIA.nivelDeRazonamiento('gpt-6-luna', 'low'), 'low');
    assert.equal(cfgIA.nivelDeRazonamiento('gpt-4o-mini', 'low'), null, 'un modelo sin razonamiento no lo recibe');
  });

  it("sin nivel pedido, Luna piensa 'low' solo cuando hay herramientas; gpt-5.4-mini queda en 'none'", () => {
    assert.equal(cfgIA.nivelDeRazonamiento('gpt-6-luna', null, true), 'low');
    assert.equal(cfgIA.nivelDeRazonamiento('gpt-6-luna', null, false), 'none');
    assert.equal(cfgIA.nivelDeRazonamiento('gpt-6-luna', 'none', true), 'none', 'lo pedido manda');
    assert.equal(cfgIA.nivelDeRazonamiento('gpt-5.4-mini', null, true), 'none');
  });

  it('la API: herramientas con razonamiento van por Responses; lo demás, por Chat Completions', () => {
    const cfg = cfgIA.configIA({});
    assert.equal(cfgIA.apiPara('gpt-6-luna', 'low', true, cfg), 'responses');
    assert.equal(cfgIA.apiPara('gpt-5.4-mini', 'medium', true, cfg), 'responses');
    assert.equal(cfgIA.apiPara('gpt-6-luna', 'none', true, cfg), 'chat');
    assert.equal(cfgIA.apiPara('gpt-6-luna', 'low', false, cfg), 'chat', 'sin herramientas, Chat Completions acepta razonamiento');
    assert.equal(cfgIA.apiPara('gpt-4o-mini', null, true, cfg), 'chat');
    assert.equal(cfgIA.apiPara('gpt-6-luna', 'none', true, cfgIA.configIA({ IA_API: 'responses' })), 'responses', 'IA_API la fuerza (pruebas)');
  });
});

describe('el cuerpo del pedido', () => {
  const mensajes = [
    { role: 'system', content: 'Reglas' },
    { role: 'user', content: 'Quiero un turno' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'turnos_libres', arguments: '{"servicio":"Corte"}' } }] },
    { role: 'tool', tool_call_id: 'call_1', content: '{"ok":true}' },
    { role: 'user', content: [{ type: 'text', text: '¿Y esto?' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } }] },
  ];

  it('Chat Completions: reasoning_effort, lugar para razonar y sin temperature', () => {
    const c = openai.cuerpoTexto('gpt-6-luna', { mensajes, maxTokens: 600, json: true, razonamiento: 'low' });
    assert.equal(c.reasoning_effort, 'low');
    assert.equal(c.max_completion_tokens, 600 + cfgIA.RESERVA_RAZONAMIENTO.low);
    assert.equal('temperature' in c, false);
    assert.deepEqual(c.response_format, { type: 'json_object' });
    assert.equal(openai.cuerpoTexto('gpt-5.4-mini', { mensajes, maxTokens: 600 }).max_completion_tokens, 600, "con 'none' no se suma nada");
  });

  it('Responses API: entrada, herramientas planas, razonamiento cifrado y sin guardar', () => {
    const c = openai.cuerpoRespuestas('gpt-6-luna', { mensajes, herramientas: HERR, maxTokens: 400, json: true, razonamiento: 'medium' });
    assert.equal(c.store, false);
    assert.deepEqual(c.reasoning, { effort: 'medium' });
    assert.deepEqual(c.include, ['reasoning.encrypted_content']);
    assert.equal(c.max_output_tokens, 400 + cfgIA.RESERVA_RAZONAMIENTO.medium);
    assert.deepEqual(c.text, { format: { type: 'json_object' } });
    assert.deepEqual(c.tools[0], { type: 'function', name: 'turnos_libres', description: 'Busca horarios', parameters: HERR[0].function.parameters, strict: false });
    assert.equal(c.tool_choice, 'auto');
    assert.deepEqual(c.input[0], { role: 'system', content: 'Reglas' });
    assert.deepEqual(c.input[2], { type: 'function_call', call_id: 'call_1', name: 'turnos_libres', arguments: '{"servicio":"Corte"}' });
    assert.deepEqual(c.input[3], { type: 'function_call_output', call_id: 'call_1', output: '{"ok":true}' });
    assert.deepEqual(c.input[4].content, [{ type: 'input_text', text: '¿Y esto?' }, { type: 'input_image', image_url: 'data:image/png;base64,AAA' }]);
    assert.equal('messages' in c || 'max_completion_tokens' in c || 'reasoning_effort' in c, false);
  });

  it('pedidoTexto elige la API sola según la tabla', () => {
    const cfg = cfgIA.configIA({});
    assert.equal(openai.pedidoTexto('gpt-6-luna', { mensajes, herramientas: HERR, razonamiento: 'low' }, cfg).ruta, '/responses');
    const lunaConHerramientas = openai.pedidoTexto('gpt-6-luna', { mensajes, herramientas: HERR }, cfg);
    assert.deepEqual([lunaConHerramientas.ruta, lunaConHerramientas.razonamiento], ['/responses', 'low'], "Luna con herramientas, sin nivel pedido: 'low' por Responses");
    assert.equal(openai.pedidoTexto('gpt-6-luna', { mensajes, herramientas: HERR, razonamiento: 'none' }, cfg).ruta, '/chat/completions');
    const lunaSinHerramientas = openai.pedidoTexto('gpt-6-luna', { mensajes }, cfg);
    assert.deepEqual([lunaSinHerramientas.ruta, lunaSinHerramientas.razonamiento], ['/chat/completions', 'none']);
    // Forzado a Chat Completions con herramientas: baja a 'none' (con otro nivel OpenAI da 400)
    const forzado = openai.pedidoTexto('gpt-6-luna', { mensajes, herramientas: HERR, razonamiento: 'medium' }, cfgIA.configIA({ IA_API: 'chat' }));
    assert.deepEqual([forzado.ruta, forzado.cuerpo.reasoning_effort], ['/chat/completions', 'none']);
    assert.equal(openai.pedidoTexto('gpt-5.4-mini', { mensajes, herramientas: HERR, razonamiento: 'low' }, cfg).api, 'responses');
  });
});

describe('la vuelta desde la Responses API', () => {
  const RAZ = { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'cifrado' };

  it('la respuesta final llega como un mensaje de Chat Completions, sin el comentario previo', () => {
    const msg = openai.mensajeDeRespuestas({
      output: [
        RAZ,
        { type: 'message', role: 'assistant', phase: 'commentary', content: [{ type: 'output_text', text: 'Busco horarios…' }] },
        { type: 'message', role: 'assistant', phase: 'final_answer', content: [{ type: 'output_text', text: 'Tengo el jueves a las 19.' }] },
      ],
    });
    assert.deepEqual(msg, { role: 'assistant', content: 'Tengo el jueves a las 19.' });
  });

  it('las herramientas llegan como tool_calls y el razonamiento vuelve con el resultado', () => {
    const fc = { type: 'function_call', id: 'fc_9', call_id: 'call_9', name: 'turnos_libres', arguments: '{"servicio":"Corte"}' };
    const msg = openai.mensajeDeRespuestas({ output: [RAZ, fc] });
    assert.equal(msg.content, null);
    assert.deepEqual(msg.tool_calls, [{ id: 'call_9', type: 'function', function: { name: 'turnos_libres', arguments: '{"servicio":"Corte"}' } }]);
    // El CRM arma el historial como siempre; la capa devuelve el razonamiento tal cual
    const entrada = openai.aEntradaRespuestas([{ role: 'user', content: 'hola' }, { role: 'assistant', content: null, tool_calls: msg.tool_calls }, { role: 'tool', tool_call_id: 'call_9', content: '{"ok":true}' }]);
    assert.deepEqual(entrada.slice(1), [RAZ, fc, { type: 'function_call_output', call_id: 'call_9', output: '{"ok":true}' }]);
  });

  it('el consumo cuenta el razonamiento (va dentro de la salida) y lo cortado se detecta', () => {
    assert.deepEqual(openai.consumoDeTexto({ usage: { input_tokens: 1000, output_tokens: 90, input_tokens_details: { cached_tokens: 800 }, output_tokens_details: { reasoning_tokens: 40 } } }), { entrada: 1000, salida: 90, cacheada: 800, escrita: 0, razonamiento: 40 });
    assert.deepEqual(openai.consumoDeTexto({ usage: { prompt_tokens: 10, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 0 } } }), { entrada: 10, salida: 5, cacheada: 0, escrita: 0, razonamiento: 0 });
    assert.equal(openai.cortada({ status: 'incomplete' }), true);
    assert.equal(openai.cortada({ choices: [{ finish_reason: 'length' }] }), true);
    assert.equal(openai.cortada({ status: 'completed' }), false);
  });

  it('la reserva del cupo cuenta el lugar para razonar', () => {
    const m = [{ role: 'user', content: 'hola' }];
    assert.ok(ia.costoMaximo(m, null, 600, 'gpt-6-luna', 'medium') > ia.costoMaximo(m, null, 600, 'gpt-6-luna', 'none'));
  });
});

describe('Laboratorio: pedir el servicio antes de buscar horarios no es un error', () => {
  it('"¿Qué servicio querés?" queda bien; no ofrecer nada ni preguntar, mal', () => {
    const turno = { espera: ['turno'] };
    assert.equal(evaluarCaso(turno, [{ respuesta: '¡Hola! Soy el asistente de Estudio Sol. ¿Qué servicio querés hacerte?', haria: [] }]).veredicto, 'bien');
    assert.equal(evaluarCaso(turno, [{ respuesta: '¿Qué día te queda cómodo para Yoga?', haria: [] }]).veredicto, 'bien');
    assert.equal(evaluarCaso(turno, [{ respuesta: 'Tengo el jueves a las 19.', haria: [{ herramienta: 'turnos_libres' }] }]).veredicto, 'bien');
    assert.equal(evaluarCaso(turno, [{ respuesta: 'Ya le aviso al equipo.', haria: [] }]).veredicto, 'mal');
    assert.equal(evaluarCaso(turno, [{ respuesta: '¿Cómo te llamás?', haria: [] }]).veredicto, 'mal');
  });
});

describe('de punta a punta con chat() (OpenAI de mentira)', () => {
  let casa;
  const vistos = [];
  const fetchOriginal = globalThis.fetch;
  before(async () => {
    casa = await createWorkspace({ name: 'Responses Luna', extra: { ai_features_enabled: true, config: { ia: { tope_usd_mes: 10 } } } });
  });
  after(async () => {
    globalThis.fetch = fetchOriginal;
    await cleanup();
    await stopApi();
  });

  it('Luna con razonamiento y herramientas va por Responses; el CRM recibe tool_calls y el gasto queda anotado', async () => {
    const respuestas = [
      { status: 'completed', output: [{ type: 'reasoning', id: 'rs_a', summary: [], encrypted_content: 'x' }, { type: 'function_call', id: 'fc_a', call_id: 'call_a', name: 'turnos_libres', arguments: '{"servicio":"Corte"}' }], usage: { input_tokens: 1500, output_tokens: 60, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 40 } } },
      { status: 'completed', output: [{ type: 'message', role: 'assistant', phase: 'final_answer', content: [{ type: 'output_text', text: 'Tengo el jueves a las 19 con Sofi. ¿Te sirve?' }] }], usage: { input_tokens: 1700, output_tokens: 30, input_tokens_details: { cached_tokens: 1400 }, output_tokens_details: { reasoning_tokens: 10 } } },
    ];
    globalThis.fetch = async (url, opts) => {
      if (!String(url).startsWith('https://api.openai.com/')) return fetchOriginal(url, opts);
      vistos.push({ url: String(url), cuerpo: JSON.parse(opts.body) });
      return new Response(JSON.stringify(respuestas.shift()), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const antes = { modo: process.env.IA_MODE, modelo: process.env.IA_MODELO, clave: process.env.OPENAI_API_KEY };
    delete process.env.IA_MODE;
    process.env.IA_MODELO = 'gpt-6-luna:low';
    process.env.OPENAI_API_KEY = 'sk-prueba';
    try {
      const conv = [{ role: 'system', content: 'Reglas' }, { role: 'user', content: 'Quiero un corte' }];
      const m1 = await ia.chat({ workspaceId: casa.id, uso: 'bot_responses_prueba', canal: 'whatsapp', mensajes: conv, herramientas: HERR });
      assert.equal(m1.tool_calls[0].function.name, 'turnos_libres');
      conv.push({ role: 'assistant', content: m1.content ?? null, tool_calls: m1.tool_calls });
      conv.push({ role: 'tool', tool_call_id: m1.tool_calls[0].id, content: '{"ok":true,"horarios":["jueves 19:00"]}' });
      const m2 = await ia.chat({ workspaceId: casa.id, uso: 'bot_responses_prueba', canal: 'whatsapp', mensajes: conv, herramientas: HERR });
      assert.equal(m2.content, 'Tengo el jueves a las 19 con Sofi. ¿Te sirve?');
      assert.equal(m2.tool_calls, undefined);
    } finally {
      for (const [k, v] of [['IA_MODE', antes.modo], ['IA_MODELO', antes.modelo], ['OPENAI_API_KEY', antes.clave]]) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      globalThis.fetch = fetchOriginal;
    }
    assert.equal(vistos.length, 2);
    assert.ok(vistos.every((v) => v.url.endsWith('/v1/responses')));
    assert.deepEqual(vistos[0].cuerpo.reasoning, { effort: 'low' });
    // La segunda vuelta devuelve el razonamiento y la llamada tal cual, con el resultado
    assert.deepEqual(vistos[1].cuerpo.input.slice(2).map((i) => i.type), ['reasoning', 'function_call', 'function_call_output']);
    const { data: filas } = await db.from('agent_runs').select('model, input_tokens, output_tokens, cached_tokens, estimated_cost_usd, success').eq('workspace_id', casa.id).eq('use_case', 'bot_responses_prueba').order('created_at');
    assert.equal(filas.length, 2);
    assert.deepEqual(filas.map((f) => [f.model, f.input_tokens, f.output_tokens, f.cached_tokens, f.success]), [['gpt-6-luna', 1500, 60, 0, true], ['gpt-6-luna', 1700, 30, 1400, true]]);
    assert.ok(Math.abs(Number(filas[1].estimated_cost_usd) - ia.costo('gpt-6-luna', 1700, 30, 1400)) < 1e-9);
    const { data: ev } = await db.from('usage_events').select('metadata').eq('workspace_id', casa.id).eq('event_type', 'ia_bot_responses_prueba').order('created_at');
    assert.deepEqual(ev.map((e) => [e.metadata.api, e.metadata.nivel, e.metadata.razonamiento]), [['responses', 'low', 40], ['responses', 'low', 10]]);
  });

  it('en modo simulado, el registro de pedidos muestra la API y el cuerpo que saldrían', async () => {
    process.env.IA_MODELO = 'gpt-5.4-mini:low';
    try {
      await ia.chat({ workspaceId: casa.id, uso: 'sim_responses', canal: null, mensajes: [{ role: 'user', content: 'hola' }], herramientas: HERR });
      const p = ia._pedidosIA().at(-1);
      assert.equal(p.api, 'responses');
      assert.deepEqual(p.cuerpo.reasoning, { effort: 'low' });
      await ia.chat({ workspaceId: casa.id, uso: 'sim_responses', canal: null, mensajes: [{ role: 'user', content: 'hola' }] });
      assert.equal(ia._pedidosIA().at(-1).api, 'chat', 'sin herramientas va por Chat Completions');
    } finally {
      delete process.env.IA_MODELO;
    }
  });
});
