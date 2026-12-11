// Capa de IA (B6, Bloque 18 B) · configuración.
//
// Todo lo que cambia según el proveedor o el modelo sale de acá: qué modelo
// usa cada tarea y cada uso, qué parámetros acepta cada modelo y cuánto
// cuesta. Fuera de este archivo no se escriben nombres de modelos.
//
// Variables (se leen en cada llamada, así se pueden cambiar sin tocar código):
//   IA_MODELO (o OPENAI_MODEL, el nombre viejo)  modelo "normal" de texto y visión
//   IA_MODELO_COMPLEJO                          modelo "complejo", solo donde se elige
//   IA_MODELOS_POR_USO                          "uso=complejo,otro_uso=<modelo>" (por uso)
//     Cualquier modelo se puede escribir con su nivel de razonamiento:
//     "gpt-6-luna:low" (none, low, medium, high…; sin nivel, el de la tabla).
//   IA_RAZONAMIENTO                             nivel del modelo normal, si no va pegado al nombre
//   IA_API                                      solo pruebas: 'chat' o 'responses' para forzar la API
//   IA_MODELO_VISION                            si la visión usa otro modelo que el normal
//   IA_MODELO_TRANSCRIPCION (u OPENAI_MODELO_TRANSCRIPCION)
//   IA_MODELO_VOZ                               texto a audio
//   IA_PROVEEDOR_TEXTO / _VISION / _TRANSCRIPCION / _VOZ / _IMAGEN   (hoy: openai; imagen: ninguno)
//   IA_LIMITE_POR_MINUTO                        pedidos de IA por persona y por minuto
//   IA_MAX_CARACTERES_ENTRADA                   tope de lo que se manda al modelo por llamada
//   IA_MAX_AUDIO_MB · IA_MAX_IMAGEN_MB          tope de archivos antes de llamar
//   IA_MAX_VUELTAS_HERRAMIENTAS                 vueltas de herramientas por respuesta
//   IA_MAX_LLAMADAS_POR_PEDIDO                  llamadas al modelo en un mismo pedido
//   IA_TOPE_GLOBAL_USD_MES                      red de seguridad: gasto de todas las empresas juntas en el mes (IA3; vacío = sin tope)
//   OPENAI_PROJECT · OPENAI_ORGANIZATION         a qué proyecto de OpenAI se cobra (IA3), si la clave no es de proyecto
//   ANTHROPIC_API_KEY                           la clave de Claude (CV-217): sin ella, Claude no se usa
//   IA_MODELO_CLAUDE · IA_MODELO_CLAUDE_COMPLEJO los modelos de Claude (por defecto Haiku 5.5 y Sonnet 5.5)
//   IA_PROVEEDOR_TEXTO                          'openai' o 'anthropic': la IA principal de texto (el Super Admin la cambia sin tocar el servidor)

/**
 * Modelo por defecto de texto (se cambia con IA_MODELO u OPENAI_MODEL). Desde
 * la segunda prueba (docs/crm-prueba-luna.md, 30/09): GPT-6 Luna, que con
 * herramientas piensa 'low' (bot y Pipo) y sin herramientas, 'none'. Para
 * volver al de antes: IA_MODELO=gpt-5.4-mini.
 */
export const MODELO_POR_DEFECTO = 'gpt-6-luna';
/**
 * Nivel de razonamiento por uso, cuando ninguna variable dice otro. Detectar
 * datos (completar_solo) con 'low' no se equivocó nunca en la segunda prueba;
 * con 'none', anotó "Instagram: Instagram". Es de fondo: la demora no se nota.
 */
export const NIVEL_POR_USO_POR_DEFECTO = { completar_solo: 'low' };
export const MODELO_COMPLEJO_POR_DEFECTO = 'gpt-5.4';
/**
 * 06/10 (Maxi): si el modelo elegido llega al límite de la cuenta de OpenAI
 * (por minuto o por día), se contesta al instante con el de respaldo, que tiene
 * su propio límite: gpt-5.4-mini (Maxi: no uno más tonto, aunque sea más barato). IA_MODELO_RESPALDO lo
 * cambia; "no" lo apaga.
 */
export const MODELO_RESPALDO_POR_DEFECTO = 'gpt-5.4-mini';
export function modeloDeRespaldo(env = process.env) {
  const v = String(env.IA_MODELO_RESPALDO ?? '').trim();
  if (v === 'no') return null;
  return v || MODELO_RESPALDO_POR_DEFECTO;
}
/**
 * CV-217 (Maxi, 12/10 y 13/10): Claude como segunda IA de texto, intercambiable
 * con OpenAI: la que está de principal contesta y, si falla (límite, caída o
 * sin clave), contesta la otra. Haiku 5.5 para lo normal (el mismo precio que
 * Luna) y Sonnet 5.5 para lo complejo.
 */
export const MODELO_CLAUDE_POR_DEFECTO = 'claude-haiku-5-5';
export const MODELO_CLAUDE_COMPLEJO_POR_DEFECTO = 'claude-sonnet-5-5';
export const PROVEEDORES_TEXTO = ['openai', 'anthropic'];
export const MODELO_TRANSCRIPCION_POR_DEFECTO = 'gpt-4o-mini-transcribe';
export const MODELO_VOZ_POR_DEFECTO = 'gpt-4o-mini-tts';

/**
 * Qué acepta cada modelo y cuánto cuesta. Fuente: developers.openai.com/api/docs/models
 * y /pricing (verificado el 2026-09-29, el 2026-09-30 y el 2026-10-04 en la auditoría
 * del gasto: Luna y gpt-5.4 cobran más arriba de 272.000 tokens de entrada, que acá
 * no pasa porque lo que se manda está topeado en IA_MAX_CARACTERES_ENTRADA).
 *  - precio: USD por millón de tokens [entrada, entrada en caché, salida,
 *    escritura en caché]. La escritura en caché (lo que entra al caché por
 *    primera vez) la cobran aparte los modelos nuevos (GPT-5.6 en adelante y
 *    Luna: 1,25 veces la entrada); en los demás no va y vale como la entrada.
 *    Verificado con la API real el 2026-10-04 (usage.*_tokens_details.cache_write_tokens).
 *  - razonamiento: el nivel de razonamiento que se manda si no se pide otro
 *    ('none' = sin pensar, lo más rápido y barato), o null si el modelo no lo acepta.
 *  - razonamientoConHerramientas: el nivel por defecto cuando el pedido lleva
 *    herramientas (el agente y Pipo con herramientas). Luna: 'low', que en la
 *    segunda prueba sacó los mensajes repetidos y buscó los horarios bien, por
 *    el mismo precio.
 *  - niveles: los niveles que acepta (verificado con la API real el 2026-09-30:
 *    Luna no acepta 'minimal').
 *  - herramientasConRazonamiento: 'responses' si en Chat Completions el modelo
 *    solo acepta herramientas con 'none' (Luna y gpt-5.4-mini: OpenAI responde
 *    400 "use /v1/responses"). Con herramientas y otro nivel, la capa va sola
 *    por la Responses API. Ver docs/crm-prueba-luna.md, "Segunda prueba".
 *  - cache24h: acepta `prompt_cache_retention: '24h'` (verificado con la API real el
 *    2026-10-14: Luna lo acepta y la parte fija del pedido queda guardada; sin eso,
 *    OpenAI la guarda unos minutos y la primera pregunta de Pipo llegaba sin caché).
 *  - temperatura: si acepta `temperature` distinta de 1 (los modelos con
 *    razonamiento la rechazan: Luna devuelve 400).
 *  - porMinuto: USD por minuto de audio (transcripción y voz), para estimar y mostrar.
 */
const NIVELES_GPT5 = ['none', 'low', 'medium', 'high', 'xhigh'];

export const MODELOS = {
  'gpt-6-luna': { proveedor: 'openai', tareas: ['texto', 'vision'], precio: [0.1, 0.01, 0.5, 0.125], razonamiento: 'none', razonamientoConHerramientas: 'low', cache24h: true, niveles: [...NIVELES_GPT5, 'max'], herramientasConRazonamiento: 'responses', temperatura: false, herramientas: true, json: true, imagenes: true, contexto: 1_050_000 },
  'gpt-5.4-mini': { proveedor: 'openai', tareas: ['texto', 'vision'], niveles: NIVELES_GPT5, herramientasConRazonamiento: 'responses', precio: [0.75, 0.075, 4.5], razonamiento: 'none', temperatura: false, herramientas: true, json: true, imagenes: true, contexto: 400_000 },
  'gpt-5.4': { proveedor: 'openai', tareas: ['texto', 'vision'], niveles: NIVELES_GPT5, herramientasConRazonamiento: 'responses', precio: [2.5, 0.25, 15], razonamiento: 'none', temperatura: false, herramientas: true, json: true, imagenes: true, contexto: 272_000 },
  'gpt-5.4-nano': { proveedor: 'openai', tareas: ['texto', 'vision'], niveles: NIVELES_GPT5, herramientasConRazonamiento: 'responses', precio: [0.2, 0.02, 1.25], razonamiento: 'none', temperatura: false, herramientas: true, json: true, imagenes: true, contexto: 400_000 },
  'gpt-4.1-mini': { proveedor: 'openai', tareas: ['texto', 'vision'], precio: [0.4, 0.1, 1.6], razonamiento: null, temperatura: true, herramientas: true, json: true, imagenes: true, contexto: 1_000_000 },
  'gpt-4o-mini': { proveedor: 'openai', tareas: ['texto', 'vision'], precio: [0.15, 0.075, 0.6], razonamiento: null, temperatura: true, herramientas: true, json: true, imagenes: true, contexto: 128_000 },
  // Audio: tokens de audio de entrada y de texto de salida (el audio se cuenta al precio del audio, 3 USD)
  // CV-217: Claude (precios de la API de Anthropic al 2026-10-06; Haiku 5.5 hasta 100K tokens de entrada,
  // que acá no se pasa por IA_MAX_CARACTERES_ENTRADA). La caché: leer 0,1x y escribir 1,25x la entrada.
  'claude-haiku-5-5': { proveedor: 'anthropic', tareas: ['texto', 'vision'], precio: [0.1, 0.01, 0.5, 0.125], razonamiento: null, temperatura: false, herramientas: true, json: true, imagenes: true, contexto: 1_000_000 },
  'claude-sonnet-5-5': { proveedor: 'anthropic', tareas: ['texto', 'vision'], precio: [2, 0.2, 10, 2.5], razonamiento: null, temperatura: false, herramientas: true, json: true, imagenes: true, contexto: 1_000_000 },
  'gpt-4o-mini-transcribe': { proveedor: 'openai', tareas: ['transcripcion'], precio: [3, 0, 5], porMinuto: 0.003 },
  'gpt-4o-transcribe': { proveedor: 'openai', tareas: ['transcripcion'], precio: [6, 0, 10], porMinuto: 0.006 },
  // Whisper cobra solo por minuto (devuelve los segundos, no tokens). El precio por token es para reservar de más.
  'whisper-1': { proveedor: 'openai', tareas: ['transcripcion'], precio: [6, 0, 10], porMinuto: 0.006 },
  // Voz: texto de entrada y audio de salida (12 USD por millón de tokens de audio, unos 0,015 USD por minuto)
  'gpt-4o-mini-tts': { proveedor: 'openai', tareas: ['voz'], precio: [0.6, 0, 12], porMinuto: 0.015 },
};

/** Un modelo que no está en la tabla: sin parámetros que pueda rechazar y cobrado como el más caro. */
const DESCONOCIDO = { proveedor: 'openai', tareas: ['texto'], precio: null, razonamiento: null, temperatura: false, herramientas: true, json: true, imagenes: false, contexto: 128_000, desconocido: true };

/** Lo que acepta un modelo (uno desconocido: lo más conservador). */
export const capacidadesDe = (modelo) => MODELOS[modelo] ?? DESCONOCIDO;

/** El precio más caro de la tabla (para no contar nunca de menos). */
export const PRECIO_MAS_CARO = [2.5, 0.25, 15, 3.125];

/**
 * Costo en USD por tokens, con los precios de la tabla (sin base: lo usan la
 * capa y el script de auditoría). `entrada` incluye lo leído del caché
 * (`cacheada`) y lo escrito en el caché (`escrita`). Un modelo sin precio
 * conocido se cuenta al más caro (nunca de menos).
 */
export function costoPorTokens(modelo, entrada = 0, salida = 0, cacheada = 0, escrita = 0) {
  const [a, c, b, w = a] = MODELOS[modelo]?.precio ?? PRECIO_MAS_CARO;
  const cache = Math.min(cacheada || 0, entrada || 0);
  const escritura = Math.min(escrita || 0, (entrada || 0) - cache);
  return (((entrada || 0) - cache - escritura) / 1e6) * a + (cache / 1e6) * c + (escritura / 1e6) * w + ((salida || 0) / 1e6) * b;
}

/** El minuto de audio más caro de la tabla: para un modelo de audio sin precio conocido (nunca de menos). */
export const POR_MINUTO_MAS_CARO = Math.max(...Object.values(MODELOS).map((m) => m.porMinuto ?? 0));

export const TAREAS = ['texto', 'vision', 'transcripcion', 'voz', 'imagen'];

const num = (v, def) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : def;
};

/** "uso=complejo,otro=gpt-5.4-nano" → { uso: 'complejo', otro: 'gpt-5.4-nano' } */
export function leerModelosPorUso(texto) {
  const out = {};
  for (const parte of String(texto || '').split(',')) {
    const [uso, modelo] = parte.split('=').map((s) => s?.trim());
    if (uso && modelo && /^[a-z0-9_]{1,40}$/.test(uso)) out[uso] = modelo;
  }
  return out;
}

/** "gpt-6-luna:low" → { modelo: 'gpt-6-luna', razonamiento: 'low' } (sin nivel: razonamiento null). */
export function leerModelo(texto) {
  const [modelo, nivel] = String(texto || '').trim().split(':').map((s) => s.trim());
  return { modelo: modelo || null, razonamiento: nivel || null };
}

/** La configuración de ahora (lee las variables en cada llamada). */
export function configIA(env = process.env) {
  const normal = leerModelo(env.IA_MODELO || env.OPENAI_MODEL || MODELO_POR_DEFECTO);
  if (!normal.modelo) normal.modelo = MODELO_POR_DEFECTO;
  const complejo = leerModelo(env.IA_MODELO_COMPLEJO || MODELO_COMPLEJO_POR_DEFECTO);
  const vision = env.IA_MODELO_VISION ? leerModelo(env.IA_MODELO_VISION) : normal;
  return {
    proveedores: {
      texto: env.IA_PROVEEDOR_TEXTO || 'openai',
      vision: env.IA_PROVEEDOR_VISION || 'openai',
      transcripcion: env.IA_PROVEEDOR_TRANSCRIPCION || 'openai',
      voz: env.IA_PROVEEDOR_VOZ || 'openai',
      // Imagen queda definida pero sin proveedor conectado hasta el Bloque 20
      imagen: env.IA_PROVEEDOR_IMAGEN || 'ninguno',
    },
    modelos: {
      normal: normal.modelo,
      complejo: complejo.modelo || MODELO_COMPLEJO_POR_DEFECTO,
      vision: vision.modelo || normal.modelo,
      transcripcion: env.IA_MODELO_TRANSCRIPCION || env.OPENAI_MODELO_TRANSCRIPCION || MODELO_TRANSCRIPCION_POR_DEFECTO,
      voz: env.IA_MODELO_VOZ || MODELO_VOZ_POR_DEFECTO,
      imagen: env.IA_MODELO_IMAGEN || null,
      porUso: leerModelosPorUso(env.IA_MODELOS_POR_USO),
      // CV-217: los de Claude, cuando contesta Claude
      claude: { normal: env.IA_MODELO_CLAUDE || MODELO_CLAUDE_POR_DEFECTO, complejo: env.IA_MODELO_CLAUDE_COMPLEJO || MODELO_CLAUDE_COMPLEJO_POR_DEFECTO },
    },
    // Nivel de razonamiento pedido (null = el de la tabla del modelo)
    razonamiento: {
      normal: normal.razonamiento || env.IA_RAZONAMIENTO || null,
      complejo: complejo.razonamiento,
      vision: vision.razonamiento,
    },
    api: ['chat', 'responses'].includes(env.IA_API) ? env.IA_API : 'auto',
    limites: {
      porMinuto: num(env.IA_LIMITE_POR_MINUTO, 15),
      caracteresEntrada: num(env.IA_MAX_CARACTERES_ENTRADA, 120_000),
      audioBytes: num(env.IA_MAX_AUDIO_MB, 16) * 1024 * 1024,
      imagenBytes: num(env.IA_MAX_IMAGEN_MB, 8) * 1024 * 1024,
      vueltasHerramientas: num(env.IA_MAX_VUELTAS_HERRAMIENTAS, 4),
      llamadasPorPedido: num(env.IA_MAX_LLAMADAS_POR_PEDIDO, 30),
      topeGlobalMes: num(env.IA_TOPE_GLOBAL_USD_MES, null),
    },
  };
}

/**
 * El modelo de texto y su nivel de razonamiento para un uso: lo que diga
 * IA_MODELOS_POR_USO para ese uso ('normal', 'complejo' o un modelo, con o
 * sin ":nivel"), o el normal. Para visión, el de visión.
 */
export function eleccionPara(uso, cfg = configIA(), tarea = 'texto') {
  if (tarea === 'vision') return { modelo: cfg.modelos.vision, razonamiento: cfg.razonamiento.vision ?? (cfg.modelos.vision === cfg.modelos.normal ? cfg.razonamiento.normal : null) };
  const elegido = leerModelo(cfg.modelos.porUso[uso]);
  if (!elegido.modelo || elegido.modelo === 'normal') return { modelo: cfg.modelos.normal, razonamiento: elegido.razonamiento ?? cfg.razonamiento.normal ?? NIVEL_POR_USO_POR_DEFECTO[uso] ?? null };
  if (elegido.modelo === 'complejo') return { modelo: cfg.modelos.complejo, razonamiento: elegido.razonamiento ?? cfg.razonamiento.complejo };
  return elegido;
}

/** El modelo de texto para un uso (solo el nombre). */
export const modeloPara = (uso, cfg = configIA()) => eleccionPara(uso, cfg).modelo;

/**
 * El nivel de razonamiento que se manda: el pedido si el modelo lo acepta; si
 * no, el de la tabla (un nivel mal escrito en una variable no rompe la IA).
 * Sin pedido, un pedido con herramientas usa `razonamientoConHerramientas` si
 * el modelo lo tiene (Luna: 'low', ver la segunda prueba) y el resto, `razonamiento`.
 */
export function nivelDeRazonamiento(modelo, pedido = null, conHerramientas = false) {
  const cap = capacidadesDe(modelo);
  if (!cap.razonamiento) return null;
  if (pedido && (cap.niveles ?? [cap.razonamiento]).includes(pedido)) return pedido;
  if (pedido) console.warn(`[ia] el modelo ${modelo} no acepta el razonamiento "${pedido}": se usa el de la tabla`);
  return (conHerramientas && cap.razonamientoConHerramientas) || cap.razonamiento;
}

/**
 * Por qué API va el pedido: Chat Completions salvo que haga falta la
 * Responses API (herramientas con razonamiento en los modelos que lo piden).
 * IA_API ('chat' o 'responses') la fuerza, solo para pruebas.
 */
export function apiPara(modelo, razonamiento, conHerramientas, cfg = configIA()) {
  const cap = capacidadesDe(modelo);
  if (cfg.api !== 'auto' && !cap.desconocido) return cfg.api;
  if (cap.api === 'responses') return 'responses';
  if (conHerramientas && razonamiento && razonamiento !== 'none' && cap.herramientasConRazonamiento === 'responses') return 'responses';
  return 'chat';
}

/**
 * Tokens de salida que se permiten: los del texto visible más lugar para el
 * razonamiento (los tokens de razonamiento se cobran como salida y cuentan
 * en el tope; sin lugar, la respuesta llega cortada o vacía). En la prueba
 * del 2026-09-30, Luna en 'low' y 'medium' usó menos de 400 por llamada.
 */
export const RESERVA_RAZONAMIENTO = { none: 0, minimal: 500, low: 2000, medium: 4000, high: 8000, xhigh: 16000, max: 25000 };
export const tokensDeSalida = (maxTokens, razonamiento) => maxTokens + (RESERVA_RAZONAMIENTO[razonamiento] ?? 0);

/** Vueltas de herramientas por respuesta (bot, ensayo y Pipo usan la misma). */
export const maxVueltasHerramientas = () => configIA().limites.vueltasHerramientas;

/**
 * CV-217: el modelo de cada proveedor para una elección. Si contesta Claude,
 * lo complejo va a su modelo complejo y lo demás a Haiku; si contesta OpenAI,
 * un modelo de Claude pedido a mano pasa al normal de OpenAI.
 */
export function eleccionDelProveedor(proveedor, eleccion, cfg = configIA()) {
  const modelo = eleccion?.modelo ?? cfg.modelos.normal;
  const deEste = capacidadesDe(modelo).proveedor === proveedor && !capacidadesDe(modelo).desconocido;
  if (deEste) return { modelo, razonamiento: eleccion?.razonamiento ?? null };
  if (proveedor === 'anthropic') return { modelo: modelo === cfg.modelos.complejo ? cfg.modelos.claude.complejo : cfg.modelos.claude.normal, razonamiento: null };
  return { modelo: cfg.modelos.normal, razonamiento: cfg.razonamiento.normal };
}
