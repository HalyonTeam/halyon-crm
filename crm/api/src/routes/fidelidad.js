// Fidelización (T4, Bloque 12): la tarjeta de sellos o puntos de cada
// cliente, el canje del premio y las gift cards, más las páginas públicas
// para que el cliente vea su tarjeta o su regalo. La configuración la cambian
// dueños y administradores; sumar, canjear y usar, cualquiera que pueda
// escribir. Todo cuelga de /api/turnos/…, así el permiso de la sección Turnos
// vale también acá.
import { fijarEmpresa } from '../lib/pais.js';
import { formateador, instanteLocal, sumarDias } from '../lib/hora.js';
import { puedeEscribir, requireRole, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { textoOpcional, uuid, validar, z } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { configFidelidad, limpiarCodigo, mover, nuevoCodigo, tarjetaDe, unidad, usarGiftCard, verGiftCard, verTarjeta } from '../services/fidelidad.js';
import { perfilDe } from '../services/plantillas.js';
import { configPedidos } from '../services/pedidos.js';
import { guardarConfig } from '../services/config-empresa.js';
import { planIncluye, textoNoIncluye } from '../services/planes.js';
import { puede } from '../services/permisos.js';
import { datosDelPase, linkGoogle, pkpass, walletDisponible } from '../services/wallet.js';
import { MONEDAS } from '../lib/monedas.js';

const CAMPOS_GIFT = 'id, workspace_id, codigo, token, concepto, monto, saldo, moneda, de_nombre, para_nombre, para_contact_id, mensaje, estado, vence_at, usada_at, created_at, updated_at';

async function empresa(ws) {
  const { data } = await supabase.from('workspaces').select('id, name, slug, commercial_name, logo_url, brand_color, config, plantillas, suspendida_at, archivada_at').eq('id', ws).maybeSingle();
  // 14/10: desde acá, la hora y el país de esta empresa (las páginas por link la encuentran acá)
  await fijarEmpresa(data);
  return data;
}

/**
 * La empresa si tiene Turnos o Pedidos; si no, responde 403. CV-186 (Maxi,
 * 12/10): la fidelidad y las gift cards también se usan en el POS de un
 * comercio (un almacén, un restaurante con delivery).
 */
async function conTurnos(res, user) {
  const w = await empresa(wsId(user));
  if (!w || !(perfilDe(w).turnos || configPedidos(w).usar)) {
    json(res, 403, { ok: false, error: 'La fidelización se usa con Turnos o con Pedidos.' });
    return null;
  }
  return w;
}

/** La tarjeta tiene que estar prendida para sumar, canjear o regalar. */
function conTarjeta(res, cfg) {
  if (cfg.activa) return true;
  json(res, 409, { ok: false, error: 'La tarjeta de fidelidad está apagada. Se prende en Configurar turnos → Fidelización.', code: 'apagada' });
  return false;
}

/**
 * D4-5 (Bloque 15): quien no tiene el permiso de ver montos no ve el monto ni
 * el saldo de las gift cards (sí el código, el estado y para quién es).
 */
export function taparGift(g) {
  if (g.monto === null) return g;
  return { ...g, monto: null, saldo: null, montos_ocultos: true };
}

async function giftsPara(user, lista) {
  const ve = await puede(user, 'montos');
  return lista.map((g) => (ve ? verGiftCard(g) : taparGift(verGiftCard(g))));
}

const verConfig = (cfg) => ({ activa: cfg.activa, tipo: cfg.tipo, por_visita: cfg.porVisita, meta: cfg.meta, premio: cfg.premio, gift_cards: cfg.giftCards, avisar: cfg.avisar });

async function contactoDe(ws, id) {
  if (!uuid.safeParse(id).success) return null;
  const { data } = await supabase.from('contacts').select('id, name, phone').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  return data;
}

// ─── Resumen y configuración ───────────────────────────────────────────────

const sinComodines = (t) => String(t ?? '').replace(/[,()'"\\%*_]/g, ' ').trim().slice(0, 60);

/** Los clientes que más vinieron en los últimos 180 días (turnos y reservas atendidos). */
async function losQueMasVienen(ws) {
  const desde = new Date(Date.now() - 180 * 86_400_000).toISOString();
  const [t, r] = await Promise.all([
    supabase.from('appointments').select('contact_id, start_at').eq('workspace_id', ws).eq('status', 'completed').is('deleted_at', null).not('contact_id', 'is', null).gte('start_at', desde).limit(10000),
    supabase.from('reservations').select('contact_id, start_at').eq('workspace_id', ws).eq('status', 'completed').is('deleted_at', null).not('contact_id', 'is', null).gte('start_at', desde).limit(10000),
  ]);
  const cuenta = new Map();
  for (const x of [...(t.data ?? []), ...(r.data ?? [])]) {
    const c = cuenta.get(x.contact_id) ?? { visitas: 0, ultima: null };
    c.visitas++;
    if (!c.ultima || x.start_at > c.ultima) c.ultima = x.start_at;
    cuenta.set(x.contact_id, c);
  }
  const top = [...cuenta.entries()].sort((a, b) => b[1].visitas - a[1].visitas || b[1].ultima.localeCompare(a[1].ultima)).slice(0, 10);
  if (!top.length) return [];
  const { data: contactos } = await supabase.from('contacts').select('id, name, phone').eq('workspace_id', ws).is('deleted_at', null).in('id', top.map(([id]) => id));
  const porId = new Map((contactos ?? []).map((c) => [c.id, c]));
  return top.filter(([id]) => porId.has(id)).map(([id, c]) => ({ id, nombre: porId.get(id).name, telefono: porId.get(id).phone, visitas: c.visitas, ultima_visita: c.ultima }));
}

const FILTROS_TARJETA = ['premio', 'cerca', 'dormidas'];
const ESTADOS_GIFT = ['activa', 'usada', 'vencida', 'anulada'];

/**
 * GET /api/turnos/fidelidad?q=&tarjetas=premio|cerca|dormidas&gifts=activa|usada|vencida|anulada
 * — la configuración, las tarjetas (con búsqueda y filtros), las gift cards y
 * los clientes que más vienen (T6, Bloque 15).
 */
export const handleVer = async (_req, res, _params, url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  const cfg = configFidelidad(w);
  const q = sinComodines(url?.searchParams.get('q'));
  const filtro = FILTROS_TARJETA.includes(url?.searchParams.get('tarjetas')) ? url.searchParams.get('tarjetas') : null;
  const estadoGift = ESTADOS_GIFT.includes(url?.searchParams.get('gifts')) ? url.searchParams.get('gifts') : null;
  const ahora = new Date().toISOString();

  let tq = supabase.from('fidelidad_tarjetas').select(`id, contact_id, token, saldo, ganado, canjes, ultima_visita_at, contact:contacts${q ? '!inner' : ''}(id, name, phone)`).eq('workspace_id', w.id);
  if (q) {
    const digitos = q.replace(/\D/g, '');
    tq = tq.or(digitos.length >= 3 ? `name.ilike.%${q}%,phone.ilike.%${digitos}%` : `name.ilike.%${q}%`, { referencedTable: 'contact' });
  }
  if (filtro === 'premio') tq = tq.gte('saldo', cfg.meta);
  if (filtro === 'cerca') tq = tq.lt('saldo', cfg.meta).gte('saldo', Math.max(1, cfg.meta - (cfg.tipo === 'puntos' ? cfg.porVisita * 2 : 2)));
  if (filtro === 'dormidas') tq = tq.lt('ultima_visita_at', new Date(Date.now() - 60 * 86_400_000).toISOString());

  let gq = supabase.from('gift_cards').select(CAMPOS_GIFT).eq('workspace_id', w.id);
  if (q) gq = gq.or(`codigo.ilike.%${q.toUpperCase()}%,para_nombre.ilike.%${q}%,de_nombre.ilike.%${q}%,concepto.ilike.%${q}%`);
  if (estadoGift === 'activa') gq = gq.eq('estado', 'activa').or(`vence_at.is.null,vence_at.gte.${ahora}`);
  if (estadoGift === 'vencida') gq = gq.eq('estado', 'activa').lt('vence_at', ahora);
  if (estadoGift === 'usada' || estadoGift === 'anulada') gq = gq.eq('estado', estadoGift);

  const [{ data: tarjetas }, { data: gifts }, { count: total }, { count: conPremio }, { data: activas }, top] = await Promise.all([
    tq.order('saldo', { ascending: false }).order('updated_at', { ascending: false }).limit(200),
    gq.order('created_at', { ascending: false }).limit(200),
    supabase.from('fidelidad_tarjetas').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id),
    supabase.from('fidelidad_tarjetas').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).gte('saldo', cfg.meta),
    supabase.from('gift_cards').select('id, vence_at').eq('workspace_id', w.id).eq('estado', 'activa').limit(5000),
    losQueMasVienen(w.id),
  ]);
  const { data: canjes } = await supabase.from('fidelidad_tarjetas').select('canjes').eq('workspace_id', w.id).gt('canjes', 0).limit(5000);
  const lista = (tarjetas ?? []).filter((t) => t.contact);
  json(res, 200, {
    ok: true,
    config: verConfig(cfg),
    resumen: {
      tarjetas: total ?? 0,
      con_premio: conPremio ?? 0,
      canjes: (canjes ?? []).reduce((s, t) => s + t.canjes, 0),
      gift_cards_activas: (activas ?? []).filter((g) => !g.vence_at || g.vence_at >= ahora).length,
    },
    tarjetas: lista.map((t) => ({ ...verTarjeta(t, cfg), cliente: { id: t.contact.id, nombre: t.contact.name, telefono: t.contact.phone } })),
    gift_cards: await giftsPara(user, gifts ?? []),
    los_que_mas_vienen: top,
  });
};

const esquemaConfig = z
  .object({
    activa: z.boolean().optional(),
    tipo: z.enum(['sellos', 'puntos']).optional(),
    por_visita: z.number().int().min(1).max(1000).optional(),
    meta: z.number().int().min(2).max(100000).optional(),
    premio: z.string().trim().min(1).max(120).optional(),
    gift_cards: z.boolean().optional(),
    avisar: z.boolean().optional(),
    // AU-66: pasar de sellos a puntos (o al revés) con tarjetas que ya tienen algo se confirma antes
    confirmar_tipo: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).some((k) => k !== 'confirmar_tipo'), { message: 'Nada para cambiar', path: ['activa'] });

/** PUT /api/turnos/fidelidad/config — cómo suma la tarjeta y cuál es el premio. */
export const handleGuardarConfig = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaConfig, await readBody(req));
  if (!d) return;
  const { confirmar_tipo: confirmarTipo, ...cambios } = d;
  if (cambios.activa && !planIncluye(w.config, 'fidelizacion')) return json(res, 403, { ok: false, code: 'plan_no_incluye', funcion: 'fidelizacion', error: textoNoIncluye('fidelizacion') });
  // AU-66: cambiar de sellos a puntos no convierte los saldos: se avisa antes
  const tipoAntes = configFidelidad(w).tipo;
  if (cambios.tipo && cambios.tipo !== tipoAntes && !confirmarTipo) {
    const { count } = await supabase.from('fidelidad_tarjetas').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).gt('saldo', 0);
    if (count) {
      const de = tipoAntes === 'sellos' ? 'sellos' : 'puntos';
      const a = cambios.tipo === 'sellos' ? 'sellos' : 'puntos';
      return json(res, 409, { ok: false, code: 'cambia_tipo', tarjetas: count, error: `${count === 1 ? 'Hay 1 tarjeta' : `Hay ${count} tarjetas`} con ${de}. Los saldos no se convierten: 3 ${de} pasan a ser 3 ${a}. ¿Seguís?` });
    }
  }
  const fidelidad = { ...(w.config?.fidelidad ?? {}), ...cambios };
  // La tarjeta de sellos tiene pocos casilleros: que entre en una tarjeta
  if ((fidelidad.tipo ?? 'sellos') === 'sellos' && Number(fidelidad.meta) > 30) return json(res, 400, { ok: false, error: 'Revisá "meta": una tarjeta de sellos tiene hasta 30.' });
  const config = { ...(w.config ?? {}), fidelidad };
  const { error } = await guardarConfig(w.id, w.config, config);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, config: verConfig(configFidelidad({ config })) });
};

// ─── La tarjeta de un cliente ──────────────────────────────────────────────

/** GET /api/turnos/fidelidad/cliente/:id — su tarjeta (si tiene), sus movimientos y sus gift cards. */
export const handleCliente = async (_req, res, { id }, _url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  const contacto = await contactoDe(w.id, id);
  if (!contacto) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  const cfg = configFidelidad(w);
  const tarjeta = await tarjetaDe(w.id, contacto.id);
  const ahora = new Date().toISOString();
  const [{ data: movs }, { data: gifts }, sinMarcarT, sinMarcarR] = await Promise.all([
    tarjeta
      ? supabase.from('fidelidad_movimientos').select('id, tipo, cantidad, motivo, created_at, anulado_at, autor:team_members(name), turno:appointments(start_at, service:services(name)), reserva:reservations(start_at, guests)').eq('workspace_id', w.id).eq('tarjeta_id', tarjeta.id).order('created_at', { ascending: false }).limit(30)
      : Promise.resolve({ data: [] }),
    supabase.from('gift_cards').select(CAMPOS_GIFT).eq('workspace_id', w.id).eq('para_contact_id', contacto.id).order('created_at', { ascending: false }).limit(20),
    // T1: los turnos (o reservas) que ya pasaron y nadie marcó: no suman a la tarjeta hasta que se marquen "Vino"
    supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).eq('contact_id', contacto.id).is('deleted_at', null).lt('end_at', ahora).in('status', ['confirmed', 'requested', 'pending_confirmation', 'reschedule_requested', 'human_required']),
    supabase.from('reservations').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).eq('contact_id', contacto.id).is('deleted_at', null).lt('end_at', ahora).in('status', ['confirmed', 'requested', 'in_progress']),
  ]);
  json(res, 200, {
    ok: true,
    config: verConfig(cfg),
    tarjeta: verTarjeta(tarjeta, cfg),
    // AU-66: de dónde salió cada punto (el turno o la reserva) y si esa visita se corrigió
    movimientos: (movs ?? []).map((m) => ({
      id: m.id,
      tipo: m.tipo,
      cantidad: m.cantidad,
      motivo: m.motivo,
      cuando: m.created_at,
      autor: m.autor?.name ?? null,
      anulado: !!m.anulado_at,
      origen: m.turno ? { que: m.turno.service?.name ?? 'Turno', cuando: m.turno.start_at } : m.reserva ? { que: `Mesa para ${m.reserva.guests ?? 1}`, cuando: m.reserva.start_at } : null,
    })),
    gift_cards: await giftsPara(user, gifts ?? []),
    sin_marcar: (sinMarcarT.count ?? 0) + (sinMarcarR.count ?? 0),
  });
};

const esquemaSumar = z.object({
  cantidad: z.number().int().min(-100000).max(100000).refine((n) => n !== 0, 'La cantidad no puede ser cero').optional(),
  motivo: textoOpcional(200),
  // T1 (05/10): "Vino sin turno": se suma a mano aunque tenga un turno sin marcar
  sin_turno: z.boolean().optional(),
});

/** Los estados de un turno o una reserva que todavía nadie marcó (ni vino ni no vino). */
const TURNO_SIN_MARCAR = ['confirmed', 'requested', 'pending_confirmation', 'reschedule_requested', 'human_required'];
const RESERVA_SIN_MARCAR = ['confirmed', 'requested', 'in_progress'];
const fechaYHora = (d) => formateador('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d));

/**
 * T1 (decisión de Maxi del 05/10): antes de sellar la tarjeta se pregunta si
 * vino al turno. Es el último turno (o reserva) del cliente que ya empezó y
 * nadie marcó; null si no tiene ninguno.
 */
export async function turnoPorSellar(ws, contactId, ahora = new Date()) {
  const hasta = ahora.toISOString();
  const [{ data: t }, { data: r }] = await Promise.all([
    supabase.from('appointments').select('id, start_at, service:services(name)').eq('workspace_id', ws).eq('contact_id', contactId).is('deleted_at', null).lte('start_at', hasta).in('status', TURNO_SIN_MARCAR).order('start_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('reservations').select('id, start_at, guests').eq('workspace_id', ws).eq('contact_id', contactId).is('deleted_at', null).lte('start_at', hasta).in('status', RESERVA_SIN_MARCAR).order('start_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const turno = t ? { tipo: 'turno', id: t.id, que: t.service?.name ?? 'Turno', inicio: t.start_at, cuando: fechaYHora(t.start_at) } : null;
  const reserva = r ? { tipo: 'reserva', id: r.id, que: `Mesa para ${r.guests ?? 1}`, inicio: r.start_at, cuando: fechaYHora(r.start_at) } : null;
  if (!turno || !reserva) return turno ?? reserva;
  return turno.inicio >= reserva.inicio ? turno : reserva;
}

/** GET /api/turnos/fidelidad/cliente/:id/por-sellar — T1: el turno por el que se preguntaría "¿Vino?". */
export const handlePorSellar = async (_req, res, { id }, _url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  const contacto = await contactoDe(w.id, id);
  if (!contacto) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  json(res, 200, { ok: true, turno: await turnoPorSellar(w.id, contacto.id) });
};

/** POST /api/turnos/fidelidad/cliente/:id/sumar — suma (o corrige) a mano. Sin cantidad, lo de una visita. */
export const handleSumar = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const cfg = configFidelidad(w);
  if (!conTarjeta(res, cfg)) return;
  const d = validar(res, esquemaSumar, await readBody(req));
  if (!d) return;
  const contacto = await contactoDe(w.id, id);
  if (!contacto) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  const cantidad = d.cantidad ?? cfg.porVisita;
  // Restar a mano es una corrección: la hacen dueños y administradores
  if (cantidad < 0 && !['owner', 'admin'].includes(user.role)) return json(res, 403, { ok: false, error: 'Restar de una tarjeta lo hace el dueño o un administrador.' });
  // T1: si tiene un turno que ya empezó y nadie marcó, primero se pregunta si vino (marcarlo "Vino" es lo que suma)
  if (cantidad > 0 && !d.sin_turno) {
    const pendiente = await turnoPorSellar(w.id, contacto.id);
    if (pendiente) return json(res, 409, { ok: false, code: 'vino_al_turno', error: `Antes de sumar: ¿vino a su ${pendiente.tipo === 'reserva' ? 'reserva' : 'turno'} del ${pendiente.cuando}?`, turno: pendiente });
  }
  const tarjeta = await tarjetaDe(w.id, contacto.id, { crear: true });
  const r = await mover({ ws: w.id, tarjetaId: tarjeta.id, cantidad, tipo: 'ajuste', motivo: d.motivo ?? (cantidad > 0 ? 'Sumado a mano' : 'Corrección'), autor: user.memberId ?? null });
  if (r.error) return json(res, r.status, { ok: false, error: r.error, code: r.code });
  await registrarActividad({ workspaceId: w.id, contactId: contacto.id, tipo: 'fidelidad', detalle: { accion: cantidad > 0 ? 'sumo' : 'resto', cantidad: Math.abs(cantidad), unidad: unidad(cfg, Math.abs(cantidad)), saldo: r.tarjeta.saldo }, user });
  json(res, 200, { ok: true, tarjeta: verTarjeta(r.tarjeta, cfg) });
};

const OPERACION_AJENA = 'Ese número de operación ya se usó con otra tarjeta. Recargá la pantalla y probá de nuevo.';
const esquemaOperacion = z.object({ operacion: uuid.optional() });

/**
 * POST /api/turnos/fidelidad/cliente/:id/canjear { operacion? } — entrega el
 * premio y descuenta lo que costó. AU-59: con el mismo número de operación,
 * un reintento no descuenta dos veces.
 */
export const handleCanjear = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const cfg = configFidelidad(w);
  if (!conTarjeta(res, cfg)) return;
  const d = validar(res, esquemaOperacion, await readBody(req));
  if (!d) return;
  const contacto = await contactoDe(w.id, id);
  if (!contacto) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  const tarjeta = await tarjetaDe(w.id, contacto.id);
  // Un reintento de un canje que ya se hizo: se devuelve igual, sin descontar de nuevo
  if (d.operacion && tarjeta) {
    const { data: hecho } = await supabase.from('fidelidad_movimientos').select('id, tarjeta_id').eq('workspace_id', w.id).eq('operacion', d.operacion).maybeSingle();
    // El número es de un canje de otra tarjeta: no es un reintento de este (no se da por hecho)
    if (hecho && hecho.tarjeta_id !== tarjeta.id) return json(res, 409, { ok: false, error: OPERACION_AJENA, code: 'operacion_ajena' });
    if (hecho) return json(res, 200, { ok: true, premio: cfg.premio, tarjeta: verTarjeta(tarjeta, cfg), repetido: true });
  }
  if (!tarjeta || tarjeta.saldo < cfg.meta) {
    const faltan = cfg.meta - (tarjeta?.saldo ?? 0);
    return json(res, 409, { ok: false, error: `Todavía le ${faltan === 1 ? 'falta' : 'faltan'} ${faltan} ${unidad(cfg, faltan)} para el premio.`, code: 'no_alcanza' });
  }
  const r = await mover({ ws: w.id, tarjetaId: tarjeta.id, cantidad: -cfg.meta, tipo: 'canje', motivo: cfg.premio, autor: user.memberId ?? null, operacion: d.operacion ?? null });
  if (r.error) return json(res, r.status, { ok: false, error: r.error, code: r.code });
  if (!r.repetido) await registrarActividad({ workspaceId: w.id, contactId: contacto.id, tipo: 'fidelidad', detalle: { accion: 'canje', premio: cfg.premio, saldo: r.tarjeta.saldo }, user });
  json(res, 200, { ok: true, premio: cfg.premio, tarjeta: verTarjeta(r.tarjeta, cfg), ...(r.repetido ? { repetido: true } : {}) });
};

// ─── Gift cards ────────────────────────────────────────────────────────────

/**
 * Un monto de plata: positivo y con hasta dos decimales (AU-58). Con más
 * decimales (0,999) el saldo y el estado de la gift card quedaban desparejos.
 */
const dosDecimales = (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const plata = z.number().positive().max(1e9).refine(dosDecimales, { message: 'El monto puede tener hasta dos decimales (centavos).' });

const esquemaGift = z
  .object({
    monto: plata.nullish(),
    concepto: textoOpcional(120),
    moneda: z.enum(MONEDAS).optional(),
    de_nombre: textoOpcional(120),
    para_nombre: textoOpcional(120),
    para_contacto_id: uuid.nullish(),
    mensaje: textoOpcional(300),
    vence: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  })
  .refine((d) => d.monto || d.concepto, { message: 'Poné un monto o qué regala (por ejemplo, "Un corte y color")', path: ['monto'] });

async function giftDe(ws, id) {
  if (!uuid.safeParse(id).success) return null;
  const { data } = await supabase.from('gift_cards').select(CAMPOS_GIFT).eq('id', id).eq('workspace_id', ws).maybeSingle();
  return data;
}

/** POST /api/turnos/fidelidad/gift-cards — crea una gift card con su código y su link. */
export const handleNuevaGift = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  if (!configFidelidad(w).giftCards) return json(res, 409, { ok: false, error: 'Las gift cards están apagadas. Se prenden en Configurar turnos → Fidelización.', code: 'apagada' });
  const d = validar(res, esquemaGift, await readBody(req));
  if (!d) return;
  if (d.para_contacto_id && !(await contactoDe(w.id, d.para_contacto_id))) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  let vence = null;
  if (d.vence) {
    // Vence al final de ese día (hora de la empresa)
    vence = /^\d{4}-\d{2}-\d{2}$/.test(d.vence) ? new Date(instanteLocal(sumarDias(d.vence, 1), 0).getTime() - 1000) : new Date(NaN);
    if (Number.isNaN(vence.getTime()) || vence < new Date()) return json(res, 400, { ok: false, error: 'Revisá "vence": tiene que ser una fecha por venir.' });
  }
  const fila = {
    workspace_id: w.id,
    concepto: d.concepto,
    monto: d.monto ?? null,
    saldo: d.monto ?? null,
    moneda: d.moneda ?? 'ARS',
    de_nombre: d.de_nombre,
    para_nombre: d.para_nombre,
    para_contact_id: d.para_contacto_id ?? null,
    mensaje: d.mensaje,
    vence_at: vence?.toISOString() ?? null,
    creada_por: user.memberId ?? null,
  };
  // El código es al azar: si justo se repite en la empresa, se prueba con otro
  for (let intento = 0; intento < 4; intento++) {
    const { data, error } = await supabase.from('gift_cards').insert({ ...fila, codigo: nuevoCodigo() }).select(CAMPOS_GIFT).single();
    if (!error) {
      if (data.para_contact_id) await registrarActividad({ workspaceId: w.id, contactId: data.para_contact_id, tipo: 'fidelidad', detalle: { accion: 'gift_card', codigo: data.codigo }, user });
      return json(res, 201, { ok: true, gift_card: (await giftsPara(user, [data]))[0] });
    }
    if (error.code !== '23505') return supaErr(res, error);
  }
  json(res, 500, { ok: false, error: 'No se pudo generar el código. Probá de nuevo.' });
};

/** GET /api/turnos/fidelidad/gift-cards/buscar?codigo= — para canjearla en el mostrador. */
export const handleBuscarGift = async (_req, res, _params, url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  const codigo = limpiarCodigo(url.searchParams.get('codigo'));
  if (!codigo) return json(res, 400, { ok: false, error: 'El código tiene 8 letras y números (por ejemplo, GC-7K4M-92QX).' });
  const { data } = await supabase.from('gift_cards').select(CAMPOS_GIFT).eq('workspace_id', w.id).eq('codigo', codigo).maybeSingle();
  if (!data) return json(res, 404, { ok: false, error: 'No hay una gift card con ese código.' });
  json(res, 200, { ok: true, gift_card: (await giftsPara(user, [data]))[0] });
};

const esquemaUsar = z.object({ monto: plata.nullish(), nota: textoOpcional(200), operacion: uuid.optional() });

/** POST /api/turnos/fidelidad/gift-cards/:id/usar — descuenta del saldo (o la usa entera si es por concepto). */
export const handleUsarGift = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaUsar, await readBody(req));
  if (!d) return;
  const g = await giftDe(w.id, id);
  if (!g) return json(res, 404, { ok: false, error: 'Gift card no encontrada' });
  // AU-59: un reintento con el mismo número de operación no descuenta dos veces
  if (d.operacion) {
    const { data: hecho } = await supabase.from('gift_card_movimientos').select('gift_card_id').eq('workspace_id', w.id).eq('operacion', d.operacion).maybeSingle();
    if (hecho && hecho.gift_card_id !== g.id) return json(res, 409, { ok: false, error: OPERACION_AJENA, code: 'operacion_ajena' });
  }
  const r = await usarGiftCard({ ws: w.id, id: g.id, monto: g.monto === null ? null : (d.monto ?? Number(g.saldo)), nota: d.nota, autor: user.memberId ?? null, operacion: d.operacion ?? null });
  if (r.error) return json(res, r.status, { ok: false, error: r.error });
  if (g.para_contact_id && !r.repetido) await registrarActividad({ workspaceId: w.id, contactId: g.para_contact_id, tipo: 'fidelidad', detalle: { accion: 'gift_card_usada', codigo: g.codigo }, user });
  json(res, 200, { ok: true, gift_card: (await giftsPara(user, [r.giftCard]))[0], ...(r.repetido ? { repetido: true } : {}) });
};

/** POST /api/turnos/fidelidad/gift-cards/:id/anular — la da de baja (dueños y administradores). */
export const handleAnularGift = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const g = await giftDe(w.id, id);
  if (!g) return json(res, 404, { ok: false, error: 'Gift card no encontrada' });
  if (g.estado !== 'activa') return json(res, 409, { ok: false, error: 'Esa gift card ya no está activa.' });
  const { data, error } = await supabase.from('gift_cards').update({ estado: 'anulada', updated_at: new Date().toISOString() }).eq('id', g.id).eq('workspace_id', w.id).eq('estado', 'activa').select(CAMPOS_GIFT).maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 409, { ok: false, error: 'Esa gift card ya no está activa.' });
  json(res, 200, { ok: true, gift_card: (await giftsPara(user, [data]))[0] });
};

// ─── Páginas públicas (sin login) ──────────────────────────────────────────

function limitar(req, res, clave, maximo, ventanaMs) {
  if (dentroDelLimite(`${clave}:${ipParaLimite(req)}`, maximo, ventanaMs)) return true;
  json(res, 429, { ok: false, error: 'Hiciste muchos pedidos seguidos. Esperá unos minutos y probá de nuevo.' });
  return false;
}

const marca = (w) => ({ nombre: w.commercial_name || w.name, slug: w.slug, logo_url: w.logo_url, color: w.brand_color });
const viva = (w) => w && !w.suspendida_at && !w.archivada_at && perfilDe(w).turnos;

/** GET /api/public/tarjeta/:token — la tarjeta del cliente: cuánto tiene y cuánto le falta. */
export const handlePublicoTarjeta = async (req, res, { token }) => {
  if (!limitar(req, res, 'pub-tarjeta', 60, 10 * 60_000)) return;
  if (!/^[a-f0-9]{32}$/.test(token || '')) return json(res, 404, { ok: false, error: 'Esa tarjeta no existe.' });
  const { data: t } = await supabase.from('fidelidad_tarjetas').select('workspace_id, saldo, canjes, ultima_visita_at, contact:contacts(name)').eq('token', token).maybeSingle();
  const w = t && (await empresa(t.workspace_id));
  const cfg = w && configFidelidad(w);
  if (!t || !viva(w) || !cfg.activa) return json(res, 404, { ok: false, error: 'Esa tarjeta no existe o ya no está activa.' });
  // T4 (Bloque 15): los botones de Google Wallet y Apple Wallet aparecen solo con las cuentas cargadas
  const wallet = walletDisponible();
  json(res, 200, {
    ok: true,
    empresa: marca(w),
    tarjeta: {
      // Solo el nombre de pila: el link lo puede ver cualquiera que lo tenga
      nombre: (t.contact?.name || '').split(' ')[0] || null,
      tipo: cfg.tipo,
      saldo: t.saldo,
      meta: cfg.meta,
      faltan: Math.max(0, cfg.meta - t.saldo),
      premio: cfg.premio,
      premio_listo: t.saldo >= cfg.meta,
      canjes: t.canjes,
      reservar: w.slug ? `/reservar/${w.slug}` : null,
      wallet: {
        google: wallet.google ? `/api/public/tarjeta/${token}/google` : null,
        apple: wallet.apple ? `/api/public/tarjeta/${token}/apple` : null,
      },
    },
  });
};

/** El pase de la tarjeta para Google o Apple Wallet (404 si no hay cuenta de emisor cargada). */
async function paseDeLaTarjeta(token) {
  if (!/^[a-f0-9]{32}$/.test(token || '')) return null;
  const { data: t } = await supabase.from('fidelidad_tarjetas').select('id, workspace_id, token, saldo, contact:contacts(name)').eq('token', token).maybeSingle();
  const w = t && (await empresa(t.workspace_id));
  const cfg = w && configFidelidad(w);
  if (!t || !viva(w) || !cfg.activa) return null;
  return datosDelPase({ w, tarjeta: t, cfg, nombre: (t.contact?.name || '').split(' ')[0] });
}

/** GET /api/public/tarjeta/:token/google — lleva a "Guardar en Google Wallet". */
export const handlePublicoGoogleWallet = async (req, res, { token }) => {
  if (!limitar(req, res, 'pub-tarjeta', 60, 10 * 60_000)) return;
  if (!walletDisponible().google) return json(res, 404, { ok: false, error: 'Google Wallet todavía no está disponible.' });
  const d = await paseDeLaTarjeta(token);
  if (!d) return json(res, 404, { ok: false, error: 'Esa tarjeta no existe o ya no está activa.' });
  res.writeHead(302, { Location: linkGoogle(d), 'Cache-Control': 'no-store' });
  res.end();
};

/** GET /api/public/tarjeta/:token/apple — el .pkpass para Apple Wallet. */
export const handlePublicoAppleWallet = async (req, res, { token }) => {
  if (!limitar(req, res, 'pub-tarjeta', 60, 10 * 60_000)) return;
  if (!walletDisponible().apple) return json(res, 404, { ok: false, error: 'Apple Wallet todavía no está disponible.' });
  const d = await paseDeLaTarjeta(token);
  if (!d) return json(res, 404, { ok: false, error: 'Esa tarjeta no existe o ya no está activa.' });
  try {
    const archivo = await pkpass(d);
    res.writeHead(200, { 'Content-Type': 'application/vnd.apple.pkpass', 'Content-Disposition': 'attachment; filename="tarjeta.pkpass"', 'Content-Length': archivo.length, 'Cache-Control': 'no-store' });
    res.end(archivo);
  } catch (err) {
    console.error('[wallet] no se pudo armar el pase de Apple:', err.message);
    json(res, 500, { ok: false, error: 'No pudimos armar el pase. Probá de nuevo en un rato.' });
  }
};

/** GET /api/public/regalo/:token — la gift card, para quien la recibió. */
export const handlePublicoRegalo = async (req, res, { token }) => {
  if (!limitar(req, res, 'pub-regalo', 60, 10 * 60_000)) return;
  if (!/^[a-f0-9]{32}$/.test(token || '')) return json(res, 404, { ok: false, error: 'Esa gift card no existe.' });
  const { data: g } = await supabase.from('gift_cards').select(CAMPOS_GIFT).eq('token', token).maybeSingle();
  const w = g && (await empresa(g.workspace_id));
  if (!g || !viva(w) || g.estado === 'anulada') return json(res, 404, { ok: false, error: 'Esa gift card no existe o ya no está activa.' });
  const v = verGiftCard(g);
  json(res, 200, {
    ok: true,
    empresa: marca(w),
    regalo: { codigo: v.codigo, concepto: v.concepto, monto: v.monto, saldo: v.saldo, moneda: v.moneda, de: v.de_nombre, para: v.para_nombre, mensaje: v.mensaje, estado: v.estado, vence: v.vence_at, reservar: w.slug ? `/reservar/${w.slug}` : null },
  });
};

export const rutas = [
  ['GET', '/api/turnos/fidelidad', handleVer],
  ['PUT', '/api/turnos/fidelidad/config', handleGuardarConfig],
  ['GET', '/api/turnos/fidelidad/cliente/:id', handleCliente],
  ['GET', '/api/turnos/fidelidad/cliente/:id/por-sellar', handlePorSellar],
  ['POST', '/api/turnos/fidelidad/cliente/:id/sumar', handleSumar],
  ['POST', '/api/turnos/fidelidad/cliente/:id/canjear', handleCanjear],
  ['GET', '/api/turnos/fidelidad/gift-cards/buscar', handleBuscarGift],
  ['POST', '/api/turnos/fidelidad/gift-cards', handleNuevaGift],
  ['POST', '/api/turnos/fidelidad/gift-cards/:id/usar', handleUsarGift],
  ['POST', '/api/turnos/fidelidad/gift-cards/:id/anular', handleAnularGift],
];

/** Rutas sin login (la app.js las atiende antes de pedir el token). */
export const rutasPublicas = [
  ['GET', '/api/public/tarjeta/:token', handlePublicoTarjeta],
  ['GET', '/api/public/tarjeta/:token/google', handlePublicoGoogleWallet],
  ['GET', '/api/public/tarjeta/:token/apple', handlePublicoAppleWallet],
  ['GET', '/api/public/regalo/:token', handlePublicoRegalo],
];
