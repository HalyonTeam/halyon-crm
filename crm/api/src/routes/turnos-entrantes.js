// Lo que entra en Turnos, Clases o Reservas (Bloque 15):
//  T11/T12 GET /api/turnos/nuevos: lo que entró por la página o el agente y nadie
//          vio todavía (el contador grande del menú y "Entró recién" en Hoy).
//          La app lo consulta cada pocos segundos: es una consulta chica.
//  T12     POST /api/turnos/nuevos/visto: se marca visto (uno, varios o todo).
//  T14     POST …/:id/contacto: guardar como cliente a quien reservó.
//  T15     GET y POST …/:id/avisar: avisarle por WhatsApp la confirmación, un
//          cambio o una cancelación (texto libre dentro de 24 h; si no, la
//          plantilla aprobada; si tampoco hay, se explica por qué).
// Todo cuelga de /api/turnos/…: el permiso de la sección Turnos vale acá.
import { puedeEscribir, wsId } from '../auth.js';
import { PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { uuid, validar, z, textoOpcional } from '../lib/validar.js';
import { accesosDe } from '../services/accesos.js';
import { registrarActividad } from '../services/actividad.js';
import { avisarAlCliente, charlaDelCliente, cuandoTexto, queEs, textoCambio, textoCancelacion, textoConfirmacion } from '../services/aviso-cliente.js';
import { fichaQueRestringe, puedeVerFila, turnoVisible } from '../services/permisos.js';
import { perfilDe } from '../services/plantillas.js';
import { contactoPorTelefono } from '../services/turnos.js';
import { linkDeLaPagina } from '../lib/link-pagina.js';

async function empresa(res, user) {
  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name, slug, config, plantillas').eq('id', wsId(user)).maybeSingle();
  if (!w || !perfilDe(w).turnos) {
    json(res, 403, { ok: false, error: 'Tu empresa no tiene turnos. Se prende desde el Super Admin.' });
    return null;
  }
  return w;
}

const CAMPOS_TURNO = 'id, staff_member_id, start_at, status, source, created_at, contact_id, contact_name_snapshot, contact_phone_snapshot, a_nombre_de, token, conversacion_id, whatsapp_at, aviso_fallo, visto_at, service:services(name, cupo), contact:contacts(id, name, phone)';
const CAMPOS_RESERVA = 'id, start_at, status, source, created_at, contact_id, contact_name, contact_phone, a_nombre_de, guests, token, conversacion_id, whatsapp_at, aviso_fallo, visto_at, contact:contacts(id, name, phone)';

/** Un turno o una reserva, con lo mismo para la pantalla. */
function comoNuevo(x, tipo) {
  const turno = tipo === 'turno';
  const clase = turno && Number(x.service?.cupo) > 1;
  return {
    id: x.id,
    tipo: turno ? (clase ? 'clase' : 'turno') : 'reserva',
    nombre: x.a_nombre_de || (x.contact?.name ?? (turno ? x.contact_name_snapshot : x.contact_name) ?? 'Sin nombre'),
    telefono: x.contact?.phone ?? (turno ? x.contact_phone_snapshot : x.contact_phone) ?? null,
    contacto_id: x.contact_id ?? null,
    inicio: x.start_at,
    que: turno ? (x.service?.name ?? 'Turno') : `Mesa para ${x.guests ?? 1}`,
    estado: x.status,
    origen: x.source,
    entro: x.created_at,
    // Confirmado por WhatsApp (AU-89: "lo recibimos" no cuenta) y si escribió por WhatsApp
    whatsapp: !!x.whatsapp_at,
    escribio: !!x.conversacion_id,
    // AU-54: la confirmación automática por WhatsApp no salió (y por qué)
    aviso_fallo: x.aviso_fallo ?? null,
  };
}

// ─── Lo nuevo sin ver ──────────────────────────────────────────────────────

/** Hasta cuándo esta persona ya vio lo que entró (AU-51: "Listo, ya los vi" es de cada uno). */
async function vistosHasta(user) {
  if (!user.memberId) return null;
  const { data } = await supabase.from('team_members').select('entrantes_vistos_at').eq('id', user.memberId).maybeSingle();
  return data?.entrantes_vistos_at ?? null;
}

const CAMPOS_FIJA = 'id, created_at, estado, contact_id, contact_name_snapshot, contact_phone_snapshot, plan, conversacion_id, whatsapp_at, aviso_fallo, visto_at, contact:contacts(id, name, phone), horarios:inscripciones_fijas_horarios(dia, hora, service:services(name))';
const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

/** Un pedido de clases fijas (CL1), con lo mismo que un turno para la pantalla. */
function comoNuevaFija(x) {
  const horarios = [...(x.horarios ?? [])].sort((a, b) => ((a.dia + 6) % 7) - ((b.dia + 6) % 7) || a.hora.localeCompare(b.hora));
  return {
    id: x.id,
    tipo: 'fija',
    nombre: x.contact?.name ?? x.contact_name_snapshot ?? 'Sin nombre',
    telefono: x.contact?.phone ?? x.contact_phone_snapshot ?? null,
    contacto_id: x.contact_id ?? null,
    inicio: null,
    que: `${x.plan?.nombre ?? 'Clases fijas'}: ${horarios.map((h) => `${DIAS_CORTOS[h.dia]} ${h.hora}`).join(', ')}`,
    estado: x.estado,
    origen: 'web',
    entro: x.created_at,
    whatsapp: !!x.whatsapp_at,
    escribio: !!x.conversacion_id,
    aviso_fallo: x.aviso_fallo ?? null,
  };
}

const NADIE = '00000000-0000-0000-0000-000000000000';

/**
 * CV-13: lo que el cliente canceló o movió (avisos 'turno_cambio' de los últimos
 * 7 días) y esta persona todavía no vio: ni en la campana ni con "Listo, ya los
 * vi". Van en Hoy junto con lo que entró, en "Novedades de turnos".
 */
async function cambiosSinVer(user, ws, hasta) {
  const desde = new Date(Date.now() - 7 * 86_400_000).toISOString();
  let q = supabase
    .from('notificaciones')
    .select('id, titulo, cuerpo, link, created_at, leida_at, staff_member_id')
    .eq('workspace_id', ws)
    .eq('tipo', 'turno_cambio')
    .is('leida_at', null)
    .or(`para.is.null,para.eq.${user.memberId ?? NADIE}`)
    .gte('created_at', hasta && hasta > desde ? hasta : desde)
    .order('created_at', { ascending: false })
    .limit(10);
  const [{ data: todas, error }, ficha] = await Promise.all([q, fichaQueRestringe(user)]);
  if (error || !todas?.length) return [];
  // Auditoría 14/10: con "solo lo suyo", los cambios en turnos de otro profesional no
  const data = ficha ? todas.filter((x) => !x.staff_member_id || x.staff_member_id === ficha) : todas;
  if (!data.length) return [];
  if (!user.memberId) return data.map(({ staff_member_id: _f, ...x }) => x);
  const { data: leidas } = await supabase.from('notificaciones_leidas').select('notificacion_id').eq('member_id', user.memberId).in('notificacion_id', data.map((x) => x.id));
  const vistas = new Set((leidas ?? []).map((x) => x.notificacion_id));
  return data.filter((x) => !vistas.has(x.id)).map(({ id, titulo, cuerpo, link, created_at }) => ({ id, titulo, cuerpo, link, cuando: created_at }));
}

/** GET /api/turnos/nuevos — cuántos entraron y nadie vio, y los últimos (hasta 10). */
export const handleNuevos = async (_req, res, _params, _url, user) => {
  const w = await empresa(res, user);
  if (!w) return;
  const hasta = await vistosHasta(user);
  const base = (tabla, campos, sinCancelados = true) => {
    let q = supabase.from(tabla).select(campos, { count: 'exact' }).eq('workspace_id', w.id).is('visto_at', null).is('deleted_at', null);
    if (sinCancelados) q = q.neq('status', 'cancelled');
    // AU-51: lo que esta persona ya dio por visto no le vuelve a contar
    if (hasta) q = q.gt('created_at', hasta);
    return q.order('created_at', { ascending: false }).limit(10);
  };
  // Auditoría 14/10: con "solo lo suyo", los turnos de otro profesional no (ni en la cuenta)
  const ficha = await fichaQueRestringe(user);
  let turnos = base('appointments', CAMPOS_TURNO);
  if (ficha) turnos = turnos.or(`staff_member_id.eq.${ficha},staff_member_id.is.null`);
  const [t, r, f] = await Promise.all([turnos, base('reservations', CAMPOS_RESERVA), base('inscripciones_fijas', CAMPOS_FIJA, false).eq('estado', 'pendiente')]);
  if (t.error) return supaErr(res, t.error);
  if (r.error) return supaErr(res, r.error);
  if (f.error) return supaErr(res, f.error);
  const items = [...(t.data ?? []).map((x) => comoNuevo(x, 'turno')), ...(r.data ?? []).map((x) => comoNuevo(x, 'reserva')), ...(f.data ?? []).map(comoNuevaFija)].sort((a, b) => b.entro.localeCompare(a.entro)).slice(0, 10);
  const cambios = await cambiosSinVer(user, w.id, hasta);
  json(res, 200, { ok: true, total: (t.count ?? 0) + (r.count ?? 0) + (f.count ?? 0), ultimo: items[0]?.entro ?? null, items, cambios });
};

const esquemaVisto = z.object({ ids: z.array(uuid).max(200).optional(), cambios: z.array(uuid).max(50).optional(), solo_cambios: z.boolean().optional() });

/**
 * POST /api/turnos/nuevos/visto { ids? } — con ids, esos quedan vistos para
 * todos (alguien los abrió: ya se están atendiendo). Sin ids ("Listo, ya los
 * vi"), AU-51: quedan vistos solo para esta persona.
 */
export const handleVisto = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await empresa(res, user);
  if (!w) return;
  const d = validar(res, esquemaVisto, await readBody(req));
  if (!d) return;
  const ahora = new Date().toISOString();
  // CV-13: los cambios vistos en Hoy quedan leídos también en la campana (de esta persona)
  if (d.cambios?.length && user.memberId) {
    const { data: suyos } = await supabase.from('notificaciones').select('id').eq('workspace_id', w.id).eq('tipo', 'turno_cambio').in('id', d.cambios);
    const filas = (suyos ?? []).map((x) => ({ notificacion_id: x.id, member_id: user.memberId, workspace_id: w.id, leida_at: ahora }));
    if (filas.length) await supabase.from('notificaciones_leidas').upsert(filas, { onConflict: 'notificacion_id,member_id' });
    if (d.solo_cambios) return json(res, 200, { ok: true });
  }
  if (!d.ids) {
    // Soporte (Super Admin adentro de otra empresa) no es del equipo: no marca nada para nadie
    if (!user.memberId) return json(res, 200, { ok: true });
    const { error } = await supabase.from('team_members').update({ entrantes_vistos_at: ahora }).eq('id', user.memberId).eq('workspace_id', w.id);
    if (error) return supaErr(res, error);
    return json(res, 200, { ok: true });
  }
  for (const tabla of ['appointments', 'reservations', 'inscripciones_fijas']) {
    let q = supabase.from(tabla).update({ visto_at: ahora }).eq('workspace_id', w.id).is('visto_at', null);
    if (d.ids) q = q.in('id', d.ids.length ? d.ids : ['00000000-0000-0000-0000-000000000000']);
    const { error } = await q;
    if (error) return supaErr(res, error);
  }
  json(res, 200, { ok: true });
};

// ─── Desde el turno o la reserva: cliente y avisos ─────────────────────────

const TABLAS = { turno: 'appointments', reserva: 'reservations' };

async function cargar(w, clase, id, user) {
  if (!uuid.safeParse(id).success) return null;
  const { data } = await supabase.from(TABLAS[clase]).select(clase === 'turno' ? CAMPOS_TURNO : CAMPOS_RESERVA).eq('id', id).eq('workspace_id', w.id).is('deleted_at', null).maybeSingle();
  // "Solo lo suyo": el turno de otro profesional no se ve ni se avisa
  if (data && clase === 'turno' && !turnoVisible(await fichaQueRestringe(user), data)) return null;
  return data;
}

/** POST …/:id/contacto — guarda a quien reservó como cliente (si ya lo es, lo devuelve). */
const guardarContacto = (clase) => async (_req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await empresa(res, user);
  if (!w) return;
  const x = await cargar(w, clase, id, user);
  if (!x) return json(res, 404, { ok: false, error: clase === 'turno' ? 'Turno no encontrado' : 'Reserva no encontrada' });
  if (x.contact) return json(res, 200, { ok: true, contacto: x.contact, ya_era: true });
  const nombre = (clase === 'turno' ? x.contact_name_snapshot : x.contact_name) || 'Cliente';
  const telefono = clase === 'turno' ? x.contact_phone_snapshot : x.contact_phone;
  let contacto;
  if (telefono && telefono.replace(/\D/g, '').length >= 8) {
    contacto = await contactoPorTelefono(w.id, { nombre, telefono, origen: 'directo' });
  } else {
    const { data, error } = await supabase.from('contacts').insert({ workspace_id: w.id, name: nombre, source: 'directo' }).select('id, name, phone').single();
    if (error) return supaErr(res, error);
    contacto = data;
  }
  await supabase.from(TABLAS[clase]).update({ contact_id: contacto.id }).eq('id', x.id).eq('workspace_id', w.id);
  await registrarActividad({ workspaceId: w.id, contactId: contacto.id, tipo: 'contacto_creado', detalle: { desde: clase }, user });
  json(res, 201, { ok: true, contacto: { id: contacto.id, name: contacto.name, phone: contacto.phone }, ya_era: !contacto.nuevo });
};

/** Qué se le manda al cliente según el aviso (y la plantilla de respaldo). */
function armarAviso(w, clase, x, tipo, motivo) {
  const turno = clase === 'turno';
  const nombre = x.contact?.name ?? (turno ? x.contact_name_snapshot : x.contact_name) ?? '';
  const negocio = w.commercial_name || w.name;
  const que = turno ? queEs({ tipo: 'turno', servicio: x.service?.name, clase: Number(x.service?.cupo) > 1 }) : queEs({ tipo: 'reserva', personas: x.guests });
  const link = `${PAGINAS_URL}/${turno ? 'turno' : 'reserva'}/${x.token}`;
  const reservar = linkDeLaPagina(w.slug);
  const primer = String(nombre).split(' ')[0] || 'hola';
  if (tipo === 'confirmacion') {
    return {
      texto: textoConfirmacion({ nombre, negocio, que, inicio: x.start_at, link }),
      // CV-67: la de clase o la de reserva si están aprobadas; si no, la de turno (o ninguna, en mesas)
      plantilla: turno
        ? [
            Number(x.service?.cupo) > 1 ? { nombre: 'confirmacion_clase', parametros: [primer, x.service?.name ?? 'la clase', cuandoTexto(x.start_at).replace(/^el /, ''), negocio] } : null,
            { nombre: 'confirmacion_turno', parametros: [primer, x.service?.name ?? 'atención', cuandoTexto(x.start_at).replace(/^el /, ''), negocio] },
          ].filter(Boolean)
        : { nombre: 'confirmacion_reserva', parametros: [primer, String(x.guests ?? 2), cuandoTexto(x.start_at).replace(/^el /, ''), negocio] },
    };
  }
  if (tipo === 'cambio') {
    return { texto: textoCambio({ nombre, negocio, que, inicio: x.start_at, link }), plantilla: { nombre: 'turno_cambiado', parametros: [primer, negocio, que, cuandoTexto(x.start_at)] } };
  }
  return { texto: textoCancelacion({ nombre, negocio, que, inicio: x.start_at, motivo, reservar }), plantilla: { nombre: 'turno_cancelado', parametros: [primer, negocio, que, cuandoTexto(x.start_at)] } };
}

const TIPOS_AVISO = ['confirmacion', 'cambio', 'cancelacion'];

/** GET …/:id/avisar?tipo= — el mensaje que saldría y por dónde (antes de mandarlo). */
const verAviso = (clase) => async (_req, res, { id }, url, user) => {
  const w = await empresa(res, user);
  if (!w) return;
  const x = await cargar(w, clase, id, user);
  if (!x) return json(res, 404, { ok: false, error: clase === 'turno' ? 'Turno no encontrado' : 'Reserva no encontrada' });
  const tipo = TIPOS_AVISO.includes(url.searchParams.get('tipo')) ? url.searchParams.get('tipo') : 'confirmacion';
  const aviso = armarAviso(w, clase, x, tipo, null);
  const telefono = x.contact?.phone ?? (clase === 'turno' ? x.contact_phone_snapshot : x.contact_phone);
  const charla = await charlaDelCliente(w.id, { contactId: x.contact_id, telefono });
  json(res, 200, { ok: true, texto: aviso.texto, ventana_abierta: !!charla?.abierta, con_plantilla: !!aviso.plantilla, plantilla: (Array.isArray(aviso.plantilla) ? aviso.plantilla[0]?.nombre : aviso.plantilla?.nombre) ?? null, conversacion_id: charla?.id ?? x.conversacion_id ?? null, telefono: telefono ?? null });
};

/** ¿Puede mandarle un texto propio? Editar Chats y, con "solo lo suyo", que la charla sea suya o de nadie. */
async function puedeEscribirleAlCliente(user, ws, { contactId, telefono }) {
  if ((await accesosDe(user)).charlas !== 'editar') return false;
  const charla = await charlaDelCliente(ws, { contactId, telefono });
  if (!charla) return true;
  const { data } = await supabase.from('conversaciones').select('asignada_a').eq('id', charla.id).eq('workspace_id', ws).maybeSingle();
  return puedeVerFila(user, data?.asignada_a ?? null);
}

const esquemaAviso = z.object({ tipo: z.enum(TIPOS_AVISO), texto: z.string().trim().min(1).max(1000).optional(), motivo: textoOpcional(200) });

/** POST …/:id/avisar { tipo, texto?, motivo? } — le escribe al cliente por WhatsApp. */
const mandarAviso = (clase) => async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const w = await empresa(res, user);
  if (!w) return;
  const d = validar(res, esquemaAviso, await readBody(req));
  if (!d) return;
  const x = await cargar(w, clase, id, user);
  if (!x) return json(res, 404, { ok: false, error: clase === 'turno' ? 'Turno no encontrado' : 'Reserva no encontrada' });
  const aviso = armarAviso(w, clase, x, d.tipo, d.motivo ?? null);
  const telefono = x.contact?.phone ?? (clase === 'turno' ? x.contact_phone_snapshot : x.contact_phone);
  // El texto se puede retocar; la plantilla (fuera de las 24 h) sale tal cual la aprobó Meta.
  // Un texto propio es escribirle al cliente: hace falta poder escribir en Chats y ver su charla
  // (con "solo lo suyo", la de otra persona no). Sin eso sale el aviso armado, sin cambios.
  const propio = d.texto && d.texto !== aviso.texto.trim() ? d.texto : null;
  if (propio && !(await puedeEscribirleAlCliente(user, w.id, { contactId: x.contact_id, telefono }))) {
    return json(res, 403, { ok: false, code: 'sin_chats', error: 'Para cambiar el mensaje hace falta poder escribir en Chats. Mandalo como está o pedile a quien atiende la charla.' });
  }
  const r = await avisarAlCliente({ ws: w.id, contactId: x.contact_id, telefono, texto: propio ?? aviso.texto, plantilla: aviso.plantilla, detalle: { [clase]: x.id, tipo: d.tipo } });
  if (r.enviado) {
    if (d.tipo === 'confirmacion') await supabase.from(TABLAS[clase]).update({ whatsapp_at: new Date().toISOString(), aviso_fallo: null }).eq('id', x.id);
    await registrarActividad({ workspaceId: w.id, contactId: x.contact_id, tipo: 'aviso_cliente', detalle: { id: x.id, aviso: d.tipo, por: r.enviado }, user });
  }
  json(res, r.enviado ? 200 : 409, { ok: !!r.enviado, ...r, ...(r.enviado ? {} : { code: r.motivo, error: r.explicacion }) });
};

export const rutas = [
  ['GET', '/api/turnos/nuevos', handleNuevos],
  ['POST', '/api/turnos/nuevos/visto', handleVisto],
  ['POST', '/api/turnos/salon/reservas/:id/contacto', guardarContacto('reserva')],
  ['GET', '/api/turnos/salon/reservas/:id/avisar', verAviso('reserva')],
  ['POST', '/api/turnos/salon/reservas/:id/avisar', mandarAviso('reserva')],
  ['POST', '/api/turnos/:id/contacto', guardarContacto('turno')],
  ['GET', '/api/turnos/:id/avisar', verAviso('turno')],
  ['POST', '/api/turnos/:id/avisar', mandarAviso('turno')],
];
