// Capa de IA · protecciones antes de llamar al modelo.
//  - Límite por persona y por minuto (con un aviso amable).
//  - Tope de lo que se manda: se recortan los historiales largos y no se
//    manda dos veces lo mismo.
//  - Tope de tamaño de archivos (audio e imagen).
import { dentroDelLimite } from '../lib/limite.js';
import { configIA } from './config.js';

export const AVISO_POR_MINUTO = 'Vas muy rápido con la IA 🙂 Esperá un minuto y probá de nuevo. Es para cuidar el uso incluido en tu plan.';
export const AVISO_POR_RATO = 'Usaste mucho la IA en poco tiempo. Esperá unos minutos y probá de nuevo.';

/**
 * ¿Puede esta persona hacer otro pedido de IA? Dos límites: por minuto
 * (IA_LIMITE_POR_MINUTO, 15 por defecto) y 40 cada 10 minutos (el de antes).
 * Devuelve null si puede o { status: 429, code, error, reintentar } si no.
 */
export function limitePersonaIA(user, cfg = configIA()) {
  if (!user?.uid) return null;
  if (!dentroDelLimite(`ia-min:${user.uid}`, cfg.limites.porMinuto, 60_000)) {
    return { status: 429, code: 'ia_por_minuto', error: AVISO_POR_MINUTO, reintentar: 60 };
  }
  if (!dentroDelLimite(`ia:${user.uid}`, 40, 10 * 60_000)) {
    return { status: 429, code: 'ia_por_rato', error: AVISO_POR_RATO, reintentar: 300 };
  }
  return null;
}

const largoDe = (m) => (typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content ?? '').length) + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0);

/** Recorta un texto largo dejando el principio y el final (lo del medio suele ser lo menos útil). */
export function recortarTexto(texto, max) {
  if (typeof texto !== 'string' || texto.length <= max) return texto;
  const mitad = Math.floor((max - 30) / 2);
  return `${texto.slice(0, mitad)}\n[… recortado …]\n${texto.slice(-mitad)}`;
}

/**
 * Lo que se le manda al modelo, dentro del tope de caracteres:
 *  1. No se repite contexto: un mensaje de sistema idéntico a otro anterior
 *     no se manda de nuevo, y dos mensajes iguales seguidos (mismo rol y
 *     texto, sin herramientas) quedan en uno.
 *  2. Los mensajes de sistema del principio se mantienen siempre (son las
 *     reglas); un mensaje suelto enorme se recorta.
 *  3. Si igual no entra, se sacan los mensajes más viejos de la charla, sin
 *     separar nunca un pedido de herramientas de sus respuestas.
 * Devuelve { mensajes, recortados, repetidos }.
 */
export function prepararMensajes(mensajes, maxCaracteres = configIA().limites.caracteresEntrada) {
  const lista = Array.isArray(mensajes) ? mensajes : [];
  // 1. Sin repetidos
  const sistemasVistos = new Set();
  const sinRepetir = [];
  let repetidos = 0;
  for (const m of lista) {
    if (m.role === 'system' && typeof m.content === 'string') {
      if (sistemasVistos.has(m.content)) {
        repetidos++;
        continue;
      }
      sistemasVistos.add(m.content);
    }
    const antes = sinRepetir.at(-1);
    if (antes && !m.tool_calls && !antes.tool_calls && m.role !== 'tool' && antes.role === m.role && typeof m.content === 'string' && antes.content === m.content) {
      repetidos++;
      continue;
    }
    sinRepetir.push(m);
  }
  // 2. Un mensaje suelto no puede ocupar más de la mitad del tope
  const porMensaje = Math.floor(maxCaracteres / 2);
  const acotados = sinRepetir.map((m) => (typeof m.content === 'string' && m.content.length > porMensaje ? { ...m, content: recortarTexto(m.content, porMensaje) } : m));
  const total = acotados.reduce((s, m) => s + largoDe(m), 0);
  if (total <= maxCaracteres) return { mensajes: acotados, recortados: 0, repetidos };

  // 3. Las reglas del principio quedan; de la charla, lo más nuevo que entre
  let inicio = 0;
  while (inicio < acotados.length && acotados[inicio].role === 'system') inicio++;
  const cabeza = acotados.slice(0, inicio);
  const resto = acotados.slice(inicio);
  // Bloques que no se separan: un pedido de herramientas con sus respuestas
  const bloques = [];
  for (const m of resto) {
    if (m.role === 'tool' && bloques.length && bloques.at(-1).some((x) => x.tool_calls)) bloques.at(-1).push(m);
    else bloques.push([m]);
  }
  let disponible = maxCaracteres - cabeza.reduce((s, m) => s + largoDe(m), 0);
  const quedan = [];
  for (let i = bloques.length - 1; i >= 0; i--) {
    const largo = bloques[i].reduce((s, m) => s + largoDe(m), 0);
    // Lo último (el pedido de ahora) siempre va, aunque no entre entero
    if (largo > disponible && quedan.length) break;
    quedan.unshift(bloques[i]);
    disponible -= largo;
  }
  // La charla no puede empezar con una respuesta de herramienta suelta
  while (quedan.length > 1 && quedan[0][0].role === 'tool') quedan.shift();
  const final = [...cabeza, ...quedan.flat()];
  return { mensajes: final, recortados: acotados.length - final.length, repetidos };
}

export class ArchivoMuyGrande extends Error {
  constructor(tipo, maxBytes) {
    super(`${tipo === 'audio' ? 'El audio' : 'La imagen'} pesa más de ${Math.round(maxBytes / 1024 / 1024)} MB. Probá con uno más liviano.`);
    this.code = 'IA_ARCHIVO_GRANDE';
    this.status = 413;
  }
}

/** Revisa el tamaño de un archivo antes de mandarlo al modelo (tira ArchivoMuyGrande). */
export function revisarArchivo(tipo, bytes, cfg = configIA()) {
  const max = tipo === 'audio' ? cfg.limites.audioBytes : cfg.limites.imagenBytes;
  if (!(Number(bytes) >= 0)) throw new ArchivoMuyGrande(tipo, max);
  if (bytes > max) throw new ArchivoMuyGrande(tipo, max);
}
