// ─── Canales ────────────────────────────────────────────────────────────────
// Un solo punto para mandar por WhatsApp (y después Instagram y Facebook),
// sea cual sea el proveedor que conecta la cuenta (docs/crm-plan-zernio.md,
// 3.2). Conversaciones, el agente y los recordatorios usan esto y no saben qué
// proveedor está abajo.
//
// Cada cuenta es una fila de cuentas_canal (migración 0027). Su `clave` es la
// que guardan los mensajes y las charlas; no cambia aunque cambie el proveedor.
import { supabase } from '../db.js';
import * as prueba from './prueba.js';
import { esCuentaDePrueba } from './prueba.js';
import * as zernio from './zernio.js';
import { frenarSiEsSoporte } from '../services/soporte.js';

const PROVEEDORES = { zernio };

/** La cuenta no está conectada (o su proveedor no manda por este camino). */
export class CuentaNoConectada extends Error {
  constructor(mensaje = 'Esta charla es de un WhatsApp que ya no está conectado') {
    super(mensaje);
    this.code = 'cuenta_no_conectada';
  }
}

const ACTIVA = (c) => c && c.estado !== 'desconectada';

/** La cuenta con esa clave (la de una charla), si sigue conectada. */
export async function cuentaDe(workspaceId, clave) {
  if (!workspaceId || !clave) return null;
  const { data } = await supabase.from('cuentas_canal').select('*').eq('workspace_id', workspaceId).eq('clave', clave).maybeSingle();
  return ACTIVA(data) ? data : null;
}

/** Las cuentas activas de la empresa (de un canal, si se pide), las más viejas primero. */
export async function cuentasDe(workspaceId, { canal = null } = {}) {
  let q = supabase.from('cuentas_canal').select('*').eq('workspace_id', workspaceId).neq('estado', 'desconectada');
  if (canal) q = q.eq('canal', canal);
  const { data } = await q.order('created_at', { ascending: true });
  return data ?? [];
}

/**
 * El WhatsApp principal de la empresa: el que se usa para escribir primero,
 * los recordatorios y lo que no viene de una charla. Conectado antes que
 * "conectando"; entre iguales, el más viejo.
 */
export async function whatsappPrincipal(workspaceId) {
  const cuentas = await cuentasDe(workspaceId, { canal: 'whatsapp' });
  return cuentas.find((c) => c.estado === 'conectada') ?? cuentas[0] ?? null;
}

/** Las cuentas de ejemplo (proveedor "simulado") se ven en la bandeja pero no mandan nada. */
export const EJEMPLO = 'Es una cuenta de ejemplo: no manda mensajes de verdad. Probá con una charla de una cuenta conectada.';

function proveedorDe(cuenta) {
  // Cuenta de prueba (empresas demo): "manda" sin salir a ningún lado y queda en la charla
  if (esCuentaDePrueba(cuenta)) return prueba;
  if (cuenta?.proveedor === 'simulado') throw new CuentaNoConectada(EJEMPLO);
  const p = PROVEEDORES[cuenta?.proveedor];
  if (!p) throw new CuentaNoConectada(`La cuenta ${cuenta?.nombre ?? ''} no se puede usar para mandar: hay que volver a conectarla.`.replace(/\s{2,}/g, ' '));
  return p;
}

/**
 * A quién se le manda. Se arma desde una charla (conv: { workspace_id, cuenta,
 * contacto_ref, externa_id?, id? }) o a mano ({ cuenta, telefono }).
 */
export async function destinoDeCharla(conv) {
  const cuenta = await cuentaDe(conv.workspace_id, conv.cuenta);
  if (!cuenta) throw new CuentaNoConectada();
  return { cuenta, telefono: conv.contacto_ref, externa: conv.externa_id ?? null, conversacionId: conv.id ?? null };
}

/** Si el proveedor abrió o nombró la conversación, se guarda en la charla. */
async function recordarExterna(destino, r) {
  if (!r?.externa || !destino.conversacionId || r.externa === destino.externa) return;
  await supabase.from('conversaciones').update({ externa_id: r.externa }).eq('id', destino.conversacionId);
}

/**
 * Cada función devuelve { externalId, raw, externa? }: externalId es el id
 * del mensaje en WhatsApp (wamid), igual para cualquier proveedor.
 * `idempotencia` (AU-22): clave estable del envío; un reintento con la misma
 * clave no manda otra vez (Zernio la respeta; Kapso, heredado, la ignora).
 */
export async function enviarTexto(destino, { texto, respondeA = null, idempotencia = null }) {
  // Halyon como soporte no le manda nada a un cliente sin confirmar (B2).
  // Una cuenta de prueba no le llega a nadie: no hace falta confirmar.
  if (!esCuentaDePrueba(destino.cuenta)) frenarSiEsSoporte();
  const r = await proveedorDe(destino.cuenta).enviarTexto(destino, { texto, respondeA, idempotencia });
  await recordarExterna(destino, r);
  return r;
}

/** tipo: image | video | audio | document. voz: nota de voz (.ogg). */
export async function enviarArchivo(destino, { buffer, mime, nombre, tipo, pie = null, voz = false, idempotencia = null }) {
  // Halyon como soporte no le manda nada a un cliente sin confirmar (B2).
  // Una cuenta de prueba no le llega a nadie: no hace falta confirmar.
  if (!esCuentaDePrueba(destino.cuenta)) frenarSiEsSoporte();
  const r = await proveedorDe(destino.cuenta).enviarArchivo(destino, { buffer, mime, nombre, tipo, pie, voz, idempotencia });
  await recordarExterna(destino, r);
  return r;
}

/** Plantilla aprobada (para escribir primero o fuera de las 24 h). */
export async function enviarPlantilla(destino, { nombre, idioma = 'es_AR', parametros = [], idempotencia = null }) {
  // Halyon como soporte no le manda nada a un cliente sin confirmar (B2).
  // Una cuenta de prueba no le llega a nadie: no hace falta confirmar.
  if (!esCuentaDePrueba(destino.cuenta)) frenarSiEsSoporte();
  const r = await proveedorDe(destino.cuenta).enviarPlantilla(destino, { nombre, idioma, parametros, idempotencia });
  await recordarExterna(destino, r);
  return r;
}

/** Plantillas de WhatsApp de una cuenta (todas: también las pendientes y rechazadas). */
export async function plantillasDe(cuenta, { todas = false } = {}) {
  if (cuenta?.proveedor === 'simulado') return [];
  const p = proveedorDe(cuenta);
  return p.listarPlantillas ? p.listarPlantillas(cuenta, { todas }) : [];
}

/** Pide una plantilla nueva en la cuenta de WhatsApp Business de ese número. */
export async function crearPlantillaEn(cuenta, { nombre, categoria, idioma = 'es_AR', texto, ejemplos = [] }) {
  return proveedorDe(cuenta).crearPlantilla(cuenta, { nombre, categoria, idioma, texto, ejemplos });
}

/**
 * CV-184: reaccionar a un mensaje con un emoji (null la saca). Le llega al
 * cliente, así que como soporte pide confirmar. Kapso (heredado) no puede.
 */
export async function reaccionar(destino, { externalId, emoji }) {
  if (!esCuentaDePrueba(destino.cuenta)) frenarSiEsSoporte();
  const p = proveedorDe(destino.cuenta);
  if (!p.reaccionar) throw Object.assign(new Error('Este número no permite reaccionar: hay que volver a conectarlo.'), { code: 'sin_reacciones', status: 400 });
  const r = await p.reaccionar(destino, { externalId, emoji });
  await recordarExterna(destino, r);
  return r;
}

/** Tildes azules del último mensaje recibido (no todos los proveedores pueden). */
export async function marcarLeido(destino, { externalId }) {
  const p = proveedorDe(destino.cuenta);
  if (p.marcarLeido) await p.marcarLeido(destino, { externalId });
}
