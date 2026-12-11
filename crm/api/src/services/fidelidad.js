// Fidelización (T4, Bloque 12): la tarjeta de cada cliente (sellos o puntos)
// que suma con cada visita, el canje del premio y las gift cards. La
// configuración vive en workspaces.config.fidelidad. Sumar, canjear y usar se
// hacen en la base en una sola sentencia (migración 0039), así dos pedidos a
// la vez no dejan saldo de más.
import { randomBytes } from 'node:crypto';
import { PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { avisarAlCliente, textoSello } from './aviso-cliente.js';
import { registrarActividad } from './actividad.js';
import { encolar, registrarManejador } from './trabajos.js';
import { actualizarGoogle, datosDelPase, walletDisponible } from './wallet.js';

const entre = (v, min, max, def) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(max, Math.max(min, Math.round(Number(v)))) : def);

/** Reglas de la tarjeta de la empresa, con valores por defecto (apagada hasta que el dueño la prende). */
export function configFidelidad(workspace) {
  const c = workspace?.config?.fidelidad ?? {};
  const tipo = c.tipo === 'puntos' ? 'puntos' : 'sellos';
  return {
    // CV-49: el plan Gratis no incluye fidelización (lo cargado queda guardado)
    activa: c.activa === true && workspace?.config?.plan?.funciones?.fidelizacion !== false,
    tipo,
    // Cuánto suma cada visita: un sello, o los puntos que elija el negocio
    porVisita: tipo === 'puntos' ? entre(c.por_visita, 1, 1000, 10) : 1,
    // Cuánto hace falta para el premio
    meta: tipo === 'puntos' ? entre(c.meta, 2, 100000, 100) : entre(c.meta, 2, 30, 10),
    premio: typeof c.premio === 'string' && c.premio.trim() ? c.premio.trim().slice(0, 120) : 'Un premio',
    giftCards: c.gift_cards !== false,
    // T5 (Bloque 15): al sumar por una visita, avisarle por WhatsApp (prendido por defecto)
    avisar: c.avisar !== false,
  };
}

/** Cómo se llama lo que suma: "sello" / "sellos" o "punto" / "puntos". */
export const unidad = (cfg, n) => (cfg.tipo === 'puntos' ? (n === 1 ? 'punto' : 'puntos') : n === 1 ? 'sello' : 'sellos');

export const linkDeTarjeta = (t) => `${PAGINAS_URL}/tarjeta/${t.token}`;
export const linkDeGiftCard = (g) => `${PAGINAS_URL}/regalo/${g.token}`;

const CAMPOS_TARJETA = 'id, workspace_id, contact_id, token, saldo, ganado, canjes, ultima_visita_at, created_at, updated_at';

/** La tarjeta del cliente. crear: si no tiene, se la da de alta. */
export async function tarjetaDe(ws, contactId, { crear = false } = {}) {
  const { data } = await supabase.from('fidelidad_tarjetas').select(CAMPOS_TARJETA).eq('workspace_id', ws).eq('contact_id', contactId).maybeSingle();
  if (data || !crear) return data ?? null;
  const { data: nueva, error } = await supabase.from('fidelidad_tarjetas').insert({ workspace_id: ws, contact_id: contactId }).select(CAMPOS_TARJETA).single();
  if (error) {
    // Dos pedidos a la vez: la otra la creó primero
    if (error.code === '23505') return tarjetaDe(ws, contactId);
    throw new Error(`No se pudo crear la tarjeta: ${error.message}`);
  }
  return nueva;
}

/** Error de la base → { status, error } para responder claro. */
function errorDeMovimiento(error) {
  if (error.code === 'P0002') return { status: 404, error: error.message };
  if (error.code === 'P0001') return { status: 409, error: error.message };
  if (error.code === '23505') return { status: 409, error: 'Esa visita ya había sumado.', code: 'ya_sumo' };
  if (error.code === '23503') return { status: 404, error: 'Ese dato es de otra empresa.' };
  return { status: 500, error: 'No se pudo guardar el movimiento' };
}

/**
 * Suma o resta en la tarjeta. Devuelve { tarjeta, repetido? } o { status, error }.
 * operacion (AU-59): el número de operación de la pantalla; con el mismo
 * número no se repite (un reintento o dos pedidos a la vez).
 */
export async function mover({ ws, tarjetaId, cantidad, tipo, motivo = null, turnoId = null, reservaId = null, autor = null, operacion = null }) {
  const { data, error } = await supabase.rpc('halyon_fidelidad_mover', {
    p_tarjeta: tarjetaId,
    p_ws: ws,
    p_cantidad: cantidad,
    p_tipo: tipo,
    p_motivo: motivo,
    p_turno: turnoId,
    p_reserva: reservaId,
    p_autor: autor,
    p_operacion: operacion,
  });
  if (error) return errorDeMovimiento(error);
  const { repetido, ...tarjeta } = data ?? {};
  return { tarjeta, ...(repetido ? { repetido: true } : {}) };
}

/**
 * Una visita atendida suma en la tarjeta del cliente (si la empresa tiene la
 * tarjeta prendida). Cada turno o reserva suma una sola vez. No tira errores:
 * marcar un turno como atendido nunca falla por la tarjeta.
 *
 * AU-61: si no se pudo sumar (la base no contestó), no se pierde: queda un
 * trabajo que lo reintenta solo y devuelve { pendiente: true }.
 */
export async function sumarVisita({ w, contactId, turnoId = null, reservaId = null, autor = null }) {
  const r = await intentarSumar({ w, contactId, turnoId, reservaId, autor });
  if (!r?.fallo) return r;
  try {
    await encolar({
      tipo: 'sumar_sello',
      clave: `sello:${turnoId ? `turno:${turnoId}` : `reserva:${reservaId}`}`,
      workspaceId: w.id,
      datos: { contact_id: contactId, turno_id: turnoId, reserva_id: reservaId, autor },
      maxIntentos: 6,
    });
  } catch (err) {
    console.error('[fidelidad] no se pudo dejar el reintento del sello:', err.message);
  }
  return { pendiente: true };
}

/** Un intento de sumar la visita. { fallo: mensaje } si hay que reintentar. */
async function intentarSumar({ w, contactId, turnoId = null, reservaId = null, autor = null }) {
  try {
    const cfg = configFidelidad(w);
    if (!cfg.activa || !contactId || (!turnoId && !reservaId)) return null;
    const tarjeta = await tarjetaDe(w.id, contactId, { crear: true });
    if (!tarjeta) return { fallo: 'sin tarjeta' };
    const r = await mover({ ws: w.id, tarjetaId: tarjeta.id, cantidad: cfg.porVisita, tipo: 'visita', motivo: 'Visita', turnoId, reservaId, autor });
    // Esa visita ya había sumado (un reintento que ya había llegado): no es un error
    if (r.code === 'ya_sumo') return null;
    if (r.error) return r.status >= 500 ? { fallo: r.error } : null;
    const aviso = cfg.avisar ? await avisarSello({ w, cfg, contactId, tarjeta: r.tarjeta }) : null;
    // T4: si el cliente guardó la tarjeta en Google Wallet, se actualiza sola
    if (walletDisponible().google) {
      const { data: c } = await supabase.from('contacts').select('name').eq('id', contactId).maybeSingle();
      actualizarGoogle(datosDelPase({ w, tarjeta: r.tarjeta, cfg, nombre: String(c?.name ?? '').split(' ')[0] })).catch(() => {});
    }
    return { tarjeta: r.tarjeta, sumo: cfg.porVisita, premio_listo: r.tarjeta.saldo >= cfg.meta, aviso };
  } catch (err) {
    console.warn('[fidelidad] no se pudo sumar la visita:', err.message);
    return { fallo: err.message };
  }
}

const CAMPOS_EMPRESA = 'id, name, slug, commercial_name, logo_url, brand_color, config, plantillas, suspendida_at';

// AU-61: el reintento del sello (hasta 6 veces: 30 s, 2 min, 8 min, 30 min, 2 h)
registrarManejador('sumar_sello', async (tr) => {
  const { contact_id: contactId, turno_id: turnoId, reserva_id: reservaId, autor } = tr.datos ?? {};
  // Solo si sigue marcado como que vino (si lo corrigieron mientras tanto, no suma)
  const { data: x } = turnoId
    ? await supabase.from('appointments').select('status, deleted_at').eq('id', turnoId).maybeSingle()
    : await supabase.from('reservations').select('status, deleted_at').eq('id', reservaId).maybeSingle();
  if (!x || x.deleted_at || x.status !== 'completed') return;
  const { data: w } = await supabase.from('workspaces').select(CAMPOS_EMPRESA).eq('id', tr.workspace_id).maybeSingle();
  if (!w) return;
  const r = await intentarSumar({ w, contactId, turnoId, reservaId, autor });
  if (r?.fallo) throw new Error(`No se pudo sumar el sello: ${r.fallo}`);
});

/** Lo que sumó la tarjeta, para la pantalla (AU-61: o que quedó para reintentar). */
export function tarjetaParaLaPantalla(tarjeta) {
  if (!tarjeta) return {};
  if (tarjeta.pendiente) return { tarjeta: { pendiente: true } };
  return { tarjeta: { saldo: tarjeta.tarjeta.saldo, sumo: tarjeta.sumo, premio_listo: tarjeta.premio_listo, aviso: tarjeta.aviso ?? null } };
}

/**
 * AU-62 (decisión de Maxi, 29/09): se corrigió un "vino" puesto por error.
 * Si el premio todavía no se usó, se descuenta lo que sumó esa visita; si ya
 * se usó, se respeta y el comercio se hace cargo. La tarjeta nunca queda en
 * negativo y la corrección queda en el historial. Devuelve null si esa visita
 * no había sumado, o { tarjeta, sumado, descontado, premio_usado }.
 */
export async function corregirVisita({ w, turnoId = null, reservaId = null, autor = null }) {
  const { data, error } = await supabase.rpc('halyon_fidelidad_corregir', { p_ws: w.id, p_turno: turnoId, p_reserva: reservaId, p_autor: autor, p_motivo: null });
  if (error) throw new Error(`No se pudo corregir la tarjeta: ${error.message}`);
  if (!data) return null;
  const cfg = configFidelidad(w);
  return { tarjeta: verTarjeta(data.tarjeta, cfg), sumado: data.sumado, descontado: data.descontado, premio_usado: data.premio_usado, unidad: unidad(cfg, data.sumado) };
}

/**
 * AU-62: ¿marcar "vino" le completa la tarjeta? Para pedir confirmación antes
 * ("Con esto Florencia completa su tarjeta y gana el premio. ¿Confirmás?").
 * Devuelve null o { nombre, premio, texto }.
 */
export async function completaLaTarjeta({ w, contactId }) {
  const cfg = configFidelidad(w);
  if (!cfg.activa || !contactId) return null;
  const t = await tarjetaDe(w.id, contactId);
  const saldo = t?.saldo ?? 0;
  if (saldo >= cfg.meta || saldo + cfg.porVisita < cfg.meta) return null;
  const { data: c } = await supabase.from('contacts').select('name').eq('id', contactId).eq('workspace_id', w.id).maybeSingle();
  const nombre = String(c?.name ?? '').split(' ')[0] || 'Este cliente';
  return { nombre, premio: cfg.premio, texto: `Con esto ${nombre} completa su tarjeta y gana el premio (${cfg.premio}). ¿Confirmás?` };
}

/**
 * T5 (Bloque 15): le cuenta al cliente por WhatsApp lo que sumó. Dentro de
 * las 24 h de su último mensaje, texto libre; si no, la plantilla
 * fidelidad_sumo (si está aprobada); si no hay ninguna, no sale nada.
 * Devuelve { enviado, explicacion? } y nunca tira error.
 */
export async function avisarSello({ w, cfg, contactId, tarjeta }) {
  try {
    const { data: c } = await supabase.from('contacts').select('id, name, phone').eq('id', contactId).eq('workspace_id', w.id).maybeSingle();
    if (!c?.phone) return { enviado: false, motivo: 'sin_telefono' };
    const negocio = w.commercial_name || w.name;
    const sumo = `${cfg.porVisita} ${unidad(cfg, cfg.porVisita)}`;
    const link = linkDeTarjeta(tarjeta);
    const texto = textoSello({ nombre: c.name, negocio, sumo: cfg.porVisita, unidad: unidad(cfg, cfg.porVisita), saldo: tarjeta.saldo, meta: cfg.meta, premio: cfg.premio, link });
    const r = await avisarAlCliente({
      ws: w.id,
      contactId: c.id,
      telefono: c.phone,
      texto,
      plantilla: { nombre: 'fidelidad_sumo', parametros: [String(c.name || '').split(' ')[0] || 'hola', sumo, negocio, `${tarjeta.saldo} de ${cfg.meta}`, link] },
      detalle: { tarjeta: tarjeta.id, tipo: 'sello' },
    });
    if (r.enviado) await registrarActividad({ workspaceId: w.id, contactId: c.id, tipo: 'aviso_cliente', detalle: { aviso: 'sello', por: r.enviado } }).catch(() => {});
    return { enviado: r.enviado, ...(r.enviado ? {} : { motivo: r.motivo, explicacion: r.explicacion }) };
  } catch (err) {
    console.warn('[fidelidad] no se pudo avisar:', err.message);
    return { enviado: false, motivo: 'error' };
  }
}

/** Cómo se ve una tarjeta en el CRM (con lo que falta para el premio). */
export function verTarjeta(t, cfg) {
  if (!t) return null;
  return {
    id: t.id,
    contact_id: t.contact_id,
    saldo: t.saldo,
    ganado: t.ganado,
    canjes: t.canjes,
    ultima_visita_at: t.ultima_visita_at,
    faltan: Math.max(0, cfg.meta - t.saldo),
    premio_listo: t.saldo >= cfg.meta,
    link: linkDeTarjeta(t),
  };
}

// ─── Gift cards ────────────────────────────────────────────────────────────

const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I: se dictan por teléfono

/** Código corto y fácil de dictar: "GC-7K4M-92QX". */
export function nuevoCodigo() {
  const b = randomBytes(8);
  const c = [...b].map((x) => LETRAS[x % LETRAS.length]).join('');
  return `GC-${c.slice(0, 4)}-${c.slice(4, 8)}`;
}

/** "gc 7k4m92qx" → "GC-7K4M-92QX" (como lo haya escrito la persona). */
export function limpiarCodigo(texto) {
  const todo = String(texto ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  // AU-65: el "GC" de adelante se saca solo si sobra (10 caracteres); con 8, el
  // código es ese, aunque empiece con GC ("GC4M92QX" es un código válido)
  const c = todo.length === 10 && todo.startsWith('GC') ? todo.slice(2) : todo;
  return c.length === 8 ? `GC-${c.slice(0, 4)}-${c.slice(4)}` : null;
}

export const vencida = (g, ahora = new Date()) => !!g.vence_at && new Date(g.vence_at) < ahora;

/** Cómo se ve una gift card en el CRM. */
export function verGiftCard(g) {
  return {
    id: g.id,
    codigo: g.codigo,
    concepto: g.concepto,
    monto: g.monto === null ? null : Number(g.monto),
    saldo: g.saldo === null ? null : Number(g.saldo),
    moneda: g.moneda,
    de_nombre: g.de_nombre,
    para_nombre: g.para_nombre,
    para_contact_id: g.para_contact_id,
    mensaje: g.mensaje,
    estado: g.estado === 'activa' && vencida(g) ? 'vencida' : g.estado,
    vence_at: g.vence_at,
    usada_at: g.usada_at,
    created_at: g.created_at,
    link: linkDeGiftCard(g),
  };
}

/**
 * Usa una gift card (con monto, parcial o total; por concepto, entera).
 * operacion (AU-59): con el mismo número no se descuenta dos veces.
 */
export async function usarGiftCard({ ws, id, monto = null, nota = null, autor = null, operacion = null }) {
  const { data, error } = await supabase.rpc('halyon_gift_card_usar', { p_id: id, p_ws: ws, p_monto: monto, p_nota: nota, p_autor: autor, p_operacion: operacion });
  if (error) {
    if (error.code === 'P0002') return { status: 404, error: error.message };
    if (error.code === 'P0001') return { status: 409, error: error.message };
    return { status: 500, error: 'No se pudo usar la gift card' };
  }
  const { repetido, ...giftCard } = data ?? {};
  return { giftCard, ...(repetido ? { repetido: true } : {}) };
}
