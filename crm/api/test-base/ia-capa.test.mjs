// Capa de IA (B6, Bloque 18 B): proveedor y modelo por variable, parámetros
// según lo que acepta cada modelo (GPT-6 Luna sin temperature), precios,
// recorte de lo que se manda, límites por minuto y de tamaño, la barra de uso
// (quién ve dólares) y las reglas de la base (reserva con persona y créditos).
// Sin claves ni base real: corren en el CI.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capacidadesDe, configIA, leerModelosPorUso, MODELO_POR_DEFECTO, MODELOS, modeloPara } from '../src/ia/config.js';
import { cuerpoTexto, consumoDeTexto, encabezados } from '../src/ia/openai.js';
import { AVISO_POR_MINUTO, limitePersonaIA, prepararMensajes, revisarArchivo } from '../src/ia/proteccion.js';
import { resumenUso, vuelveEl } from '../src/ia/uso.js';
import { baseDescartable } from './base.mjs';

const SRC = fileURLToPath(new URL('../src', import.meta.url));
const archivos = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? archivos(join(dir, f)) : f.endsWith('.js') ? [join(dir, f)] : []));
const sinComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('proveedor y modelo por variable', () => {
  it('sin variables: OpenAI para texto, visión, transcripción y voz; imagen sin proveedor', () => {
    const c = configIA({});
    assert.deepEqual(c.proveedores, { texto: 'openai', vision: 'openai', transcripcion: 'openai', voz: 'openai', imagen: 'ninguno' });
    assert.equal(c.modelos.normal, MODELO_POR_DEFECTO);
    assert.equal(c.modelos.vision, MODELO_POR_DEFECTO, 'la visión usa el normal si no se elige otro');
    assert.equal(c.modelos.transcripcion, 'gpt-4o-mini-transcribe');
    assert.equal(c.modelos.voz, 'gpt-4o-mini-tts');
  });

  it('IA_MODELO manda; OPENAI_MODEL (el nombre viejo) sigue andando', () => {
    assert.equal(configIA({ OPENAI_MODEL: 'gpt-6-luna' }).modelos.normal, 'gpt-6-luna');
    assert.equal(configIA({ IA_MODELO: 'gpt-5.4-nano', OPENAI_MODEL: 'gpt-6-luna' }).modelos.normal, 'gpt-5.4-nano');
    assert.equal(configIA({ OPENAI_MODELO_TRANSCRIPCION: 'gpt-4o-transcribe' }).modelos.transcripcion, 'gpt-4o-transcribe');
  });

  it('modelo normal, complejo y por uso', () => {
    const c = configIA({ IA_MODELO: 'gpt-6-luna', IA_MODELO_COMPLEJO: 'gpt-5.4', IA_MODELOS_POR_USO: 'ponerme_al_dia=complejo, bot_tema=gpt-5.4-nano,asistente=normal,MAL USO=x' });
    assert.equal(modeloPara('bot_whatsapp', c), 'gpt-6-luna');
    assert.equal(modeloPara('ponerme_al_dia', c), 'gpt-5.4');
    assert.equal(modeloPara('bot_tema', c), 'gpt-5.4-nano');
    assert.equal(modeloPara('asistente', c), 'gpt-6-luna');
    assert.deepEqual(leerModelosPorUso('a=b,,=c,d='), { a: 'b' });
  });

  it('los proveedores se cambian por variable', () => {
    const c = configIA({ IA_PROVEEDOR_TEXTO: 'otro', IA_PROVEEDOR_IMAGEN: 'google' });
    assert.equal(c.proveedores.texto, 'otro');
    assert.equal(c.proveedores.imagen, 'google');
  });

  it('fuera de la configuración de la capa no se escriben nombres de modelos', () => {
    const con = archivos(SRC)
      .filter((f) => !f.endsWith(join('ia', 'config.js')))
      .filter((f) => /['"`](gpt-[0-9][\w.-]*|o[1-9]-[\w-]+|whisper-1|tts-1)['"`]/.test(sinComentarios(readFileSync(f, 'utf8'))))
      .map((f) => f.slice(SRC.length + 1));
    assert.deepEqual(con, []);
  });
});

describe('parámetros según lo que acepta el modelo', () => {
  const herramientas = [{ type: 'function', function: { name: 'x', parameters: { type: 'object', properties: {} } } }];
  const mensajes = [{ role: 'user', content: 'hola' }];

  it('GPT-6 Luna: sin razonamiento y SIN temperature (la rechaza con 400), con herramientas y JSON', () => {
    const c = cuerpoTexto('gpt-6-luna', { mensajes, herramientas, maxTokens: 300, json: true });
    assert.equal(c.model, 'gpt-6-luna');
    assert.equal(c.reasoning_effort, 'none', 'en Chat Completions las herramientas solo andan con none (con razonamiento va por la Responses API)');
    assert.equal('temperature' in c, false);
    assert.equal(c.max_completion_tokens, 300);
    assert.equal(c.tools.length, 1);
    assert.equal(c.parallel_tool_calls, true);
    assert.deepEqual(c.response_format, { type: 'json_object' });
  });

  it('gpt-5.4-mini igual que antes: sin razonamiento y sin temperature', () => {
    const c = cuerpoTexto('gpt-5.4-mini', { mensajes });
    assert.equal(c.reasoning_effort, 'none');
    assert.equal('temperature' in c, false);
    assert.equal('tools' in c, false);
    assert.equal('response_format' in c, false);
  });

  it('un modelo sin razonamiento (gpt-4o-mini) recibe temperature y no reasoning_effort', () => {
    const c = cuerpoTexto('gpt-4o-mini', { mensajes });
    assert.equal(c.temperature, 0.4);
    assert.equal('reasoning_effort' in c, false);
  });

  it('un modelo desconocido no recibe nada que pueda rechazar', () => {
    const c = cuerpoTexto('gpt-7-nuevo', { mensajes });
    assert.equal('temperature' in c, false);
    assert.equal('reasoning_effort' in c, false);
    assert.equal(capacidadesDe('gpt-7-nuevo').desconocido, true);
  });

  it('lee el consumo con la parte en caché', () => {
    assert.deepEqual(consumoDeTexto({ usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 64 } } }), { entrada: 100, salida: 20, cacheada: 64, escrita: 0, razonamiento: 0 });
    assert.deepEqual(consumoDeTexto({}), { entrada: 0, salida: 0, cacheada: 0, escrita: 0, razonamiento: 0 });
  });
});

describe('proyecto de OpenAI (IA3)', () => {
  it('con OPENAI_PROJECT se cobra a ese proyecto; sin la variable, solo la clave', () => {
    assert.deepEqual(encabezados('k', {}), { Authorization: 'Bearer k' });
    assert.deepEqual(encabezados('k', { OPENAI_PROJECT: 'proj_crm', OPENAI_ORGANIZATION: 'org_h' }), { Authorization: 'Bearer k', 'OpenAI-Project': 'proj_crm', 'OpenAI-Organization': 'org_h' });
  });
  it('el tope general del mes está apagado si no se pone', () => {
    assert.equal(configIA({}).limites.topeGlobalMes, null);
    assert.equal(configIA({ IA_TOPE_GLOBAL_USD_MES: '150' }).limites.topeGlobalMes, 150);
  });
});

describe('precios de la tabla', () => {
  it('GPT-6 Luna: 0,10 de entrada, 0,01 cacheado, 0,50 de salida (verificado el 29/09) y 0,125 la escritura en caché (1,25 veces la entrada, 03/10)', () => {
    assert.deepEqual(MODELOS['gpt-6-luna'].precio, [0.1, 0.01, 0.5, 0.125]);
  });
  it('gpt-5.4-mini sigue a 0,75 / 0,075 / 4,50', () => {
    assert.deepEqual(MODELOS['gpt-5.4-mini'].precio, [0.75, 0.075, 4.5]);
  });
  it('transcripción y voz con su precio por minuto', () => {
    assert.equal(MODELOS['gpt-4o-mini-transcribe'].porMinuto, 0.003);
    assert.equal(MODELOS['gpt-4o-mini-tts'].porMinuto, 0.015);
    assert.ok(MODELOS['gpt-4o-mini-tts'].tareas.includes('voz'));
  });
  it('cada modelo de texto dice si acepta razonamiento y temperatura', () => {
    for (const [m, c] of Object.entries(MODELOS).filter(([, c]) => c.tareas.includes('texto'))) {
      assert.ok('razonamiento' in c && 'temperatura' in c, m);
      // entrada, cacheado y salida; el cuarto (escritura en caché) es opcional
      assert.ok([3, 4].includes(c.precio.length), m);
    }
  });
});

describe('lo que se manda al modelo', () => {
  it('no manda dos veces el mismo contexto', () => {
    const r = prepararMensajes(
      [
        { role: 'system', content: 'reglas' },
        { role: 'user', content: 'hola' },
        { role: 'user', content: 'hola' },
        { role: 'system', content: 'reglas' },
        { role: 'assistant', content: '¿qué necesitás?' },
      ],
      10_000,
    );
    assert.deepEqual(
      r.mensajes.map((m) => m.content),
      ['reglas', 'hola', '¿qué necesitás?'],
    );
    assert.equal(r.repetidos, 2);
  });

  it('un historial largo se recorta desde lo más viejo y las reglas quedan', () => {
    const charla = Array.from({ length: 50 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `mensaje ${i} ${'x'.repeat(200)}` }));
    const r = prepararMensajes([{ role: 'system', content: 'reglas' }, ...charla], 2000);
    assert.equal(r.mensajes[0].content, 'reglas');
    assert.match(r.mensajes.at(-1).content, /^mensaje 49/);
    assert.ok(r.recortados > 30);
    assert.ok(JSON.stringify(r.mensajes).length < 2600);
  });

  it('nunca separa un pedido de herramientas de sus respuestas', () => {
    const mensajes = [
      { role: 'system', content: 'reglas' },
      { role: 'user', content: 'x'.repeat(900) },
      { role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'turnos', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'a', content: 'y'.repeat(300) },
      { role: 'user', content: 'dale' },
    ];
    const r = prepararMensajes(mensajes, 700);
    const idx = r.mensajes.findIndex((m) => m.role === 'tool');
    if (idx >= 0) assert.ok(r.mensajes[idx - 1].tool_calls, 'la respuesta de la herramienta va detrás de su pedido');
    assert.notEqual(r.mensajes[1]?.role, 'tool', 'no empieza con una respuesta de herramienta suelta');
    assert.equal(r.mensajes.at(-1).content, 'dale');
  });

  it('un mensaje enorme se recorta por el medio', () => {
    const r = prepararMensajes([{ role: 'user', content: `inicio ${'z'.repeat(50_000)} final` }], 10_000);
    assert.ok(r.mensajes[0].content.length <= 5_000);
    assert.match(r.mensajes[0].content, /^inicio/);
    assert.match(r.mensajes[0].content, /final$/);
    assert.match(r.mensajes[0].content, /recortado/);
  });
});

describe('límites por persona y de tamaño', () => {
  it('se pasa del límite por minuto con un aviso amable', () => {
    const cfg = configIA({ IA_LIMITE_POR_MINUTO: '3' });
    const persona = { uid: `prueba-${Math.random()}` };
    assert.equal(limitePersonaIA(persona, cfg), null);
    assert.equal(limitePersonaIA(persona, cfg), null);
    assert.equal(limitePersonaIA(persona, cfg), null);
    const cuarto = limitePersonaIA(persona, cfg);
    assert.equal(cuarto.status, 429);
    assert.equal(cuarto.code, 'ia_por_minuto');
    assert.equal(cuarto.error, AVISO_POR_MINUTO);
    assert.match(cuarto.error, /Esperá un minuto/);
    assert.equal(limitePersonaIA({ uid: `otra-${Math.random()}` }, cfg), null, 'es por persona');
  });

  it('audios e imágenes grandes no se mandan', () => {
    const cfg = configIA({ IA_MAX_AUDIO_MB: '1', IA_MAX_IMAGEN_MB: '2' });
    assert.doesNotThrow(() => revisarArchivo('audio', 1024 * 1024, cfg));
    assert.throws(() => revisarArchivo('audio', 1024 * 1024 + 1, cfg), (e) => e.code === 'IA_ARCHIVO_GRANDE' && e.status === 413 && /1 MB/.test(e.message));
    assert.throws(() => revisarArchivo('imagen', 3 * 1024 * 1024, cfg), /2 MB/);
    assert.equal(configIA({}).limites.audioBytes, 16 * 1024 * 1024, 'el tope de WhatsApp por defecto');
  });

  it('las vueltas de herramientas salen de la configuración en el bot, el ensayo y Pipo', () => {
    assert.equal(configIA({}).limites.vueltasHerramientas, 4);
    for (const f of ['services/bot.js', 'services/asistente.js']) {
      const t = readFileSync(join(SRC, f), 'utf8');
      assert.doesNotMatch(t, /vuelta < \d/, `${f} no tiene un número fijo de vueltas`);
      assert.match(t, /vuelta < maxVueltasHerramientas\(\)/, f);
    }
  });
});

describe('barra de uso (IA1)', () => {
  it('el equipo ve el porcentaje; los dólares, solo dueños y administradores', () => {
    const equipo = resumenUso({ prendida: true, gastado: 4.2, tope: 10, gestion: false });
    assert.equal(equipo.porcentaje, 42);
    assert.equal(equipo.estado, 'ok');
    assert.equal('usd' in equipo, false);
    assert.doesNotMatch(JSON.stringify(equipo), /4\.2|"tope"/);
    const duena = resumenUso({ prendida: true, gastado: 4.2, tope: 10, extra: 2, gestion: true });
    assert.deepEqual(duena.usd, { gastado: 4.2, tope: 10, extra: 2 });
  });

  it('A24: con algo gastado y menos del 1 %, lo dice (no "0 %")', () => {
    const poco = resumenUso({ prendida: true, gastado: 0.04, tope: 10 });
    assert.equal(poco.porcentaje, 0);
    assert.equal(poco.menos_de_uno, true);
    assert.equal(resumenUso({ prendida: true, gastado: 0, tope: 10 }).menos_de_uno, false);
    assert.equal(resumenUso({ prendida: true, gastado: 0.2, tope: 10 }).menos_de_uno, false);
  });

  it('cerca del tope y en el tope, con cuándo vuelve', () => {
    assert.equal(resumenUso({ prendida: true, gastado: 8, tope: 10 }).estado, 'cerca');
    const tope = resumenUso({ prendida: true, gastado: 12, tope: 10, ahora: new Date('2026-09-30T12:00:00Z') });
    assert.equal(tope.estado, 'tope');
    assert.equal(tope.porcentaje, 100);
    assert.equal(tope.vuelve_el, '2026-10-01');
    assert.equal(resumenUso({ prendida: true, gastado: 9.99, tope: 10 }).porcentaje, 99, 'no dice 100 hasta llegar');
  });

  it('apagada o sin datos, sin barra', () => {
    assert.equal(resumenUso({ prendida: false, gastado: 1, tope: 10 }).estado, 'apagada');
    const sin = resumenUso({ prendida: true });
    assert.equal(sin.porcentaje, null);
    assert.equal(sin.estado, 'desconocido');
  });

  it('el mes vuelve a empezar en hora de Argentina', () => {
    assert.equal(vuelveEl(new Date('2026-10-01T01:00:00Z')), '2026-10-01', 'a las 22 del 30/09 en Argentina todavía es septiembre');
    assert.equal(vuelveEl(new Date('2026-12-15T12:00:00Z')), '2027-01-01');
  });
});

describe('la base (0049)', () => {
  let db;
  const A = '00000000-0000-0000-0000-0000000000c1';
  const uno = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  before(async () => {
    db = await baseDescartable();
    await db.query(`insert into workspaces (id, name, slug) values ($1, 'Capa', 'capa')`, [A]);
  });

  it('la reserva anota persona, proveedor, tarea y modelo, y la llamada vieja sigue andando', async () => {
    const m = (await uno(`insert into team_members (workspace_id, email, name, role, status) values ($1, 'ana@x.test', 'Ana', 'owner', 'activo') returning id`, [A])).id;
    const id = (await uno(`select halyon_ia_reservar($1, '2000-01-01', 10, 0.01, 'asistente', null, 'gpt-6-luna', $2, 'openai', 'texto') as id`, [A, m])).id;
    const fila = await uno(`select member_id, provider, tarea, model, use_case from agent_runs where id = $1`, [id]);
    assert.deepEqual(fila, { member_id: m, provider: 'openai', tarea: 'texto', model: 'gpt-6-luna', use_case: 'asistente' });
    const vieja = (await uno(`select halyon_ia_reservar($1, '2000-01-01', 10, 0.01, 'bot', 'whatsapp', 'gpt-5.4-mini') as id`, [A])).id;
    assert.deepEqual(await uno(`select member_id, tarea from agent_runs where id = $1`, [vieja]), { member_id: null, tarea: 'texto' });
  });

  it('créditos: carga, descuento, nunca por debajo de cero', async () => {
    assert.equal((await uno(`select halyon_creditos_saldo($1) as s`, [A])).s, 0);
    assert.equal((await uno(`select halyon_creditos_mover($1, 10, 'carga') as s`, [A])).s, 10);
    assert.equal((await uno(`select halyon_creditos_mover($1, -4, 'uso', 'imagen_ambientar') as s`, [A])).s, 6);
    assert.equal((await uno(`select halyon_creditos_mover($1, -7, 'uso', 'imagen_ambientar') as s`, [A])).s, null, 'no alcanza: no descuenta');
    assert.equal((await uno(`select halyon_creditos_saldo($1) as s`, [A])).s, 6);
    assert.equal((await uno(`select count(*)::int as n from ia_creditos_movimientos where workspace_id = $1`, [A])).n, 2, 'queda el registro de cada movimiento');
  });

  it('las claves públicas no leen créditos ni imágenes', async () => {
    for (const tabla of ['ia_creditos_movimientos', 'ia_imagenes']) {
      const r = await uno(`select has_table_privilege('anon', 'public.${tabla}', 'select') as a, has_table_privilege('authenticated', 'public.${tabla}', 'insert') as b`);
      assert.deepEqual(r, { a: false, b: false }, tabla);
    }
  });
});
