// Límite de pedidos por clave en una ventana de tiempo (en memoria del proceso).
// Sirve para cuidar lo que cuesta plata (IA) o lo que se puede abusar (formularios públicos).
const cubetas = new Map(); // clave → { tiempos, ventana }
const MAX_CLAVES = 50_000;

/** true si se puede; false si se pasó del límite. */
export function dentroDelLimite(clave, maximo, ventanaMs) {
  const ahora = Date.now();
  const lista = (cubetas.get(clave)?.tiempos ?? []).filter((t) => ahora - t < ventanaMs);
  if (lista.length >= maximo) {
    cubetas.set(clave, { tiempos: lista, ventana: ventanaMs });
    return false;
  }
  lista.push(ahora);
  cubetas.set(clave, { tiempos: lista, ventana: ventanaMs });
  // Limpieza de vez en cuando: cada clave se mide con SU ventana (un límite de un día no se borra a los 10 minutos)
  if (cubetas.size > 5000) for (const [k, v] of cubetas) if (!v.tiempos.some((t) => ahora - t < v.ventana)) cubetas.delete(k);
  // Auditoría 05/10 (medio 6): tope duro de memoria; si siguen vivas demasiadas, se van las más viejas
  if (cubetas.size > MAX_CLAVES) for (const k of cubetas.keys()) {
    if (cubetas.size <= MAX_CLAVES) break;
    cubetas.delete(k);
  }
  return true;
}

/** Para las pruebas. */
export const _cubetas = cubetas;

/**
 * Auditoría 14/10: los topes generales (pocas claves fijas, como el de todos
 * los chats anónimos del día) van aparte. En el mapa de arriba, una avalancha
 * de IPs nuevas los borraba al recortar las claves más viejas, y el tope del
 * día volvía a cero.
 */
const generales = new Map();
export function dentroDelLimiteGeneral(clave, maximo, ventanaMs) {
  const ahora = Date.now();
  const lista = (generales.get(clave) ?? []).filter((t) => ahora - t < ventanaMs);
  if (lista.length >= maximo) {
    generales.set(clave, lista);
    return false;
  }
  lista.push(ahora);
  generales.set(clave, lista);
  return true;
}

/** Para las pruebas. */
export const _generales = generales;

// ─── Limitador general suave de la API (08/10, detección de abuso) ────────────
// Una ventana fija por clave (un número y la hora de inicio): no guarda cada
// pedido, así miles de cuentas no gastan memoria. Para la API con login
// (cuenta) y para cualquier pedido a ella (IP), y, contado aparte, para las
// páginas públicas que buscan la empresa por su dirección (app.js; además
// tienen sus propios límites, más finos). Los webhooks no pasan por acá.
const ventanas = new Map(); // clave → { desde, n }
const MAX_VENTANAS = 20_000;

/** true si el pedido entra; false si esa clave ya hizo `maximo` en la ventana actual. */
export function contarPedido(clave, maximo, ventanaMs = 60_000, ahora = Date.now()) {
  let v = ventanas.get(clave);
  if (!v || ahora - v.desde >= ventanaMs) {
    if (!v && ventanas.size >= MAX_VENTANAS) {
      for (const [k, x] of ventanas) if (ahora - x.desde >= ventanaMs) ventanas.delete(k);
      // Si siguen todas vivas, se va la más vieja (nunca crece sin tope)
      if (ventanas.size >= MAX_VENTANAS) ventanas.delete(ventanas.keys().next().value);
    }
    v = { desde: ahora, n: 0 };
    ventanas.set(clave, v);
  }
  v.n++;
  return v.n <= maximo;
}

const entero = (nombre, defecto) => {
  const n = Number(process.env[nombre]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : defecto;
};

/**
 * Los topes por minuto (variables de entorno, con valores holgados para el uso
 * normal: una pantalla pide 10 a 20 cosas al abrirse y varias pestañas suman).
 * API_LIMITE_CUENTA_MIN: por cuenta con login (300). API_LIMITE_IP_MIN: por IP
 * (600; una oficina comparte IP). API_LIMITE=off lo apaga.
 */
export const limitesGenerales = () => ({
  prendido: process.env.API_LIMITE !== 'off',
  porCuenta: entero('API_LIMITE_CUENTA_MIN', 300),
  porIp: entero('API_LIMITE_IP_MIN', 600),
});

/** Para las pruebas. */
export const _ventanas = ventanas;
