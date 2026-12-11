// Capa de IA · proveedor OpenAI (texto, visión, transcripción y voz).
//
// Texto y visión van por Chat Completions (/v1/chat/completions) o por la
// Responses API (/v1/responses). Verificado el 2026-09-30 en
// developers.openai.com/api/docs/models/gpt-6-luna y con la API real:
//  - GPT-6 Luna y gpt-5.4-mini aceptan herramientas en Chat Completions solo
//    con reasoning_effort 'none'. Con razonamiento y herramientas, OpenAI pide
//    la Responses API (error 400 "use /v1/responses").
//  - Luna rechaza `temperature` distinta de 1 (400) y el nivel 'minimal'.
// Por eso los parámetros y la API salen de la tabla de capacidades de
// config.js y no del nombre del modelo. El resto del CRM habla siempre en el
// formato de Chat Completions (mensajes con role, tool_calls y role 'tool'):
// la traducción de ida y vuelta a la Responses API se hace acá.
import { apiPara, capacidadesDe, configIA, nivelDeRazonamiento, tokensDeSalida } from './config.js';

const BASE = 'https://api.openai.com/v1';

/**
 * IA3: si la clave es de un proyecto de OpenAI (el del CRM de producción, con
 * su límite de gasto), no hace falta nada más. Si se usa una clave de usuario,
 * OPENAI_PROJECT (y OPENAI_ORGANIZATION) dicen a qué proyecto se cobra.
 */
export function encabezados(clave, env = process.env) {
  return {
    Authorization: `Bearer ${clave}`,
    ...(env.OPENAI_PROJECT ? { 'OpenAI-Project': env.OPENAI_PROJECT } : {}),
    ...(env.OPENAI_ORGANIZATION ? { 'OpenAI-Organization': env.OPENAI_ORGANIZATION } : {}),
  };
}

/**
 * El cuerpo del pedido de texto por Chat Completions según lo que acepta el modelo:
 *  - razonamiento: se manda reasoning_effort (el pedido o el de la tabla);
 *  - temperatura: solo a los modelos que la aceptan;
 *  - herramientas y JSON solo si el modelo los acepta.
 */
/**
 * 14/10: la parte fija del pedido (instrucciones y cómo atiende la empresa) queda en el caché de
 * OpenAI: `prompt_cache_key` junta los pedidos que la comparten y, en los modelos que lo aceptan,
 * 24 horas en vez de unos minutos (la primera pregunta de Pipo llegaba sin caché y tardaba más).
 */
export const conCache = (cap, cacheKey) => (cacheKey ? { prompt_cache_key: String(cacheKey).slice(0, 64), ...(cap.cache24h ? { prompt_cache_retention: '24h' } : {}) } : {});

export function cuerpoTexto(modelo, { mensajes, herramientas = null, maxTokens = 600, json = false, razonamiento = null, cacheKey = null }) {
  const cap = capacidadesDe(modelo);
  let nivel = nivelDeRazonamiento(modelo, razonamiento, !!herramientas?.length);
  // Con herramientas, en Chat Completions estos modelos solo aceptan 'none' (con otro nivel, 400: va por cuerpoRespuestas)
  if (herramientas?.length && nivel && nivel !== 'none' && cap.herramientasConRazonamiento === 'responses') nivel = 'none';
  return {
    model: modelo,
    messages: mensajes,
    max_completion_tokens: tokensDeSalida(maxTokens, nivel),
    ...(nivel ? { reasoning_effort: nivel } : {}),
    ...(cap.temperatura ? { temperature: 0.4 } : {}),
    ...(herramientas?.length && cap.herramientas ? { tools: herramientas, tool_choice: 'auto', parallel_tool_calls: true } : {}),
    ...(json && cap.json ? { response_format: { type: 'json_object' } } : {}),
    ...conCache(cap, cacheKey),
  };
}

// ─── Responses API ─────────────────────────────────────────────────────────
// Sin guardar nada en OpenAI (store: false). El razonamiento de una vuelta con
// herramientas vuelve cifrado (reasoning.encrypted_content) y hay que
// devolverlo junto con los resultados: se guarda acá, por el id de la
// llamada, y se vuelve a mandar tal cual cuando el historial la trae. Así el
// resto del CRM arma el historial como siempre.
const SALIDAS = new Map();
const MAX_SALIDAS = 500;
function recordarSalida(callId, items) {
  SALIDAS.set(callId, items);
  if (SALIDAS.size > MAX_SALIDAS) SALIDAS.delete(SALIDAS.keys().next().value);
}

/** Una parte de un mensaje (texto o imagen) en el formato de la Responses API. */
function parteDeEntrada(p) {
  if (p?.type === 'text') return { type: 'input_text', text: p.text };
  if (p?.type === 'image_url') return { type: 'input_image', image_url: p.image_url?.url ?? p.image_url, ...(p.image_url?.detail ? { detail: p.image_url.detail } : {}) };
  return p;
}

/** Los mensajes de Chat Completions como entrada de la Responses API. */
export function aEntradaRespuestas(mensajes) {
  const entrada = [];
  for (const m of mensajes ?? []) {
    if (m.role === 'tool') {
      entrada.push({ type: 'function_call_output', call_id: m.tool_call_id, output: typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '') });
      continue;
    }
    if (m.role === 'assistant' && m.tool_calls?.length) {
      const guardada = SALIDAS.get(m.tool_calls[0].id);
      if (guardada) {
        entrada.push(...guardada);
        continue;
      }
      if (typeof m.content === 'string' && m.content.trim()) entrada.push({ role: 'assistant', content: m.content });
      for (const t of m.tool_calls) entrada.push({ type: 'function_call', call_id: t.id, name: t.function?.name, arguments: t.function?.arguments ?? '{}' });
      continue;
    }
    const content = Array.isArray(m.content) ? m.content.map(parteDeEntrada) : (m.content ?? '');
    entrada.push({ role: m.role, content });
  }
  return entrada;
}

/** Una herramienta de Chat Completions ({ type, function: {...} }) en el formato plano de la Responses API. */
export const herramientaRespuestas = (h) => (h?.function ? { type: 'function', name: h.function.name, description: h.function.description, parameters: h.function.parameters, strict: false } : h);

/** El cuerpo del pedido por la Responses API (mismos datos que cuerpoTexto). */
export function cuerpoRespuestas(modelo, { mensajes, herramientas = null, maxTokens = 600, json = false, razonamiento = null, cacheKey = null }) {
  const cap = capacidadesDe(modelo);
  const nivel = nivelDeRazonamiento(modelo, razonamiento, !!herramientas?.length);
  return {
    model: modelo,
    input: aEntradaRespuestas(mensajes),
    max_output_tokens: tokensDeSalida(maxTokens, nivel),
    store: false,
    ...(nivel ? { reasoning: { effort: nivel } } : {}),
    ...(nivel && nivel !== 'none' ? { include: ['reasoning.encrypted_content'] } : {}),
    ...(cap.temperatura ? { temperature: 0.4 } : {}),
    ...(herramientas?.length && cap.herramientas ? { tools: herramientas.map(herramientaRespuestas), tool_choice: 'auto', parallel_tool_calls: true } : {}),
    ...(json && cap.json ? { text: { format: { type: 'json_object' } } } : {}),
    ...conCache(cap, cacheKey),
  };
}

/**
 * La respuesta de la Responses API como el mensaje de Chat Completions
 * ({ role, content, tool_calls }). El texto es el de la respuesta final (si
 * el modelo manda también un comentario previo, `phase: 'commentary'`, no se
 * pega: era lo que hacía que un mensaje saliera repetido).
 */
export function mensajeDeRespuestas(data) {
  const salida = Array.isArray(data?.output) ? data.output : [];
  const mensajes = salida.filter((o) => o.type === 'message');
  const finales = mensajes.filter((o) => o.phase !== 'commentary');
  const texto = (finales.length ? finales : mensajes)
    .flatMap((o) => (o.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text))
    .join('\n')
    .trim();
  const llamadas = salida.filter((o) => o.type === 'function_call');
  const msg = { role: 'assistant', content: texto || (llamadas.length ? null : '') };
  if (llamadas.length) {
    msg.tool_calls = llamadas.map((o) => ({ id: o.call_id, type: 'function', function: { name: o.name, arguments: o.arguments ?? '{}' } }));
    recordarSalida(llamadas[0].call_id, salida);
  }
  return msg;
}

/**
 * Lo que cuesta la respuesta, en el formato de la capa (Chat Completions o Responses).
 * `escrita`: tokens escritos en el caché (cache_write_tokens, verificado con la
 * API real el 2026-10-04); van dentro de la entrada y Luna los cobra 1,25 veces.
 */
export const consumoDeTexto = (data) => {
  const u = data?.usage ?? {};
  if (u.input_tokens != null) {
    const d = u.input_tokens_details ?? {};
    return { entrada: u.input_tokens ?? 0, salida: u.output_tokens ?? 0, cacheada: d.cached_tokens ?? 0, escrita: d.cache_write_tokens ?? 0, razonamiento: u.output_tokens_details?.reasoning_tokens ?? 0 };
  }
  const d = u.prompt_tokens_details ?? {};
  return { entrada: u.prompt_tokens ?? 0, salida: u.completion_tokens ?? 0, cacheada: d.cached_tokens ?? 0, escrita: d.cache_write_tokens ?? 0, razonamiento: u.completion_tokens_details?.reasoning_tokens ?? 0 };
};

/** ¿La respuesta se cortó por el tope de tokens? */
export const cortada = (data) => data?.status === 'incomplete' || data?.choices?.[0]?.finish_reason === 'length';

/**
 * El pedido de texto listo para mandar: por qué API va y con qué cuerpo.
 * Devuelve { api: 'chat' | 'responses', ruta, cuerpo, razonamiento }.
 */
export function pedidoTexto(modelo, datos, cfg = configIA()) {
  const nivel = nivelDeRazonamiento(modelo, datos.razonamiento ?? null, !!datos.herramientas?.length);
  const api = apiPara(modelo, nivel, !!datos.herramientas?.length, cfg);
  // Forzado a Chat Completions (IA_API=chat) con herramientas, cuerpoTexto baja el nivel a 'none'
  const cuerpo = api === 'responses' ? cuerpoRespuestas(modelo, { ...datos, razonamiento: nivel }) : cuerpoTexto(modelo, { ...datos, razonamiento: nivel });
  return { api, ruta: api === 'responses' ? '/responses' : '/chat/completions', cuerpo, razonamiento: api === 'responses' ? (cuerpo.reasoning?.effort ?? null) : (cuerpo.reasoning_effort ?? null) };
}

/** El mensaje del asistente, venga de la API que venga. */
export const mensajeDe = (api, data) => (api === 'responses' ? mensajeDeRespuestas(data) : (data?.choices?.[0]?.message ?? { role: 'assistant', content: '' }));

/**
 * Cuánto esperar antes de reintentar: lo que pide OpenAI (retry-after-ms o
 * retry-after), o 1,5 s por intento; con un poco de azar para que no
 * reintenten todos juntos, y nunca más de 10 s.
 */
export function esperaParaReintentar(r, intento) {
  const ms = Number(r?.headers?.get?.('retry-after-ms'));
  const s = Number(r?.headers?.get?.('retry-after'));
  const pedida = Number.isFinite(ms) && ms > 0 ? ms : Number.isFinite(s) && s > 0 ? s * 1000 : 1500 * intento;
  return Math.min(10_000, pedida) + Math.floor(Math.random() * 400);
}

/**
 * Texto con reintentos (429 y 5xx, hasta 3 intentos) y 45 s de espera por
 * intento. `ruta`: '/chat/completions' (por defecto) o '/responses'.
 * `hasta` (06/10): un momento límite (ms) para el pedido de una persona; no
 * se espera ni se reintenta más allá. Devuelve { ok, status, data }. Tira si
 * no hubo respuesta.
 */
export async function llamarTexto(cuerpo, { clave = process.env.OPENAI_API_KEY, fetchImpl = fetch, ruta = '/chat/completions', hasta = null, esperar429 = true } = {}) {
  let r;
  for (let intento = 1; ; intento++) {
    const queda = hasta ? hasta - Date.now() : 45_000;
    if (queda <= 0) {
      const e = new Error('Se terminó el tiempo del pedido');
      e.code = 'IA_TIEMPO';
      throw e;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), Math.min(45_000, queda));
    try {
      r = await fetchImpl(`${BASE}${ruta}`, {
        method: 'POST',
        headers: { ...encabezados(clave), 'content-type': 'application/json' },
        body: JSON.stringify(cuerpo),
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(t);
    }
    // Con un modelo de respaldo (06/10), el límite no se espera: contesta el otro al instante
    if (r.status === 429 && !esperar429) break;
    if ((r.status === 429 || r.status >= 500) && intento < 3) {
      const espera = esperaParaReintentar(r, intento);
      if (!hasta || Date.now() + espera < hasta - 2_000) {
        await new Promise((ok) => setTimeout(ok, espera));
        continue;
      }
    }
    break;
  }
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

/**
 * 14/10 (Maxi): lo mismo que llamarTexto pero por la Responses API con `stream: true`: el
 * texto de la respuesta final se va pasando a `alTexto` a medida que llega (lo que el modelo
 * marca como comentario previo, no). Devuelve lo mismo que llamarTexto, con `data` = la
 * respuesta completa del evento final (así el resto de la capa lee igual el texto, las
 * herramientas y el consumo). Cuesta lo mismo: se cobran los mismos tokens.
 */
export async function llamarTextoEnVivo(cuerpo, { clave = process.env.OPENAI_API_KEY, fetchImpl = fetch, ruta = '/responses', hasta = null, esperar429 = true, alTexto } = {}) {
  let r;
  const ctrl = new AbortController();
  let reloj = null;
  for (let intento = 1; ; intento++) {
    const queda = hasta ? hasta - Date.now() : 45_000;
    if (queda <= 0) {
      const e = new Error('Se terminó el tiempo del pedido');
      e.code = 'IA_TIEMPO';
      throw e;
    }
    clearTimeout(reloj);
    reloj = setTimeout(() => ctrl.abort(), Math.min(45_000, queda));
    r = await fetchImpl(`${BASE}${ruta}`, {
      method: 'POST',
      headers: { ...encabezados(clave), 'content-type': 'application/json' },
      body: JSON.stringify({ ...cuerpo, stream: true }),
      signal: ctrl.signal,
    });
    if (r.status === 429 && !esperar429) break;
    if ((r.status === 429 || r.status >= 500) && intento < 3) {
      const espera = esperaParaReintentar(r, intento);
      if (!hasta || Date.now() + espera < hasta - 2_000) {
        await r.body?.cancel?.().catch(() => {});
        await new Promise((ok) => setTimeout(ok, espera));
        continue;
      }
    }
    break;
  }
  try {
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      return { ok: false, status: r.status, data };
    }
    const fase = new Map(); // id del mensaje → 'commentary' | 'final_answer' | …
    let final = null;
    let falla = null;
    await leerEventos(r.body, (ev) => {
      if (ev.type === 'response.output_item.added' && ev.item?.type === 'message') fase.set(ev.item.id, ev.item.phase ?? null);
      else if (ev.type === 'response.output_text.delta' && fase.get(ev.item_id) !== 'commentary' && ev.delta) alTexto?.(ev.delta);
      else if (ev.type === 'response.completed' || ev.type === 'response.incomplete') final = ev.response;
      else if (ev.type === 'response.failed' || ev.type === 'error') falla = ev.response?.error ?? ev.error ?? { message: ev.message ?? 'falló la respuesta en vivo' };
    });
    if (final) return { ok: true, status: r.status, data: final };
    return { ok: false, status: 502, data: { error: { message: falla?.message ?? 'La respuesta en vivo se cortó' } } };
  } finally {
    clearTimeout(reloj);
  }
}

/** Lee un flujo de eventos (text/event-stream) y llama a `alEvento` con cada `data:` en JSON. */
export async function leerEventos(cuerpo, alEvento) {
  const lector = cuerpo.getReader();
  const deco = new TextDecoder();
  let resto = '';
  for (;;) {
    const { value, done } = await lector.read();
    if (done) break;
    resto += deco.decode(value, { stream: true });
    let corte;
    while ((corte = resto.indexOf('\n\n')) >= 0) {
      const bloque = resto.slice(0, corte);
      resto = resto.slice(corte + 2);
      const datos = bloque
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      if (!datos || datos === '[DONE]') continue;
      try {
        alEvento(JSON.parse(datos));
      } catch {
        /* un evento roto no corta el resto */
      }
    }
  }
}

/** Transcribe un audio. Devuelve { ok, status, texto, entrada, salida, segundos, error }. */
export async function transcribir({ archivo, nombreArchivo, modelo, idioma = 'es', clave = process.env.OPENAI_API_KEY, fetchImpl = fetch }) {
  const form = new FormData();
  form.append('file', archivo, nombreArchivo);
  form.append('model', modelo);
  form.append('language', idioma);
  const r = await fetchImpl(`${BASE}/audio/transcriptions`, { method: 'POST', headers: encabezados(clave), body: form, signal: AbortSignal.timeout(60_000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, status: r.status, error: d?.error?.message?.slice(0, 300) ?? 'sin detalle' };
  const u = d.usage ?? {};
  return {
    ok: true,
    texto: String(d.text || '').trim(),
    // Por tokens (gpt-4o-*-transcribe) o por duración (whisper)
    entrada: u.type === 'tokens' || u.input_tokens != null ? (u.input_tokens ?? null) : null,
    salida: u.output_tokens ?? 0,
    segundos: u.type === 'duration' ? Number(u.seconds) || null : null,
  };
}

/** Texto a audio (mp3). Devuelve { ok, status, audio: Buffer, error }. */
export async function hablar({ texto, voz = 'coral', modelo, instrucciones = null, clave = process.env.OPENAI_API_KEY, fetchImpl = fetch }) {
  const r = await fetchImpl(`${BASE}/audio/speech`, {
    method: 'POST',
    headers: { ...encabezados(clave), 'content-type': 'application/json' },
    body: JSON.stringify({ model: modelo, voice: voz, input: texto, response_format: 'mp3', ...(instrucciones ? { instructions: instrucciones } : {}) }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    return { ok: false, status: r.status, error: d?.error?.message?.slice(0, 300) ?? 'sin detalle' };
  }
  return { ok: true, audio: Buffer.from(await r.arrayBuffer()) };
}
