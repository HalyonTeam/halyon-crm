// Auditoría del gasto de IA (decisión 4 de CV-71, 04/10):
//  - cada uso de IA del código tiene su nombre simple para el Super Admin;
//  - la escritura en caché (Luna la cobra 1,25 veces) se cuenta y se reserva;
//  - un audio cobrado por minuto con un modelo sin precio no queda en cero;
//  - lo que pide Halyon entrando como soporte queda marcado;
//  - el mes del consumo es el del cupo (hora de Argentina);
//  - "dejar ejemplos" ya no borra el gasto.
process.env.IA_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const ia = await import('../src/services/ia.js');
const openai = await import('../src/ia/openai.js');
const { POR_MINUTO_MAS_CARO } = await import('../src/ia/config.js');
const { conPersona } = await import('../src/ia/contexto.js');
const usos = await import('../src/services/usos-ia.js');

const AQUI = dirname(fileURLToPath(import.meta.url));
const cerca = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} ≠ ${b}`);

let casa;
before(async () => {
  casa = await createWorkspace({ name: 'Gasto IA', extra: { ai_features_enabled: true, config: { ia: { tope_usd_mes: 10 } } } });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('nombres simples de cada uso', () => {
  // Todos los `uso: '…'` del código (también los de un ternario: uso: x ? 'a' : 'b')
  const archivos = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? archivos(join(dir, n)) : n.endsWith('.js') ? [join(dir, n)] : []));
  const enElCodigo = new Set();
  for (const f of archivos(join(AQUI, '../src'))) {
    for (const linea of readFileSync(f, 'utf8').split('\n')) {
      if (/^\s*(\/\/|\*|\/\*)/.test(linea)) continue; // comentarios
      // Las comillas de la condición de un ternario (tipo === 'producto') no son usos
      for (const m of linea.matchAll(/\buso:\s*([^,}]+)/g)) for (const s of m[1].replace(/[=!]==\s*'[^']*'/g, '').matchAll(/'([a-z_]+)'/g)) enElCodigo.add(s[1]);
    }
  }

  it('cada uso de IA del código tiene su nombre (ninguno cae en "Otros")', () => {
    assert.ok(enElCodigo.size >= 15, `encontré ${enElCodigo.size} usos`);
    const sinNombre = [...enElCodigo].filter((u) => !usos.NOMBRE_USO_IA[u]);
    assert.deepEqual(sinNombre, [], 'sumalos a src/services/usos-ia.js');
  });

  it('acepta el uso como viene de usage_events ("ia_…") y uno nuevo cae por su prefijo', () => {
    assert.equal(usos.nombreUsoIA('ia_bot_whatsapp'), 'Agente que responde');
    assert.equal(usos.nombreUsoIA('bot_algo_nuevo'), 'Agente que responde');
    assert.equal(usos.nombreUsoIA('pipo_nuevo'), 'Pipo en el CRM');
    assert.equal(usos.nombreUsoIA('transcripcion'), 'Audios');
    assert.equal(usos.nombreUsoIA('cualquier_cosa'), 'Otros');
    assert.equal(usos.detalleUsoIA('ia_completar_solo'), 'Anotar solo los datos del cliente');
  });

  it('Pipo en las webs de Halyon queda separado del gasto de los clientes', () => {
    assert.ok(usos.USOS_DE_HALYON.has('pipo_web') && usos.USOS_DE_HALYON.has('pipo_team'));
    assert.equal(usos.nombreUsoIA('pipo_web'), 'Pipo de ayuda (webs)');
  });

  it('agrupa el consumo por uso en nombres simples, de mayor a menor', () => {
    const g = usos.agruparPorNombre({ bot_whatsapp: { usd: 1, pedidos: 10 }, bot_tema: { usd: 0.5, pedidos: 10 }, asistente: { usd: 2, pedidos: 3 } });
    assert.deepEqual(
      g.map((x) => [x.nombre, x.usd, x.pedidos]),
      [
        ['Pipo en el CRM', 2, 3],
        ['Agente que responde', 1.5, 20],
      ]
    );
  });
});

describe('escritura en caché (Luna la cobra 1,25 veces)', () => {
  it('OpenAI la informa en los dos formatos y la capa la lee', () => {
    assert.equal(openai.consumoDeTexto({ usage: { input_tokens: 3200, output_tokens: 5, input_tokens_details: { cache_write_tokens: 3197, cached_tokens: 0 } } }).escrita, 3197);
    assert.equal(openai.consumoDeTexto({ usage: { prompt_tokens: 3200, completion_tokens: 4, prompt_tokens_details: { cached_tokens: 0, cache_write_tokens: 3197 } } }).escrita, 3197);
  });

  it('se cobra aparte: entrada común 0,10, en caché 0,01 y escrita 0,125 por millón', () => {
    cerca(ia.costo('gpt-6-luna', 1_000_000, 0, 0, 1_000_000), 0.125);
    cerca(ia.costo('gpt-6-luna', 3_000_000, 0, 1_000_000, 1_000_000), 0.1 + 0.01 + 0.125);
    // Los modelos de antes no la cobran aparte: igual que la entrada
    cerca(ia.costo('gpt-5.4-mini', 1_000_000, 0, 0, 1_000_000), ia.costo('gpt-5.4-mini', 1_000_000, 0));
    // Nunca más escrita que lo que entró
    cerca(ia.costo('gpt-6-luna', 100, 0, 0, 1_000_000), (100 / 1e6) * 0.125);
  });

  it('la reserva cuenta la entrada como si se escribiera toda en el caché', () => {
    const m = [{ role: 'user', content: 'x'.repeat(30_000) }];
    const entrada = Math.ceil((JSON.stringify(m).length + 2) / 3); // + "[]" de las herramientas
    assert.ok(ia.costoMaximo(m, null, 0, 'gpt-6-luna') >= ia.costo('gpt-6-luna', entrada, 0, 0, entrada) - 1e-12);
  });

  it('queda anotada en el detalle y el costo del cupo la incluye', async () => {
    await ia.registrarConsumo({ workspaceId: casa.id, uso: 'auditoria_escrita', modelo: 'gpt-6-luna', entrada: 1_000_000, salida: 0, cacheada: 0, escrita: 1_000_000 });
    const { data: run } = await db.from('agent_runs').select('id, estimated_cost_usd').eq('workspace_id', casa.id).eq('use_case', 'auditoria_escrita').single();
    cerca(Number(run.estimated_cost_usd), 0.125);
    const { data: ev } = await db.from('usage_events').select('metadata, estimated_cost_usd').eq('agent_run_id', run.id).single();
    assert.equal(ev.metadata.escrita, 1_000_000);
    cerca(Number(ev.estimated_cost_usd), 0.125);
  });
});

describe('audios por minuto', () => {
  it('Whisper se cobra por minuto (antes daba cero: no estaba en la tabla)', () => {
    cerca(ia.costoDe({ modelo: 'whisper-1', segundos: 120 }), 0.012);
  });

  it('un modelo de audio sin precio se cuenta al minuto más caro, nunca en cero', () => {
    cerca(ia.costoDe({ modelo: 'audio-nuevo', segundos: 60 }), POR_MINUTO_MAS_CARO);
    assert.ok(POR_MINUTO_MAS_CARO >= 0.015);
  });

  it('con tokens, se cobra por tokens; lo simulado y lo fallido no cuestan', () => {
    cerca(ia.costoDe({ modelo: 'gpt-4o-mini-transcribe', entrada: 1000, salida: 100, segundos: 60 }), (1000 * 3 + 100 * 5) / 1e6);
    assert.equal(ia.costoDe({ modelo: 'simulado', segundos: 60 }), 0);
    assert.equal(ia.costoDe({ modelo: 'gpt-4o-mini-transcribe' }), 0);
  });
});

describe('quién lo pidió', () => {
  const ultimoEvento = async (uso) => (await db.from('usage_events').select('metadata').eq('workspace_id', casa.id).eq('event_type', `ia_${uso}`).order('created_at', { ascending: false }).limit(1).single()).data;

  it('lo que pide Halyon entrando como soporte queda marcado (se le cuenta a la empresa, pero se puede separar)', async () => {
    const soporte = { uid: 'test-soporte', memberId: null, soporte: true, soporteEmpresa: 'Gasto IA', soporteConfirmado: false };
    await conPersona(soporte, () => ia.chat({ workspaceId: casa.id, uso: 'auditoria_soporte', mensajes: [{ role: 'user', content: 'hola' }] }));
    const ev = await ultimoEvento('auditoria_soporte');
    assert.equal(ev.metadata.soporte, true);
    const { data: run } = await db.from('agent_runs').select('workspace_id, member_id').eq('workspace_id', casa.id).eq('use_case', 'auditoria_soporte').single();
    assert.equal(run.member_id, null);
  });

  it('una persona de la empresa no queda marcada como soporte', async () => {
    const persona = { uid: 'test-persona', memberId: null };
    await conPersona(persona, () => ia.chat({ workspaceId: casa.id, uso: 'auditoria_persona', mensajes: [{ role: 'user', content: 'hola' }] }));
    const ev = await ultimoEvento('auditoria_persona');
    assert.equal(ev.metadata.soporte, undefined);
  });
});

describe('el mes del consumo', () => {
  it('es el del cupo, en hora de Argentina (el 30/09 a las 22 todavía es septiembre)', () => {
    assert.equal(ia.inicioDelMes(new Date('2026-10-01T01:00:00Z')).toISOString(), '2026-09-01T03:00:00.000Z');
    assert.equal(ia.inicioDelMes(new Date('2026-10-01T03:00:00Z')).toISOString(), '2026-10-01T03:00:00.000Z');
    // Configuración usa el mismo inicio de mes que el cupo
    assert.match(readFileSync(join(AQUI, '../src/routes/ajustes.js'), 'utf8'), /consumoIA\(ws, inicioDelMes\(\)\)/);
  });
});
