// En qué se fue la IA, con palabras simples (decisión 4 de CV-71).
//
// Cada llamada a la IA se anota con un "uso" técnico (agent_runs.use_case y
// usage_events.event_type = 'ia_<uso>'). Acá se traduce a lo que entiende
// cualquiera, para el Super Admin y los informes de gasto:
//  - NOMBRE_USO_IA: uso técnico → categoría simple ("Agente que responde",
//    "Pipo en el CRM", "Resúmenes"…). Es lo que se muestra agrupado.
//  - DETALLE_USO_IA: uso técnico → qué es exactamente, para el detalle.
//  - USOS_DE_HALYON: lo que gasta Halyon para sí (Pipo en sus webs), que se
//    anota a la empresa Halyon Team y no es gasto de un cliente.
// Un uso nuevo que no esté en la lista cae por su prefijo (bot_, pipo_,
// imagen…) o en "Otros". Si agregás un uso en el código, sumalo acá.
// Sin base ni dependencias: lo pueden importar la API, los scripts y las pruebas.

export const CATEGORIAS_IA = {
  agente: 'Agente que responde',
  probar_agente: 'Probar el agente',
  pipo: 'Pipo en el CRM',
  pipo_ayuda: 'Pipo de ayuda (webs)',
  pipo_super: 'Pipo del Super Admin',
  resumenes: 'Resúmenes',
  respuestas: 'Respuestas sugeridas',
  deteccion: 'Detección de datos',
  audios: 'Audios',
  imagenes: 'Imágenes',
  otros: 'Otros',
};

const C = CATEGORIAS_IA;

/** Uso técnico → [categoría, detalle]. */
const USOS = {
  // El agente que contesta solo por WhatsApp (y elige el tema de la charla)
  bot_whatsapp: [C.agente, 'El agente contesta a un cliente'],
  bot_tema: [C.agente, 'El agente reconoce de qué habla el cliente'],
  // Tanda 16: el agente responde (o propone responder) un comentario de Instagram o Facebook
  bot_comentario: [C.agente, 'El agente responde un comentario'],
  // Ensayo y laboratorio: la empresa prueba su agente con clientes inventados
  bot_ensayo: [C.probar_agente, 'Prueba del agente con un cliente inventado'],
  // Pipo dentro del CRM
  asistente: [C.pipo, 'Charla con Pipo'],
  pipo_adjunto: [C.pipo, 'Pipo lee un archivo, una foto o un audio'],
  pipo_descripcion_producto: [C.pipo, 'Pipo escribe la descripción de un producto'],
  pipo_descripcion_propiedad: [C.pipo, 'Pipo escribe el aviso de una propiedad'],
  pipo_entrevista_bot: [C.pipo, 'Entrevista con Pipo para armar el agente'],
  pipo_aprender_charlas: [C.pipo, 'Pipo aprende de las charlas del equipo'],
  // P6: el resumen de Pipo a la mañana en Hoy
  pipo_manana: [C.pipo, 'Pipo cuenta cómo viene el día (Hoy, a la mañana)'],
  entrenador: [C.pipo, 'Práctica de ventas con Pipo'],
  entrenador_correccion: [C.pipo, 'Pipo corrige la práctica de ventas'],
  // Pipo en las webs de quien opera la instalación (lo paga el operador, no un cliente)
  pipo_web: [C.pipo_ayuda, 'Pipo en la web del producto'],
  pipo_team: [C.pipo_ayuda, 'Pipo en la web de la empresa'],
  // CV-74: las preguntas del Super Admin (lo paga Halyon)
  super_pipo: [C.pipo_super, 'Preguntas al Super Admin'],
  // Resúmenes
  analizar_charla: [C.resumenes, 'Resumen de una charla'],
  ponerme_al_dia: [C.resumenes, 'Ponerme al día'],
  // Textos sugeridos para mandar
  sugerir_respuesta: [C.respuestas, 'Respuesta sugerida en una charla'],
  redactar: [C.respuestas, 'Mejorar un mensaje antes de mandarlo'],
  seguimientos: [C.respuestas, 'Mensaje para retomar una charla quieta'],
  // Datos que la IA anota sola en la ficha
  completar_solo: [C.deteccion, 'Anotar solo los datos del cliente'],
  // Audios
  transcripcion: [C.audios, 'Pasar un audio a texto'],
  audio_acciones: [C.audios, 'Qué pide un audio y qué hacer'],
  voz: [C.audios, 'Responder con audio'],
  // Imágenes (con créditos, Bloque 20)
  imagen_ambientar: [C.imagenes, 'Ambientar una foto'],
  imagen_generar: [C.imagenes, 'Crear una imagen'],
};

/** Uso técnico → categoría simple. */
export const NOMBRE_USO_IA = Object.fromEntries(Object.entries(USOS).map(([uso, [categoria]]) => [uso, categoria]));

/** Uso técnico → qué es exactamente. */
export const DETALLE_USO_IA = Object.fromEntries(Object.entries(USOS).map(([uso, [, detalle]]) => [uso, detalle]));

/** Usos que paga Halyon para sí (no son gasto de un cliente). */
export const USOS_DE_HALYON = new Set(['pipo_web', 'pipo_team', 'super_pipo']);

// Para un uso que todavía no está en la lista: por su prefijo
const POR_PREFIJO = [
  [/^bot_/, C.agente],
  [/^(pipo_|entrenador|asistente)/, C.pipo],
  [/^(transcripcion|audio_|voz)/, C.audios],
  [/imagen/, C.imagenes],
];

/** El uso tal como viene de la base: "ia_bot_whatsapp" (usage_events) o "bot_whatsapp" (agent_runs). */
export const usoSinPrefijo = (uso) => String(uso ?? '').replace(/^ia_/, '');

/** La categoría simple de un uso (nunca vacía: "Otros" si no se reconoce). */
export function nombreUsoIA(uso) {
  const u = usoSinPrefijo(uso);
  if (NOMBRE_USO_IA[u]) return NOMBRE_USO_IA[u];
  for (const [re, nombre] of POR_PREFIJO) if (re.test(u)) return nombre;
  return C.otros;
}

/** Qué es exactamente un uso (si no se conoce, el nombre técnico con espacios). */
export const detalleUsoIA = (uso) => DETALLE_USO_IA[usoSinPrefijo(uso)] ?? (usoSinPrefijo(uso).replace(/_/g, ' ') || 'sin uso');

/**
 * Agrupa el consumo por uso (el `porUso` de consumoIA: { uso: { usd, pedidos } })
 * por categoría simple. Devuelve [{ nombre, usd, pedidos, usos: [...] }],
 * de mayor a menor gasto.
 */
export function agruparPorNombre(porUso = {}) {
  const grupos = new Map();
  for (const [uso, v] of Object.entries(porUso)) {
    const nombre = nombreUsoIA(uso);
    const g = grupos.get(nombre) ?? { nombre, usd: 0, pedidos: 0, usos: [] };
    g.usd += Number(v?.usd) || 0;
    g.pedidos += Number(v?.pedidos) || 0;
    g.usos.push(usoSinPrefijo(uso));
    grupos.set(nombre, g);
  }
  return [...grupos.values()].sort((a, b) => b.usd - a.usd || b.pedidos - a.pedidos);
}
