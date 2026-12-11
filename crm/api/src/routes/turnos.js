// Turnos (plantilla Turnos): la agenda de turnos del equipo, la configuración
// (servicios, horarios, equipo, reglas) y la página pública para sacar turno.
// La configuración la cambian dueños y administradores; los turnos, cualquiera
// que pueda escribir. Lo público va con límites de pedidos por IP y teléfono.
import { cuentasDe } from '../canales/index.js';
import { fijarEmpresa } from '../lib/pais.js';
import { formateador } from '../lib/hora.js';
import { puedeEscribir, requireRole, wsId } from '../auth.js';
import { DOMINIO_PAGINAS, MARCA, esSuperAdmin } from '../config.js';
import { supabase } from '../db.js';
import { fichaQueRestringe, turnoVisible } from '../services/permisos.js';
import { json, leerCrudo, readBody, supaErr } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { textoOpcional, uuid, validar, z, nombreDeAfuera } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { avisar } from '../services/notificaciones.js';
import { perfilDe } from '../services/plantillas.js';
import { calendarioDelDia } from '../services/tu-dia.js';
import { completaLaTarjeta, corregirVisita, sumarVisita, tarjetaParaLaPantalla } from '../services/fidelidad.js';
import {
  cerradoEl,
  clasesDelDia,
  DURACIONES_RESERVA,
  esClase,
  normalizarHorariosFijos,
  TIPOS_NEGOCIO,
  configTurnos,
  contactoPorTelefono,
  crearTurno,
  diaLocal,
  AgendaDesconocida,
  diasCerrados,
  diasConLugar,
  equipoActivo,
  esDia,
  horaLocal,
  horariosLibres,
  instante,
  normalizarHorarios,
  OCUPAN,
  HORAS_RECORDATORIO,
  normalizarPlanes,
  normalizarServiciosDe,
  yaAnotado,
} from '../services/turnos.js';
import { esSubdominioReservado } from '../lib/subdominios.js';
import { normalizarTelefono } from './contacts.js';
import { guardarConfig } from '../services/config-empresa.js';
import { aplicarCuponTurno, CUPON_POR_PERSONA, liberarCuponTurno, revisarCupon } from '../services/cupones.js';
import { cuandoVale, esquemaPromo, etiquetaDe, precioConPromo, promoParaMostrar } from '../services/promos.js';
import { incluyeDe } from '../services/combos.js';
import { feriadosDelPais, normalizarCierres, normalizarFeriadosAbiertos, PAISES_FERIADOS, proximosFeriados } from '../services/feriados.js';
import { cuandoTexto, whatsappParaReservar } from '../services/aviso-cliente.js';
import { confirmarSiEscribio } from '../services/reserva-whatsapp.js';
import { lugarParaOtroQueAtiende, planIncluye, textoNoIncluye } from '../services/planes.js';
import { cambiarDireccion, empresaPorDireccion } from '../services/empresas.js';
import { linkDeLaPagina } from '../lib/link-pagina.js';
import { cambiarFotoServicio, conFotoServicio, quitarFotoServicio } from '../services/fotos-servicio.js';
import { esImagen, MAX_BYTES, MIMES_FOTO } from '../services/fotos-propiedad.js';
import { contactoDelNegocio, redesPublicas } from '../services/datos-negocio.js';
import { MONEDAS } from '../lib/monedas.js';

const CAMPOS =
  'id, start_at, end_at, status, source, notes, cancellation_reason, contact_id, service_id, staff_member_id, contact_name_snapshot, contact_phone_snapshot, a_nombre_de, token, recordado_at, recordatorio_estado, recordatorio_detalle, visto_at, codigo, conversacion_id, whatsapp_at, aviso_fallo, inscripcion_id, inscripcion_inicio, precio, cupon_codigo, cupon_descuento, created_at, updated_at, service:services(id, name, color, duration_minutes, price, currency, cupo), staff:staff_members(id, name, color), contact:contacts(id, name, phone, email)';
// 10/10: foto_path (migración 0072), la foto del servicio
const CAMPOS_SERVICIO = 'id, name, slug, description, duration_minutes, price, currency, color, active, reserva_online, display_order, cupo, horarios_fijos, foto_path';
const CAMPOS_PERSONA = 'id, name, color, working_hours, team_member_id, active, display_order';

/**
 * CV-16: la foto y la descripción de cada persona que atiende. Si la columna
 * descripcion todavía no está (migración 0053), solo la foto.
 */
async function perfilesDePersonas(ws) {
  const leer = (campos) => supabase.from('staff_members').select(campos).eq('workspace_id', ws).is('deleted_at', null);
  let { data, error } = await leer('id, avatar_url, descripcion');
  if (error?.code === '42703') ({ data, error } = await leer('id, avatar_url'));
  if (error) return new Map();
  return new Map((data ?? []).map((p) => [p.id, { avatar_url: p.avatar_url ?? null, descripcion: p.descripcion ?? null }]));
}

async function empresa(ws) {
  const { data } = await supabase.from('workspaces').select('id, name, slug, commercial_name, logo_url, brand_color, config, plantillas, suspendida_at').eq('id', ws).maybeSingle();
  // 14/10: desde acá, la hora y el país de esta empresa (las páginas por link la encuentran acá)
  await fijarEmpresa(data);
  return data;
}

/** La empresa si tiene la plantilla Turnos; si no, responde 403. */
async function conTurnos(res, user) {
  const w = await empresa(wsId(user));
  if (!w || !perfilDe(w).turnos) {
    json(res, 403, { ok: false, error: 'Tu empresa no tiene turnos. Se prende desde el Super Admin.' });
    return null;
  }
  return w;
}

const fechaCorta = (iso) =>
  formateador('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

const slugDe = (t) =>
  String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'servicio';

async function slugLibre(ws, base, ignorar = null) {
  let slug = base;
  for (let n = 2; n < 100; n++) {
    let q = supabase.from('services').select('id').eq('workspace_id', ws).eq('slug', slug).is('deleted_at', null);
    if (ignorar) q = q.neq('id', ignorar);
    const { data } = await q.maybeSingle();
    if (!data) return slug;
    slug = `${base}-${n}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

async function servicioDe(ws, id) {
  const { data } = await supabase.from('services').select(CAMPOS_SERVICIO).eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  return data;
}

async function personaDe(ws, id) {
  const { data } = await supabase.from('staff_members').select('id, name').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  return data;
}

// ─── Agenda de turnos ──────────────────────────────────────────────────────

export const handleListar = async (_req, res, _params, url, user) => {
  if (!(await conTurnos(res, user))) return;
  const desde = url.searchParams.get('desde');
  const hasta = url.searchParams.get('hasta');
  let q = supabase.from('appointments').select(CAMPOS).eq('workspace_id', wsId(user)).is('deleted_at', null).order('start_at').limit(1000);
  if (desde && !Number.isNaN(Date.parse(desde))) q = q.gte('start_at', new Date(desde).toISOString());
  if (hasta && !Number.isNaN(Date.parse(hasta))) q = q.lt('start_at', new Date(hasta).toISOString());
  if (url.searchParams.get('contacto')) q = q.eq('contact_id', url.searchParams.get('contacto'));
  // "Solo lo suyo": quien atiende ve sus turnos y los sin asignar
  const ficha = await fichaQueRestringe(user);
  if (ficha) q = q.or(`staff_member_id.eq.${ficha},staff_member_id.is.null`);
  const { data, error } = await q;
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, turnos: data ?? [] });
};

/**
 * Horarios libres o, si el Google Calendar conectado no se puede leer, ninguno
 * y el aviso (A11): nunca se ofrece como libre algo que no se pudo revisar.
 */
async function libresOAviso(fn) {
  try {
    return { libres: await fn() };
  } catch (err) {
    if (err instanceof AgendaDesconocida) return { libres: [], agenda_desconocida: true, aviso: 'No pudimos revisar el Google Calendar conectado. Probá de nuevo en un rato.' };
    throw err;
  }
}

export const handleLibres = async (_req, res, _params, url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  const servicio = await servicioDe(w.id, url.searchParams.get('servicio') || '00000000-0000-0000-0000-000000000000');
  if (!servicio) return json(res, 404, { ok: false, error: 'Servicio no encontrado' });
  const dia = url.searchParams.get('dia');
  if (!esDia(dia)) return json(res, 400, { ok: false, error: 'Falta el día (AAAA-MM-DD)' });
  const cfg = configTurnos(w);
  const r = await libresOAviso(() => horariosLibres({ ws: w.id, cfg, servicio, dia, personaId: url.searchParams.get('persona') || null, ignorar: url.searchParams.get('ignorar') || null }));
  // Feriado, cierre o vacaciones (T10): se dice por qué no hay horarios (a mano se puede forzar)
  const cerrado = cerradoEl(cfg, dia);
  json(res, 200, { ok: true, ...r, ...(cerrado ? { cerrado: cerrado.motivo } : {}) });
};

const esquemaTurno = z
  .object({
    servicio_id: uuid,
    inicio: z.string().datetime({ offset: true }),
    persona_id: uuid.nullish(),
    contacto_id: uuid.nullish(),
    nombre: z.string().trim().min(1).max(200).optional(),
    telefono: z.string().trim().min(6).max(40).optional(),
    // CV-22: es para otra persona (el contacto es quien lo pidió)
    a_nombre_de: z.string().trim().max(120).nullish(),
    notas: textoOpcional(1000),
    forzar: z.boolean().optional(),
  })
  .refine((d) => d.contacto_id || d.nombre, { message: 'Elegí un cliente o escribí su nombre', path: ['nombre'] });

export const handleCrear = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaTurno, await readBody(req));
  if (!d) return;
  const servicio = await servicioDe(w.id, d.servicio_id);
  if (!servicio) return json(res, 404, { ok: false, error: 'Servicio no encontrado' });
  if (d.persona_id && !(await personaDe(w.id, d.persona_id))) return json(res, 404, { ok: false, error: 'Esa persona no está en el equipo' });
  let contacto = null;
  if (d.contacto_id) {
    const { data } = await supabase.from('contacts').select('id, name, phone').eq('id', d.contacto_id).eq('workspace_id', w.id).is('deleted_at', null).maybeSingle();
    if (!data) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
    contacto = data;
  } else if (d.telefono) {
    contacto = await contactoPorTelefono(w.id, { nombre: d.nombre, telefono: normalizarTelefono(d.telefono), origen: 'directo' });
  } else {
    const { data, error } = await supabase.from('contacts').insert({ workspace_id: w.id, name: d.nombre, source: 'directo' }).select('id, name, phone').single();
    if (error) return supaErr(res, error);
    contacto = data;
  }
  const r = await crearTurno({ ws: w.id, cfg: configTurnos(w), servicio, inicio: d.inicio, personaId: d.persona_id ?? null, contacto, aNombreDe: d.a_nombre_de || null, notas: d.notas, forzar: !!d.forzar, creadoPor: user.memberId ?? null });
  if (r.error) return json(res, r.status, { ok: false, error: r.error, code: r.code ?? (r.status === 409 ? 'ocupado' : undefined) });
  await registrarActividad({ workspaceId: w.id, contactId: contacto?.id, tipo: 'turno', detalle: { id: r.turno.id, servicio: servicio.name, inicio: r.turno.start_at }, user });
  const { data } = await supabase.from('appointments').select(CAMPOS).eq('id', r.turno.id).single();
  json(res, 201, { ok: true, turno: data });
};

const esquemaCambio = z
  .object({
    estado: z.enum(['pending_confirmation', 'confirmed', 'cancelled', 'completed', 'no_show']).optional(),
    inicio: z.string().datetime({ offset: true }).optional(),
    servicio_id: uuid.optional(),
    persona_id: uuid.nullish(),
    notas: textoOpcional(1000).optional(),
    motivo: textoOpcional(300).optional(),
    forzar: z.boolean().optional(),
    // AU-62: marcar "vino" que completa la tarjeta pide confirmarlo antes
    confirmar_premio: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).some((k) => !['forzar', 'motivo', 'confirmar_premio'].includes(k)), { message: 'Nada para cambiar', path: ['estado'] });

const NOMBRE_ESTADO = { pending_confirmation: 'pendiente', confirmed: 'confirmado', cancelled: 'cancelado', completed: 'vino', no_show: 'no vino' };

export const handleCambiar = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaCambio, await readBody(req));
  if (!d) return;
  const { data: antes } = await supabase.from('appointments').select('*').eq('id', id).eq('workspace_id', w.id).is('deleted_at', null).maybeSingle();
  if (!antes || !turnoVisible(await fichaQueRestringe(user), antes)) return json(res, 404, { ok: false, error: 'Turno no encontrado' });

  // AU-62 (decisión de Maxi): si este "vino" le completa la tarjeta, se confirma antes
  if (d.estado === 'completed' && antes.status !== 'completed' && !d.confirmar_premio) {
    const completa = await completaLaTarjeta({ w, contactId: antes.contact_id });
    if (completa) return json(res, 409, { ok: false, code: 'completa_tarjeta', error: completa.texto, premio: completa.premio, nombre: completa.nombre });
  }

  const cambio = { updated_at: new Date().toISOString() };
  // Quien lo toca, lo vio (T12)
  if (!antes.visto_at) cambio.visto_at = cambio.updated_at;
  if (d.notas !== undefined) cambio.notes = d.notas;
  if (d.estado) {
    cambio.status = d.estado;
    if (d.estado === 'cancelled') cambio.cancellation_reason = d.motivo || 'Lo canceló el equipo';
    // AU-43: deshacer una falta o un "no vino" deja el turno como estaba
    else if (antes.status === 'cancelled') cambio.cancellation_reason = null;
  }
  const mueve = d.inicio !== undefined || d.servicio_id !== undefined || d.persona_id !== undefined;
  if (mueve) {
    const servicio = await servicioDe(w.id, d.servicio_id ?? antes.service_id);
    if (!servicio) return json(res, 404, { ok: false, error: 'Servicio no encontrado' });
    // En una clase no se elige con quién: el lugar es de la clase (T1)
    const persona = esClase(servicio) ? null : d.persona_id !== undefined ? d.persona_id : antes.staff_member_id;
    if (persona && !(await personaDe(w.id, persona))) return json(res, 404, { ok: false, error: 'Esa persona no está en el equipo' });
    const ini = new Date(d.inicio ?? antes.start_at);
    // AU-42: la misma persona no queda dos veces en la misma clase
    if (esClase(servicio) && (await yaAnotado({ ws: w.id, servicioId: servicio.id, contactId: antes.contact_id, inicio: ini, ignorar: id }))) {
      return json(res, 409, { ok: false, error: 'Esa persona ya está anotada en esa clase.', code: 'ya_anotado' });
    }
    let asignada = persona ?? null;
    if (!d.forzar) {
      const { libres, agenda_desconocida, aviso } = await libresOAviso(() => horariosLibres({ ws: w.id, cfg: configTurnos(w), servicio, dia: diaLocal(ini), personaId: persona, ignorar: id }));
      if (agenda_desconocida) return json(res, 409, { ok: false, error: aviso, code: 'agenda_desconocida' });
      const hueco = libres.find((h) => h.inicio === ini.toISOString());
      if (!hueco) return json(res, 409, { ok: false, error: esClase(servicio) ? 'Esa clase no tiene lugar.' : 'Ese horario no está libre.', code: 'ocupado' });
      // AU-41: "con quien esté libre" queda con alguien que está libre, como al crear
      if (!esClase(servicio) && !asignada) asignada = hueco.personas?.[0] ?? null;
    }
    Object.assign(cambio, {
      service_id: servicio.id,
      staff_member_id: asignada,
      start_at: ini.toISOString(),
      end_at: new Date(ini.getTime() + (servicio.duration_minutes || 30) * 60_000).toISOString(),
      recordado_at: null,
      recordatorio_estado: null,
      recordatorio_detalle: null,
    });
  }
  // Mover o reactivar encima de otro turno solo si se fuerza (queda como
  // sobreturno). Si no, la base revisa que el horario siga libre (0019):
  // también al pasar un turno cancelado a confirmado (SA-10).
  const reactiva = d.estado && OCUPAN.includes(d.estado) && !OCUPAN.includes(antes.status);
  // AU-42: reactivar una inscripción no duplica al alumno en la clase
  if (reactiva && !mueve) {
    const serv = await servicioDe(w.id, antes.service_id);
    if (serv && esClase(serv) && antes.status === 'cancelled' && (await yaAnotado({ ws: w.id, servicioId: serv.id, contactId: antes.contact_id, inicio: antes.start_at, ignorar: id }))) {
      return json(res, 409, { ok: false, error: 'Esa persona ya está anotada en esa clase.', code: 'ya_anotado' });
    }
  }
  if (d.forzar && (mueve || reactiva)) cambio.sobreturno = true;
  else if (mueve) cambio.sobreturno = false;
  const { error } = await supabase.from('appointments').update(cambio).eq('id', id).eq('workspace_id', w.id);
  if (error) {
    if (error.code === '23P01') return json(res, 409, { ok: false, error: 'Ese horario ya está ocupado.', code: 'ocupado' });
    return supaErr(res, error);
  }
  if (d.estado && d.estado !== antes.status) {
    await registrarActividad({ workspaceId: w.id, contactId: antes.contact_id, tipo: 'turno_estado', detalle: { id, estado: NOMBRE_ESTADO[d.estado], inicio: antes.start_at }, user });
  } else if (mueve && cambio.start_at !== antes.start_at) {
    await registrarActividad({ workspaceId: w.id, contactId: antes.contact_id, tipo: 'turno_movido', detalle: { id, de: antes.start_at, a: cambio.start_at }, user });
  }
  // La visita atendida suma en la tarjeta del cliente (T4), una sola vez por turno
  const tarjeta = d.estado === 'completed' && antes.status !== 'completed' ? await sumarVisita({ w, contactId: antes.contact_id, turnoId: id, autor: user.memberId ?? null }) : null;
  // AU-62: si se corrige un "vino" (no vino, deshacer, cancelar), se descuenta lo que sumó
  const correccion = d.estado && d.estado !== 'completed' && antes.status === 'completed' ? await corregirVisita({ w, turnoId: id, autor: user.memberId ?? null }).catch((e) => ({ error: e.message })) : null;
  // Confirmar a quien ya escribió por WhatsApp: se le avisa por esa charla (AU-89)
  const confirmacion = d.estado === 'confirmed' && antes.status !== 'confirmed' ? await confirmarSiEscribio({ w, tabla: 'appointments', id }).catch(() => null) : null;
  const { data } = await supabase.from('appointments').select(CAMPOS).eq('id', id).single();
  json(res, 200, { ok: true, turno: data, ...(confirmacion ? { confirmacion } : {}), ...tarjetaParaLaPantalla(tarjeta), ...(correccion ? { correccion } : {}) });
};


/**
 * GET /api/turnos/dia?dia=AAAA-MM-DD — el calendario del día, igual al de Hoy
 * (04/10): filas (profesional, clase o mesa), bloques, huecos libres y lo cerrado.
 * Quien ve "solo lo suyo" recibe solo su fila.
 */
export const handleDia = async (_req, res, _params, url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  const dia = url.searchParams.get('dia');
  if (!esDia(dia)) return json(res, 400, { ok: false, error: 'Falta el día (AAAA-MM-DD)' });
  const mio = await fichaQueRestringe(user);
  json(res, 200, { ok: true, dia: await calendarioDelDia({ ws: w.id, empresa: w, perfil: perfilDe(w), dia, mio }) });
};

/** GET /api/turnos/clases?dia=AAAA-MM-DD — las clases del día con sus lugares y anotados (T1). */
/**
 * GET /api/turnos/clases?dia=AAAA-MM-DD — las clases de ese día, con su cupo.
 * C1: con ?desde=AAAA-MM-DD&dias=N (hasta 21), las de un rango (la Semana
 * dibuja una caja por clase, "Yoga 19:00 · 9 de 12", y no a cada alumno).
 */
export const handleClases = async (_req, res, _params, url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  const desde = url.searchParams.get('desde');
  const dia = url.searchParams.get('dia') ?? desde;
  if (!esDia(dia)) return json(res, 400, { ok: false, error: 'Falta el día (AAAA-MM-DD)' });
  const dias = desde ? Math.min(21, Math.max(1, Number.parseInt(url.searchParams.get('dias') ?? '', 10) || 7)) : 1;
  const { data: servicios } = await supabase.from('services').select(CAMPOS_SERVICIO).eq('workspace_id', w.id).is('deleted_at', null);
  const cfg = configTurnos(w);
  const lista = Array.from({ length: dias }, (_, i) => diaLocal(instante(dia, 12 * 60 + i * 24 * 60)));
  const porDia = await Promise.all(lista.map((d) => clasesDelDia({ ws: w.id, cfg, servicios: servicios ?? [], dia: d })));
  json(res, 200, { ok: true, clases: porDia.flat() });
};

export const handleBorrar = async (_req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  // "Solo lo suyo": no se borra el turno de otro profesional
  const ficha = await fichaQueRestringe(user);
  if (ficha) {
    const { data: t } = await supabase.from('appointments').select('staff_member_id').eq('id', id).eq('workspace_id', wsId(user)).is('deleted_at', null).maybeSingle();
    if (!t || !turnoVisible(ficha, t)) return json(res, 404, { ok: false, error: 'Turno no encontrado' });
  }
  const { data, error } = await supabase.from('appointments').update({ deleted_at: new Date().toISOString() }).eq('id', id).eq('workspace_id', wsId(user)).is('deleted_at', null).select('id, status').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Turno no encontrado' });
  // AU-62: borrar un turno que "vino" descuenta lo que sumó (con la misma regla que corregirlo)
  const correccion = data.status === 'completed' ? await corregirVisita({ w, turnoId: id, autor: user.memberId ?? null }).catch((e) => ({ error: e.message })) : null;
  json(res, 200, { ok: true, ...(correccion ? { correccion } : {}) });
};

// ─── Configuración ─────────────────────────────────────────────────────────

export const handleVerConfig = async (_req, res, _params, _url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  const cfg = configTurnos(w);
  const [{ data: servicios }, { data: equipo }] = await Promise.all([
    supabase.from('services').select(CAMPOS_SERVICIO).eq('workspace_id', w.id).is('deleted_at', null).order('display_order').order('name'),
    supabase.from('staff_members').select(CAMPOS_PERSONA).eq('workspace_id', w.id).is('deleted_at', null).order('display_order').order('name'),
  ]);
  // CV-16: foto y descripción de cada persona (si la migración 0053 no está, sin descripción)
  const perfiles = await perfilesDePersonas(w.id);
  json(res, 200, {
    ok: true,
    config: {
      tipo: cfg.tipo,
      duracion_reserva: cfg.duracionReserva,
      horarios: cfg.horarios,
      intervalo: cfg.intervalo,
      anticipacion_horas: cfg.anticipacionHoras,
      dias_adelante: cfg.diasAdelante,
      confirmacion: cfg.confirmacion,
      mensaje: cfg.mensaje,
      recordatorio: cfg.recordatorio,
      cierres: cfg.cierres,
      feriados_abiertos: cfg.feriadosAbiertos,
      pais: cfg.pais,
      auto_vino: cfg.autoVino,
      confirmar_por_whatsapp: cfg.confirmarPorWhatsapp,
      tope_reservas: cfg.topeReservas,
      planes: cfg.planes,
      servicios_de: cfg.serviciosDe,
    },
    // T1: el tipo se elige una vez (al registrarse o en el alta). Después lo cambia Halyon.
    tipo_elegido: TIPOS_NEGOCIO.includes(w.config?.turnos?.tipo),
    puede_cambiar_tipo: !TIPOS_NEGOCIO.includes(w.config?.turnos?.tipo) || esSuperAdmin(user),
    // T10: los feriados que vienen (el negocio elige si abre)
    feriados: proximosFeriados(diaLocal(new Date()), 24, cfg.pais),
    // CV-66: los países para elegir
    paises_feriados: PAISES_FERIADOS,
    pagina: paginaDe(w),
    // Para avisar si el recordatorio va a salir por WhatsApp o por mail
    // Con una cuenta de WhatsApp conectada (cuentas_canal); antes miraba solo el número de Kapso
    whatsapp: (await cuentasDe(w.id, { canal: 'whatsapp' })).length > 0,
    servicios: await conFotoServicio(w.id, servicios),
    equipo: (equipo ?? []).map((p) => ({ ...p, ...(perfiles.get(p.id) ?? {}) })),
    // CV-18: las promos de cada servicio
    promos: w.config?.turnos?.promos ?? {},
    // CV-18: los combos (servicio → lo que incluye)
    combos: w.config?.turnos?.combos ?? {},
    // P3: una sola dirección de la página (la propia si está andando), la misma que Reservas
    link: linkDeLaPagina(w.slug),
    // Dirección propia (negocio.tudominio.com), cuando el Worker de Cloudflare está andando
    link_propio: w.slug && process.env.PAGINAS_PROPIAS === 'si' && !esSubdominioReservado(w.slug) ? `https://${w.slug}.${DOMINIO_PAGINAS}` : null,
  });
};

const franjas = z.array(z.tuple([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)])).max(6);
const horarios = z.record(z.string().regex(/^[0-6]$/), franjas);

const esquemaConfig = z
  .object({
    tipo: z.enum(TIPOS_NEGOCIO).optional(),
    duracion_reserva: z.number().int().refine((m) => DURACIONES_RESERVA.includes(m), 'Duración no válida').optional(),
    horarios: horarios.optional(),
    intervalo: z.union([z.literal(10), z.literal(15), z.literal(20), z.literal(30), z.literal(45), z.literal(60)]).optional(),
    anticipacion_horas: z.number().int().min(0).max(168).optional(),
    dias_adelante: z.number().int().min(1).max(120).optional(),
    confirmacion: z.enum(['auto', 'manual']).optional(),
    mensaje: z.string().trim().max(500).optional(),
    recordatorio: z.object({ activo: z.boolean(), horas: z.number().int().refine((h) => HORAS_RECORDATORIO.includes(h), 'Horas no válidas') }).optional(),
    // T10: cierres puntuales y vacaciones; feriados en que abre igual
    cierres: z
      .array(z.object({ desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), motivo: z.string().trim().max(80).optional() }))
      .max(60)
      .optional(),
    // Los que no son feriados de su país se descartan al leer (normalizarFeriadosAbiertos)
    feriados_abiertos: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(60).optional(),
    pais: z.enum(PAISES_FERIADOS.map((p) => p.id)).optional(),
    auto_vino: z.boolean().optional(),
    confirmar_por_whatsapp: z.boolean().optional(),
    // AU-50: tope de reservas a futuro por persona en la página pública (las clases fijas no cuentan)
    tope_reservas: z.number().int().min(1).max(50).optional(),
    // CL1: los planes por semana (el precio es informativo)
    planes: z
      .array(
        z.object({
          id: z.string().trim().regex(/^[a-z0-9-]{1,40}$/i).optional(),
          nombre: z.string().trim().min(1).max(60),
          veces: z.number().int().min(1).max(7),
          precio: z.number().min(0).max(1e10).nullish(),
          moneda: z.enum(MONEDAS).optional(),
          detalle: z.string().trim().max(80).nullish(),
          activo: z.boolean().optional(),
        }),
      )
      .max(20)
      .optional(),
    // 05/10: qué servicios hace cada profesional (quien no está, hace todos)
    servicios_de: z.record(uuid, z.array(uuid).max(200)).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['horarios'] });

export const handleGuardarConfig = async (req, res, params, url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaConfig, await readBody(req));
  if (!d) return;
  // T1: el tipo de negocio se elige una vez; para cambiarlo, escriben a Halyon (el Super Admin sí puede)
  const tipoActual = w.config?.turnos?.tipo;
  if (d.tipo && TIPOS_NEGOCIO.includes(tipoActual) && d.tipo !== tipoActual && !esSuperAdmin(user)) {
    return json(res, 409, { ok: false, code: 'tipo_fijo', error: `El tipo de negocio ya está elegido. Para cambiarlo, escribinos a ${MARCA.soporte}.` });
  }
  // CV-71: el plan manda; sin "recordatorios" en el plan no se pueden prender (como la fidelización)
  if (d.recordatorio?.activo && !planIncluye(w.config, 'recordatorios')) return json(res, 403, { ok: false, code: 'plan_no_incluye', funcion: 'recordatorios', error: textoNoIncluye('recordatorios') });
  if (d.cierres) d.cierres = normalizarCierres(d.cierres);
  if (d.servicios_de) d.servicios_de = normalizarServiciosDe(d.servicios_de);
  // CL1: cada plan con su id (el de siempre si ya lo tenía, así las inscripciones lo siguen encontrando)
  if (d.planes) d.planes = normalizarPlanes(d.planes.map((p) => ({ ...p, id: p.id || `plan-${Math.random().toString(36).slice(2, 8)}` })));
  if (d.feriados_abiertos) {
    // Solo los feriados del país del negocio (el que manda ahora o el que tenía)
    const pais = d.pais ?? w.config?.turnos?.pais;
    const deEsePais = new Set(feriadosDelPais(pais).map((f) => f.fecha));
    if (d.feriados_abiertos.some((x) => !deEsePais.has(x))) return json(res, 400, { ok: false, error: 'Ese día no es feriado' });
    d.feriados_abiertos = normalizarFeriadosAbiertos(d.feriados_abiertos, pais);
  }
  if (d.horarios) {
    const limpios = normalizarHorarios(d.horarios);
    if (!limpios) return json(res, 400, { ok: false, error: 'Poné al menos un día con horario (la hora de inicio antes que la de fin).' });
    d.horarios = limpios;
  }
  const config = { ...(w.config ?? {}), turnos: { ...(w.config?.turnos ?? {}), ...d } };
  // Los horarios de atención son uno solo (el agente también los usa)
  if (d.horarios) config.negocio = { ...(w.config?.negocio ?? {}), horarios: d.horarios };
  const { error } = await guardarConfig(w.id, w.config, config);
  if (error) return supaErr(res, error);
  return handleVerConfig(req, res, params, url, user);
};

// ─── Tu página (la pública para sacar turno) ───────────────────────────────

const esquemaPagina = z
  .object({
    titulo: z.string().trim().max(80).optional(),
    bienvenida: z.string().trim().max(600).optional(),
    direccion: z.string().trim().max(160).optional(),
    whatsapp: z.string().trim().max(40).regex(/^[+\d\s()-]*$/, 'Solo números').optional(),
    instagram: z.string().trim().max(60).regex(/^@?[A-Za-z0-9._]*$/, 'Usuario de Instagram sin espacios').optional(),
    // CL1: para "Escribinos" cuando no hay WhatsApp conectado
    telefono: z.string().trim().max(40).regex(/^[+\d\s()-]*$/, 'Solo números').optional(),
    mail: z.union([z.literal(''), z.string().trim().toLowerCase().email().max(200)]).optional(),
    mostrar_precios: z.boolean().optional(),
    mostrar_horarios: z.boolean().optional(),
    destacados: z.array(z.string().max(60)).max(20).optional(),
    // 10/10: cuántos servicios se ven en "Lo más pedido" de la página (0 = no se muestra)
    vidriera: z.number().int().min(0).max(8).optional(),
    // 10/10 (Maxi): restaurantes, el link a la carta (PDF, Instagram o su web)
    carta: z.union([z.literal(''), z.string().trim().max(400).url('Pegá el link completo, con https://').refine((u) => u.startsWith('https://'), 'El link tiene que empezar con https://')]).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['titulo'] });

/** Lo que se ve de la página en la configuración (la portada, solo si hay). */
function paginaDe(w) {
  const { portada, ...resto } = w.config?.pagina ?? {};
  return { titulo: '', bienvenida: '', direccion: '', whatsapp: '', instagram: '', telefono: '', mail: '', mostrar_precios: true, mostrar_horarios: true, destacados: [], vidriera: 4, carta: '', ...resto, portada: !!portada };
}

/**
 * PUT /api/turnos/pagina/direccion { direccion } (CV-68): el dueño cambia la
 * dirección de su página. La anterior sigue llevando a la nueva.
 */
export const handleCambiarDireccion = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, z.object({ direccion: z.string().trim().toLowerCase().min(2).max(50) }), await readBody(req));
  if (!d) return;
  const r = await cambiarDireccion(w.id, d.direccion);
  if (r.error) return json(res, r.status, { ok: false, code: 'direccion', error: r.error });
  json(res, 200, { ok: true, direccion: r.slug, link: linkDeLaPagina(r.slug) });
};

export const handleGuardarPagina = async (req, res, params, url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaPagina, await readBody(req));
  if (!d) return;
  if (d.instagram !== undefined) d.instagram = d.instagram.replace(/^@/, '');
  const config = { ...(w.config ?? {}), pagina: { ...(w.config?.pagina ?? {}), ...d } };
  const { error } = await guardarConfig(w.id, w.config, config);
  if (error) return supaErr(res, error);
  return handleVerConfig(req, res, params, url, user);
};

const PORTADA = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/** PUT /api/turnos/pagina/portada { imagen: dataURL | null } — la foto de arriba de la página. */
export const handleGuardarPortada = async (req, res, params, url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, z.object({ imagen: z.string().max(1_200_000).nullable() }), await readBody(req, { limite: 1_300_000 }));
  if (!d) return;
  if (d.imagen && !PORTADA.test(d.imagen)) return json(res, 400, { ok: false, error: 'La portada tiene que ser una imagen JPG, PNG o WebP.' });
  const { portada: _vieja, ...resto } = w.config?.pagina ?? {};
  const pagina = d.imagen ? { ...resto, portada: d.imagen, portada_version: Date.now() } : resto;
  const { error } = await guardarConfig(w.id, w.config, { ...(w.config ?? {}), pagina });
  if (error) return supaErr(res, error);
  return handleVerConfig(req, res, params, url, user);
};

const esquemaServicio = z.object({
  name: z.string().trim().min(1).max(120),
  description: textoOpcional(500),
  duration_minutes: z.number().int().min(5).max(600),
  price: z.number().min(0).max(1e10).nullish(),
  currency: z.enum(MONEDAS).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(),
  active: z.boolean().optional(),
  reserva_online: z.boolean().optional(),
  slug: z.string().trim().max(60).optional(),
  display_order: z.number().int().min(0).max(1000).optional(),
  // Clases (T1): lugares por clase y en qué días y horas se da
  cupo: z.number().int().min(1).max(500).nullish(),
  horarios_fijos: z.record(z.string().regex(/^[0-6]$/), z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).max(12)).nullish(),
});

/** El cupo y los horarios de la clase, prolijos (un cupo de 1 es un turno común). */
function datosDeClase(d) {
  const out = { ...d };
  if (d.cupo !== undefined) out.cupo = d.cupo && d.cupo > 1 ? d.cupo : null;
  if (d.horarios_fijos !== undefined) out.horarios_fijos = normalizarHorariosFijos(d.horarios_fijos);
  return out;
}

export const handleNuevoServicio = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaServicio, await readBody(req));
  if (!d) return;
  const slug = await slugLibre(w.id, slugDe(d.slug || d.name));
  const { data, error } = await supabase
    .from('services')
    .insert({ ...datosDeClase(d), slug, currency: d.currency ?? 'ARS', workspace_id: w.id })
    .select(CAMPOS_SERVICIO)
    .single();
  if (error) return supaErr(res, error);
  json(res, 201, { ok: true, servicio: data });
};

/**
 * AU-40: una clase con gente anotada en sesiones por venir no se da de baja
 * (ni se borra, ni se le saca el cupo): esos anotados dejarían de verse.
 * Tampoco si tiene alumnos fijos (CL1). Si corresponde, responde 409 y
 * devuelve true.
 */
async function bajaDeClaseConAnotados(res, ws, servicio) {
  if (!servicio || !esClase(servicio)) return false;
  const [{ count }, fijos] = await Promise.all([
    supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('service_id', servicio.id).is('deleted_at', null).in('status', OCUPAN).gte('start_at', new Date().toISOString()),
    fijosDeLaClase(ws, servicio.id),
  ]);
  if (!count && !fijos.length) return false;
  const partes = [count ? (count === 1 ? '1 persona anotada en clases por venir' : `${count} personas anotadas en clases por venir`) : null, fijos.length ? (fijos.length === 1 ? '1 alumno fijo' : `${new Set(fijos.map((f) => f.inscripcion_id)).size} alumnos fijos`) : null].filter(Boolean);
  json(res, 409, {
    ok: false,
    code: 'con_anotados',
    anotados: count ?? 0,
    fijos: new Set(fijos.map((f) => f.inscripcion_id)).size,
    error: `Esta clase tiene ${partes.join(' y ')}. Pasalos a otra clase, cancelá esas inscripciones o dales de baja (y avisales) antes de darla de baja.`,
  });
  return true;
}

/** Los días y horas fijos vigentes de una clase (CL1): [{ inscripcion_id, dia, hora }]. */
async function fijosDeLaClase(ws, servicioId) {
  const hoy = diaLocal(new Date());
  const { data } = await supabase
    .from('inscripciones_fijas_horarios')
    .select('dia, hora, inscripcion:inscripciones_fijas!inner(id, estado, hasta, deleted_at)')
    .eq('workspace_id', ws)
    .eq('service_id', servicioId)
    .in('inscripcion.estado', ['pendiente', 'activa', 'baja'])
    .is('inscripcion.deleted_at', null);
  return (data ?? []).filter((f) => f.inscripcion && (!f.inscripcion.hasta || f.inscripcion.hasta >= hoy)).map((f) => ({ inscripcion_id: f.inscripcion.id, dia: Number(f.dia), hora: f.hora }));
}

const DIAS_NOMBRE = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/**
 * CL1: sacarle a una clase un día y hora que tiene alumnos fijos los dejaría
 * sin clase. Si pasa, responde 409 y devuelve true.
 */
async function horarioConFijos(res, ws, servicio, nuevosHorarios) {
  if (!esClase(servicio)) return false;
  const fijos = await fijosDeLaClase(ws, servicio.id);
  if (!fijos.length) return false;
  const quedan = normalizarHorariosFijos(nuevosHorarios) ?? {};
  const sinClase = fijos.filter((f) => !(quedan[f.dia] ?? []).includes(f.hora));
  if (!sinClase.length) return false;
  const cuales = [...new Set(sinClase.map((f) => `${DIAS_NOMBRE[f.dia]} ${f.hora}`))];
  json(res, 409, { ok: false, code: 'con_fijos', error: `Hay alumnos fijos el ${cuales.join(', el ')}. Cambiales los días o dales de baja antes de sacar ese horario.` });
  return true;
}

/**
 * PUT /api/turnos/servicios/:id/promo { promo } (CV-18): el precio con
 * descuento (o el porcentaje), con fechas y días opcionales. null la saca.
 */
export const handlePromoServicio = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, z.object({ promo: esquemaPromo.nullable() }), await readBody(req));
  if (!d) return;
  const { data: s } = await supabase.from('services').select('id, price').eq('id', id).eq('workspace_id', w.id).is('deleted_at', null).maybeSingle();
  if (!s) return json(res, 404, { ok: false, error: 'No encontramos ese servicio' });
  if (d.promo?.tipo === 'precio' && !(Number(s.price) > Number(d.promo.valor))) return json(res, 400, { ok: false, error: 'El precio de la promo tiene que ser menor que el precio del servicio.' });
  const turnos = { ...(w.config?.turnos ?? {}) };
  const promos = { ...(turnos.promos ?? {}) };
  if (d.promo) promos[id] = d.promo;
  else delete promos[id];
  turnos.promos = promos;
  const { error } = await guardarConfig(w.id, w.config, { ...(w.config ?? {}), turnos });
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, promo: d.promo ?? null, promos });
};

/**
 * PUT /api/turnos/servicios/:id/combo { incluye: [ids] | null } (CV-18): el
 * servicio pasa a ser un combo de esos (de 2 a 6, turnos de a uno). null lo saca.
 */
export const handleComboServicio = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, z.object({ incluye: z.array(z.string().uuid()).min(2, 'Un combo lleva al menos dos servicios').max(6).nullable() }), await readBody(req));
  if (!d) return;
  const { data: servicios } = await supabase.from('services').select('id, cupo').eq('workspace_id', w.id).is('deleted_at', null);
  const porId = new Map((servicios ?? []).map((x) => [x.id, x]));
  if (!porId.has(id)) return json(res, 404, { ok: false, error: 'No encontramos ese servicio' });
  const turnos = { ...(w.config?.turnos ?? {}) };
  const combos = { ...(turnos.combos ?? {}) };
  if (d.incluye) {
    const ids = [...new Set(d.incluye)];
    if (ids.includes(id)) return json(res, 400, { ok: false, error: 'Un combo no se puede incluir a sí mismo.' });
    if (ids.some((x) => !porId.has(x))) return json(res, 400, { ok: false, error: 'Alguno de esos servicios no existe.' });
    if (ids.some((x) => combos[x])) return json(res, 400, { ok: false, error: 'Un combo no puede incluir otro combo.' });
    if (ids.some((x) => esClase(porId.get(x))) || esClase(porId.get(id))) return json(res, 400, { ok: false, error: 'Los combos son de turnos de a uno, no de clases.' });
    if (ids.length < 2) return json(res, 400, { ok: false, error: 'Un combo lleva al menos dos servicios.' });
    combos[id] = ids;
  } else delete combos[id];
  turnos.combos = combos;
  const { error } = await guardarConfig(w.id, w.config, { ...(w.config ?? {}), turnos });
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, combos });
};

export const handleCambiarServicio = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaServicio.partial().refine((x) => Object.keys(x).length > 0, { message: 'Nada para cambiar', path: ['name'] }), await readBody(req));
  if (!d) return;
  const actual = await servicioDe(w.id, id);
  if (!actual) return json(res, 404, { ok: false, error: 'Servicio no encontrado' });
  if ((d.active === false || (d.cupo !== undefined && !(Number(d.cupo) > 1))) && (await bajaDeClaseConAnotados(res, w.id, actual))) return;
  if (d.horarios_fijos !== undefined && (await horarioConFijos(res, w.id, actual, d.horarios_fijos))) return;
  if (d.slug !== undefined) d.slug = await slugLibre(w.id, slugDe(d.slug), id);
  const { data, error } = await supabase.from('services').update({ ...datosDeClase(d), updated_at: new Date().toISOString() }).eq('id', id).eq('workspace_id', w.id).select(CAMPOS_SERVICIO).single();
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, servicio: data });
};

/** POST /api/turnos/servicios/:id/foto — la foto del servicio (el cuerpo es la imagen: JPG, PNG o WebP). */
export const handleFotoServicio = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const servicio = await servicioDe(w.id, id);
  if (!servicio) return json(res, 404, { ok: false, error: 'Servicio no encontrado' });
  const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!MIMES_FOTO.has(mime)) return json(res, 415, { ok: false, error: 'La foto tiene que ser JPG, PNG o WebP.' });
  let buffer;
  try {
    buffer = await leerCrudo(req, MAX_BYTES);
  } catch {
    return json(res, 413, { ok: false, error: 'La foto es muy pesada (hasta 8 MB).' });
  }
  if (!buffer.length || !esImagen(buffer, mime)) return json(res, 400, { ok: false, error: 'Ese archivo no es una foto válida.' });
  await cambiarFotoServicio({ ws: w.id, servicio, buffer, mime });
  const [conFoto] = await conFotoServicio(w.id, [await servicioDe(w.id, id)]);
  json(res, 200, { ok: true, servicio: conFoto });
};

/** DELETE /api/turnos/servicios/:id/foto — saca la foto del servicio. */
export const handleQuitarFotoServicio = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const servicio = await servicioDe(w.id, id);
  if (!servicio) return json(res, 404, { ok: false, error: 'Servicio no encontrado' });
  await quitarFotoServicio({ ws: w.id, servicio });
  json(res, 200, { ok: true, servicio: { ...servicio, foto_path: null, foto_url: null } });
};

export const handleBorrarServicio = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  if (await bajaDeClaseConAnotados(res, w.id, await servicioDe(w.id, id))) return;
  const { data, error } = await supabase.from('services').update({ deleted_at: new Date().toISOString(), active: false }).eq('id', id).eq('workspace_id', w.id).is('deleted_at', null).select('id').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Servicio no encontrado' });
  json(res, 200, { ok: true });
};

const esquemaPersona = z.object({
  name: z.string().trim().min(1).max(120),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(),
  working_hours: horarios.nullish(),
  team_member_id: uuid.nullish(),
  active: z.boolean().optional(),
  // CV-16: foto (imagen chica) y descripción corta para la página pública
  avatar_url: z.string().max(200_000).regex(/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i, 'La foto tiene que ser una imagen PNG, JPG o WebP.').nullish(),
  descripcion: z.string().trim().max(160).nullish(),
  display_order: z.number().int().min(0).max(1000).optional(),
});

async function revisarMiembro(ws, id) {
  if (!id) return true;
  const { data } = await supabase.from('team_members').select('id').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  return !!data;
}

export const handleNuevaPersona = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaPersona, await readBody(req));
  if (!d) return;
  if (!(await revisarMiembro(w.id, d.team_member_id))) return json(res, 404, { ok: false, error: 'Esa persona no es de tu equipo' });
  const sinLugar = await lugarParaOtroQueAtiende(w.id, w.config);
  if (sinLugar) return json(res, 403, { ok: false, code: 'plan_no_incluye', funcion: 'varios_atienden', error: sinLugar });
  const { data, error } = await supabase
    .from('staff_members')
    .insert({ ...d, working_hours: normalizarHorarios(d.working_hours) ?? {}, workspace_id: w.id })
    .select(CAMPOS_PERSONA)
    .single();
  if (error) return supaErr(res, error);
  json(res, 201, { ok: true, persona: data });
};

export const handleCambiarPersona = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaPersona.partial().refine((x) => Object.keys(x).length > 0, { message: 'Nada para cambiar', path: ['name'] }), await readBody(req));
  if (!d) return;
  if (!(await personaDe(w.id, id))) return json(res, 404, { ok: false, error: 'Esa persona no está en el equipo' });
  if (!(await revisarMiembro(w.id, d.team_member_id))) return json(res, 404, { ok: false, error: 'Esa persona no es de tu equipo' });
  if (d.working_hours !== undefined) d.working_hours = normalizarHorarios(d.working_hours) ?? {};
  const { data, error } = await supabase.from('staff_members').update({ ...d, updated_at: new Date().toISOString() }).eq('id', id).eq('workspace_id', w.id).select(CAMPOS_PERSONA).single();
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, persona: data });
};

/**
 * AU-44: sacar a alguien del equipo. Sus turnos por venir pasan a quien esté
 * libre a esa hora; los que no se pueden pasar quedan de verdad "sin
 * asignar" (ocupan el horario para todos, así nadie da otro turno encima) y
 * la página pública deja de nombrarla.
 */
export const handleBorrarPersona = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const persona = await personaDe(w.id, id);
  if (!persona) return json(res, 404, { ok: false, error: 'Esa persona no está en el equipo' });
  const { error } = await supabase.from('staff_members').update({ deleted_at: new Date().toISOString(), active: false }).eq('id', id).eq('workspace_id', w.id).is('deleted_at', null);
  if (error) return supaErr(res, error);
  const { data: turnos } = await supabase
    .from('appointments')
    .select('id, start_at, service_id, contact_id, service:services(id, name, duration_minutes, cupo, horarios_fijos)')
    .eq('workspace_id', w.id)
    .eq('staff_member_id', id)
    .is('deleted_at', null)
    .in('status', OCUPAN)
    .gte('start_at', new Date().toISOString())
    .order('start_at')
    .limit(500);
  const cfg = configTurnos(w);
  const equipo = (await equipoActivo(w.id)).filter((p) => p.id !== id);
  const nombres = new Map(equipo.map((p) => [p.id, p.name]));
  let reasignados = 0;
  const sinAsignar = [];
  for (const t of turnos ?? []) {
    let nueva = null;
    if (equipo.length && t.service) {
      const libres = await horariosLibres({ ws: w.id, cfg, servicio: t.service, dia: diaLocal(t.start_at), equipo, ignorar: t.id }).catch(() => []);
      nueva = libres.find((h) => h.inicio === new Date(t.start_at).toISOString())?.personas?.[0] ?? null;
    }
    if (nueva) {
      const { error: e } = await supabase.from('appointments').update({ staff_member_id: nueva, updated_at: new Date().toISOString() }).eq('id', t.id).eq('workspace_id', w.id);
      if (!e) {
        reasignados++;
        await registrarActividad({ workspaceId: w.id, contactId: t.contact_id, tipo: 'turno_reasignado', detalle: { id: t.id, de: persona.name, a: nombres.get(nueva) ?? null }, user });
        continue;
      }
    }
    // Sin nadie libre: queda sin asignar (si choca con otro, a propósito, para que se vea y se acomode)
    let { error: e2 } = await supabase.from('appointments').update({ staff_member_id: null, updated_at: new Date().toISOString() }).eq('id', t.id).eq('workspace_id', w.id);
    if (e2?.code === '23P01') ({ error: e2 } = await supabase.from('appointments').update({ staff_member_id: null, sobreturno: true, updated_at: new Date().toISOString() }).eq('id', t.id).eq('workspace_id', w.id));
    if (!e2) sinAsignar.push({ id: t.id, inicio: t.start_at, servicio: t.service?.name ?? null });
  }
  json(res, 200, { ok: true, reasignados, sin_asignar: sinAsignar });
};

// ─── Página pública (sin login) ────────────────────────────────────────────

const NO_ENCONTRADA = 'Esta página no existe o no está activa.';

async function empresaPublica(slug) {
  const w = await empresaPorDireccion(slug, 'id, name, slug, commercial_name, logo_url, brand_color, config, plantillas, suspendida_at');
  if (!w || w.suspendida_at || !perfilDe(w).turnos) return null;
  return w;
}

async function servicioPublico(ws, slug) {
  if (!/^[a-z0-9-]{1,80}$/i.test(slug || '')) return null;
  const { data } = await supabase.from('services').select(CAMPOS_SERVICIO).eq('workspace_id', ws).eq('slug', slug).eq('active', true).eq('reserva_online', true).is('deleted_at', null).maybeSingle();
  return data;
}

/** CV-18: los nombres de los servicios que entran en algún combo (aunque no se reserven online). */
async function nombresDeServicios(ws, combos) {
  const ids = [...new Set(Object.values(combos ?? {}).flat())];
  if (!ids.length) return new Map();
  const { data } = await supabase.from('services').select('id, name').eq('workspace_id', ws).in('id', ids).is('deleted_at', null);
  return new Map((data ?? []).map((x) => [x.id, x.name]));
}

const marca = (w) => ({ nombre: w.commercial_name || w.name, slug: w.slug, logo_url: w.logo_url, color: w.brand_color });
const servicioVisible = (s, pagina = {}, promos = {}, combos = {}, nombrePorId = new Map()) => {
  const precio = pagina.mostrar_precios !== false && s.price != null && Number(s.price) > 0 ? Number(s.price) : null;
  // CV-18: la promo que vale hoy (o que empieza más adelante, si tiene fecha de inicio)
  const promo = precio ? promoParaMostrar(promos, s.id) : null;
  const conPromo = precio ? precioConPromo(precio, promo) : null;
  return {
  slug: s.slug,
  nombre: s.name,
  descripcion: s.description,
  duracion: s.duration_minutes,
  precio,
  ...(conPromo ? { precio_promo: conPromo, promo_etiqueta: etiquetaDe(promo, precio), promo_cuando: cuandoVale(promo) || null } : {}),
  // CV-18: si es un combo, lo que incluye
  incluye: incluyeDe(combos, s.id, nombrePorId),
  moneda: s.currency,
  destacado: (pagina.destacados ?? []).includes(s.slug),
  // Clase con cupo (T1): la página muestra cuántos lugares quedan
  cupo: esClase(s) ? Number(s.cupo) : null,
  };
};

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** "Lunes a viernes de 9:00 a 18:00 · Sábados de 9:00 a 13:00" (agrupa los días seguidos iguales). */
export function resumenHorarios(horarios) {
  const texto = (d) => (horarios[d] ?? []).map(([a, b]) => `${a.replace(/^0/, '')} a ${b.replace(/^0/, '')}`).join(' y ');
  const orden = [1, 2, 3, 4, 5, 6, 0];
  const grupos = [];
  for (const d of orden) {
    const t = texto(d);
    if (!t) continue;
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.t === t && orden.indexOf(d) === orden.indexOf(ultimo.hasta) + 1) ultimo.hasta = d;
    else grupos.push({ desde: d, hasta: d, t });
  }
  return grupos
    .map((g) => `${g.desde === g.hasta ? DIAS[g.desde] : `${DIAS[g.desde]} a ${DIAS[g.hasta].toLowerCase()}`} de ${g.t}`)
    .join(' · ');
}

function paginaPublica(w, cfg) {
  const p = w.config?.pagina ?? {};
  // Con el 54 9 adelante aunque lo hayan escrito sin (si no, wa.me no anda)
  const wa = String(normalizarTelefono(p.whatsapp) || '').replace(/\D/g, '');
  return {
    titulo: p.titulo || null,
    bienvenida: p.bienvenida || cfg.mensaje || null,
    // CV-161: si la página no tiene las suyas, la dirección y las redes de la empresa
    direccion: p.direccion || contactoDelNegocio(w).direccion || null,
    whatsapp: wa.length >= 8 ? wa : null,
    instagram: p.instagram || contactoDelNegocio(w).redes.instagram || null,
    ...redesPublicas(w),
    horarios: p.mostrar_horarios === false ? null : resumenHorarios(cfg.horarios) || null,
    portada: p.portada ? `/api/public/turnos/${w.slug}/portada?v=${p.portada_version ?? 1}` : null,
    // 10/10: cuántos servicios se muestran en "Lo más pedido"
    vidriera: Number.isInteger(p.vidriera) ? p.vidriera : 4,
    // 10/10: el link a la carta (restaurantes)
    carta: typeof p.carta === 'string' && p.carta.startsWith('https://') ? p.carta : null,
  };
}

function limitar(req, res, clave, maximo, ventanaMs) {
  if (dentroDelLimite(`${clave}:${ipParaLimite(req)}`, maximo, ventanaMs)) return true;
  json(res, 429, { ok: false, error: 'Hiciste muchos pedidos seguidos. Esperá unos minutos y probá de nuevo.' });
  return false;
}

export const handlePublicoEmpresa = async (req, res, { empresa: slug }) => {
  if (!limitar(req, res, 'pub-turnos', 120, 10 * 60_000)) return;
  const w = await empresaPublica(slug);
  if (!w) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const cfg = configTurnos(w);
  const [{ data: servicios }, equipo] = await Promise.all([
    supabase.from('services').select(CAMPOS_SERVICIO).eq('workspace_id', w.id).eq('active', true).eq('reserva_online', true).is('deleted_at', null).order('display_order').order('name'),
    equipoActivo(w.id),
  ]);
  const p = w.config?.pagina ?? {};
  const combos = w.config?.turnos?.combos ?? {};
  const nombrePorId = await nombresDeServicios(w.id, combos);
  // 10/10: con su foto, si tiene (link firmado de 1 hora)
  const conFoto = await conFotoServicio(w.id, servicios);
  const visibles = conFoto.map((s) => ({ ...servicioVisible(s, p, w.config?.turnos?.promos ?? {}, combos, nombrePorId), foto: s.foto_url ?? null }));
  json(res, 200, {
    ok: true,
    empresa: marca(w),
    tipo: cfg.tipo,
    mensaje: cfg.mensaje,
    pagina: paginaPublica(w, cfg),
    dias_adelante: cfg.diasAdelante,
    // P2: en mesas, los días que no abre (la tira no los ofrece como libres)
    ...(cfg.tipo === 'gastronomia' ? { dias_cerrados: diasCerrados(cfg, diaLocal(new Date()), Math.min(120, cfg.diasAdelante + 1)) } : {}),
    confirmacion: cfg.confirmacion,
    // CL1: con planes, la página ofrece anotarse fijo
    planes: cfg.tipo === 'clases' ? cfg.planes.filter((p) => p.activo).map((p) => ({ id: p.id, nombre: p.nombre, veces: p.veces, precio: p.precio, moneda: p.moneda, detalle: p.detalle })) : [],
    // Los destacados primero
    servicios: [...visibles.filter((s) => s.destacado), ...visibles.filter((s) => !s.destacado)],
    // Elegir con quién solo tiene sentido si hay más de una persona
    equipo: equipo.length > 1 ? await (async () => {
      const perfiles = await perfilesDePersonas(w.id);
      // servicios: los que hace, por su dirección (null = todos), para ofrecer con quién según el servicio elegido
      return equipo.map((p) => ({ id: p.id, nombre: p.name, foto: perfiles.get(p.id)?.avatar_url ?? null, descripcion: perfiles.get(p.id)?.descripcion ?? null, servicios: cfg.serviciosDe[p.id] ? cfg.serviciosDe[p.id].map((id) => (servicios ?? []).find((s) => s.id === id)?.slug).filter(Boolean) : null }));
    })() : [],
  });
};

/** GET /api/public/turnos/:empresa/portada — la foto de la página, como imagen. */
export const handlePublicoPortada = async (req, res, { empresa: slug }) => {
  if (!limitar(req, res, 'pub-turnos', 120, 10 * 60_000)) return;
  const w = await empresaPublica(slug);
  const m = String(w?.config?.pagina?.portada ?? '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return json(res, 404, { ok: false, error: 'Sin portada' });
  const imagen = Buffer.from(m[2], 'base64');
  res.writeHead(200, { 'Content-Type': m[1], 'Content-Length': imagen.length, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
  res.end(imagen);
};

export const handlePublicoDias = async (req, res, { empresa: slug, servicio: sslug }, url) => {
  if (!limitar(req, res, 'pub-turnos', 120, 10 * 60_000)) return;
  const w = await empresaPublica(slug);
  const servicio = w && (await servicioPublico(w.id, sslug));
  if (!servicio) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const cfg = configTurnos(w);
  const hoy = diaLocal(new Date());
  const desde = esDia(url.searchParams.get('desde')) && url.searchParams.get('desde') > hoy ? url.searchParams.get('desde') : hoy;
  const persona = url.searchParams.get('persona');
  // CV-17: el calendario de mes pide el mes entero (hasta 42 días); la tira de antes, 14
  const cuantos = Math.min(42, Math.max(1, Number.parseInt(url.searchParams.get('cuantos') ?? '', 10) || 14));
  const { libres: dias } = await libresOAviso(() => diasConLugar({ ws: w.id, cfg, servicio, desdeDia: desde, dias: cuantos, personaId: uuid.safeParse(persona).success ? persona : null }));
  json(res, 200, { ok: true, dias });
};

export const handlePublicoLibres = async (req, res, { empresa: slug, servicio: sslug }, url) => {
  if (!limitar(req, res, 'pub-turnos', 120, 10 * 60_000)) return;
  const w = await empresaPublica(slug);
  const servicio = w && (await servicioPublico(w.id, sslug));
  if (!servicio) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const dia = url.searchParams.get('dia');
  if (!esDia(dia)) return json(res, 400, { ok: false, error: 'Elegí un día' });
  const persona = url.searchParams.get('persona');
  const r = await libresOAviso(() => horariosLibres({ ws: w.id, cfg: configTurnos(w), servicio, dia, personaId: uuid.safeParse(persona).success ? persona : null, publico: true }));
  json(res, 200, { ok: true, libres: r.libres.map((h) => ({ inicio: h.inicio, hora: h.hora, ...(h.cupo ? { lugares: h.lugares, cupo: h.cupo } : {}) })), ...(r.agenda_desconocida ? { agenda_desconocida: true, aviso: 'Ahora no podemos mostrar los horarios. Probá de nuevo en un rato.' } : {}) });
};

/** D4-8: un solo mensaje para cualquier tope, que no dice si ese teléfono ya tiene turnos. */
export const TOPE_PUBLICO = 'No pudimos tomar este pedido desde la página. Escribinos directamente y lo resolvemos.';

const esquemaReserva = z.object({
  inicio: z.string().datetime({ offset: true }),
  nombre: nombreDeAfuera(),
  telefono: z.string().trim().min(6).max(40).regex(/^[+\d\s()-]+$/),
  email: z.preprocess((v) => (typeof v === 'string' && !v.trim() ? undefined : v), z.string().trim().toLowerCase().email().max(200).optional()),
  notas: z.string().trim().max(500).optional(),
  persona_id: uuid.nullish(),
  // CV-220: el cupón que escribió (se aplica al crear el turno, en la base)
  cupon: z.string().trim().min(3).max(30).optional(),
  // Trampa para robots: el formulario la deja vacía
  sitio: z.string().max(0).optional(),
});

export const handlePublicoReservar = async (req, res, { empresa: slug, servicio: sslug }) => {
  if (!limitar(req, res, 'pub-reserva', 12, 10 * 60_000)) return;
  const w = await empresaPublica(slug);
  const servicio = w && (await servicioPublico(w.id, sslug));
  if (!servicio) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const d = validar(res, esquemaReserva, await readBody(req));
  if (!d) return;
  const telefono = normalizarTelefono(d.telefono);
  const digitos = telefono.replace(/\D/g, '');
  if (digitos.length < 8) return json(res, 400, { ok: false, error: 'Revisá el teléfono: poné el número con característica.' });
  const cfg = configTurnos(w);
  // Primero se mira que el horario siga libre (así no se crea el contacto de balde) y
  // recién después el tope por teléfono: al revés, un horario ocupado contestaba "tope"
  // u "ocupado" según el teléfono y dejaba saber si ese teléfono ya tiene turnos.
  const inicio = new Date(d.inicio);
  const { libres, agenda_desconocida } = await libresOAviso(() => horariosLibres({ ws: w.id, cfg, servicio, dia: diaLocal(inicio), personaId: d.persona_id ?? null, publico: true }));
  if (agenda_desconocida) return json(res, 409, { ok: false, error: 'Ahora no podemos confirmar el horario. Probá de nuevo en un rato.', code: 'agenda_desconocida' });
  if (!libres.some((h) => h.inicio === inicio.toISOString())) {
    return json(res, 409, { ok: false, error: 'Ese horario ya no está libre. Elegí otro.', code: 'ocupado' });
  }
  // AU-50: el tope lo elige cada negocio (por defecto 3 en turnos y 10 en clases). Los pedidos
  // del día tienen su propio freno (el tope más 2, y nunca menos de 4).
  // D4-8: el mensaje no confirma si ese teléfono ya es cliente (lo mismo que cualquier otro tope)
  if (!dentroDelLimite(`pub-reserva-tel:${w.id}:${digitos.slice(-10)}`, Math.max(4, cfg.topeReservas + 2), 24 * 60 * 60_000)) {
    return json(res, 409, { ok: false, code: 'tope', error: TOPE_PUBLICO });
  }
  const { count } = await supabase
    .from('appointments')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', w.id)
    .is('deleted_at', null)
    // Las clases fijas no cuentan para el tope (CL1)
    .is('inscripcion_id', null)
    .in('status', OCUPAN)
    .gte('start_at', new Date().toISOString())
    .ilike('contact_phone_snapshot', `%${digitos.slice(-10)}`);
  if ((count ?? 0) >= cfg.topeReservas) return json(res, 409, { ok: false, code: 'tope', error: TOPE_PUBLICO });

  const contacto = await contactoPorTelefono(w.id, { nombre: d.nombre, telefono, email: d.email ?? null, origen: 'otro', completarMail: false });
  const r = await crearTurno({
    ws: w.id,
    cfg,
    servicio,
    inicio: d.inicio,
    personaId: d.persona_id ?? null,
    contacto: { ...contacto, name: d.nombre, phone: telefono },
    notas: d.notas || null,
    estado: cfg.confirmacion === 'manual' ? 'pending_confirmation' : 'confirmed',
    origen: 'web',
    publico: true,
  });
  if (r.error) {
    // Alguien lo sacó justo antes: el contacto recién creado no queda suelto
    if (contacto.nuevo) await supabase.from('contacts').delete().eq('id', contacto.id).eq('workspace_id', w.id);
    return json(res, r.status, { ok: false, error: r.code === 'ya_anotado' ? 'Ya estás anotado en esa clase.' : r.error, code: r.code ?? (r.status === 409 ? 'ocupado' : undefined) });
  }
  const t = r.turno;
  // CV-220: el cupón, en la base y junto con su uso; si no vale, el turno no queda (como en la tienda)
  let cupon = null;
  if (d.cupon) {
    const c = await aplicarCuponTurno(w.id, t.id, d.cupon).catch(() => ({ ok: false, error: 'No pudimos aplicar el cupón. Probá de nuevo.' }));
    if (!c.ok) {
      await supabase.from('appointments').delete().eq('id', t.id).eq('workspace_id', w.id);
      if (contacto.nuevo) await supabase.from('contacts').delete().eq('id', contacto.id).eq('workspace_id', w.id);
      return json(res, 400, { ok: false, code: 'cupon', error: CUPON_POR_PERSONA.includes(c.motivo) ? 'Ese cupón no se puede usar con estos datos.' : c.error });
    }
    cupon = { codigo: c.codigo, descuento: c.descuento };
  }
  await registrarActividad({ workspaceId: w.id, contactId: contacto.id, tipo: 'turno', detalle: { id: t.id, servicio: servicio.name, inicio: t.start_at, origen: 'web', ...(cupon ? { cupon: cupon.codigo } : {}) } });
  await avisar({
    workspaceId: w.id,
    tipo: 'turno',
    // CV-67: en una clase, "Se anotó" (no "Turno nuevo")
    titulo:
      Number(servicio.cupo) > 1
        ? `${cfg.confirmacion === 'manual' ? 'Para confirmar' : 'Se anotó'}: ${d.nombre} en ${servicio.name}`
        : `${cfg.confirmacion === 'manual' ? 'Turno para confirmar' : 'Turno nuevo'}: ${d.nombre}`,
    cuerpo: `${servicio.name} · ${fechaCorta(t.start_at)}`,
    link: `/crm/turnos?dia=${diaLocal(t.start_at)}&turno=${t.id}`,
    ficha: t.staff_member_id ?? null,
    mail: true,
  });
  // T15: la página lleva al cliente a mandarnos un WhatsApp con el mensaje ya escrito (y su código)
  const whatsapp = await whatsappParaReservar(w, {
    texto: `Hola! ${esClase(servicio) ? `Me anoté a ${servicio.name}` : `Saqué turno para ${servicio.name}`} ${cuandoTexto(t.start_at)}. Mi código es ${t.codigo}.`,
  });
  json(res, 201, { ok: true, turno: { token: t.token, inicio: t.start_at, hora: horaLocal(t.start_at), estado: t.status, servicio: servicio.name, codigo: t.codigo, whatsapp, ...(cupon ? { cupon } : {}) } });
};

/** Motivos de un cupón que dependen de la persona: en lo público, un solo mensaje (D4-8). */
export { CUPON_POR_PERSONA };

/**
 * POST /api/public/turnos/:empresa/:servicio/cupon { codigo, telefono? } —
 * CV-220: cuánto descuenta un cupón antes de reservar (no lo usa: se usa al
 * crear el turno). El teléfono ya no se mira (auditoría 14/10).
 */
export const handlePublicoCupon = async (req, res, { empresa: slug, servicio: sslug }) => {
  if (!limitar(req, res, 'pub-turno-cupon', 15, 15 * 60_000)) return;
  const w = await empresaPublica(slug);
  const servicio = w && (await servicioPublico(w.id, sslug));
  if (!servicio) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const d = validar(res, z.object({ codigo: z.string().trim().min(3).max(30), telefono: z.string().trim().max(40).nullish() }).strict(), await readBody(req));
  if (!d) return;
  const precio = Number(servicio.price ?? 0);
  if (!(precio > 0)) return json(res, 200, { ok: false, error: 'Este servicio no tiene precio: el cupón se usa al pagar.' });
  // Auditoría 14/10 (D4-8): la vista previa no mira el teléfono. Antes, con un
  // código conocido, decía si un teléfono era cliente del negocio y si ya había
  // usado el cupón. Las reglas de cada cliente (personal, uno por cliente) las
  // revisa la base al reservar, con un mensaje que no dice nada de la persona.
  const r = await revisarCupon(w.id, { codigo: d.codigo, subtotal: precio, contactId: null, clienteNuevo: true });
  if (!r.ok && CUPON_POR_PERSONA.includes(r.motivo)) return json(res, 200, { ok: false, error: 'Ese cupón se revisa con tus datos al reservar.' });
  json(res, 200, r.ok ? { ok: true, codigo: r.cupon.codigo, descuento: r.descuento, precio } : { ok: false, error: r.error });
};

/** POST /api/turnos/:id/cupon { codigo } — CV-220: el cupón desde la ficha del turno. */
export const handleCuponTurno = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'Turno no encontrado' });
  const d = validar(res, z.object({ codigo: z.string().trim().min(3).max(30) }).strict(), await readBody(req));
  if (!d) return;
  const c = await aplicarCuponTurno(wsId(user), id, d.codigo);
  if (!c.ok) return json(res, c.motivo === 'turno_no_existe' ? 404 : 400, { ok: false, code: c.motivo, error: c.error });
  json(res, 200, { ok: true, cupon: { codigo: c.codigo, descuento: c.descuento }, precio: c.precio, a_pagar: Math.max(0, c.precio - c.descuento) });
};

/** DELETE /api/turnos/:id/cupon — CV-220: saca el cupón del turno (vuelve a estar disponible). */
export const handleSacarCuponTurno = async (_req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'Turno no encontrado' });
  // 14/10 (auditoría): un turno que no es de la empresa responde 404, no "ok" (la base ya no lo tocaba)
  const { data: turno, error } = await supabase.from('appointments').select('id').eq('id', id).eq('workspace_id', wsId(user)).is('deleted_at', null).maybeSingle();
  if (error) return supaErr(res, error);
  if (!turno) return json(res, 404, { ok: false, error: 'Turno no encontrado' });
  await liberarCuponTurno(wsId(user), id);
  json(res, 200, { ok: true });
};

async function turnoPorToken(token) {
  if (!/^[A-Za-z0-9_-]{12,40}$/.test(token || '')) return null;
  const { data } = await supabase
    .from('appointments')
    .select('id, workspace_id, start_at, end_at, status, contact_id, contact_name_snapshot, staff_member_id, service:services(name, duration_minutes, cupo), staff:staff_members(name)')
    .eq('token', token)
    .is('deleted_at', null)
    .maybeSingle();
  if (data) await fijarEmpresa(data.workspace_id);
  return data;
}

export const handlePublicoVerTurno = async (req, res, { token }) => {
  if (!limitar(req, res, 'pub-turno', 60, 10 * 60_000)) return;
  const t = await turnoPorToken(token);
  const w = t && (await empresa(t.workspace_id));
  if (!t || !w) return json(res, 404, { ok: false, error: 'No lo encontramos: puede que el link esté mal copiado.' });
  json(res, 200, {
    ok: true,
    empresa: marca(w),
    turno: {
      servicio: t.service?.name ?? 'Turno',
      duracion: t.service?.duration_minutes ?? null,
      // CV-67: si es una clase, la página habla de "tu lugar" y no de un turno
      clase: Number(t.service?.cupo) > 1,
      con: t.staff?.name ?? null,
      nombre: (t.contact_name_snapshot || '').split(' ')[0] || null,
      inicio: t.start_at,
      estado: t.status,
      puede_cancelar: OCUPAN.includes(t.status) && new Date(t.start_at) > new Date(),
    },
  });
};

export const handlePublicoCancelar = async (req, res, { token }) => {
  if (!limitar(req, res, 'pub-cancelar', 10, 10 * 60_000)) return;
  const t = await turnoPorToken(token);
  if (!t) return json(res, 404, { ok: false, error: 'No lo encontramos: puede que el link esté mal copiado.' });
  if (!OCUPAN.includes(t.status) || new Date(t.start_at) <= new Date()) return json(res, 409, { ok: false, error: 'Ya no se puede cancelar desde acá. Escribile al negocio.' });
  const { error } = await supabase.from('appointments').update({ status: 'cancelled', cancellation_reason: 'Lo canceló el cliente', updated_at: new Date().toISOString() }).eq('id', t.id);
  if (error) return supaErr(res, error);
  await registrarActividad({ workspaceId: t.workspace_id, contactId: t.contact_id, tipo: 'turno_estado', detalle: { id: t.id, estado: 'cancelado', inicio: t.start_at, origen: 'cliente' } });
  await avisar({
    workspaceId: t.workspace_id,
    tipo: 'turno_cambio',
    titulo: Number(t.service?.cupo) > 1 ? `${t.contact_name_snapshot || 'Un alumno'} liberó su lugar en ${t.service?.name ?? 'la clase'}` : `${t.contact_name_snapshot || 'Un cliente'} canceló su turno`,
    cuerpo: Number(t.service?.cupo) > 1 ? `${fechaCorta(t.start_at)}. Quedó un lugar más.` : `${t.service?.name ?? 'Turno'} · ${fechaCorta(t.start_at)}. El horario quedó libre.`,
    link: `/crm/turnos?dia=${diaLocal(t.start_at)}&turno=${t.id}`,
    ficha: t.staff_member_id ?? null,
    mail: true,
  });
  json(res, 200, { ok: true });
};

export const rutas = [
  ['GET', '/api/turnos', handleListar],
  ['GET', '/api/turnos/libres', handleLibres],
  ['GET', '/api/turnos/clases', handleClases],
  ['GET', '/api/turnos/dia', handleDia],
  ['GET', '/api/turnos/config', handleVerConfig],
  ['PUT', '/api/turnos/config', handleGuardarConfig],
  ['PUT', '/api/turnos/pagina', handleGuardarPagina],
  ['PUT', '/api/turnos/pagina/direccion', handleCambiarDireccion],
  ['PUT', '/api/turnos/pagina/portada', handleGuardarPortada],
  ['POST', '/api/turnos/servicios', handleNuevoServicio],
  ['PATCH', '/api/turnos/servicios/:id', handleCambiarServicio],
  ['PUT', '/api/turnos/servicios/:id/promo', handlePromoServicio],
  ['PUT', '/api/turnos/servicios/:id/combo', handleComboServicio],
  ['DELETE', '/api/turnos/servicios/:id', handleBorrarServicio],
  ['POST', '/api/turnos/servicios/:id/foto', handleFotoServicio],
  ['DELETE', '/api/turnos/servicios/:id/foto', handleQuitarFotoServicio],
  ['POST', '/api/turnos/equipo', handleNuevaPersona],
  ['PATCH', '/api/turnos/equipo/:id', handleCambiarPersona],
  ['DELETE', '/api/turnos/equipo/:id', handleBorrarPersona],
  ['POST', '/api/turnos', handleCrear],
  ['PATCH', '/api/turnos/:id', handleCambiar],
  ['DELETE', '/api/turnos/:id', handleBorrar],
  ['POST', '/api/turnos/:id/cupon', handleCuponTurno],
  ['DELETE', '/api/turnos/:id/cupon', handleSacarCuponTurno],
];

/** Rutas sin login (la app.js las atiende antes de pedir el token). */
export const rutasPublicas = [
  ['GET', '/api/public/turnos/:empresa', handlePublicoEmpresa],
  ['GET', '/api/public/turnos/:empresa/portada', handlePublicoPortada],
  ['GET', '/api/public/turnos/:empresa/:servicio/dias', handlePublicoDias],
  ['GET', '/api/public/turnos/:empresa/:servicio/libres', handlePublicoLibres],
  ['POST', '/api/public/turnos/:empresa/:servicio', handlePublicoReservar],
  ['POST', '/api/public/turnos/:empresa/:servicio/cupon', handlePublicoCupon],
  ['GET', '/api/public/turno/:token', handlePublicoVerTurno],
  ['POST', '/api/public/turno/:token/cancelar', handlePublicoCancelar],
];
