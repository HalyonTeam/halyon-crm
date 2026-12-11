// Oportunidades (embudo). Validadas campo por campo: solo se guardan los
// campos declarados, la etapa tiene que existir en el embudo de la empresa y
// descartar pide un motivo (sirve para ver qué objeciones aparecen).
import { puedeEscribir, requireRole, wsId, wsModule } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { fecha, sinComodines, textoOpcional, uuid, validar, z } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { avisarAsignacion, marcaDeAsignacion } from '../services/asignaciones.js';
import { propiedadesParaConsulta } from '../services/coincidencias.js';
import { etapa, etapasDe, workspaceConEmbudo } from '../services/embudo.js';
import { ajenosPara, esAjena, filtrarLoSuyo, puede, puedeVerFila, sinMontosSi, tareasQueVe, tareaVisible } from '../services/permisos.js';
import { perfilDe } from '../services/plantillas.js';
import { CON_PROPIEDAD, conPropiedad } from '../services/reuniones.js';
import { normalizarTelefono } from './contacts.js';
import { accesosDe } from '../services/accesos.js';
import { guardarConfig } from '../services/config-empresa.js';
import { MONEDAS } from '../lib/monedas.js';

const CAMPOS_LEAD =
  'id, title, company, stage, semaforo, necesidad, dominio, problema, respuesta, proxima_accion, proxima_accion_at, motivo_descarte, monto, moneda, channel, assigned_to, contact_id, conversacion_id, notes, campos, etapa_cambiada_at, cerrada_at, created_at, updated_at, contact:contacts(id, name, company, phone, email, instagram, rubro, ciudad, avatar_url, source, created_at)';

const campos = {
  title: z.string().trim().min(1).max(200),
  contact_id: uuid.nullish(),
  company: textoOpcional(200),
  stage: z.string().trim().min(1).max(40),
  semaforo: z.enum(['verde', 'amarillo', 'rojo']).nullish(),
  necesidad: z.string().regex(/^[a-z0-9_]{1,40}$/).nullish(),
  dominio: z.enum(['si', 'no', 'no_sabe']).nullish(),
  problema: textoOpcional(2000),
  respuesta: textoOpcional(2000),
  proxima_accion: textoOpcional(300),
  proxima_accion_at: fecha.nullish(),
  motivo_descarte: textoOpcional(500),
  monto: z.coerce.number().nonnegative().max(1e12).nullish(),
  moneda: z.enum(MONEDAS).optional(),
  channel: z.enum(['landing', 'whatsapp', 'instagram', 'facebook', 'email', 'referido', 'directo', 'otro']).nullish(),
  assigned_to: uuid.nullish(),
  notes: textoOpcional(5000),
  campos: z.record(z.string().max(60), z.union([z.string().max(2000), z.number(), z.boolean(), z.null()])).optional(),
};

const esquemaNuevo = z.object({
  ...campos,
  stage: campos.stage.optional(),
  // Si no hay contact_id, se busca o crea el contacto con estos datos.
  contacto: z
    .object({
      name: z.string().trim().min(1).max(200),
      phone: z.string().trim().max(40).nullish(),
      email: z.string().trim().email().max(200).nullish().or(z.literal('')),
      company: textoOpcional(200),
    })
    .optional(),
});
const esquemaCambio = z.object(campos).partial().refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['title'] });

async function perteneceA(tabla, id, ws) {
  if (!id) return true;
  const { data } = await supabase.from(tabla).select('id').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  return !!data;
}

async function contactoPara(ws, user, c) {
  const telefono = c.phone ? normalizarTelefono(c.phone) : null;
  if (telefono) {
    const { data } = await supabase.from('contacts').select('id').eq('workspace_id', ws).eq('phone', telefono).is('deleted_at', null).eq('telefono_dicho', false).limit(1).maybeSingle();
    if (data) return data.id;
  }
  if (c.email) {
    const { data } = await supabase.from('contacts').select('id').eq('workspace_id', ws).ilike('email', sinComodines(c.email)).is('deleted_at', null).eq('email_dicho', false).limit(1).maybeSingle();
    if (data) return data.id;
  }
  const { data, error } = await supabase
    .from('contacts')
    .insert({ workspace_id: ws, module_key: wsModule(user), name: c.name, phone: telefono, email: c.email || null, company: c.company ?? null, source: 'directo' })
    .select('id')
    .single();
  if (error) throw error;
  await registrarActividad({ workspaceId: ws, contactId: data.id, tipo: 'contacto_creado', detalle: { origen: 'oportunidad' }, user });
  return data.id;
}

// ─── Lista y ficha ─────────────────────────────────────────────────────────

export const handleGetLeads = async (_req, res, _params, url, user) => {
  const ws = wsId(user);
  const estado = url.searchParams.get('estado'); // abiertas | cerradas | (todas)
  const stage = url.searchParams.get('stage');
  const contactId = url.searchParams.get('contact_id');
  let q = supabase.from('leads').select(CAMPOS_LEAD).eq('workspace_id', ws).is('deleted_at', null).order('updated_at', { ascending: false }).limit(1000);
  if (estado === 'abiertas') q = q.is('cerrada_at', null);
  if (estado === 'cerradas') q = q.not('cerrada_at', 'is', null);
  if (stage) q = q.eq('stage', stage);
  if (contactId) q = q.eq('contact_id', contactId);
  q = await filtrarLoSuyo(q, user, 'assigned_to');
  const { data, error } = await q;
  if (error) return supaErr(res, error);
  json(res, 200, await sinMontosSi(user, { ok: true, leads: data }));
};

/** Ficha de una oportunidad: datos, contacto, notas, actividad, tareas, reuniones y su charla. */
export const handleGetLead = async (_req, res, { id }, _url, user) => {
  const ws = wsId(user);
  const { data: lead, error } = await supabase.from('leads').select(CAMPOS_LEAD).eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  if (error) return supaErr(res, error);
  if (!lead || !(await puedeVerFila(user, lead.assigned_to))) return json(res, 404, { ok: false, error: 'Oportunidad no encontrada' });
  const porContacto = (q) => (lead.contact_id ? q.or(`lead_id.eq.${id},contact_id.eq.${lead.contact_id}`) : q.eq('lead_id', id));
  const [notas, actividad, tareas, reuniones, charla] = await Promise.all([
    porContacto(supabase.from('notas').select('id, texto, autor_nombre, created_at, lead_id, conversacion').eq('workspace_id', ws).is('deleted_at', null))
      .order('created_at', { ascending: false })
      .limit(50),
    supabase.from('actividad').select('id, tipo, detalle, autor_nombre, created_at').eq('workspace_id', ws).eq('lead_id', id).order('created_at', { ascending: false }).limit(50),
    supabase.from('tasks').select('id, title, status, due_date, priority, assigned_to').eq('workspace_id', ws).eq('lead_id', id).is('deleted_at', null).order('due_date', { ascending: true, nullsFirst: false }),
    supabase.from('reuniones').select(`id, titulo, inicio, fin, meet_url, estado, project_id, responsable_id, ${CON_PROPIEDAD}`).eq('workspace_id', ws).eq('lead_id', id).is('deleted_at', null).order('inicio', { ascending: false }),
    lead.contact_id
      ? supabase.from('conversaciones').select('id, canal, ultimo_mensaje_at').eq('workspace_id', ws).eq('contact_id', lead.contact_id).order('ultimo_mensaje_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  // Inmobiliaria: propiedades en cartera que le pueden servir
  const workspace = await workspaceConEmbudo(ws);
  const propiedades = perfilDe(workspace).principal === 'inmobiliaria' ? await propiedadesParaConsulta(workspace, lead) : undefined;
  // Sin lo de las secciones que el rol no ve (FB-G4)
  const [accesos, veTareas, ajenos] = await Promise.all([accesosDe(user), tareasQueVe(user), ajenosPara(user)]);
  const no = (s) => accesos[s] === 'no';
  json(res, 200, await sinMontosSi(user, {
    ok: true,
    lead,
    propiedades,
    // Auditoría 05/10 (medio 3): las notas del contacto que cuelgan de una oportunidad o charla de otro, no (como en Notas)
    notas: (notas.data ?? []).filter((n) => !esAjena(ajenos, n)),
    actividad: actividad.data ?? [],
    tareas: no('tareas') ? [] : (tareas.data ?? []).filter((t) => tareaVisible(veTareas, t.assigned_to)),
    // I4: con la propiedad de cada visita y quién va
    reuniones: no('agenda') ? [] : (reuniones.data ?? []).map(conPropiedad),
    charla: no('charlas') ? null : charla.data ?? null,
  }));
};

// ─── Crear y cambiar ───────────────────────────────────────────────────────

/** Revisa etapa, contacto y responsable. Devuelve el mensaje de error o null. */
async function revisar(ws, workspace, datos, antes = null) {
  if (datos.stage !== undefined && !etapa(workspace, datos.stage)) return 'Esa etapa no existe en tu embudo';
  if (datos.necesidad && !perfilDe(workspace).embudo.necesidades.some((n) => n.id === datos.necesidad)) return 'Esa necesidad no está en tu plantilla';
  if (!(await perteneceA('contacts', datos.contact_id, ws))) return 'Contacto no encontrado';
  if (datos.assigned_to) {
    const { data } = await supabase.from('team_members').select('id').eq('id', datos.assigned_to).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
    if (!data) return 'Esa persona no es de tu equipo';
  }
  const destino = datos.stage ?? antes?.stage;
  const cambiaDeEtapa = datos.stage !== undefined && datos.stage !== antes?.stage;
  if (cambiaDeEtapa && etapa(workspace, destino)?.tipo === 'perdida' && !(datos.motivo_descarte ?? antes?.motivo_descarte)) {
    return 'Contá por qué se descartó (sirve para ver qué objeciones aparecen)';
  }
  return null;
}

export const handleCreateLead = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, esquemaNuevo, await readBody(req));
  if (!datos) return;
  // Sin permiso de montos (P49) no se cargan ni se cambian
  if (!(await puede(user, 'montos'))) for (const k of ['monto', 'moneda']) delete datos[k];
  const ws = wsId(user);
  const workspace = await workspaceConEmbudo(ws);
  const { contacto, ...fila } = datos;
  const primera = etapasDe(workspace)[0]?.id ?? null;
  if (!primera) return json(res, 409, { ok: false, error: 'Tu empresa no usa el embudo de oportunidades.' });
  fila.stage = fila.stage ?? primera;
  const problema = await revisar(ws, workspace, fila);
  if (problema) return json(res, problema.includes('no encontrado') ? 404 : 400, { ok: false, error: problema });
  try {
    if (!fila.contact_id && contacto) fila.contact_id = await contactoPara(ws, user, contacto);
  } catch (err) {
    return supaErr(res, err);
  }
  const tipo = etapa(workspace, fila.stage)?.tipo;
  const para = fila.assigned_to === undefined ? (user.memberId ?? null) : fila.assigned_to;
  const { data, error } = await supabase
    .from('leads')
    .insert({
      ...fila,
      workspace_id: ws,
      created_by: null,
      assigned_to: para,
      // Tanda 16: quién se la pasó (para el aviso y "Te asignaron" en Hoy)
      ...marcaDeAsignacion(para, user),
      etapa_cambiada_at: new Date().toISOString(),
      cerrada_at: tipo && tipo !== 'abierta' ? new Date().toISOString() : null,
    })
    .select(CAMPOS_LEAD)
    .single();
  if (error) return supaErr(res, error);
  await registrarActividad({ workspaceId: ws, contactId: data.contact_id, leadId: data.id, tipo: 'oportunidad_creada', detalle: { etapa: data.stage }, user });
  // Tanda 16: a quien se la asignaron (si no es quien la creó) le llega el aviso
  if (!data.cerrada_at) await avisarAsignacion({ ws, que: 'oportunidad', id: data.id, titulo: data.title || data.contact?.name, para: data.assigned_to, user, cuerpo: data.contact?.name && data.contact.name !== data.title ? data.contact.name : null, palabra: perfilDe(workspace).textos?.oportunidad });
  json(res, 201, await sinMontosSi(user, { ok: true, lead: data }));
};

export const handleUpdateLead = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, esquemaCambio, await readBody(req));
  if (!datos) return;
  if (!(await puede(user, 'montos'))) {
    for (const k of ['monto', 'moneda']) delete datos[k];
    if (!Object.keys(datos).length) return json(res, 403, { ok: false, error: 'Los montos los cargan el dueño o quien tenga ese permiso.' });
  }
  const ws = wsId(user);
  const { data: antes } = await supabase
    .from('leads')
    .select('stage, semaforo, proxima_accion, proxima_accion_at, motivo_descarte, contact_id, assigned_to')
    .eq('id', id)
    .eq('workspace_id', ws)
    .is('deleted_at', null)
    .maybeSingle();
  if (!antes || !(await puedeVerFila(user, antes.assigned_to))) return json(res, 404, { ok: false, error: 'Oportunidad no encontrada' });
  const responsableAntes = antes.assigned_to ?? null;
  delete antes.assigned_to;
  const workspace = await workspaceConEmbudo(ws);
  const problema = await revisar(ws, workspace, datos, antes);
  if (problema) return json(res, problema.includes('no encontrado') ? 404 : 400, { ok: false, error: problema });

  const cambio = { ...datos, updated_at: new Date().toISOString() };
  // Tanda 16: pasa a otra persona → quién se la pasó y cuándo
  const reasigna = datos.assigned_to !== undefined && (datos.assigned_to ?? null) !== responsableAntes;
  if (reasigna) Object.assign(cambio, marcaDeAsignacion(datos.assigned_to ?? null, user));
  const cambiaDeEtapa = datos.stage !== undefined && datos.stage !== antes.stage;
  if (cambiaDeEtapa) {
    const tipo = etapa(workspace, datos.stage)?.tipo ?? 'abierta';
    cambio.etapa_cambiada_at = new Date().toISOString();
    cambio.cerrada_at = tipo === 'abierta' ? null : new Date().toISOString();
    // Al reabrir, el motivo de descarte deja de aplicar
    if (tipo === 'abierta' && datos.motivo_descarte === undefined) cambio.motivo_descarte = null;
  }

  const { data, error } = await supabase.from('leads').update(cambio).eq('id', id).eq('workspace_id', ws).select(CAMPOS_LEAD).maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Oportunidad no encontrada' });

  const base = { workspaceId: ws, contactId: data.contact_id, leadId: id, user };
  if (cambiaDeEtapa) {
    await registrarActividad({ ...base, tipo: 'etapa', detalle: { de: antes.stage, a: data.stage, ...(data.motivo_descarte && data.cerrada_at ? { motivo: data.motivo_descarte } : {}) } });
  }
  if (datos.semaforo !== undefined && (data.semaforo ?? null) !== (antes.semaforo ?? null)) {
    await registrarActividad({ ...base, tipo: 'semaforo', detalle: { de: antes.semaforo, a: data.semaforo } });
  }
  if (datos.proxima_accion !== undefined && (data.proxima_accion ?? null) !== (antes.proxima_accion ?? null)) {
    await registrarActividad({
      ...base,
      tipo: 'proximo_paso',
      detalle: data.proxima_accion ? { a: data.proxima_accion, fecha: data.proxima_accion_at } : { hecho: antes.proxima_accion },
    });
  }
  if (reasigna && !data.cerrada_at) {
    await avisarAsignacion({ ws, que: 'oportunidad', id, titulo: data.title || data.contact?.name, para: data.assigned_to, antes: responsableAntes, user, cuerpo: data.proxima_accion ? `Próximo paso: ${data.proxima_accion}` : null, palabra: perfilDe(workspace).textos?.oportunidad });
  }
  json(res, 200, await sinMontosSi(user, { ok: true, lead: data }));
};

export const handleDeleteLead = async (_req, res, { id }, _url, user) => {
  // Borrar es de dueños y administradores; ventas la da por perdida
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const { data, error } = await supabase
    .from('leads')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', wsId(user))
    .is('deleted_at', null)
    .select('id')
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Oportunidad no encontrada' });
  json(res, 200, { ok: true });
};

/** Etapas del embudo de la empresa (las de su plantilla si no las cambió). */
export const handleEtapas = async (_req, res, _params, _url, user) => {
  json(res, 200, { ok: true, etapas: etapasDe(await workspaceConEmbudo(wsId(user))) });
};

const esquemaEtapas = z.object({
  etapas: z
    .array(
      z.object({
        id: z.string().trim().max(40).regex(/^[a-z0-9_-]*$/).optional(),
        nombre: z.string().trim().min(1).max(40),
        tipo: z.enum(['abierta', 'ganada', 'perdida']),
        rol: z.enum(['nuevo', 'contactado', 'interesado', 'reunion', 'seguimiento', 'propuesta']).nullish(),
        diasFrio: z.coerce.number().int().min(1).max(90).nullish(),
        terminadoCuando: textoOpcional(200),
      }),
    )
    .min(3)
    .max(15),
});

const aId = (nombre) =>
  nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40) || 'etapa';

/** PUT /api/embudo/etapas — el dueño cambia las etapas (nombres, orden, días para enfriarse). */
export const handleGuardarEtapas = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, esquemaEtapas, await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const ganadas = datos.etapas.filter((e) => e.tipo === 'ganada').length;
  const perdidas = datos.etapas.filter((e) => e.tipo === 'perdida').length;
  if (ganadas !== 1 || perdidas !== 1) return json(res, 400, { ok: false, error: 'Tiene que haber una etapa de ganada y una de descartada' });
  if (!datos.etapas.some((e) => e.tipo === 'abierta')) return json(res, 400, { ok: false, error: 'Tiene que haber al menos una etapa abierta' });

  const usados = new Set();
  const etapas = datos.etapas.map((e) => {
    let id = e.id || aId(e.nombre);
    while (usados.has(id)) id = `${id}_2`;
    usados.add(id);
    return {
      id,
      nombre: e.nombre,
      tipo: e.tipo,
      ...(e.tipo === 'abierta' ? { diasFrio: e.diasFrio ?? 5, ...(e.rol ? { rol: e.rol } : {}) } : {}),
      ...(e.terminadoCuando ? { terminadoCuando: e.terminadoCuando } : {}),
    };
  });

  // No se puede sacar una etapa que tiene oportunidades
  const { data: w } = await supabase.from('workspaces').select('config, plantillas').eq('id', ws).maybeSingle();
  const quitadas = etapasDe(w).filter((e) => !usados.has(e.id)).map((e) => e.id);
  if (quitadas.length) {
    const { count } = await supabase.from('leads').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('deleted_at', null).in('stage', quitadas);
    if (count) return json(res, 409, { ok: false, error: `Hay ${count === 1 ? 'una oportunidad' : `${count} oportunidades`} en las etapas que sacaste. Movelas a otra etapa antes.` });
  }
  const config = { ...(w?.config ?? {}), embudo: { ...(w?.config?.embudo ?? {}), etapas } };
  const { error } = await guardarConfig(ws, w?.config, config);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, etapas });
};

const esquemaOpciones = z.object({
  necesidades: z.array(z.object({ id: z.string().trim().max(40).regex(/^[a-z0-9_-]*$/).optional(), nombre: z.string().trim().min(1).max(40), titulo: textoOpcional(60) })).max(12),
  campos: z.array(z.object({ id: z.string().trim().max(40).regex(/^[a-z0-9_-]*$/).optional(), nombre: z.string().trim().min(1).max(40), tipo: z.enum(['texto', 'dominio']).optional() })).max(12),
});

/**
 * PUT /api/embudo/opciones (V5, Bloque 11): qué puede necesitar cada
 * oportunidad y los datos extra que se cargan, desde el ⚙️ de Embudo. No se
 * puede sacar una necesidad que ya usan oportunidades abiertas.
 */
export const handleGuardarOpciones = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, esquemaOpciones, await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const conId = (lista, reservados = new Set()) => {
    const usados = new Set(reservados);
    return lista.map((x) => {
      let id = x.id || aId(x.nombre);
      while (usados.has(id)) id = `${id}_2`;
      usados.add(id);
      return { ...x, id };
    });
  };
  const necesidades = conId(datos.necesidades).map((n) => ({ id: n.id, nombre: n.nombre, ...(n.titulo ? { titulo: n.titulo } : {}) }));
  const campos = conId(datos.campos, new Set(['zona_'].slice(0, 0))).map((c) => ({ id: c.id, nombre: c.nombre, tipo: c.tipo ?? 'texto' }));
  const { data: w } = await supabase.from('workspaces').select('config, plantillas').eq('id', ws).maybeSingle();
  const perfil = perfilDe(w);
  const quitadas = perfil.embudo.necesidades.map((n) => n.id).filter((id) => !necesidades.some((n) => n.id === id));
  if (quitadas.length) {
    const { count } = await supabase.from('leads').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('deleted_at', null).is('cerrada_at', null).in('necesidad', quitadas);
    if (count) return json(res, 409, { ok: false, error: `Hay ${count === 1 ? 'una oportunidad abierta' : `${count} oportunidades abiertas`} con las opciones que sacaste. Cambiáselas antes.` });
  }
  const config = { ...(w?.config ?? {}), embudo: { ...(w?.config?.embudo ?? {}), necesidades, campos } };
  const { error } = await guardarConfig(ws, w?.config, config);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, necesidades, campos });
};

export const rutas = [
  ['PUT', '/api/embudo/etapas', handleGuardarEtapas],
  ['PUT', '/api/embudo/opciones', handleGuardarOpciones],
  ['GET', '/api/leads', handleGetLeads],
  ['GET', '/api/embudo/etapas', handleEtapas],
  ['POST', '/api/leads', handleCreateLead],
  ['GET', '/api/leads/:id', handleGetLead],
  ['PATCH', '/api/leads/:id', handleUpdateLead],
  ['DELETE', '/api/leads/:id', handleDeleteLead],
];
