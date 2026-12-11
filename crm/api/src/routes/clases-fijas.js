// Clases fijas y planes por semana (CL1) y operar una clase entera (AU-50),
// Bloque 17 bis de la etapa 5.
//
// En el CRM (todo cuelga de /api/turnos/…: el permiso de la sección vale acá):
//   GET    /api/turnos/fijas                 las inscripciones (pendientes, vigentes o todas)
//   GET    /api/turnos/fijas/lugares         los días y horas de las clases con los lugares fijos que quedan
//   POST   /api/turnos/fijas                 anotar fijo a alguien (queda activa)
//   PATCH  /api/turnos/fijas/:id             confirmar o rechazar un pedido, cambiar los días o el plan
//   POST   /api/turnos/fijas/:id/baja        darla de baja (libera desde la semana siguiente)
//   POST   /api/turnos/fijas/:id/clase       su clase puntual como turno (para marcar vino, no vino o que falta)
//   GET    /api/turnos/fijas/:id/proximas    sus próximas clases
//   POST   /api/turnos/clases/sesion         mover o cancelar una clase entera, avisando a los anotados
//
// Públicas (sin login):
//   GET    /api/public/turnos/:empresa/fijos   planes, días con lugar y cómo escribirle al negocio
//   POST   /api/public/turnos/:empresa/fijos   pedir un plan (entra "para confirmar")
//   GET    /api/public/fijo/:token             ver la inscripción y sus próximas clases
//   POST   /api/public/fijo/:token/falta       avisar que falta a una clase (o que al final va)
//   POST   /api/public/fijo/:token/baja        darse de baja
import { fijarEmpresa } from '../lib/pais.js';
import { puedeEscribir, wsId } from '../auth.js';
import { PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { nombreDeAfuera, textoOpcional, uuid, validar, z } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { avisarAlCliente, cuandoTexto, queEs, textoCambio, textoCancelacion, whatsappParaReservar } from '../services/aviso-cliente.js';
import {
  claseDelFijo,
  darDeBaja,
  DIAS,
  esSuClase,
  fijaDe,
  fijaPorToken,
  guardarFija,
  horaDicha,
  hoyAR,
  listarFijas,
  lugaresFijos,
  proximasDelFijo,
  puedeAvisarFalta,
  REGLAS,
  sumarDias,
  textoHorarios,
  validarHorarios,
  verInscripcion,
} from '../services/clases-fijas.js';
import { avisar } from '../services/notificaciones.js';
import { perfilDe } from '../services/plantillas.js';
import {
  AgendaDesconocida,
  cerradoEl,
  configTurnos,
  contactoPorTelefono,
  diaLocal,
  esClase,
  fijosEn,
  instante,
  nuevoCodigo,
  OCUPAN,
  ocupacionDeClases,
  sesionDe,
} from '../services/turnos.js';
import { normalizarTelefono } from './contacts.js';
import { linkDeLaPagina } from '../lib/link-pagina.js';
import { empresaPorDireccion } from '../services/empresas.js';

const CAMPOS_SERVICIO = 'id, name, slug, description, duration_minutes, price, currency, color, active, reserva_online, display_order, cupo, horarios_fijos';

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

async function serviciosDe(ws) {
  const { data } = await supabase.from('services').select(CAMPOS_SERVICIO).eq('workspace_id', ws).is('deleted_at', null).order('display_order').order('name');
  return data ?? [];
}

const verPlan = (p) => (p ? { id: p.id, nombre: p.nombre, veces: p.veces, precio: p.precio, moneda: p.moneda, detalle: p.detalle } : null);

/** Aviso para el equipo (la campana y el mail): lo que hizo un alumno fijo. */
function avisarAlEquipo(ws, titulo, cuerpo, id) {
  return avisar({ workspaceId: ws, tipo: 'turno', titulo, cuerpo, link: `/crm/turnos?vista=fijos${id ? `&fija=${id}` : ''}`, mail: true }).catch(() => {});
}

const libresOAviso = async (fn) => {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AgendaDesconocida) return null;
    throw err;
  }
};

// ─── En el CRM ─────────────────────────────────────────────────────────────

const GRUPOS = { pendientes: ['pendiente'], vigentes: ['pendiente', 'activa', 'baja'], todas: null };

/** GET /api/turnos/fijas?ver=pendientes|vigentes|todas&contacto= */
export const handleListar = async (_req, res, _params, url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  const ver = GRUPOS[url.searchParams.get('ver')] !== undefined ? url.searchParams.get('ver') : 'vigentes';
  const contacto = uuid.safeParse(url.searchParams.get('contacto')).success ? url.searchParams.get('contacto') : null;
  const hoy = hoyAR();
  const lista = (await listarFijas(w.id, { estados: GRUPOS[ver], contacto })).map((x) => verInscripcion(x, hoy));
  json(res, 200, {
    ok: true,
    // Las bajas que ya terminaron no son "vigentes"
    fijas: ver === 'vigentes' ? lista.filter((x) => x.vigente) : lista,
    planes: configTurnos(w).planes,
    reglas: REGLAS,
  });
};

/** GET /api/turnos/fijas/lugares?ignorar= — cada día y hora de cada clase con los lugares fijos que quedan. */
export const handleLugares = async (_req, res, _params, url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  const ignorar = uuid.safeParse(url.searchParams.get('ignorar')).success ? url.searchParams.get('ignorar') : null;
  const horarios = await lugaresFijos({ ws: w.id, cfg: configTurnos(w), servicios: await serviciosDe(w.id), ignorar });
  json(res, 200, { ok: true, horarios, planes: configTurnos(w).planes });
};

const horarioElegido = z.object({ servicio_id: uuid, dia: z.number().int().min(0).max(6), hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) });

const esquemaAlta = z
  .object({
    contacto_id: uuid.nullish(),
    nombre: z.string().trim().min(1).max(200).optional(),
    telefono: z.string().trim().min(6).max(40).optional(),
    plan_id: z.string().max(40).nullish(),
    horarios: z.array(horarioElegido).min(1).max(14),
    desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    notas: textoOpcional(500),
  })
  .refine((d) => d.contacto_id || d.nombre, { message: 'Elegí un alumno o escribí su nombre', path: ['nombre'] });

/** El plan elegido (activo) o null; con error si el id no existe. */
function planElegido(cfg, id) {
  if (!id) return { plan: null };
  const plan = cfg.planes.find((p) => p.id === id && p.activo);
  return plan ? { plan } : { error: 'Ese plan ya no existe. Elegí otro.' };
}

/** POST /api/turnos/fijas — el negocio anota fijo a un alumno (queda activa). */
export const handleAlta = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaAlta, await readBody(req));
  if (!d) return;
  const cfg = configTurnos(w);
  const { plan, error: errPlan } = planElegido(cfg, d.plan_id);
  if (errPlan) return json(res, 400, { ok: false, error: errPlan });
  const servicios = await serviciosDe(w.id);
  const { horarios, error: errHorarios } = validarHorarios(servicios, d.horarios);
  if (errHorarios) return json(res, 400, { ok: false, error: errHorarios });
  if (plan && horarios.length !== plan.veces) return json(res, 400, { ok: false, error: `El plan "${plan.nombre}" es de ${plan.veces} ${plan.veces === 1 ? 'vez' : 'veces'} por semana: elegí ${plan.veces} ${plan.veces === 1 ? 'horario' : 'horarios'}.` });
  if (d.desde && d.desde < sumarDias(hoyAR(), -7)) return json(res, 400, { ok: false, error: 'Revisá "desde": puede empezar hoy o más adelante.' });

  let contacto = null;
  let nuevo = false;
  if (d.contacto_id) {
    const { data } = await supabase.from('contacts').select('id, name, phone').eq('id', d.contacto_id).eq('workspace_id', w.id).is('deleted_at', null).maybeSingle();
    if (!data) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
    contacto = data;
  } else if (d.telefono) {
    contacto = await contactoPorTelefono(w.id, { nombre: d.nombre, telefono: normalizarTelefono(d.telefono), origen: 'directo' });
    nuevo = !!contacto.nuevo;
  } else {
    const { data, error } = await supabase.from('contacts').insert({ workspace_id: w.id, name: d.nombre, source: 'directo' }).select('id, name, phone').single();
    if (error) return supaErr(res, error);
    contacto = data;
    nuevo = true;
  }
  // La misma persona no queda dos veces fija
  const yaTiene = (await listarFijas(w.id, { estados: ['pendiente', 'activa'], contacto: contacto.id }))[0];
  if (yaTiene) return json(res, 409, { ok: false, code: 'ya_fija', error: `${contacto.name} ya viene fija (${verInscripcion(yaTiene).texto}). Cambiale los días desde su inscripción.`, fija_id: yaTiene.id });

  const r = await guardarFija({
    ws: w.id,
    datos: { contact_id: contacto.id, contact_name_snapshot: contacto.name, contact_phone_snapshot: contacto.phone ?? null, plan: verPlan(plan), estado: 'activa', desde: d.desde ?? hoyAR(), origen: 'manual', notas: d.notas ?? null, visto: true, created_by: user.memberId ?? null },
    horarios,
  });
  if (r.error) {
    if (nuevo) await supabase.from('contacts').delete().eq('id', contacto.id).eq('workspace_id', w.id);
    return json(res, r.status, { ok: false, error: r.error, code: r.code, horario: r.horario ?? null });
  }
  const fila = await fijaDe(w.id, r.id);
  const v = verInscripcion(fila);
  await registrarActividad({ workspaceId: w.id, contactId: contacto.id, tipo: 'clase_fija', detalle: { id: r.id, accion: 'alta', horarios: v.texto, plan: plan?.nombre ?? null }, user });
  json(res, 201, { ok: true, fija: v });
};

const esquemaCambio = z
  .object({
    estado: z.enum(['activa', 'rechazada']).optional(),
    motivo: textoOpcional(300),
    horarios: z.array(horarioElegido).min(1).max(14).optional(),
    plan_id: z.string().max(40).nullish(),
  })
  .refine((d) => d.estado || d.horarios || d.plan_id !== undefined, { message: 'Nada para cambiar', path: ['estado'] });

/** PATCH /api/turnos/fijas/:id — confirmar o rechazar un pedido; cambiar los días o el plan. */
export const handleCambiar = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaCambio, await readBody(req));
  if (!d) return;
  const fila = await fijaDe(w.id, id);
  if (!fila) return json(res, 404, { ok: false, error: 'Inscripción no encontrada' });
  const cfg = configTurnos(w);
  const nombre = fila.contact?.name ?? fila.contact_name_snapshot ?? 'El alumno';

  if (d.horarios || d.plan_id !== undefined) {
    if (!['pendiente', 'activa'].includes(fila.estado)) return json(res, 409, { ok: false, error: 'Esta inscripción ya no está vigente.' });
    const servicios = await serviciosDe(w.id);
    const { plan, error: errPlan } = d.plan_id !== undefined ? planElegido(cfg, d.plan_id) : { plan: fila.plan };
    if (errPlan) return json(res, 400, { ok: false, error: errPlan });
    const elegidos = d.horarios ?? fila.horarios.map((h) => ({ servicio_id: h.service_id, dia: Number(h.dia), hora: h.hora }));
    const { horarios, error: errHorarios } = validarHorarios(servicios, elegidos);
    if (errHorarios) return json(res, 400, { ok: false, error: errHorarios });
    if (plan && horarios.length !== plan.veces) return json(res, 400, { ok: false, error: `El plan "${plan.nombre}" es de ${plan.veces} ${plan.veces === 1 ? 'vez' : 'veces'} por semana: elegí ${plan.veces} ${plan.veces === 1 ? 'horario' : 'horarios'}.` });
    const r = await guardarFija({ ws: w.id, id: fila.id, datos: d.plan_id !== undefined ? { plan: verPlan(plan) } : {}, horarios });
    if (r.error) return json(res, r.status, { ok: false, error: r.error, code: r.code, horario: r.horario ?? null });
    await registrarActividad({ workspaceId: w.id, contactId: fila.contact_id, tipo: 'clase_fija', detalle: { id: fila.id, accion: 'cambio', horarios: textoHorarios(horarios) }, user });
  }

  let aviso = null;
  if (d.estado) {
    if (fila.estado !== 'pendiente') return json(res, 409, { ok: false, error: d.estado === 'activa' ? 'Esta inscripción ya estaba confirmada.' : 'Esta inscripción ya no está pendiente.' });
    const cambio = { estado: d.estado, updated_at: new Date().toISOString(), visto_at: fila.visto_at ?? new Date().toISOString(), ...(d.estado === 'rechazada' ? { motivo: d.motivo ?? null } : {}) };
    const { data: ok, error } = await supabase.from('inscripciones_fijas').update(cambio).eq('id', fila.id).eq('workspace_id', w.id).eq('estado', 'pendiente').select('id').maybeSingle();
    if (error) return supaErr(res, error);
    if (!ok) return json(res, 409, { ok: false, error: 'Otra persona ya la confirmó o la rechazó.' });
    await registrarActividad({ workspaceId: w.id, contactId: fila.contact_id, tipo: 'clase_fija', detalle: { id: fila.id, accion: d.estado === 'activa' ? 'confirmada' : 'rechazada' }, user });
    // Si ya escribió por WhatsApp (mandó su código), se le cuenta por esa charla
    if (fila.conversacion_id) {
      const v = verInscripcion({ ...fila, estado: d.estado });
      const negocio = w.commercial_name || w.name;
      const primer = String(nombre).split(' ')[0];
      const texto =
        d.estado === 'activa'
          ? `¡Hola ${primer}! Quedaste anotada fija en ${negocio}: ${v.texto}. Si algún día no podés venir, avisá desde ${v.link}`
          : `Hola ${primer}, te escribimos de ${negocio}: no pudimos tomar tu pedido de clases fijas (${v.texto}).${d.motivo ? ` ${d.motivo.replace(/\.$/, '')}.` : ''} Respondé este mensaje y buscamos otro horario.`;
      aviso = await avisarAlCliente({ ws: w.id, contactId: fila.contact_id, telefono: fila.contact?.phone ?? fila.contact_phone_snapshot, texto, detalle: { fija: fila.id, tipo: d.estado }, idempotencia: `fija:${fila.id}:${d.estado}` });
      await supabase.from('inscripciones_fijas').update(aviso.enviado ? { whatsapp_at: new Date().toISOString(), aviso_fallo: null } : { aviso_fallo: aviso.explicacion ?? 'No salió.' }).eq('id', fila.id);
    }
  }
  const nueva = await fijaDe(w.id, fila.id);
  json(res, 200, { ok: true, fija: verInscripcion(nueva), ...(aviso ? { aviso: { enviado: aviso.enviado, explicacion: aviso.explicacion ?? null } } : {}) });
};

/** POST /api/turnos/fijas/:id/baja — libera sus lugares desde la semana siguiente (REGLAS.bajaDesde). */
export const handleBaja = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, z.object({ motivo: textoOpcional(300) }), await readBody(req));
  if (!d) return;
  const fila = await fijaDe(w.id, id);
  if (!fila) return json(res, 404, { ok: false, error: 'Inscripción no encontrada' });
  const r = await darDeBaja({ ws: w.id, fila, motivo: d.motivo ?? 'La dio de baja el negocio' });
  if (!r) return json(res, 409, { ok: false, error: 'Esta inscripción ya no está vigente.' });
  await registrarActividad({ workspaceId: w.id, contactId: fila.contact_id, tipo: 'clase_fija', detalle: { id: fila.id, accion: 'baja', hasta: r.hasta }, user });
  json(res, 200, { ok: true, fija: verInscripcion(await fijaDe(w.id, fila.id)) });
};

const esquemaClase = z.object({ inicio: z.string().datetime({ offset: true }), estado: z.enum(['confirmed', 'cancelled']).optional(), motivo: textoOpcional(200) });

/**
 * POST /api/turnos/fijas/:id/clase { inicio, estado? } — su clase puntual
 * como turno: para marcar que vino o que no vino (confirmed) o que avisó que
 * falta (cancelled: el lugar queda libre solo esa vez).
 */
export const handleClase = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaClase, await readBody(req));
  if (!d) return;
  const fila = await fijaDe(w.id, id);
  if (!fila || !['pendiente', 'activa', 'baja'].includes(fila.estado)) return json(res, 404, { ok: false, error: 'Inscripción no encontrada' });
  const servicios = await serviciosDe(w.id);
  const servicio = esSuClase(fila, servicios, d.inicio);
  if (!servicio) return json(res, 400, { ok: false, error: 'Esa clase no es uno de sus días fijos.' });
  const r = await claseDelFijo({ ws: w.id, fila, servicio, inicio: d.inicio, estado: d.estado ?? 'confirmed', motivo: d.motivo, creadoPor: user.memberId ?? null });
  if (r.error) return json(res, r.status, { ok: false, error: r.error, code: r.code });
  if (!r.ya && d.estado === 'cancelled') {
    await registrarActividad({ workspaceId: w.id, contactId: fila.contact_id, tipo: 'clase_fija', detalle: { id: fila.id, accion: 'falta', inicio: r.turno.start_at }, user });
  }
  const { data } = await supabase
    .from('appointments')
    .select('id, start_at, end_at, status, source, notes, cancellation_reason, contact_id, service_id, staff_member_id, contact_name_snapshot, contact_phone_snapshot, token, recordado_at, recordatorio_estado, recordatorio_detalle, visto_at, codigo, conversacion_id, whatsapp_at, aviso_fallo, inscripcion_id, inscripcion_inicio, created_at, updated_at, service:services(id, name, color, duration_minutes, price, currency, cupo), staff:staff_members(id, name, color), contact:contacts(id, name, phone, email)')
    .eq('id', r.turno.id)
    .single();
  json(res, r.ya ? 200 : 201, { ok: true, turno: data, ya: !!r.ya });
};

/** GET /api/turnos/fijas/:id/proximas?dias= — sus próximas clases (dos semanas; hasta 8). */
export const handleProximas = async (_req, res, { id }, url, user) => {
  const w = await conTurnos(res, user);
  if (!w) return;
  const fila = await fijaDe(w.id, id);
  if (!fila) return json(res, 404, { ok: false, error: 'Inscripción no encontrada' });
  const dias = Math.min(56, Math.max(1, Number(url.searchParams.get('dias')) || 14));
  json(res, 200, { ok: true, clases: await proximasDelFijo({ ws: w.id, cfg: configTurnos(w), fila, servicios: await serviciosDe(w.id), dias }) });
};

// ─── AU-50 · Mover o cancelar una clase entera ─────────────────────────────

const esquemaSesion = z
  .object({
    servicio_id: uuid,
    inicio: z.string().datetime({ offset: true }),
    accion: z.enum(['cancelar', 'mover']),
    nuevo_inicio: z.string().datetime({ offset: true }).optional(),
    motivo: textoOpcional(200),
    avisar: z.boolean().optional(),
    forzar: z.boolean().optional(),
  })
  .refine((d) => d.accion !== 'mover' || d.nuevo_inicio, { message: 'Elegí el nuevo día y hora', path: ['nuevo_inicio'] });

/**
 * POST /api/turnos/clases/sesion — mueve o cancela una clase entera (con los
 * sueltos y los fijos) y, si se pide, les avisa por WhatsApp: dentro de las
 * 24 h con texto; si no, con la plantilla de respaldo (turno_cambiado o
 * turno_cancelado) si está aprobada; si no hay, devuelve a quién no le llegó
 * y por qué.
 */
export const handleSesion = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await conTurnos(res, user);
  if (!w) return;
  const d = validar(res, esquemaSesion, await readBody(req));
  if (!d) return;
  const { data: servicio } = await supabase.from('services').select(CAMPOS_SERVICIO).eq('id', d.servicio_id).eq('workspace_id', w.id).is('deleted_at', null).maybeSingle();
  if (!servicio || !esClase(servicio)) return json(res, 404, { ok: false, error: 'Clase no encontrada' });
  const cfg = configTurnos(w);
  const ini = new Date(d.inicio);
  const dur = Math.max(5, Number(servicio.duration_minutes) || 60) * 60_000;
  const dia = diaLocal(ini);
  const ocup = await ocupacionDeClases(w.id, instante(dia, 0), instante(dia, 24 * 60));
  if (sesionDe(ocup, servicio.id, ini)) return json(res, 409, { ok: false, error: 'Esa clase ya se movió o se canceló.' });
  const sueltos = ocup.turnos.filter((o) => o.service_id === servicio.id && new Date(o.start_at).toISOString() === ini.toISOString() && OCUPAN.includes(o.status));
  const fijos = fijosEn(ocup, servicio, ini);
  if (ini.getTime() + dur <= Date.now()) return json(res, 409, { ok: false, error: 'Esa clase ya pasó.' });

  let nuevo = null;
  if (d.accion === 'mover') {
    nuevo = new Date(d.nuevo_inicio);
    if (nuevo.toISOString() === ini.toISOString()) return json(res, 400, { ok: false, error: 'Elegí otro día u hora.' });
    if (nuevo.getTime() < Date.now()) return json(res, 400, { ok: false, error: 'El nuevo horario ya pasó.' });
    const diaNuevo = diaLocal(nuevo);
    const cierre = cerradoEl(cfg, diaNuevo);
    if (cierre && !d.forzar) return json(res, 409, { ok: false, code: 'cerrado', error: `Ese día está cerrado (${cierre.motivo}). Si igual la das, confirmalo.` });
    // En el horario nuevo tienen que entrar todos (los que ya estaban ahí y los que se pasan)
    const ocupNuevo = await ocupacionDeClases(w.id, instante(diaNuevo, 0), instante(diaNuevo, 24 * 60));
    const fin = new Date(nuevo.getTime() + dur);
    const ahi = ocupNuevo.turnos.filter((o) => o.service_id === servicio.id && new Date(o.start_at) < fin && new Date(o.end_at) > nuevo).length + fijosEn(ocupNuevo, servicio, nuevo).length;
    const total = ahi + sueltos.length + fijos.length;
    if (total > Number(servicio.cupo)) return json(res, 409, { ok: false, code: 'no_entran', error: `En ese horario ya hay ${ahi} ${ahi === 1 ? 'anotado' : 'anotados'} y la clase es de ${servicio.cupo}: no entran los ${sueltos.length + fijos.length} de esta clase.` });
  }

  const motivo = d.motivo || (d.accion === 'cancelar' ? 'Se canceló la clase' : null);
  const { error: e1 } = await supabase.from('clases_sesiones').insert({ workspace_id: w.id, service_id: servicio.id, inicio: ini.toISOString(), estado: d.accion === 'cancelar' ? 'cancelada' : 'movida', nuevo_inicio: nuevo?.toISOString() ?? null, motivo, created_by: user.memberId ?? null });
  if (e1) {
    if (e1.code === '23505') return json(res, 409, { ok: false, error: 'Esa clase ya se movió o se canceló.' });
    return supaErr(res, e1);
  }

  const afectados = [];
  const ahora = new Date().toISOString();
  // Los sueltos: se cancelan o se pasan al horario nuevo
  for (const t of sueltos) {
    const cambio = d.accion === 'cancelar'
      ? { status: 'cancelled', cancellation_reason: motivo, updated_at: ahora }
      : { start_at: nuevo.toISOString(), end_at: new Date(nuevo.getTime() + dur).toISOString(), recordado_at: null, recordatorio_estado: null, recordatorio_detalle: null, updated_at: ahora };
    const { error } = await supabase.from('appointments').update(cambio).eq('id', t.id).eq('workspace_id', w.id);
    if (error) console.warn('[clase entera] no se pudo cambiar un turno:', error.message);
    else afectados.push({ id: t.id, contact_id: t.contact_id });
  }
  // Los fijos: su clase puntual queda como turno (cancelado o en el horario nuevo)
  const { data: filas } = fijos.length ? await supabase.from('inscripciones_fijas').select('id, contact_id, contact_name_snapshot, contact_phone_snapshot, contact:contacts(id, name, phone)').in('id', fijos.map((f) => f.inscripcion_id)) : { data: [] };
  for (const fila of filas ?? []) {
    const r = await claseDelFijo({ ws: w.id, fila, servicio, inicio: ini, estado: d.accion === 'cancelar' ? 'cancelled' : 'confirmed', motivo, creadoPor: user.memberId ?? null });
    if (r.error) {
      console.warn('[clase entera] no se pudo pasar un fijo:', r.error);
      continue;
    }
    if (d.accion === 'mover') await supabase.from('appointments').update({ start_at: nuevo.toISOString(), end_at: new Date(nuevo.getTime() + dur).toISOString(), updated_at: ahora }).eq('id', r.turno.id);
    afectados.push({ id: r.turno.id, contact_id: fila.contact_id });
  }

  await registrarActividad({ workspaceId: w.id, tipo: 'clase_entera', detalle: { servicio: servicio.name, inicio: ini.toISOString(), accion: d.accion, nuevo_inicio: nuevo?.toISOString() ?? null, anotados: afectados.length }, user });

  // Avisarles (si se pidió): 24 h texto, si no plantilla, si no se explica
  const avisos = [];
  if (d.avisar !== false && afectados.length) {
    const negocio = w.commercial_name || w.name;
    const que = queEs({ tipo: 'turno', servicio: servicio.name, clase: true });
    const reservar = linkDeLaPagina(w.slug);
    const { data: turnos } = await supabase.from('appointments').select('id, token, contact_id, contact_name_snapshot, contact_phone_snapshot, contact:contacts(name, phone)').in('id', afectados.map((a) => a.id));
    for (const t of turnos ?? []) {
      const nombre = t.contact?.name ?? t.contact_name_snapshot ?? '';
      const primer = String(nombre).split(' ')[0] || 'hola';
      const link = `${PAGINAS_URL}/turno/${t.token}`;
      const aviso =
        d.accion === 'cancelar'
          ? { texto: textoCancelacion({ nombre, negocio, que, inicio: ini.toISOString(), motivo, reservar }), plantilla: { nombre: 'turno_cancelado', parametros: [primer, negocio, que, cuandoTexto(ini.toISOString())] } }
          : { texto: textoCambio({ nombre, negocio, que, inicio: nuevo.toISOString(), link }), plantilla: { nombre: 'turno_cambiado', parametros: [primer, negocio, que, cuandoTexto(nuevo.toISOString())] } };
      const r = await avisarAlCliente({ ws: w.id, contactId: t.contact_id, telefono: t.contact?.phone ?? t.contact_phone_snapshot, texto: aviso.texto, plantilla: aviso.plantilla, detalle: { turno: t.id, tipo: d.accion === 'cancelar' ? 'cancelacion' : 'cambio', clase_entera: true }, idempotencia: `clase:${servicio.id}:${ini.toISOString()}:${d.accion}:${t.id}` });
      avisos.push({ nombre: nombre || 'Sin nombre', enviado: r.enviado, ...(r.enviado ? {} : { explicacion: r.explicacion }) });
    }
  }
  json(res, 200, {
    ok: true,
    accion: d.accion,
    anotados: afectados.length,
    avisados: avisos.filter((a) => a.enviado).length,
    sin_aviso: avisos.filter((a) => !a.enviado),
    avisos,
  });
};


// ─── Página pública (sin login) ────────────────────────────────────────────

function limitar(req, res, clave, maximo, ventanaMs) {
  if (dentroDelLimite(`${clave}:${ipParaLimite(req)}`, maximo, ventanaMs)) return true;
  json(res, 429, { ok: false, error: 'Hiciste muchos pedidos seguidos. Esperá unos minutos y probá de nuevo.' });
  return false;
}

const NO_ENCONTRADA = 'Esta página para anotarse no existe o no está activa.';
const TOPE_PUBLICO = 'No pudimos tomar este pedido desde la página. Escribinos directamente y lo resolvemos.';

async function empresaPublica(slug) {
  const w = await empresaPorDireccion(slug, 'id, name, slug, commercial_name, logo_url, brand_color, config, plantillas, suspendida_at');
  if (!w || w.suspendida_at || !perfilDe(w).turnos) return null;
  return w;
}

const marca = (w) => ({ nombre: w.commercial_name || w.name, slug: w.slug, logo_url: w.logo_url, color: w.brand_color });

/**
 * Cómo escribirle al negocio cuando no encuentra horario: el WhatsApp
 * conectado del negocio (nunca el de Halyon) o el de su página; si no hay,
 * su teléfono o su mail de contacto (los de la página).
 */
export async function contactoDelNegocio(w) {
  const wa = await whatsappParaReservar(w, { texto: '' }).catch(() => null);
  const p = w.config?.pagina ?? {};
  const tel = String(p.telefono ?? '').replace(/[^\d+]/g, '');
  const mail = typeof p.mail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.mail) ? p.mail : null;
  if (wa?.numero) return { whatsapp: wa.numero };
  if (tel.replace(/\D/g, '').length >= 8) return { telefono: tel };
  if (mail) return { mail };
  return {};
}

/** GET /api/public/turnos/:empresa/fijos — los planes, los días y horas con lugar y cómo escribirle al negocio. */
export const handlePublicoVer = async (req, res, { empresa: slug }) => {
  if (!limitar(req, res, 'pub-turnos', 120, 10 * 60_000)) return;
  const w = await empresaPublica(slug);
  if (!w) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const cfg = configTurnos(w);
  const planes = cfg.planes.filter((p) => p.activo);
  const servicios = (await serviciosDe(w.id)).filter((s) => s.active && s.reserva_online !== false);
  const horarios = cfg.tipo === 'clases' && planes.length ? await libresOAviso(() => lugaresFijos({ ws: w.id, cfg, servicios, soloOnline: true })) : [];
  json(res, 200, {
    ok: true,
    empresa: marca(w),
    planes: planes.map(verPlan),
    horarios: (horarios ?? []).map((h) => ({ servicio: h.slug, nombre: h.servicio, dia: h.dia, hora: h.hora, lugares: h.lugares, cupo: h.cupo })),
    contacto: await contactoDelNegocio(w),
  });
};

const esquemaPedido = z.object({
  plan_id: z.string().min(1).max(40),
  horarios: z.array(z.object({ servicio: z.string().min(1).max(80), dia: z.number().int().min(0).max(6), hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })).min(1).max(7),
  nombre: nombreDeAfuera(),
  telefono: z.string().trim().min(6).max(40).regex(/^[+\d\s()-]+$/),
  email: z.preprocess((v) => (typeof v === 'string' && !v.trim() ? undefined : v), z.string().trim().toLowerCase().email().max(200).optional()),
  notas: z.string().trim().max(500).optional(),
  // Trampa para robots: el formulario la deja vacía
  sitio: z.string().max(0).optional(),
});

/** POST /api/public/turnos/:empresa/fijos — pide un plan con sus días: entra "para confirmar". */
export const handlePublicoPedir = async (req, res, { empresa: slug }) => {
  if (!limitar(req, res, 'pub-reserva', 12, 10 * 60_000)) return;
  const w = await empresaPublica(slug);
  if (!w) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const cfg = configTurnos(w);
  if (cfg.tipo !== 'clases') return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const d = validar(res, esquemaPedido, await readBody(req));
  if (!d) return;
  const plan = cfg.planes.find((p) => p.id === d.plan_id && p.activo);
  if (!plan) return json(res, 400, { ok: false, error: 'Ese plan ya no está. Elegí otro.' });
  if (d.horarios.length !== plan.veces) return json(res, 400, { ok: false, error: `El plan "${plan.nombre}" es de ${plan.veces} ${plan.veces === 1 ? 'vez' : 'veces'} por semana: elegí ${plan.veces} ${plan.veces === 1 ? 'horario' : 'horarios'}.` });
  const servicios = (await serviciosDe(w.id)).filter((s) => s.active && s.reserva_online !== false);
  const { horarios, error: errHorarios } = validarHorarios(servicios, d.horarios.map((h) => ({ servicio: h.servicio, dia: h.dia, hora: h.hora })));
  if (errHorarios) return json(res, 400, { ok: false, error: errHorarios });
  const telefono = normalizarTelefono(d.telefono);
  const digitos = telefono.replace(/\D/g, '');
  if (digitos.length < 8) return json(res, 400, { ok: false, error: 'Revisá el teléfono: poné el número con característica.' });
  // Primero el lugar, después el tope por teléfono: si no, un horario lleno
  // contestaba "tope" o "sin lugar" según el teléfono y dejaba saber si ya es alumno.
  const libres = await lugaresFijos({ ws: w.id, cfg, servicios, soloOnline: true });
  const lleno = horarios.find((h) => libres.find((l) => l.servicio_id === h.service_id && l.dia === h.dia && l.hora === h.hora)?.lugares === 0);
  if (lleno) return json(res, 409, { ok: false, code: 'sin_lugar', error: `No hay lugar fijo el ${DIAS[lleno.dia]} a las ${horaDicha(lleno.hora)}: esa clase ya está completa alguna de las próximas semanas. Elegí otro.`, horario: { dia: lleno.dia, hora: lleno.hora } });
  // D4-8: el mismo mensaje para cualquier tope (no dice si ese teléfono ya es alumno)
  if (!dentroDelLimite(`pub-fija-tel:${w.id}:${digitos.slice(-10)}`, 3, 24 * 60 * 60_000)) return json(res, 409, { ok: false, code: 'tope', error: TOPE_PUBLICO });
  const { count } = await supabase.from('inscripciones_fijas').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).is('deleted_at', null).in('estado', ['pendiente', 'activa']).ilike('contact_phone_snapshot', `%${digitos.slice(-10)}`);
  if ((count ?? 0) >= 1) return json(res, 409, { ok: false, code: 'tope', error: TOPE_PUBLICO });

  const contacto = await contactoPorTelefono(w.id, { nombre: d.nombre, telefono, email: d.email ?? null, origen: 'otro', completarMail: false });
  const codigo = nuevoCodigo('F');
  const r = await guardarFija({
    ws: w.id,
    datos: { contact_id: contacto.id, contact_name_snapshot: d.nombre, contact_phone_snapshot: telefono, plan: verPlan(plan), estado: 'pendiente', desde: hoyAR(), origen: 'web', notas: d.notas ?? null, codigo, visto: false },
    horarios,
  });
  if (r.error) {
    if (contacto.nuevo) await supabase.from('contacts').delete().eq('id', contacto.id).eq('workspace_id', w.id);
    return json(res, r.status, { ok: false, error: r.code === 'sin_lugar' ? r.error.replace('Elegí otro horario.', 'Elegí otro.') : r.error, code: r.code, horario: r.horario ?? null });
  }
  const fila = await fijaDe(w.id, r.id);
  const v = verInscripcion(fila);
  await registrarActividad({ workspaceId: w.id, contactId: contacto.id, tipo: 'clase_fija', detalle: { id: r.id, accion: 'pedido', horarios: v.texto, plan: plan.nombre, origen: 'web' } });
  await avisarAlEquipo(w.id, `Clases fijas para confirmar: ${d.nombre}`, `${plan.nombre} · ${v.texto}`, r.id);
  const whatsapp = await whatsappParaReservar(w, { texto: `Hola! Pedí el plan ${plan.nombre}: ${v.texto}. Mi código es ${codigo}.` });
  json(res, 201, { ok: true, fija: { token: fila.token, estado: fila.estado, plan: verPlan(plan), texto: v.texto, codigo, whatsapp } });
};

async function fijaPublica(token) {
  const fila = await fijaPorToken(token);
  if (!fila) return null;
  const w = await empresa(fila.workspace_id);
  if (!w || w.suspendida_at || !perfilDe(w).turnos) return null;
  return { fila, w };
}

/** GET /api/public/fijo/:token — la inscripción del alumno y sus próximas clases. */
export const handlePublicoFijo = async (req, res, { token }) => {
  if (!limitar(req, res, 'pub-turno', 60, 10 * 60_000)) return;
  const x = await fijaPublica(token);
  if (!x) return json(res, 404, { ok: false, error: 'No encontramos esa inscripción.' });
  const { fila, w } = x;
  const v = verInscripcion(fila);
  const cfg = configTurnos(w);
  const vigente = ['pendiente', 'activa'].includes(fila.estado) || (fila.estado === 'baja' && fila.hasta >= hoyAR());
  const clases = vigente ? await proximasDelFijo({ ws: w.id, cfg, fila, servicios: await serviciosDe(w.id) }) : [];
  json(res, 200, {
    ok: true,
    empresa: marca(w),
    fija: {
      // Solo el nombre de pila: el link lo puede ver cualquiera que lo tenga
      // Auditoría 14/10: primero el nombre que escribió quien se anotó (no el de la ficha que coincide por teléfono)
      nombre: String(fila.contact_name_snapshot || v.nombre).split(' ')[0] || null,
      estado: fila.estado,
      plan: v.plan ? { nombre: v.plan.nombre, veces: v.plan.veces } : null,
      texto: v.texto,
      horarios: v.horarios.map((h) => ({ servicio: h.servicio, dia: h.dia, hora: h.hora, texto: h.texto })),
      hasta: fila.hasta,
      puede_baja: ['pendiente', 'activa'].includes(fila.estado),
      baja_desde: REGLAS.bajaDesde,
      clases: clases.map((c) => ({
        ...c,
        // El motivo de una falta lo pudo escribir el equipo (nota interna): al alumno solo le llega el suyo o el de la clase cancelada
        ...(c.estado === 'falta' && !MOTIVO_PUBLICO.test(String(c.motivo ?? '')) ? { motivo: null } : {}),
        puede_faltar: c.estado === 'va' && puedeAvisarFalta(c.inicio),
        puede_volver: c.estado === 'falta' && puedeAvisarFalta(c.inicio) && !String(c.motivo ?? '').startsWith('Se canceló'),
      })),
    },
    contacto: await contactoDelNegocio(w),
  });
};

const MOTIVO_PUBLICO = /^(Avisó que falta|Se canceló)/;

const esquemaFalta = z.object({ inicio: z.string().datetime({ offset: true }), deshacer: z.boolean().optional() });

/** POST /api/public/fijo/:token/falta { inicio, deshacer? } — avisa que falta a esa clase (o que al final va). */
export const handlePublicoFalta = async (req, res, { token }) => {
  if (!limitar(req, res, 'pub-cancelar', 20, 10 * 60_000)) return;
  const x = await fijaPublica(token);
  if (!x) return json(res, 404, { ok: false, error: 'No encontramos esa inscripción.' });
  const d = validar(res, esquemaFalta, await readBody(req));
  if (!d) return;
  const { fila, w } = x;
  if (!['activa', 'baja', 'pendiente'].includes(fila.estado)) return json(res, 409, { ok: false, error: 'Esta inscripción ya no está vigente.' });
  if (!puedeAvisarFalta(d.inicio)) return json(res, 409, { ok: false, error: 'Esa clase ya empezó: avisale directamente al negocio.' });
  const servicios = await serviciosDe(w.id);
  const servicio = esSuClase(fila, servicios, d.inicio);
  if (!servicio) return json(res, 400, { ok: false, error: 'Esa clase no es uno de tus días.' });
  const nombre = fila.contact?.name ?? fila.contact_name_snapshot ?? 'Un alumno';
  const cuando = cuandoTexto(new Date(d.inicio).toISOString());
  if (d.deshacer) {
    const iso = new Date(d.inicio).toISOString();
    const { data: t } = await supabase.from('appointments').select('id, status, cancellation_reason').eq('workspace_id', w.id).eq('inscripcion_id', fila.id).eq('inscripcion_inicio', iso).is('deleted_at', null).maybeSingle();
    if (!t || t.status !== 'cancelled' || String(t.cancellation_reason ?? '').startsWith('Se canceló')) return json(res, 409, { ok: false, error: 'Esa clase no estaba marcada como falta.' });
    // Vuelve a ocupar su lugar si todavía hay (la base revisa el cupo)
    const { error } = await supabase.from('appointments').update({ status: 'confirmed', cancellation_reason: null, updated_at: new Date().toISOString() }).eq('id', t.id).eq('workspace_id', w.id);
    if (error) {
      if (error.code === '23P01') return json(res, 409, { ok: false, code: 'sin_lugar', error: 'Ya no queda lugar en esa clase: alguien tomó tu lugar. Escribile al negocio.' });
      return supaErr(res, error);
    }
    await registrarActividad({ workspaceId: w.id, contactId: fila.contact_id, tipo: 'clase_fija', detalle: { id: fila.id, accion: 'vuelve', inicio: iso, origen: 'cliente' } });
    await avisarAlEquipo(w.id, `${nombre} al final viene`, `${servicio.name} · ${cuando}`, fila.id);
    return json(res, 200, { ok: true });
  }
  const r = await claseDelFijo({ ws: w.id, fila, servicio, inicio: d.inicio, estado: 'cancelled', motivo: 'Avisó que falta', origen: 'web' });
  if (r.error) return json(res, r.status, { ok: false, error: r.error });
  let nueva = !r.ya;
  if (r.ya && r.turno.status === 'confirmed') {
    // Ya era un turno propio (había dicho que al final venía): vuelve a quedar como falta
    const { error } = await supabase.from('appointments').update({ status: 'cancelled', cancellation_reason: 'Avisó que falta', updated_at: new Date().toISOString() }).eq('id', r.turno.id).eq('workspace_id', w.id).eq('status', 'confirmed');
    if (error) return supaErr(res, error);
    nueva = true;
  } else if (r.ya && r.turno.status !== 'cancelled') return json(res, 409, { ok: false, error: 'Esa clase ya está anotada de otra forma: avisale directamente al negocio.' });
  if (nueva) {
    await registrarActividad({ workspaceId: w.id, contactId: fila.contact_id, tipo: 'clase_fija', detalle: { id: fila.id, accion: 'falta', inicio: r.turno.start_at, origen: 'cliente' } });
    await avisarAlEquipo(w.id, `${nombre} avisó que falta`, `${servicio.name} · ${cuando}. El lugar quedó libre esa vez.`, fila.id);
  }
  json(res, 200, { ok: true });
};

/** POST /api/public/fijo/:token/baja — se da de baja (desde la semana siguiente). */
export const handlePublicoBaja = async (req, res, { token }) => {
  if (!limitar(req, res, 'pub-cancelar', 10, 10 * 60_000)) return;
  const x = await fijaPublica(token);
  if (!x) return json(res, 404, { ok: false, error: 'No encontramos esa inscripción.' });
  const { fila, w } = x;
  const r = await darDeBaja({ ws: w.id, fila, motivo: 'La pidió el alumno' });
  if (!r) return json(res, 409, { ok: false, error: 'Esta inscripción ya no está vigente.' });
  const nombre = fila.contact?.name ?? fila.contact_name_snapshot ?? 'Un alumno';
  await registrarActividad({ workspaceId: w.id, contactId: fila.contact_id, tipo: 'clase_fija', detalle: { id: fila.id, accion: 'baja', hasta: r.hasta, origen: 'cliente' } });
  await avisarAlEquipo(w.id, `${nombre} se dio de baja de sus clases fijas`, r.estado === 'cancelada' ? 'Canceló el pedido antes de que lo confirmaras.' : `Viene hasta el ${r.hasta.split('-').reverse().slice(0, 2).join('/')}: desde la semana siguiente sus lugares quedan libres.`, fila.id);
  json(res, 200, { ok: true, estado: r.estado, hasta: r.hasta });
};

export const rutas = [
  ['GET', '/api/turnos/fijas', handleListar],
  ['GET', '/api/turnos/fijas/lugares', handleLugares],
  ['POST', '/api/turnos/fijas', handleAlta],
  ['PATCH', '/api/turnos/fijas/:id', handleCambiar],
  ['POST', '/api/turnos/fijas/:id/baja', handleBaja],
  ['POST', '/api/turnos/fijas/:id/clase', handleClase],
  ['GET', '/api/turnos/fijas/:id/proximas', handleProximas],
  ['POST', '/api/turnos/clases/sesion', handleSesion],
];

/** Rutas sin login (van antes que las de turnos: /fijos no es un servicio). */
export const rutasPublicas = [
  ['GET', '/api/public/turnos/:empresa/fijos', handlePublicoVer],
  ['POST', '/api/public/turnos/:empresa/fijos', handlePublicoPedir],
  ['GET', '/api/public/fijo/:token', handlePublicoFijo],
  ['POST', '/api/public/fijo/:token/falta', handlePublicoFalta],
  ['POST', '/api/public/fijo/:token/baja', handlePublicoBaja],
];

