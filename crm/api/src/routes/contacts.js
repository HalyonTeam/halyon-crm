// Contactos: lista, alta, edición, ficha, importación, duplicados y fusión.
import { prefijoActual } from '../lib/pais.js';
import { canalDe, canalesDeChat, refDeContacto } from '../canales/catalogo.js';
import { puedeEscribir, requireRole, wsId, wsModule } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { validar, z } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { puede, sinMontosSi, soloLoSuyo, tareaVisible, tareasQueVe } from '../services/permisos.js';
import { accesosDe } from '../services/accesos.js';
import { CON_PROPIEDAD, conPropiedad } from '../services/reuniones.js';
import { contactoConMemoria, filtroDeMemoria } from '../services/memoria-contacto.js';
import { contactosQueEntran, textoTopeContactos } from '../services/planes.js';
import { todas } from '../lib/consultas.js';

// ─── Normalización ─────────────────────────────────────────────────────────

/**
 * Teléfono a formato internacional. En Argentina, +549…; en otro país (14/10, según el país de
 * la empresa), su código + el número sin el 0 de larga distancia. Con "+", como vino.
 */
export function normalizarTelefono(v) {
  if (v == null) return null;
  const t = String(v).trim();
  if (!t) return null;
  const solo = t.replace(/\D/g, '');
  if (t.startsWith('+')) return `+${solo}`;
  const prefijo = prefijoActual();
  if (prefijo !== '54') {
    if (solo.length < 6) return t;
    if (t.startsWith('00')) return `+${solo.slice(2)}`;
    if (solo.startsWith(prefijo) && solo.length > prefijo.length + 7) return `+${solo}`;
    return `+${prefijo}${solo.replace(/^0+/, '')}`;
  }
  if (solo.startsWith('549')) return `+${solo}`;
  if (solo.startsWith('54')) return `+549${solo.slice(2)}`;
  if (solo.startsWith('0')) return `+549${solo.slice(1).replace(/^(\d{2,4})15/, '$1')}`;
  if (solo.length === 10) return `+549${solo}`;
  return t;
}

/** Clave para detectar repetidos: últimos 10 dígitos del teléfono. */
function claveTelefono(v) {
  const d = String(v || '').replace(/\D/g, '');
  return d.length >= 8 ? d.slice(-10) : null;
}

const vacioANull = (v) => (typeof v === 'string' && v.trim() === '' ? null : v);
const texto = (max) => z.preprocess(vacioANull, z.string().trim().max(max).nullish());

const camposContacto = {
  name: z.string().trim().min(1).max(200),
  company: texto(200),
  phone: texto(40),
  email: z.preprocess(vacioANull, z.string().trim().toLowerCase().email().max(200).nullish()),
  instagram: z.preprocess((v) => (typeof v === 'string' ? v.trim().replace(/^@/, '') || null : v), z.string().max(100).nullish()),
  website: texto(300),
  rubro: texto(100),
  ciudad: texto(100),
  // CV-163: la dirección, para el mapa de la ficha
  direccion: texto(200),
  notes: texto(5000),
  source: z.enum(['landing', 'whatsapp', 'instagram', 'facebook', 'email', 'referido', 'directo', 'otro']).nullish(),
  avatar_url: texto(1000),
  custom_fields: z.any().optional(),
};

const esquemaNuevo = z.object(camposContacto);
const esquemaCambio = z.object(camposContacto).partial();

function limpiarContacto(d) {
  const out = { ...d };
  if ('phone' in out) out.phone = normalizarTelefono(out.phone);
  return out;
}

// ─── Lista ─────────────────────────────────────────────────────────────────

const NADIE = '00000000-0000-0000-0000-000000000000';
const FILTROS_LISTA = ['todos', 'con', 'sin', 'proximo', 'hace_rato'];
const CANALES_CONTACTO = ['landing', 'whatsapp', 'instagram', 'facebook', 'email', 'referido', 'directo', 'otro'];

/**
 * Una página de la lista de Contactos, armada en la base (0070, menos
 * consultas): solo las columnas que se muestran, la búsqueda y los filtros
 * del lado del servidor, y las oportunidades de cada uno con el mismo criterio
 * que la ficha (AU-01: sin Embudo, ninguna; con "solo lo suyo", las suyas y
 * las de nadie). La memoria de IA no viaja en la lista (AU-02: solo en la ficha).
 */
async function paginaDeContactos(user, { q = '', filtro = 'todos', canal = null, rubro = null, turnos = false, exportar = false, limite = 50, desde = 0 }) {
  const [accesos, restringido] = await Promise.all([accesosDe(user), soloLoSuyo(user)]);
  return supabase.rpc('contactos_pagina', {
    p_ws: wsId(user),
    p_q: q || null,
    p_filtro: filtro,
    p_canal: canal,
    p_rubro: rubro,
    p_miembro: restringido ? (user.memberId ?? NADIE) : null,
    p_embudo: accesos.embudo !== 'no',
    p_charlas: accesos.charlas !== 'no',
    p_turnos: turnos,
    p_exportar: exportar,
    p_limite: limite,
    p_desde: desde,
  });
}

const entero = (v, def, min, max) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

export const handleGetContacts = async (_req, res, _params, url, user) => {
  const sp = url.searchParams;
  // Los formularios que eligen un contacto (turnos, reuniones, oportunidades): la lista liviana
  if (sp.get('para') === 'elegir') return listaParaElegir(res, user);
  // CV-197 (12/10): el buscador de clientes de Pedidos y del POS busca en la base y trae pocos
  if (sp.get('para') === 'buscar') return buscarParaElegir(res, user, sp.get('q'), sp.get('con') === 'mail');

  const turnos = sp.get('con') === 'turnos';
  const filtro = FILTROS_LISTA.includes(sp.get('filtro')) ? sp.get('filtro') : 'todos';
  const canal = CANALES_CONTACTO.includes(sp.get('canal')) ? sp.get('canal') : null;
  const rubro = (sp.get('rubro') || '').trim().slice(0, 100) || null;
  const q = (sp.get('q') || '').trim().slice(0, 100);
  const exportar = sp.get('exportar') === '1';

  // Sin ?limite: la app de antes (mientras se publica) recibe toda la lista como siempre, de a 500
  if (!sp.has('limite')) {
    const contacts = [];
    for (let desde = 0; desde < 5000; desde += 500) {
      const { data, error } = await paginaDeContactos(user, { q, turnos, limite: 500, desde });
      if (error) return supaErr(res, error);
      contacts.push(...(data?.filas ?? []));
      if (!data?.filas?.length || contacts.length >= (data?.total ?? 0)) break;
    }
    return json(res, 200, { ok: true, contacts });
  }

  const limite = entero(sp.get('limite'), 50, 1, 500);
  const desde = entero(sp.get('desde'), 0, 0, 1_000_000);
  const { data, error } = await paginaDeContactos(user, { q, filtro, canal, rubro, turnos, exportar, limite, desde });
  if (error) return supaErr(res, error);
  const filas = data?.filas ?? [];
  const total = data?.total ?? 0;
  json(res, 200, {
    ok: true,
    contacts: filas,
    total,
    siguiente: desde + filas.length < total ? desde + filas.length : null,
    // En la primera página: el total sin filtros y lo que llena los filtros
    ...(desde === 0 ? { total_todos: data?.total_todos ?? total, rubros: data?.rubros ?? [], canales: data?.canales ?? [] } : {}),
  });
};

/** Para elegir un contacto en un formulario: solo lo que se muestra para encontrarlo. */
async function listaParaElegir(res, user) {
  const { data, error } = await todas(
    () =>
      supabase
        .from('contacts')
        .select('id, name, company, phone, email, instagram, source, module_key, created_at')
        .eq('workspace_id', wsId(user))
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .order('id'),
    { tope: 5000 },
  );
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, contacts: data ?? [] });
}

/**
 * CV-197 (Maxi, 12/10: "que no sature la base"): el buscador de clientes no
 * baja todos los contactos. Sin texto, los 8 más nuevos (índice
 * contacts_ws_creado_idx); con texto, hasta 8 por nombre o por teléfono,
 * siempre dentro de la empresa.
 */
async function buscarParaElegir(res, user, crudo, conMail = false) {
  // Sin comas, paréntesis ni comodines: van dentro del filtro "or" de la consulta
  const q = String(crudo ?? '').replace(/[,()%*\\]/g, ' ').trim().slice(0, 60);
  const digitos = q.replace(/\D/g, '');
  // 14/10: los destinatarios de un mail (Para, con copia): solo contactos con mail, buscando también por el mail
  if (conMail) {
    let c = supabase.from('contacts').select('id, name, email').eq('workspace_id', wsId(user)).is('deleted_at', null).not('email', 'is', null).neq('email', '');
    if (q) c = c.or(`name.ilike.%${q}%,company.ilike.%${q}%,email.ilike.%${q}%`);
    const { data, error } = await c.order('updated_at', { ascending: false }).limit(8);
    if (error) return supaErr(res, error);
    return json(res, 200, { ok: true, contacts: data ?? [] });
  }
  let consulta = supabase.from('contacts').select('id, name, phone').eq('workspace_id', wsId(user)).is('deleted_at', null);
  if (q) consulta = digitos.length >= 3 && digitos.length === q.replace(/[\s+-]/g, '').length ? consulta.ilike('phone', `%${digitos}%`) : consulta.or(`name.ilike.%${q}%,company.ilike.%${q}%`);
  const { data, error } = await consulta.order('created_at', { ascending: false }).limit(8);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, contacts: data ?? [] });
}

// ─── Alta, edición y baja ──────────────────────────────────────────────────

export const handleCreateContact = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, esquemaNuevo, await readBody(req));
  if (!datos) return;
  // CV-49: el plan Gratis carga hasta 300 contactos a mano
  const quedan = await contactosQueEntran(wsId(user));
  if (quedan === 0) return json(res, 403, { ok: false, code: 'plan_no_incluye', funcion: 'contactos', error: textoTopeContactos((await supabase.from('workspaces').select('config').eq('id', wsId(user)).maybeSingle()).data?.config?.plan?.contactos_max) });

  const { data, error } = await supabase
    .from('contacts')
    .insert({ ...limpiarContacto(datos), workspace_id: wsId(user), module_key: wsModule(user), created_by: user.memberId ?? null })
    .select()
    .single();

  if (error) return supaErr(res, error);
  await registrarActividad({ workspaceId: wsId(user), contactId: data.id, tipo: 'contacto_creado', user });
  json(res, 201, { ok: true, contact: contactoConMemoria(data, await filtroDeMemoria(user)) });
};

export const handleUpdateContact = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, esquemaCambio, await readBody(req));
  if (!datos) return;
  if (!Object.keys(datos).length) return json(res, 400, { ok: false, error: 'Nada para cambiar' });

  const { data, error } = await supabase
    .from('contacts')
    .update({
      ...limpiarContacto(datos),
      // 14/10: si alguien del equipo carga el teléfono o el mail, deja de ser "dicho en el chat"
      ...('phone' in datos ? { telefono_dicho: false } : {}),
      ...('email' in datos ? { email_dicho: false } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select()
    .maybeSingle();

  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  json(res, 200, { ok: true, contact: contactoConMemoria(data, await filtroDeMemoria(user)) });
};

export const handleDeleteContact = async (_req, res, { id }, _url, user) => {
  // Borrar y fusionar es de dueños y administradores
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const { data, error } = await supabase
    .from('contacts')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select('id')
    .maybeSingle();

  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });
  json(res, 200, { ok: true });
};

// ─── Ficha ─────────────────────────────────────────────────────────────────

/**
 * GET /api/contacts/:id/ficha — todo lo del contacto: datos, oportunidades,
 * proyectos, tareas, reuniones, notas, actividad y últimos mensajes.
 */
export const handleFichaContacto = async (_req, res, { id }, _url, user) => {
  const ws = wsId(user);
  const { data: contact, error } = await supabase
    .from('contacts')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', ws)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!contact) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });

  // "Ve solo lo suyo" (SA-04): los datos del contacto son de todos, pero lo que
  // cuelga de oportunidades, charlas y tareas de otra persona no se muestra.
  const restringido = await soloLoSuyo(user);
  const mio = (responsable) => !restringido || !responsable || responsable === user.memberId;

  const { data: todosLosLeads } = await supabase
    .from('leads')
    .select('*')
    .eq('workspace_id', ws)
    .eq('contact_id', id)
    .is('deleted_at', null)
    .order('created_at', { ascending: false });
  const leads = (todosLosLeads ?? []).filter((l) => mio(l.assigned_to));
  const ocultos = new Set((todosLosLeads ?? []).filter((l) => !mio(l.assigned_to)).map((l) => l.id));
  const leadIds = leads.map((l) => l.id);
  const orLead = leadIds.length ? `,lead_id.in.(${leadIds.join(',')})` : '';
  const visible = (fila) => !fila.lead_id || !ocultos.has(fila.lead_id);

  // Mensajes: por contacto vinculado o por su teléfono / mail / Instagram.
  const refs = [contact.phone, contact.email?.toLowerCase()].filter(Boolean);
  // Instagram, Facebook y lo que sume el catálogo: cada red con su id guardado en el contacto
  if (!Array.isArray(contact.custom_fields)) {
    for (const c of canalesDeChat().map(canalDe).filter((x) => x.campoContacto)) {
      const id = contact.custom_fields?.[c.campoContacto];
      if (id) refs.push(refDeContacto(c.id, id));
    }
  }
  let mensajesQ = supabase
    .from('mensajes')
    .select('id, channel, direction, waba_phone, contact_phone, type, body, media_nombre, status, sent_by, sent_at, created_at, conversacion_id')
    .eq('workspace_id', ws)
    .is('deleted_at', null)
    .order('sent_at', { ascending: false, nullsFirst: false })
    .limit(40);
  mensajesQ = refs.length
    ? mensajesQ.or(`contact_id.eq.${id},contact_phone.in.(${refs.map((r) => `"${String(r).replace(/"/g, '')}"`).join(',')})`)
    : mensajesQ.eq('contact_id', id);

  const [projects, tasks, reuniones, notas, actividad, mensajes] = await Promise.all([
    supabase.from('projects').select('*').eq('workspace_id', ws).eq('contact_id', id).is('deleted_at', null).order('created_at', { ascending: false }),
    supabase.from('tasks').select('*').eq('workspace_id', ws).is('deleted_at', null).or(`contact_id.eq.${id}${orLead}`).order('due_date', { ascending: true, nullsFirst: false }).limit(100),
    supabase.from('reuniones').select(`*, ${CON_PROPIEDAD}`).eq('workspace_id', ws).eq('contact_id', id).is('deleted_at', null).order('inicio', { ascending: false }).limit(50),
    supabase.from('notas').select('id, texto, contact_id, lead_id, autor_nombre, created_at, updated_at').eq('workspace_id', ws).is('deleted_at', null).or(`contact_id.eq.${id}${orLead}`).order('created_at', { ascending: false }).limit(100),
    supabase.from('actividad').select('id, tipo, detalle, lead_id, autor_nombre, created_at').eq('workspace_id', ws).or(`contact_id.eq.${id}${orLead}`).order('created_at', { ascending: false }).limit(100),
    mensajesQ,
  ]);

  // Mensajes de charlas asignadas a otra persona: no
  let mensajesVisibles = mensajes.data ?? [];
  if (restringido && mensajesVisibles.length) {
    const charlas = [...new Set(mensajesVisibles.map((m) => m.conversacion_id).filter(Boolean))];
    const { data: ajenas, error: errCharlas } = charlas.length
      ? await supabase.from('conversaciones').select('id, asignada_a').in('id', charlas)
      : { data: [] };
    const noVer = errCharlas ? null : new Set((ajenas ?? []).filter((c) => !mio(c.asignada_a)).map((c) => c.id));
    mensajesVisibles = noVer ? mensajesVisibles.filter((m) => !m.conversacion_id || !noVer.has(m.conversacion_id)) : [];
  }

  // Tareas por jerarquía (05/10): nunca las de arriba
  const veTareas = await tareasQueVe(user);
  const ficha = {
    ok: true,
    // AU-02: la memoria de IA, solo si ve todas las charlas de las que salió
    contact: contactoConMemoria(contact, await filtroDeMemoria(user)),
    leads,
    projects: (projects.data ?? []).filter(visible),
    tasks: (tasks.data ?? []).filter((t) => mio(t.assigned_to) && visible(t) && tareaVisible(veTareas, t.assigned_to)),
    // I4: con la propiedad de cada visita y quién va
    reuniones: (reuniones.data ?? []).filter(visible).map(conPropiedad),
    notas: (notas.data ?? []).filter(visible),
    actividad: (actividad.data ?? []).filter(visible),
    mensajes: mensajesVisibles.map(({ conversacion_id: _c, ...m }) => m),
    // Rediseño 04/10: su última charla, para "Abrir chat" y "Resumir historial" desde la ficha
    charla: mensajesVisibles.find((m) => m.conversacion_id) ? { id: mensajesVisibles.find((m) => m.conversacion_id).conversacion_id, canal: mensajesVisibles.find((m) => m.conversacion_id).channel } : null,
  };
  json(res, 200, await sinMontosSi(user, recortarFicha(ficha, await accesosDe(user))));
};

/** De qué sección es cada movimiento de la actividad (lo que no está acá es del contacto). */
const SECCION_DE_ACTIVIDAD = {
  etapa: 'embudo',
  semaforo: 'embudo',
  oportunidad_creada: 'embudo',
  proyecto: 'proyectos',
  reunion: 'agenda',
  tarea: 'tareas',
  mensaje_borrado: 'charlas',
  turno: 'turnos',
  turno_estado: 'turnos',
  turno_movido: 'turnos',
  reserva: 'turnos',
  reserva_estado: 'turnos',
  fidelidad: 'turnos',
  preferencias: 'turnos',
};

/**
 * La ficha sin lo de las secciones que el rol no ve (FB-G4): un rol con
 * Contactos pero sin Chats no lee los mensajes desde la ficha, sin Embudo no
 * ve las oportunidades, y así. Igual que Hoy y el buscador.
 */
export function recortarFicha(ficha, accesos) {
  const no = (s) => accesos?.[s] === 'no';
  const sinLead = (fila) => !(no('embudo') && fila.lead_id);
  return {
    ...ficha,
    leads: no('embudo') ? [] : ficha.leads,
    projects: no('proyectos') ? [] : ficha.projects,
    tasks: no('tareas') ? [] : ficha.tasks.filter(sinLead),
    reuniones: no('agenda') ? [] : ficha.reuniones.filter(sinLead),
    notas: ficha.notas.filter(sinLead),
    actividad: ficha.actividad.filter((a) => sinLead(a) && !no(SECCION_DE_ACTIVIDAD[a.tipo])),
    mensajes: no('charlas') ? [] : ficha.mensajes,
    // Su última charla (para "Abrir chat"), solo si la ficha la trae y el rol ve Chats
    ...('charla' in ficha ? { charla: no('charlas') ? null : (ficha.charla ?? null) } : {}),
  };
}

// ─── Importación ───────────────────────────────────────────────────────────

const esquemaImportar = z.object({
  contactos: z
    .array(
      z.object({
        name: texto(200),
        company: texto(200),
        phone: texto(40),
        email: texto(200),
        instagram: texto(100),
        website: texto(300),
        rubro: texto(100),
        ciudad: texto(100),
        notes: texto(5000),
      }),
    )
    .min(1)
    .max(2000),
  /** Si un contacto ya existe (mismo teléfono o mail): completar sus datos vacíos. */
  completar: z.boolean().default(true),
});

/**
 * POST /api/contacts/importar — alta masiva desde un CSV.
 * No duplica: si el teléfono o el mail ya existen, completa los datos vacíos
 * (o lo saltea). Devuelve cuántos creó, completó y salteó, con el motivo.
 */
export const handleImportarContactos = async (req, res, _params, _url, user) => {
  // Dueños y administradores; el resto, si el dueño les dio el permiso (P49)
  if (!(await puede(user, 'importar'))) return json(res, 403, { ok: false, error: 'Importar contactos lo habilita el dueño en Configuración → Equipo y permisos.' });
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, esquemaImportar, await readBody(req, { limite: 4_000_000 }));
  if (!datos) return;
  const ws = wsId(user);

  const { data: existentes, error } = await supabase
    .from('contacts')
    .select('id, name, company, phone, email, instagram, website, rubro, ciudad')
    .eq('workspace_id', ws)
    .is('deleted_at', null);
  if (error) return supaErr(res, error);

  const porTel = new Map();
  const porMail = new Map();
  for (const c of existentes ?? []) {
    const t = claveTelefono(c.phone);
    if (t) porTel.set(t, c);
    if (c.email) porMail.set(c.email.toLowerCase(), c);
  }

  const nuevos = [];
  const completar = [];
  const salteados = [];
  datos.contactos.forEach((fila, i) => {
    const email = fila.email ? fila.email.toLowerCase() : null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      salteados.push({ fila: i + 1, motivo: `Mail inválido: ${email}` });
      return;
    }
    const phone = normalizarTelefono(fila.phone);
    const nombre = fila.name || fila.company;
    if (!nombre && !phone && !email) {
      salteados.push({ fila: i + 1, motivo: 'Fila vacía' });
      return;
    }
    const contacto = { ...fila, email, phone, name: nombre || phone || email };
    const t = claveTelefono(phone);
    const previo = (t && porTel.get(t)) || (email && porMail.get(email));
    if (previo) {
      if (!datos.completar) {
        salteados.push({ fila: i + 1, motivo: `Ya existe: ${previo.name}` });
        return;
      }
      const faltantes = {};
      for (const k of ['company', 'phone', 'email', 'instagram', 'website', 'rubro', 'ciudad']) {
        if (!previo[k] && contacto[k]) faltantes[k] = contacto[k];
      }
      if (Object.keys(faltantes).length) {
        completar.push({ id: previo.id, faltantes });
        Object.assign(previo, faltantes);
      } else {
        salteados.push({ fila: i + 1, motivo: `Ya existe: ${previo.name}` });
      }
      return;
    }
    const fila2 = {
      workspace_id: ws,
      module_key: wsModule(user),
      source: 'otro',
      created_by: user.memberId ?? null,
      name: contacto.name,
      company: contacto.company ?? null,
      phone: contacto.phone,
      email: contacto.email,
      instagram: contacto.instagram ? contacto.instagram.replace(/^@/, '') : null,
      website: contacto.website ?? null,
      rubro: contacto.rubro ?? null,
      ciudad: contacto.ciudad ?? null,
      notes: contacto.notes ?? null,
    };
    nuevos.push(fila2);
    // que dentro del mismo archivo tampoco se repita
    if (t) porTel.set(t, fila2);
    if (email) porMail.set(email, fila2);
  });

  // CV-49: con tope de contactos (plan Gratis), entran los que caben y se avisa
  const quedan = await contactosQueEntran(wsId(user));
  const sinLugar = quedan === null ? 0 : Math.max(0, nuevos.length - quedan);
  if (sinLugar) nuevos.splice(quedan);
  let creados = 0;
  for (let i = 0; i < nuevos.length; i += 500) {
    const { error: e } = await supabase.from('contacts').insert(nuevos.slice(i, i + 500));
    if (e) return supaErr(res, e);
    creados += Math.min(500, nuevos.length - i);
  }
  for (const c of completar) {
    await supabase.from('contacts').update(c.faltantes).eq('id', c.id).eq('workspace_id', ws);
  }
  json(res, 200, { ok: true, creados, completados: completar.length, salteados, ...(sinLugar ? { sin_lugar: sinLugar, aviso: `${sinLugar === 1 ? 'Uno no entró' : `${sinLugar} no entraron`}: llegaste al tope de contactos de tu plan. Los que te escriben siguen entrando solos. Para cargar más, pasate al plan Inicial.` } : {}) });
};

// ─── Duplicados y fusión ───────────────────────────────────────────────────

/** GET /api/contacts/duplicados — grupos de contactos que parecen la misma persona. */
export const handleDuplicados = async (_req, res, _params, _url, user) => {
  // 0070: los grupos se arman en la base (antes se traían todos los contactos)
  const { data, error } = await supabase.rpc('contactos_duplicados', { p_ws: wsId(user) });
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, grupos: data ?? [] });
};

/**
 * POST /api/contacts/:id/fusionar { con } — une otro contacto en este: pasa
 * sus oportunidades, tareas, notas, reuniones, mensajes y proyectos, completa
 * los datos vacíos y borra el repetido.
 */
export const handleFusionar = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, z.object({ con: z.string().uuid() }), await readBody(req));
  if (!datos) return;
  if (datos.con === id) return json(res, 400, { ok: false, error: 'Elegí dos contactos distintos' });
  const ws = wsId(user);
  const { data: dos } = await supabase
    .from('contacts')
    .select('*')
    .eq('workspace_id', ws)
    .is('deleted_at', null)
    .in('id', [id, datos.con]);
  const queda = dos?.find((c) => c.id === id);
  const sale = dos?.find((c) => c.id === datos.con);
  if (!queda || !sale) return json(res, 404, { ok: false, error: 'Contacto no encontrado' });

  for (const tabla of ['leads', 'tasks', 'notas', 'reuniones', 'actividad', 'mensajes', 'projects', 'appointments', 'reservations']) {
    const { error } = await supabase.from(tabla).update({ contact_id: id }).eq('workspace_id', ws).eq('contact_id', sale.id);
    if (error) return supaErr(res, error);
  }
  const faltantes = {};
  for (const k of ['company', 'phone', 'email', 'instagram', 'website', 'rubro', 'ciudad', 'direccion', 'notes', 'avatar_url']) {
    if (!queda[k] && sale[k]) faltantes[k] = sale[k];
  }
  if (Object.keys(faltantes).length) {
    await supabase.from('contacts').update(faltantes).eq('id', id).eq('workspace_id', ws);
  }
  await supabase.from('contacts').update({ deleted_at: new Date().toISOString() }).eq('id', sale.id).eq('workspace_id', ws);
  await registrarActividad({ workspaceId: ws, contactId: id, tipo: 'fusion', detalle: { con: sale.name }, user });
  json(res, 200, { ok: true });
};

export const rutas = [
  ['GET', '/api/contacts/duplicados', handleDuplicados],
  ['POST', '/api/contacts/importar', handleImportarContactos],
  ['GET', '/api/contacts/:id/ficha', handleFichaContacto],
  ['POST', '/api/contacts/:id/fusionar', handleFusionar],
  ['GET', '/api/contacts', handleGetContacts],
  ['POST', '/api/contacts', handleCreateContact],
  ['PATCH', '/api/contacts/:id', handleUpdateContact],
  ['DELETE', '/api/contacts/:id', handleDeleteContact],
];
