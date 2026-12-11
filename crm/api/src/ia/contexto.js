// Capa de IA · quién pide y cuántas veces en un mismo pedido.
//
// Cada pedido a la API corre dentro de un "contexto de IA" (app.js) con la
// persona que lo hizo. Así el gasto queda anotado por persona sin pasar el
// usuario por todas las funciones, y se cuentan las llamadas al modelo de un
// mismo pedido (protección contra bucles). El agente y las tareas automáticas
// corren sin persona.
import { AsyncLocalStorage } from 'node:async_hooks';

const almacen = new AsyncLocalStorage();

/**
 * Corre `fn` con la persona que pidió (memberId, uid). También guarda si es
 * Halyon trabajando como soporte sin haber confirmado (B2): así lo que sale
 * afuera (mensajes y mails a clientes) se frena en la capa de envío, venga de
 * donde venga (services/soporte.js).
 */
export function conPersona(user, fn) {
  return almacen.run({ miembro: user?.memberId ?? null, uid: user?.uid ?? null, llamadas: 0, desde: Date.now(), soporte: user?.soporte ? { empresa: user.soporteEmpresa ?? null, confirmado: !!user.soporteConfirmado } : null }, fn);
}

/**
 * Corre `fn` fuera del pedido actual (sin persona ni soporte). Lo usa la
 * bandeja de trabajos: el agente que contesta a otro cliente no tiene que heredar
 * a quien disparó la pasada (ni frenarse porque era Halyon como soporte).
 */
export const fueraDelPedido = (fn) => almacen.exit(fn);

/** Si el pedido actual es de soporte: { empresa, confirmado }; si no, null. */
export const soporteActual = () => almacen.getStore()?.soporte ?? null;

/**
 * Un pedido nuevo dentro del actual (misma persona, contador en cero). Lo usa
 * lo que hace muchas llamadas seguidas a propósito, como el Laboratorio (cada
 * cliente inventado cuenta como un pedido).
 */
export function nuevoPedidoIA(fn) {
  const actual = almacen.getStore();
  return almacen.run({ miembro: actual?.miembro ?? null, uid: actual?.uid ?? null, llamadas: 0, desde: Date.now(), soporte: actual?.soporte ?? null }, fn);
}

/**
 * 06/10: hasta cuándo puede esperar a la IA el pedido de una persona (Pipo y
 * lo que se pide desde la app): un minuto en total por defecto
 * (IA_PLAZO_PEDIDO_MS). El agente y las tareas automáticas no tienen persona
 * ni plazo (tienen sus reintentos en la bandeja). null = sin plazo.
 */
export function plazoDelPedido() {
  const s = almacen.getStore();
  if (!s?.uid || !s.desde) return null;
  return s.desde + Math.max(10_000, Number(process.env.IA_PLAZO_PEDIDO_MS ?? 60_000) || 60_000);
}

/** La persona del pedido actual (o null). */
export const miembroActual = () => almacen.getStore()?.miembro ?? null;

export class DemasiadasVueltas extends Error {
  constructor() {
    super('La IA dio demasiadas vueltas con este pedido y lo cortamos para cuidar el uso. Probá de nuevo con algo más concreto.');
    this.code = 'IA_DEMASIADAS_VUELTAS';
    this.status = 429;
  }
}

/** Suma una llamada al pedido actual; tira DemasiadasVueltas si se pasa del tope. Sin contexto (bot, tareas) no cuenta. */
export function contarLlamada(maximo) {
  const s = almacen.getStore();
  if (!s) return;
  s.llamadas += 1;
  if (s.llamadas > maximo) throw new DemasiadasVueltas();
}
