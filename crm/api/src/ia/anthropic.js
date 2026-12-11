// ─── Claude (Anthropic) como segunda IA de texto (CV-217, 13/10) ─────────────
// El resto de la capa de IA habla en el formato de OpenAI (mensajes con
// role/content/tool_calls y herramientas { type: 'function' }). Acá se traduce
// ida y vuelta al de la Messages API de Claude, así el agente, Pipo y lo demás
// no se enteran de qué proveedor contestó. Se llama con el SDK oficial
// (@anthropic-ai/sdk); la clave sale de ANTHROPIC_API_KEY y nunca sale de la API.
import Anthropic from '@anthropic-ai/sdk';

/** ¿Está cargada la clave de Claude? Sin ella, Claude no se usa (ni de respaldo). */
export const claudeConectado = (env = process.env) => !!String(env.ANTHROPIC_API_KEY ?? '').trim();

let cliente = null;
let clienteDePrueba = null;
/** Solo pruebas: un cliente falso con messages.create (null lo saca). */
export function _usarClaudeDePrueba(falso) {
  clienteDePrueba = falso;
}
function claude() {
  if (clienteDePrueba) return clienteDePrueba;
  // Un reintento del SDK (429, 5xx, red); si igual falla, contesta la otra IA
  cliente ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 1 });
  return cliente;
}

const texto = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((p) => p?.type === 'text').map((p) => p.text).join('\n') : '');

/** Una parte de contenido de OpenAI (texto o imagen) en un bloque de Claude. */
function bloqueDe(p) {
  if (typeof p === 'string') return p.trim() ? { type: 'text', text: p } : null;
  if (p?.type === 'text') return String(p.text ?? '').trim() ? { type: 'text', text: p.text } : null;
  if (p?.type === 'image_url') {
    const url = String(p.image_url?.url ?? p.image_url ?? '');
    const m = url.match(/^data:([^;]+);base64,(.+)$/);
    if (m) return { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } };
    if (/^https:\/\//.test(url)) return { type: 'image', source: { type: 'url', url } };
  }
  return null;
}

const contenidoDe = (c) => (typeof c === 'string' ? [bloqueDe(c)] : Array.isArray(c) ? c.map(bloqueDe) : []).filter(Boolean);

/**
 * Los mensajes de OpenAI en { system, messages } de Claude:
 *  - los mensajes de sistema del principio van en `system`; uno que aparece
 *    más adelante ("ya no podés usar herramientas") va como texto en el turno
 *    del usuario que corresponde (Claude no acepta un system en cualquier lugar);
 *  - un assistant con tool_calls lleva sus bloques tool_use;
 *  - los mensajes 'tool' seguidos van juntos, como tool_result, en un solo
 *    mensaje del usuario (Claude los pide así);
 *  - dos mensajes seguidos del mismo rol se juntan, y la charla arranca con el usuario.
 * json: además le pide responder solo con un JSON (no hay prefill en estos modelos).
 */
export function aMensajesClaude(mensajes, { json = false } = {}) {
  const sistema = [];
  const salida = [];
  let empezo = false;
  const agregar = (role, bloques) => {
    if (!bloques.length) return;
    const ultimo = salida.at(-1);
    if (ultimo && ultimo.role === role) ultimo.content.push(...bloques);
    else salida.push({ role, content: [...bloques] });
  };
  for (const m of mensajes ?? []) {
    if (m.role === 'system') {
      const t = texto(m.content).trim();
      if (!t) continue;
      if (!empezo) sistema.push(t);
      else agregar('user', [{ type: 'text', text: `[Instrucción del sistema] ${t}` }]);
      continue;
    }
    empezo = true;
    if (m.role === 'tool') {
      agregar('user', [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: texto(m.content) || String(m.content ?? '') || '(sin resultado)' }]);
      continue;
    }
    if (m.role === 'assistant') {
      const bloques = contenidoDe(m.content);
      for (const tc of m.tool_calls ?? []) {
        let input = {};
        try {
          input = JSON.parse(tc.function?.arguments || '{}');
        } catch {
          input = {};
        }
        bloques.push({ type: 'tool_use', id: tc.id, name: tc.function?.name, input });
      }
      agregar('assistant', bloques);
      continue;
    }
    agregar('user', contenidoDe(m.content));
  }
  if (salida[0]?.role === 'assistant') salida.unshift({ role: 'user', content: [{ type: 'text', text: '(Comienzo de la charla)' }] });
  if (json) sistema.push('Respondé solo con un objeto JSON válido, sin texto antes ni después y sin bloques de código.');
  return { system: sistema.join('\n\n'), messages: salida };
}

/** Las herramientas de OpenAI en las de Claude. */
export const aHerramientasClaude = (herramientas) =>
  (herramientas ?? []).map((h) => ({ name: h.function.name, description: h.function.description ?? '', input_schema: h.function.parameters ?? { type: 'object', properties: {} } }));

/** Sin las cercas de código que a veces rodean un JSON. */
const sinCercas = (t) => t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

/**
 * La respuesta de Claude en el formato de siempre: { mensaje: { role,
 * content, tool_calls }, consumo, cortada, rechazo }. El consumo va como en
 * OpenAI: la entrada total (con lo leído y escrito del caché adentro).
 */
export function deRespuestaClaude(r, { json = false } = {}) {
  const bloques = Array.isArray(r?.content) ? r.content : [];
  let contenido = bloques.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
  if (json) contenido = sinCercas(contenido);
  const usos = bloques.filter((b) => b.type === 'tool_use');
  const mensaje = { role: 'assistant', content: contenido || (usos.length ? null : '') };
  if (usos.length) mensaje.tool_calls = usos.map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
  const u = r?.usage ?? {};
  const leida = u.cache_read_input_tokens ?? 0;
  const escrita = u.cache_creation_input_tokens ?? 0;
  return {
    mensaje,
    consumo: { entrada: (u.input_tokens ?? 0) + leida + escrita, salida: u.output_tokens ?? 0, cacheada: leida, escrita },
    cortada: r?.stop_reason === 'max_tokens',
    rechazo: r?.stop_reason === 'refusal',
  };
}

/** Lugar para que piense: con el razonamiento adaptativo, lo que piensa cuenta dentro de max_tokens. */
export const topeDeClaude = (maxTokens) => Math.max(Number(maxTokens || 0) + 1500, 2048);

/**
 * Una llamada a Claude. Devuelve { ok: true, ...deRespuestaClaude } o
 * { ok: false, status, error, reintentable } (sin tirar: la capa decide si
 * contesta la otra IA).
 */
export async function llamarClaude({ modelo, mensajes, herramientas = null, maxTokens = 600, json = false, hasta = null, alTexto = null }) {
  const { system, messages } = aMensajesClaude(mensajes, { json });
  const queda = hasta ? hasta - Date.now() : 45_000;
  if (queda <= 0) return { ok: false, status: 0, error: 'Se terminó el tiempo del pedido', reintentable: false, tiempo: true };
  try {
    // 14/10: en vivo (el texto se va pasando a alTexto); el mensaje final es el mismo que sin vivo
    const cliente = claude();
    const enVivo = !!alTexto && typeof cliente.messages.stream === 'function';
    const pedir = (cuerpo, opciones) => {
      if (!enVivo) return cliente.messages.create(cuerpo, opciones);
      const flujo = cliente.messages.stream(cuerpo, opciones);
      flujo.on('text', (t) => t && alTexto(t));
      return flujo.finalMessage();
    };
    const r = await pedir(
      {
        model: modelo,
        max_tokens: topeDeClaude(maxTokens),
        ...(system ? { system } : {}),
        messages,
        ...(herramientas?.length ? { tools: aHerramientasClaude(herramientas) } : {}),
        // Respuestas cortas de WhatsApp y del CRM: que piense poco (rápido y barato)
        output_config: { effort: 'low' },
        // Las instrucciones del negocio son largas y se repiten: que entren al caché
        cache_control: { type: 'ephemeral' },
      },
      { timeout: Math.min(45_000, queda) },
    );
    return { ok: true, ...deRespuestaClaude(r, { json }) };
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionError) return { ok: false, status: 0, error: err.message, reintentable: true, tiempo: err instanceof Anthropic.APIConnectionTimeoutError };
    if (err instanceof Anthropic.APIError) return { ok: false, status: err.status ?? 0, error: err.message, reintentable: err.status === 429 || (err.status ?? 0) >= 500 || err.status === 529 };
    throw err;
  }
}
