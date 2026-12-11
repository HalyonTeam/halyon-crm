// Bloque 18 A · AU-13: los audios respetan el tope de gasto como el chat.
//  - Se reserva el máximo antes de llamar: varios a la vez no se pasan.
//  - El mismo audio no se paga dos veces (dos pedidos a la vez: una sola llamada).
//  - Si el máximo no entra en el tope, no se llama; un audio enorme no se transcribe.
//  - Con OpenAI: se cobra lo que dice su respuesta; si no lo dice, el máximo (nunca de menos).
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { transcribirAudio, maximoTranscripcion, leerAdjuntoParaPipo, _simularAudio, AUDIO_MAX_BYTES } = await import('../src/services/ia-todos.js');
const { SinCupoIA } = await import('../src/services/ia.js');

let ws;
let conv;
const ahora = () => new Date().toISOString();
const corridas = async (uso) => (await db.from('agent_runs').select('id, estimated_cost_usd, success, error_message').eq('workspace_id', ws.id).eq('use_case', uso)).data ?? [];
async function audioNuevo() {
  const { data, error } = await db
    .from('mensajes')
    .insert({ workspace_id: ws.id, conversacion_id: conv, channel: 'whatsapp', direction: 'inbound', waba_phone: '+5492494000001', contact_phone: '+5492494111333', type: 'audio', media_path: `${ws.id}/${conv}/audio-${Math.random().toString(36).slice(2)}.ogg`, media_mime_type: 'audio/ogg', sent_at: ahora() })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}
const tope = (usd) => db.from('workspaces').update({ config: { ia: { tope_usd_mes: usd } } }).eq('id', ws.id);

before(async () => {
  ws = await createWorkspace({ name: 'Audios', members: [{ role: 'owner' }], extra: { ai_features_enabled: true, config: { ia: { tope_usd_mes: 5 } } } });
  const { data: c } = await db.from('contacts').insert({ workspace_id: ws.id, name: 'Cliente Audio', phone: '+5492494111333' }).select('id').single();
  const { data: v, error } = await db.from('conversaciones').insert({ workspace_id: ws.id, canal: 'whatsapp', cuenta: 'cuenta:au13', contacto_ref: '+5492494111333', contact_id: c.id, ultimo_entrante_at: ahora(), ultimo_mensaje_at: ahora() }).select('id').single();
  if (error) throw error;
  conv = v.id;
});

after(async () => {
  _simularAudio();
  await db.from('agent_runs').delete().eq('workspace_id', ws.id);
  await db.from('usage_events').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('audios y el tope de gasto (AU-13)', () => {
  it('el máximo crece con el tamaño del archivo y siempre cuenta de más', () => {
    const chico = maximoTranscripcion(50_000);
    const grande = maximoTranscripcion(2_000_000);
    assert.ok(grande.usd > chico.usd);
    // Un audio de WhatsApp de 1 minuto pesa unos 120 KB: el máximo es más de lo que cobra OpenAI (US$ 0,003 por minuto)
    assert.ok(maximoTranscripcion(120_000).usd > 0.003);
    assert.ok(maximoTranscripcion(0).usd > 0, 'nunca cero');
  });

  it('el mismo audio pedido dos veces a la vez se transcribe y se paga una sola vez', async () => {
    const id = await audioNuevo();
    const antes = (await corridas('transcripcion')).length;
    _simularAudio({ demoraMs: 150 });
    const [a, b] = await Promise.all([transcribirAudio(id), transcribirAudio(id)]);
    _simularAudio();
    assert.equal(a.ok, true);
    assert.equal(b.transcripcion, a.transcripcion);
    assert.equal((await corridas('transcripcion')).length, antes + 1, 'una sola llamada');
    const otra = await transcribirAudio(id);
    assert.equal(otra.ya, true);
  });

  it('si el máximo no entra en el tope, no se llama (y no queda nada reservado)', async () => {
    await tope(0.05);
    const id = await audioNuevo();
    const antes = (await corridas('transcripcion')).length;
    _simularAudio({ bytes: 1_000_000 });
    await assert.rejects(transcribirAudio(id), SinCupoIA);
    _simularAudio();
    assert.equal((await corridas('transcripcion')).length, antes);
    const { data: m } = await db.from('mensajes').select('transcripcion').eq('id', id).single();
    assert.equal(m.transcripcion, null);
  });

  it('varios audios a la vez no se pasan del tope: el que no entra, espera al mes que viene', async () => {
    const max = maximoTranscripcion(1_000_000).usd;
    await tope(max * 1.5);
    const [x, y] = [await audioNuevo(), await audioNuevo()];
    _simularAudio({ bytes: 1_000_000, demoraMs: 300 });
    const res = await Promise.allSettled([transcribirAudio(x), transcribirAudio(y)]);
    _simularAudio();
    assert.equal(res.filter((r) => r.status === 'fulfilled' && r.value.ok).length, 1, 'uno solo');
    assert.equal(res.filter((r) => r.status === 'rejected' && r.reason instanceof SinCupoIA).length, 1, 'el otro, sin cupo');
    await tope(5);
  });

  it('un audio de más de 16 MB no se transcribe ni se reserva', async () => {
    const id = await audioNuevo();
    const antes = (await corridas('transcripcion')).length;
    _simularAudio({ bytes: AUDIO_MAX_BYTES + 1 });
    const r = await transcribirAudio(id);
    _simularAudio();
    assert.deepEqual(r, { ok: false, motivo: 'audio_muy_grande' });
    assert.equal((await corridas('transcripcion')).length, antes);
  });

  it('con OpenAI (simulado con un fetch falso): cobra lo que dice su respuesta y, si no lo dice, el máximo', async () => {
    const original = globalThis.fetch;
    const modo = process.env.IA_MODE;
    let conUso = true;
    globalThis.fetch = async (url, init) => {
      if (String(url).startsWith('https://api.openai.com/v1/audio/transcriptions')) {
        const cuerpo = conUso ? { text: 'Hola, quiero un turno', usage: { input_tokens: 1000, output_tokens: 10 } } : { text: 'Hola, quiero un turno' };
        return new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return original(url, init);
    };
    process.env.IA_MODE = '';
    try {
      const buffer = Buffer.alloc(60_000, 1);
      let r = await leerAdjuntoParaPipo({ ws: ws.id, buffer, mime: 'audio/ogg', nombre: 'nota.ogg' });
      assert.equal(r.ok, true, JSON.stringify(r));
      let [ultima] = (await db.from('agent_runs').select('estimated_cost_usd, input_tokens, success').eq('workspace_id', ws.id).eq('use_case', 'pipo_adjunto').order('created_at', { ascending: false }).limit(1)).data;
      assert.equal(ultima.input_tokens, 1000, 'lo que dijo OpenAI');
      assert.equal(ultima.success, true);
      conUso = false;
      r = await leerAdjuntoParaPipo({ ws: ws.id, buffer, mime: 'audio/ogg', nombre: 'nota.ogg' });
      assert.equal(r.ok, true);
      [ultima] = (await db.from('agent_runs').select('estimated_cost_usd, input_tokens').eq('workspace_id', ws.id).eq('use_case', 'pipo_adjunto').order('created_at', { ascending: false }).limit(1)).data;
      assert.equal(ultima.input_tokens, maximoTranscripcion(60_000).entrada, 'sin el consumo, el máximo');
      assert.ok(Math.abs(Number(ultima.estimated_cost_usd) - maximoTranscripcion(60_000).usd) < 1e-6);
    } finally {
      globalThis.fetch = original;
      process.env.IA_MODE = modo;
    }
  });
});
