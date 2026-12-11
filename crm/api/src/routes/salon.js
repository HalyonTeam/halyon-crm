// Reserva de mesas (T2, Bloque 12): para los negocios de gastronomía, el
// salón con sus mesas, las reservas del día, qué mesa está libre a cada hora
// y la página pública para reservar. Las mesas las cargan dueños y
// administradores; las reservas, cualquiera que pueda escribir. Todo cuelga de
// /api/turnos/…, así el permiso de la sección Turnos vale también acá.
import { fijarEmpresa } from '../lib/pais.js';
import { formateador } from '../lib/hora.js';
import { puedeEscribir, requireRole, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { textoOpcional, uuid, validar, z, nombreDeAfuera } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { completaLaTarjeta, corregirVisita, sumarVisita, tarjetaParaLaPantalla } from '../services/fidelidad.js';
import { avisar } from '../services/notificaciones.js';
import { perfilDe } from '../services/plantillas.js';
import { CAMPOS_MESA, CAMPOS_RESERVA, crearReserva, horariosConMesa, mesasDe, mesasLibres, OCUPAN_MESA, reservasEntre, verMesa, verReserva, zonaDe } from '../services/salon.js';
import { configTurnos, contactoPorTelefono, diaCerrado, diaDeLaSemana, diaLocal, esDia, horaLocal, instante } from '../services/turnos.js';
import { linkDeLaPagina } from '../lib/link-pagina.js';
import { proximosFeriados } from '../services/feriados.js';
import { normalizarTelefono } from './contacts.js';
import { TOPE_PUBLICO } from './turnos.js';
import { cuandoTexto, whatsappParaReservar } from '../services/aviso-cliente.js';
import { confirmarSiEscribio } from '../services/reserva-whatsapp.js';
import { empresaPorDireccion } from '../services/empresas.js';

const fechaCorta = (iso) =>
  formateador('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

const SIN_SALON = 'Tu empresa no tiene reserva de mesas. Se elige en Configurar turnos → Tipo de negocio.';

async function empresa(ws) {
  const { data } = await supabase.from('workspaces').select('id, name, slug, commercial_name, logo_url, brand_color, config, plantillas, suspendida_at').eq('id', ws).maybeSingle();
  // 14/10: desde acá, la hora y el país de esta empresa (las páginas por link la encuentran acá)
  await fijarEmpresa(data);
  return data;
}

/** La empresa si es de gastronomía (plantilla Turnos y tipo de negocio gastronomía); si no, responde 403. */
async function conSalon(res, user) {
  const w = await empresa(wsId(user));
  if (!w || !perfilDe(w).turnos || configTurnos(w).tipo !== 'gastronomia') {
    json(res, 403, { ok: false, error: SIN_SALON });
    return null;
  }
  return w;
}

const personasValidas = (v, def = 2) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : def;
};

// ─── El salón ──────────────────────────────────────────────────────────────

/** GET /api/turnos/salon?dia=AAAA-MM-DD — las mesas y las reservas de ese día. */
export const handleSalon = async (_req, res, _params, url, user) => {
  const w = await conSalon(res, user);
  if (!w) return;
  const cfg = configTurnos(w);
  const dia = esDia(url.searchParams.get('dia')) ? url.searchParams.get('dia') : diaLocal(new Date());
  // La semana (de lunes a domingo) de ese día, para la tira de días de la pantalla
  const dow = (diaDeLaSemana(dia) + 6) % 7;
  const lunes = diaLocal(new Date(instante(dia, 12 * 60).getTime() - dow * 86_400_000));
  const domingo = diaLocal(new Date(instante(lunes, 12 * 60).getTime() + 6 * 86_400_000));
  const [mesas, reservas, semana, pendientes] = await Promise.all([
    mesasDe(w.id),
    reservasEntre(w.id, instante(dia, 0), instante(dia, 24 * 60), { todas: true }),
    reservasEntre(w.id, instante(lunes, 0), instante(domingo, 24 * 60), { todas: true }),
    // 14/10: con la cantidad exacta (la lista trae hasta 20; antes "en total" se cortaba en 20 y Hoy decía otro número)
    supabase.from('reservations').select(CAMPOS_RESERVA, { count: 'exact' }).eq('workspace_id', w.id).is('deleted_at', null).eq('status', 'requested').gte('start_at', new Date().toISOString()).order('start_at').limit(20),
  ]);
  const vistas = mesas.map(verMesa);
  const porDia = {};
  for (const r of semana) {
    if (['cancelled'].includes(r.status)) continue;
    const d = diaLocal(r.start_at);
    porDia[d] ??= { reservas: 0, personas: 0 };
    porDia[d].reservas++;
    porDia[d].personas += r.guests ?? 1;
  }
  json(res, 200, {
    ok: true,
    dia,
    por_dia: porDia,
    por_confirmar: (pendientes.data ?? []).map(verReserva),
    por_confirmar_total: pendientes.count ?? (pendientes.data ?? []).length,
    // T3 y M2: con los cierres y los feriados, la pantalla sabe qué días está cerrado (la misma cuenta que Turnos)
    config: { duracion_reserva: cfg.duracionReserva, intervalo: cfg.intervalo, horarios: cfg.horarios, confirmacion: cfg.confirmacion, cierres: cfg.cierres, feriados_abiertos: cfg.feriadosAbiertos },
    feriados: proximosFeriados(diaLocal(new Date()), 24, cfg.pais),
    cerrado: diaCerrado(cfg, dia)?.motivo ?? null,
    zonas: [...new Set(vistas.map((m) => m.zona))],
    mesas: vistas,
    // Solo las que empiezan ese día (las de la noche anterior que siguen de largo no se repiten)
    reservas: reservas.filter((r) => diaLocal(r.start_at) === dia).map(verReserva),
    // P3: la misma dirección de la página que en Configurar (una sola, CV-63)
    link: linkDeLaPagina(w.slug),
  });
};

/** M1: el servicio de una reserva según la hora (como la página: antes de las 17, mediodía; después, noche). */
export const servicioDeLaHora = (hhmm) => (hhmm < '17:00' ? 'Mediodía' : 'Noche');

/**
 * GET /api/turnos/salon/semana?desde=AAAA-MM-DD[&dias=7] (M1): las reservas de
 * un rango, por día y por servicio ("Martes · Cena · 9 reservas, 31 personas"),
 * con los días cerrados. La Semana de Reservas se arma con esto (antes leía la
 * tabla de turnos y salía vacía).
 */
export const handleSalonSemana = async (_req, res, _params, url, user) => {
  const w = await conSalon(res, user);
  if (!w) return;
  const cfg = configTurnos(w);
  const desde = esDia(url.searchParams.get('desde')) ? url.searchParams.get('desde') : diaLocal(new Date());
  const cuantos = Math.min(31, Math.max(1, Number.parseInt(url.searchParams.get('dias') ?? '', 10) || 7));
  const lista = Array.from({ length: cuantos }, (_, i) => diaLocal(instante(desde, 12 * 60 + i * 24 * 60)));
  const reservas = (await reservasEntre(w.id, instante(lista[0], 0), instante(lista[lista.length - 1], 24 * 60), { todas: true })).filter((r) => r.status !== 'cancelled');
  const dias = lista.map((dia) => {
    const delDia = reservas.filter((r) => diaLocal(r.start_at) === dia);
    const porServicio = new Map();
    for (const r of delDia) {
      const nombre = servicioDeLaHora(horaLocal(r.start_at));
      const x = porServicio.get(nombre) ?? { nombre, reservas: 0, personas: 0 };
      x.reservas++;
      x.personas += r.guests ?? 1;
      porServicio.set(nombre, x);
    }
    return {
      dia,
      cerrado: diaCerrado(cfg, dia)?.motivo ?? null,
      reservas: delDia.length,
      personas: delDia.reduce((s, r) => s + (r.guests ?? 1), 0),
      servicios: ['Mediodía', 'Noche'].map((n) => porServicio.get(n)).filter(Boolean),
    };
  });
  json(res, 200, { ok: true, dias });
};

/**
 * GET /api/turnos/salon/reservas?contacto=<id> (CV-28): las reservas de un
 * cliente (las por venir y las del último año), para la ficha y el costado de
 * la charla.
 */
export const handleReservasDelCliente = async (_req, res, _params, url, user) => {
  const w = await conSalon(res, user);
  if (!w) return;
  const contacto = url.searchParams.get('contacto');
  if (!uuid.safeParse(contacto).success) return json(res, 400, { ok: false, error: 'Falta el cliente.' });
  const desde = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from('reservations')
    .select(CAMPOS_RESERVA)
    .eq('workspace_id', w.id)
    .eq('contact_id', contacto)
    .is('deleted_at', null)
    .gte('start_at', desde)
    .order('start_at', { ascending: false })
    .limit(60);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, reservas: (data ?? []).map(verReserva) });
};

/**
 * GET /api/turnos/salon/libres?dia=&hora=&personas=[&ignorar=] — con hora: las
 * mesas libres en ese momento; sin hora: los horarios del día con lugar.
 */
export const handleLibres = async (_req, res, _params, url, user) => {
  const w = await conSalon(res, user);
  if (!w) return;
  const cfg = configTurnos(w);
  const dia = url.searchParams.get('dia');
  if (!esDia(dia)) return json(res, 400, { ok: false, error: 'Falta el día (AAAA-MM-DD)' });
  const personas = personasValidas(url.searchParams.get('personas'));
  const ignorar = uuid.safeParse(url.searchParams.get('ignorar')).success ? url.searchParams.get('ignorar') : null;
  const hora = url.searchParams.get('hora');
  // M2: un día cerrado dice por qué ("Los lunes no abre", "Feriado: …"), no "no queda mesa"
  const cerrado = diaCerrado(cfg, dia);
  if (!hora) return json(res, 200, { ok: true, horarios: await horariosConMesa({ ws: w.id, cfg, dia, personas, ignorar }), ...(cerrado ? { cerrado: cerrado.motivo } : {}) });
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return json(res, 400, { ok: false, error: 'La hora no es válida (HH:MM)' });
  const [h, m] = hora.split(':').map(Number);
  const inicio = instante(dia, h * 60 + m);
  const fin = new Date(inicio.getTime() + cfg.duracionReserva * 60_000);
  const [mesas, reservas] = await Promise.all([mesasDe(w.id, { soloActivas: true }), reservasEntre(w.id, inicio, fin)]);
  json(res, 200, { ok: true, inicio: inicio.toISOString(), mesas: mesasLibres({ mesas, reservas, inicio, fin, personas, ignorar }).map(verMesa) });
};

// ─── Mesas (dueños y administradores) ──────────────────────────────────────

const esquemaMesa = z.object({
  nombre: z.string().trim().min(1).max(60),
  capacidad: z.number().int().min(1).max(50),
  zona: z.string().trim().max(40).optional(),
  nota: textoOpcional(200),
  activa: z.boolean().optional(),
  orden: z.number().int().min(0).max(1000).optional(),
});

function filaDeMesa(d, antes = null) {
  const fila = {};
  if (d.nombre !== undefined) fila.name = d.nombre;
  if (d.capacidad !== undefined) fila.capacity = d.capacidad;
  if (d.nota !== undefined) fila.description = d.nota;
  if (d.activa !== undefined) fila.active = d.activa;
  if (d.orden !== undefined) fila.display_order = d.orden;
  if (d.zona !== undefined) fila.metadata = { ...(antes?.metadata ?? {}), zona: d.zona || 'Salón' };
  return fila;
}

export const handleNuevaMesa = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conSalon(res, user);
  if (!w) return;
  const d = validar(res, esquemaMesa, await readBody(req));
  if (!d) return;
  const { count } = await supabase.from('resources').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).eq('type', 'mesa').is('deleted_at', null);
  if ((count ?? 0) >= 200) return json(res, 409, { ok: false, error: 'Llegaste al máximo de 200 mesas.' });
  const { data, error } = await supabase
    .from('resources')
    .insert({ ...filaDeMesa({ zona: 'Salón', ...d }), type: 'mesa', workspace_id: w.id })
    .select(CAMPOS_MESA)
    .single();
  if (error) return supaErr(res, error);
  json(res, 201, { ok: true, mesa: verMesa(data) });
};

async function mesaDe(ws, id) {
  const { data } = await supabase.from('resources').select(CAMPOS_MESA).eq('id', id).eq('workspace_id', ws).eq('type', 'mesa').is('deleted_at', null).maybeSingle();
  return data;
}

export const handleCambiarMesa = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conSalon(res, user);
  if (!w) return;
  const d = validar(res, esquemaMesa.partial().refine((x) => Object.keys(x).length > 0, { message: 'Nada para cambiar', path: ['nombre'] }), await readBody(req));
  if (!d) return;
  const antes = await mesaDe(w.id, id);
  if (!antes) return json(res, 404, { ok: false, error: 'Mesa no encontrada' });
  const { data, error } = await supabase
    .from('resources')
    .update({ ...filaDeMesa(d, antes), updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', w.id)
    .select(CAMPOS_MESA)
    .single();
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, mesa: verMesa(data) });
};

export const handleBorrarMesa = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conSalon(res, user);
  if (!w) return;
  if (!(await mesaDe(w.id, id))) return json(res, 404, { ok: false, error: 'Mesa no encontrada' });
  // Con reservas por venir no se borra: primero hay que moverlas o cancelarlas
  const { count } = await supabase
    .from('reservations')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', w.id)
    .eq('resource_id', id)
    .is('deleted_at', null)
    .in('status', OCUPAN_MESA)
    .gte('end_at', new Date().toISOString());
  if ((count ?? 0) > 0) return json(res, 409, { ok: false, error: `Esa mesa tiene ${count} ${count === 1 ? 'reserva' : 'reservas'} por venir. Pasalas a otra mesa o cancelalas antes de borrarla.`, code: 'con_reservas' });
  const { error } = await supabase.from('resources').update({ deleted_at: new Date().toISOString(), active: false }).eq('id', id).eq('workspace_id', w.id);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true });
};

// ─── Reservas ──────────────────────────────────────────────────────────────

const esquemaReserva = z
  .object({
    inicio: z.string().datetime({ offset: true }),
    personas: z.number().int().min(1).max(50),
    mesa_id: uuid.nullish(),
    contacto_id: uuid.nullish(),
    nombre: z.string().trim().min(1).max(200).optional(),
    telefono: z.string().trim().min(6).max(40).optional(),
    notas: textoOpcional(1000),
  })
  .refine((d) => d.contacto_id || d.nombre, { message: 'Elegí un cliente o escribí su nombre', path: ['nombre'] });

export const handleNuevaReserva = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conSalon(res, user);
  if (!w) return;
  const d = validar(res, esquemaReserva, await readBody(req));
  if (!d) return;
  let contacto = null;
  if (d.contacto_id) {
    const { data } = await supabase.from('contacts').select('id, name, phone').eq('id', d.contacto_id).eq('workspace_id', w.id).is('deleted_at', null).maybeSingle();
    if (!data) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
    contacto = data;
  } else if (d.telefono) {
    contacto = await contactoPorTelefono(w.id, { nombre: d.nombre, telefono: normalizarTelefono(d.telefono), origen: 'directo' });
  }
  const r = await crearReserva({ ws: w.id, cfg: configTurnos(w), inicio: d.inicio, personas: d.personas, mesaId: d.mesa_id ?? null, contacto, nombre: d.nombre ?? null, notas: d.notas });
  if (r.error) return json(res, r.status, { ok: false, error: r.error, code: r.code });
  await registrarActividad({ workspaceId: w.id, contactId: contacto?.id ?? null, tipo: 'reserva', detalle: { id: r.reserva.id, mesa: r.reserva.mesa?.name ?? null, personas: d.personas, inicio: r.reserva.start_at }, user });
  json(res, 201, { ok: true, reserva: verReserva(r.reserva) });
};

const esquemaCambio = z
  .object({
    estado: z.enum(['requested', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show']).optional(),
    inicio: z.string().datetime({ offset: true }).optional(),
    personas: z.number().int().min(1).max(50).optional(),
    mesa_id: uuid.optional(),
    notas: textoOpcional(1000).optional(),
    // AU-62: "vinieron" que completa la tarjeta pide confirmarlo antes
    confirmar_premio: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).some((k) => k !== 'confirmar_premio'), { message: 'Nada para cambiar', path: ['estado'] });

const NOMBRE_ESTADO = { requested: 'pendiente', confirmed: 'confirmada', in_progress: 'en la mesa', completed: 'vinieron', cancelled: 'cancelada', no_show: 'no vinieron' };

export const handleCambiarReserva = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conSalon(res, user);
  if (!w) return;
  const d = validar(res, esquemaCambio, await readBody(req));
  if (!d) return;
  const { data: antes } = await supabase.from('reservations').select('*').eq('id', id).eq('workspace_id', w.id).is('deleted_at', null).maybeSingle();
  if (!antes) return json(res, 404, { ok: false, error: 'Reserva no encontrada' });
  // AU-62: si esto le completa la tarjeta, se confirma antes
  if (d.estado === 'completed' && antes.status !== 'completed' && !d.confirmar_premio) {
    const completa = await completaLaTarjeta({ w, contactId: antes.contact_id });
    if (completa) return json(res, 409, { ok: false, code: 'completa_tarjeta', error: completa.texto, premio: completa.premio, nombre: completa.nombre });
  }
  const cfg = configTurnos(w);
  const cambio = { updated_at: new Date().toISOString() };
  // Quien la toca, la vio (T12)
  if (!antes.visto_at) cambio.visto_at = cambio.updated_at;
  if (d.notas !== undefined) cambio.notes = d.notas;
  if (d.estado) cambio.status = d.estado;
  const mueve = d.inicio !== undefined || d.mesa_id !== undefined || d.personas !== undefined;
  if (mueve) {
    const ini = new Date(d.inicio ?? antes.start_at);
    // Si solo cambia la mesa o la cantidad, la reserva dura lo mismo que antes
    const dura = d.inicio !== undefined ? cfg.duracionReserva * 60_000 : new Date(antes.end_at) - new Date(antes.start_at);
    const fin = new Date(ini.getTime() + dura);
    const personas = d.personas ?? antes.guests ?? 1;
    const mesaId = d.mesa_id ?? antes.resource_id;
    const [mesas, reservas] = await Promise.all([mesasDe(w.id, { soloActivas: true }), reservasEntre(w.id, ini, fin)]);
    const mesa = mesas.find((m) => m.id === mesaId);
    if (!mesa) return json(res, 404, { ok: false, error: 'Mesa no encontrada' });
    if ((Number(mesa.capacity) || 1) < personas) return json(res, 409, { ok: false, error: `En ${mesa.name} entran hasta ${mesa.capacity} personas.`, code: 'no_entran' });
    if (!mesasLibres({ mesas, reservas, inicio: ini, fin, personas, ignorar: id }).some((m) => m.id === mesaId)) {
      return json(res, 409, { ok: false, error: `${mesa.name} ya está reservada en ese horario.`, code: 'ocupado' });
    }
    Object.assign(cambio, { resource_id: mesaId, guests: personas, start_at: ini.toISOString(), end_at: fin.toISOString() });
  }
  const { error } = await supabase.from('reservations').update(cambio).eq('id', id).eq('workspace_id', w.id);
  if (error) {
    if (error.code === '23P01') return json(res, 409, { ok: false, error: 'Esa mesa ya está reservada en ese horario.', code: 'ocupado' });
    return supaErr(res, error);
  }
  if (d.estado && d.estado !== antes.status) {
    await registrarActividad({ workspaceId: w.id, contactId: antes.contact_id, tipo: 'reserva_estado', detalle: { id, estado: NOMBRE_ESTADO[d.estado], inicio: antes.start_at }, user });
  }
  // La visita atendida suma en la tarjeta del cliente (T4), una sola vez por reserva
  const tarjeta = d.estado === 'completed' && antes.status !== 'completed' ? await sumarVisita({ w, contactId: antes.contact_id, reservaId: id, autor: user.memberId ?? null }) : null;
  // AU-62: corregir un "vinieron" descuenta lo que sumó (si el premio no se usó)
  const correccion = d.estado && d.estado !== 'completed' && antes.status === 'completed' ? await corregirVisita({ w, reservaId: id, autor: user.memberId ?? null }).catch((e) => ({ error: e.message })) : null;
  // Confirmar a quien ya escribió por WhatsApp: se le avisa por esa charla (AU-89)
  const confirmacion = d.estado === 'confirmed' && antes.status !== 'confirmed' ? await confirmarSiEscribio({ w, tabla: 'reservations', id }).catch(() => null) : null;
  const { data } = await supabase.from('reservations').select(CAMPOS_RESERVA).eq('id', id).single();
  json(res, 200, { ok: true, reserva: verReserva(data), ...(confirmacion ? { confirmacion } : {}), ...tarjetaParaLaPantalla(tarjeta), ...(correccion ? { correccion } : {}) });
};

export const handleBorrarReserva = async (_req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conSalon(res, user);
  if (!w) return;
  const { data, error } = await supabase.from('reservations').update({ deleted_at: new Date().toISOString() }).eq('id', id).eq('workspace_id', w.id).is('deleted_at', null).select('id, status').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Reserva no encontrada' });
  // AU-62: borrar una reserva completada descuenta lo que sumó (con la misma regla)
  const correccion = data.status === 'completed' ? await corregirVisita({ w, reservaId: id, autor: user.memberId ?? null }).catch((e) => ({ error: e.message })) : null;
  json(res, 200, { ok: true, ...(correccion ? { correccion } : {}) });
};

// ─── Página pública (sin login) ────────────────────────────────────────────

const NO_ENCONTRADA = 'Esta página para reservar no existe o no está activa.';

async function empresaPublica(slug) {
  const w = await empresaPorDireccion(slug, 'id, name, slug, commercial_name, logo_url, brand_color, config, plantillas, suspendida_at, archivada_at');
  if (!w || w.suspendida_at || w.archivada_at || !perfilDe(w).turnos || configTurnos(w).tipo !== 'gastronomia') return null;
  return w;
}

function limitar(req, res, clave, maximo, ventanaMs) {
  if (dentroDelLimite(`${clave}:${ipParaLimite(req)}`, maximo, ventanaMs)) return true;
  json(res, 429, { ok: false, error: 'Hiciste muchos pedidos seguidos. Esperá unos minutos y probá de nuevo.' });
  return false;
}

/** GET /api/public/mesas/:empresa/libres?dia=&personas= — horarios con mesa para esa cantidad. */
export const handlePublicoLibres = async (req, res, { empresa: slug }, url) => {
  if (!limitar(req, res, 'pub-mesas', 120, 10 * 60_000)) return;
  const w = await empresaPublica(slug);
  if (!w) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const dia = url.searchParams.get('dia');
  if (!esDia(dia)) return json(res, 400, { ok: false, error: 'Elegí un día' });
  const cfg = configTurnos(w);
  const mesas = await mesasDe(w.id, { soloActivas: true });
  const personas = personasValidas(url.searchParams.get('personas'));
  const horarios = await horariosConMesa({ ws: w.id, cfg, dia, personas, publico: true, mesas });
  // Afuera no se cuenta cuántas mesas quedan: solo si hay lugar
  const cerrado = diaCerrado(cfg, dia);
  json(res, 200, { ok: true, libres: horarios.map((h) => ({ inicio: h.inicio, hora: h.hora })), hasta: Math.max(0, ...mesas.map((m) => Number(m.capacity) || 1)), ...(cerrado ? { cerrado: cerrado.motivo } : {}) });
};

const esquemaPublica = z.object({
  inicio: z.string().datetime({ offset: true }),
  personas: z.number().int().min(1).max(50),
  nombre: nombreDeAfuera(),
  telefono: z.string().trim().min(6).max(40).regex(/^[+\d\s()-]+$/),
  notas: z.string().trim().max(500).optional(),
  // Trampa para robots: el formulario la deja vacía
  sitio: z.string().max(0).optional(),
});

/** POST /api/public/mesas/:empresa — reservar una mesa desde la página pública. */
export const handlePublicoReservar = async (req, res, { empresa: slug }) => {
  if (!limitar(req, res, 'pub-reserva-mesa', 6, 10 * 60_000)) return;
  const w = await empresaPublica(slug);
  if (!w) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const d = validar(res, esquemaPublica, await readBody(req));
  if (!d) return;
  const telefono = normalizarTelefono(d.telefono);
  const digitos = telefono.replace(/\D/g, '');
  if (digitos.length < 8) return json(res, 400, { ok: false, error: 'Revisá el teléfono: poné el número con característica.' });
  if (!dentroDelLimite(`pub-reserva-mesa-tel:${w.id}:${digitos.slice(-10)}`, 4, 24 * 60 * 60_000)) {
    return json(res, 409, { ok: false, code: 'tope', error: TOPE_PUBLICO });
  }
  const cfg = configTurnos(w);
  // Primero se mira que haya mesa, así no se crea el contacto de balde.
  // Auditoría 05/10 (medio 8): y antes que el tope por teléfono, así la respuesta no deja adivinar si ese teléfono tiene reservas
  const libres = await horariosConMesa({ ws: w.id, cfg, dia: diaLocal(d.inicio), personas: d.personas, publico: true });
  if (!libres.some((h) => h.inicio === new Date(d.inicio).toISOString())) return json(res, 409, { ok: false, error: 'Ese horario ya no tiene mesa libre. Elegí otro.', code: 'ocupado' });
  const { count } = await supabase
    .from('reservations')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', w.id)
    .is('deleted_at', null)
    .in('status', OCUPAN_MESA)
    .gte('start_at', new Date().toISOString())
    .ilike('contact_phone', `%${digitos.slice(-10)}`);
  // D4-8: el mismo mensaje genérico, que no confirma si ese teléfono ya tiene reservas
  if ((count ?? 0) >= 3) return json(res, 409, { ok: false, code: 'tope', error: TOPE_PUBLICO });
  const contacto = await contactoPorTelefono(w.id, { nombre: d.nombre, telefono, origen: 'otro', completarMail: false });
  const r = await crearReserva({
    ws: w.id,
    cfg,
    inicio: d.inicio,
    personas: d.personas,
    contacto: { ...contacto, name: d.nombre, phone: telefono },
    notas: d.notas || null,
    estado: cfg.confirmacion === 'manual' ? 'requested' : 'confirmed',
    origen: 'web',
    publico: true,
  });
  if (r.error) {
    if (contacto.nuevo) await supabase.from('contacts').delete().eq('id', contacto.id).eq('workspace_id', w.id);
    return json(res, r.status, { ok: false, error: r.error, code: r.code });
  }
  const x = r.reserva;
  await registrarActividad({ workspaceId: w.id, contactId: contacto.id, tipo: 'reserva', detalle: { id: x.id, mesa: x.mesa?.name ?? null, personas: d.personas, inicio: x.start_at, origen: 'web' } });
  await avisar({
    workspaceId: w.id,
    tipo: 'turno',
    titulo: `${cfg.confirmacion === 'manual' ? 'Reserva para confirmar' : 'Reserva nueva'}: ${d.nombre}`,
    cuerpo: `${d.personas} ${d.personas === 1 ? 'persona' : 'personas'} · ${fechaCorta(x.start_at)} · ${x.mesa?.name ?? 'Mesa'}`,
    link: `/crm/turnos?dia=${diaLocal(x.start_at)}&reserva=${x.id}`,
    mail: true,
  });
  // T15: la página lleva al cliente a mandarnos un WhatsApp con el mensaje ya escrito (y su código)
  const whatsapp = await whatsappParaReservar(w, { texto: `Hola! Reservé una mesa para ${d.personas} ${cuandoTexto(x.start_at)}. Mi código es ${x.codigo}.` });
  json(res, 201, { ok: true, reserva: { token: x.token, inicio: x.start_at, hora: horaLocal(x.start_at), personas: d.personas, estado: x.status, codigo: x.codigo, whatsapp } });
};

async function reservaPorToken(token) {
  if (!/^[A-Za-z0-9_-]{12,40}$/.test(token || '')) return null;
  const { data } = await supabase.from('reservations').select('id, workspace_id, start_at, end_at, status, guests, contact_id, contact_name, mesa:resources(name, metadata)').eq('token', token).is('deleted_at', null).maybeSingle();
  if (data) await fijarEmpresa(data.workspace_id);
  return data;
}

/** GET /api/public/reserva/:token — la reserva, para quien tiene el link. */
export const handlePublicoVerReserva = async (req, res, { token }) => {
  if (!limitar(req, res, 'pub-reserva-ver', 60, 10 * 60_000)) return;
  const r = await reservaPorToken(token);
  const w = r && (await empresa(r.workspace_id));
  if (!r || !w) return json(res, 404, { ok: false, error: 'No encontramos esa reserva.' });
  json(res, 200, {
    ok: true,
    empresa: { nombre: w.commercial_name || w.name, slug: w.slug, logo_url: w.logo_url, color: w.brand_color },
    reserva: {
      nombre: (r.contact_name || '').split(' ')[0] || null,
      personas: r.guests ?? 1,
      inicio: r.start_at,
      estado: r.status,
      zona: r.mesa ? zonaDe(r.mesa) : null,
      puede_cancelar: OCUPAN_MESA.includes(r.status) && r.status !== 'in_progress' && new Date(r.start_at) > new Date(),
    },
  });
};

/** POST /api/public/reserva/:token/cancelar — la cancela quien tiene el link. */
export const handlePublicoCancelarReserva = async (req, res, { token }) => {
  if (!limitar(req, res, 'pub-reserva-cancelar', 10, 10 * 60_000)) return;
  const r = await reservaPorToken(token);
  if (!r) return json(res, 404, { ok: false, error: 'No encontramos esa reserva.' });
  if (!OCUPAN_MESA.includes(r.status) || r.status === 'in_progress' || new Date(r.start_at) <= new Date()) return json(res, 409, { ok: false, error: 'Esta reserva ya no se puede cancelar desde acá.' });
  const { error } = await supabase.from('reservations').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', r.id);
  if (error) return supaErr(res, error);
  await registrarActividad({ workspaceId: r.workspace_id, contactId: r.contact_id, tipo: 'reserva_estado', detalle: { id: r.id, estado: 'cancelada', inicio: r.start_at, origen: 'cliente' } });
  await avisar({
    workspaceId: r.workspace_id,
    tipo: 'turno_cambio',
    titulo: `${r.contact_name || 'Un cliente'} canceló su reserva`,
    cuerpo: `${r.guests ?? 1} ${(r.guests ?? 1) === 1 ? 'persona' : 'personas'} · ${fechaCorta(r.start_at)}. La mesa quedó libre.`,
    link: `/crm/turnos?dia=${diaLocal(r.start_at)}&reserva=${r.id}`,
    mail: true,
  });
  json(res, 200, { ok: true });
};

export const rutas = [
  ['GET', '/api/turnos/salon', handleSalon],
  ['GET', '/api/turnos/salon/libres', handleLibres],
  ['GET', '/api/turnos/salon/semana', handleSalonSemana],
  ['GET', '/api/turnos/salon/reservas', handleReservasDelCliente],
  ['POST', '/api/turnos/salon/mesas', handleNuevaMesa],
  ['PATCH', '/api/turnos/salon/mesas/:id', handleCambiarMesa],
  ['DELETE', '/api/turnos/salon/mesas/:id', handleBorrarMesa],
  ['POST', '/api/turnos/salon/reservas', handleNuevaReserva],
  ['PATCH', '/api/turnos/salon/reservas/:id', handleCambiarReserva],
  ['DELETE', '/api/turnos/salon/reservas/:id', handleBorrarReserva],
];

/** Rutas sin login (la app.js las atiende antes de pedir el token). */
export const rutasPublicas = [
  ['GET', '/api/public/mesas/:empresa/libres', handlePublicoLibres],
  ['POST', '/api/public/mesas/:empresa', handlePublicoReservar],
  ['GET', '/api/public/reserva/:token', handlePublicoVerReserva],
  ['POST', '/api/public/reserva/:token/cancelar', handlePublicoCancelarReserva],
];
