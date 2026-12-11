// Capa de IA · créditos para lo intensivo (IA1). Preparado y APAGADO.
//
// Lo básico de la IA (bot, Pipo, audios) entra en el cupo del mes (en USD, con
// la barra de uso). Lo intensivo (imágenes, por ejemplo) se va a pagar con
// créditos: una bolsa por empresa (ia_creditos_movimientos, migración 0049)
// que se carga y se descuenta por uso, con su registro.
//
// Mientras Maxi no defina los valores, está apagado: IA_CREDITOS=prendido lo
// prende para todas, o config.ia.creditos_prendidos para una empresa, y
// COSTO_EN_CREDITOS dice cuánto descuenta cada uso (null = sin definir: no se
// descuenta nada). No hay precios ni cobro.
import { MARCA } from '../config.js';
import { supabase } from '../db.js';
import { miembroActual } from './contexto.js';

/** Cuántos créditos descuenta cada uso intensivo. null = sin definir (no descuenta). 🙋 Los define Maxi. */
export const COSTO_EN_CREDITOS = {
  imagen_ambientar: null,
  imagen_generar: null,
};

/** ¿Están prendidos los créditos para esta empresa? */
export const creditosPrendidos = (config, env = process.env) => env.IA_CREDITOS === 'prendido' || config?.ia?.creditos_prendidos === true;

export class SinCreditos extends Error {
  constructor() {
    super(`No te quedan créditos de IA para esto. Escribinos a ${MARCA.soporte} para sumar más.`);
    this.code = 'IA_SIN_CREDITOS';
    this.status = 402;
  }
}

/** Saldo de la empresa (suma de movimientos, en la base). */
export async function saldoCreditos(ws) {
  const { data, error } = await supabase.rpc('halyon_creditos_saldo', { p_ws: ws });
  if (error) throw new Error(`créditos: ${error.message}`);
  return Number(data || 0);
}

async function mover(ws, cantidad, motivo, { uso = null, detalle = null, miembro = miembroActual(), runId = null } = {}) {
  const { data, error } = await supabase.rpc('halyon_creditos_mover', { p_ws: ws, p_cantidad: cantidad, p_motivo: motivo, p_uso: uso, p_detalle: detalle, p_miembro: miembro, p_run: runId });
  if (error) throw new Error(`créditos: ${error.message}`);
  return data; // null = no alcanzó
}

/** Carga créditos (Super Admin o una compra, cuando exista). Devuelve el saldo nuevo. */
export async function cargarCreditos(ws, cantidad, detalle = null) {
  if (!Number.isInteger(cantidad) || cantidad <= 0) throw new Error('La carga tiene que ser un número entero de créditos.');
  return mover(ws, cantidad, 'carga', { detalle });
}

/**
 * Descuenta lo que cuesta un uso. Devuelve { descontado, saldo } o, si están
 * apagados o el uso no tiene costo definido, { descontado: 0, apagado | sin_costo }.
 * Tira SinCreditos si no alcanza (y no descuenta nada).
 */
export async function descontarCreditos(ws, uso, { config = null, runId = null, detalle = null } = {}) {
  let cfg = config;
  if (!cfg) cfg = (await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle()).data?.config ?? {};
  if (!creditosPrendidos(cfg)) return { descontado: 0, apagado: true };
  const costo = COSTO_EN_CREDITOS[uso];
  if (!(costo > 0)) return { descontado: 0, sin_costo: true };
  const saldo = await mover(ws, -costo, 'uso', { uso, detalle, runId });
  if (saldo === null) throw new SinCreditos();
  return { descontado: costo, saldo };
}

/** Devuelve lo descontado (por ejemplo, si la imagen falló). */
export async function devolverCreditos(ws, uso, cantidad, detalle = null) {
  if (!(cantidad > 0)) return null;
  return mover(ws, cantidad, 'devolucion', { uso, detalle });
}

/** Lo que ve la empresa: si están prendidos y su saldo. */
export async function estadoCreditos(ws, config) {
  if (!creditosPrendidos(config)) return { prendidos: false, saldo: null };
  return { prendidos: true, saldo: await saldoCreditos(ws).catch(() => null) };
}
