// Proyectos: lo que hay que entregar después de una venta. Validados campo por
// campo, con etapas de la empresa, montos en pesos, lo cobrado y entregables.
// El link público para el cliente muestra solo el avance (nunca notas ni plata).
import crypto from 'node:crypto';
import { periodoDelPrecio } from '../services/precio-propiedad.js';
import { puedeEscribir, requireRole, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, leerCrudo, readBody, supaErr } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { fecha, textoOpcional, uuid, validar, z } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { avisarAsignacion, marcaDeAsignacion } from '../services/asignaciones.js';
import { consultasParaPropiedad } from '../services/coincidencias.js';
import { etapaProyecto, etapasProyectoDe, workspaceConEmbudo } from '../services/embudo.js';
import { ajenosPara, esAjena, filtrarLoSuyo, puede, sinMontosSi, tareaVisible, tareasQueVe, vinculoAjeno } from '../services/permisos.js';
import { ETAPAS_PEDIDOS, NOMBRES_PROYECTOS, perfilDe } from '../services/plantillas.js';
import { agregarFoto, conFotos, esImagen, fotosAlGuardar, MAX_BYTES, MAX_FOTOS, MIMES_FOTO, quitarFoto } from '../services/fotos-propiedad.js';
import { guardarConfig } from '../services/config-empresa.js';
import { conLinkPublico } from './propiedades-pagina.js';
import { actualizarUbicacion, calcularUbicacion, hayGoogle, ubicacionAlGuardar } from '../services/ubicacion-propiedad.js';
import { MONEDAS } from '../lib/monedas.js';
import { anotarApertura, aperturasDe, codigoParaCompartir } from '../services/links-enviados.js';

const CAMPOS =
  'id, name, stage, servicio, monto, moneda, cobrado, entregables, delivery_date, notes, client_name, contact_id, lead_id, assigned_to, share_enabled, share_token, share_campos, share_vence_at, rubro_data, etapa_cambiada_at, terminado_at, created_at, updated_at, contact:contacts(id, name, company, phone, email), lead:leads(id, title)';

const entregable = z.object({ id: z.string().max(40), texto: z.string().trim().min(1).max(300), hecho: z.boolean().default(false) });
const campos = {
  name: z.string().trim().min(1).max(200),
  stage: z.string().trim().min(1).max(40),
  servicio: z.string().regex(/^[a-z0-9_]{1,40}$/).nullish(),
  monto: z.coerce.number().nonnegative().max(1e12).nullish(),
  moneda: z.enum(MONEDAS).optional(),
  cobrado: z.coerce.number().nonnegative().max(1e12).optional(),
  entregables: z.array(entregable).max(60).optional(),
  delivery_date: fecha.nullish(),
  notes: textoOpcional(5000),
  client_name: textoOpcional(200),
  contact_id: uuid.nullish(),
  lead_id: uuid.nullish(),
  assigned_to: uuid.nullish(),
  // Qué muestra el link público y hasta cuándo anda
  share_campos: z
    .object({ entregables: z.boolean(), entrega: z.boolean(), cliente: z.boolean(), propiedad: z.boolean() })
    .partial()
    .optional(),
  share_vence_at: z.string().datetime({ offset: true }).nullish(),
  // Datos propios del rubro (ej. Inmobiliaria: tipo, operación, m², ambientes)
  rubro_data: z
    .record(z.string().max(60), z.unknown())
    .refine((d) => JSON.stringify(d).length <= 20_000, { message: 'Demasiados datos' })
    .optional(),
};
const esquemaNuevo = z.object({ ...campos, stage: campos.stage.optional() });
const esquemaCambio = z
  .object(campos)
  .partial()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['name'] });

async function revisarVinculos(ws, d) {
  for (const [tabla, id, error] of [
    ['contacts', d.contact_id, 'Contacto no encontrado'],
    ['leads', d.lead_id, 'Oportunidad no encontrada'],
    ['team_members', d.assigned_to, 'Esa persona no es de tu equipo'],
  ]) {
    if (!id) continue;
    const { data } = await supabase.from(tabla).select('id').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
    if (!data) return error;
  }
  return null;
}

export const handleGetProjects = async (_req, res, _params, url, user) => {
  let q = supabase.from('projects').select(CAMPOS).eq('workspace_id', wsId(user)).is('deleted_at', null).order('delivery_date', { ascending: true, nullsFirst: false }).limit(500);
  if (url.searchParams.get('contact_id')) q = q.eq('contact_id', url.searchParams.get('contact_id'));
  // La cartera es de todos; lo que sale de una oportunidad de otra persona, no (SA-04)
  const [{ data, error }, ajenos] = await Promise.all([q, ajenosPara(user)]);
  if (error) return supaErr(res, error);
  json(res, 200, await sinMontosSi(user, { ok: true, projects: await conLinkPublico(wsId(user), await conFotos(wsId(user), data.filter((p) => !esAjena(ajenos, p)))) }));
};

export const handleGetProject = async (_req, res, { id }, _url, user) => {
  const ws = wsId(user);
  const { data: p, error } = await supabase.from('projects').select(CAMPOS).eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  if (error) return supaErr(res, error);
  if (!p || esAjena(await ajenosPara(user), p)) return json(res, 404, { ok: false, error: 'Proyecto no encontrado' });
  const [{ data: tareas }, veTareas] = await Promise.all([
    supabase.from('tasks').select('id, title, status, due_date, assigned_to').eq('workspace_id', ws).eq('project_id', id).is('deleted_at', null).order('due_date', { ascending: true, nullsFirst: false }),
    // Tareas por jerarquía (05/10): nunca las de arriba
    tareasQueVe(user),
  ]);
  // Inmobiliaria: consultas abiertas que buscan algo así (las que la persona puede ver)
  const workspace = await workspaceConEmbudo(ws);
  const interesados =
    perfilDe(workspace).principal === 'inmobiliaria' && etapaProyecto(workspace, p.stage)?.tipo !== 'terminada'
      ? await consultasParaPropiedad(workspace, p, (q) => filtrarLoSuyo(q, user, 'assigned_to'))
      : undefined;
  json(res, 200, await sinMontosSi(user, { ok: true, project: await conLinkPublico(ws, await conFotos(ws, p)), tareas: (tareas ?? []).filter((t) => tareaVisible(veTareas, t.assigned_to)), interesados }));
};

export const handleCreateProject = async (req, res, _params, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, esquemaNuevo, await readBody(req));
  if (!datos) return;
  // Sin permiso de montos (P49) no se cargan ni se cambian
  if (!(await puede(user, 'montos'))) for (const k of ['monto', 'moneda', 'cobrado']) delete datos[k];
  const ws = wsId(user);
  const problema = await revisarVinculos(ws, datos);
  if (problema) return json(res, 404, { ok: false, error: problema });
  if (await vinculoAjeno(user, { lead_id: datos.lead_id })) return json(res, 404, { ok: false, error: 'Oportunidad no encontrada' });
  const workspace = await workspaceConEmbudo(ws);
  const etapas = etapasProyectoDe(workspace);
  if (datos.stage && !etapaProyecto(workspace, datos.stage)) return json(res, 400, { ok: false, error: 'Esa etapa no existe' });

  // Desde una oportunidad: toma el contacto, el monto y qué se vendió
  let desdeLead = {};
  if (datos.lead_id) {
    const { data: l } = await supabase.from('leads').select('title, contact_id, company, monto, moneda, necesidad, contact:contacts(name, company)').eq('id', datos.lead_id).eq('workspace_id', ws).maybeSingle();
    if (l) {
      desdeLead = {
        contact_id: l.contact_id,
        client_name: l.company || l.contact?.company || l.contact?.name || null,
        monto: l.monto,
        moneda: l.moneda ?? 'ARS',
        servicio: l.necesidad ?? null,
      };
    }
  }
  // Lo que vino explícito gana; lo vacío no pisa lo que se trajo de la oportunidad
  const fila = { ...desdeLead, ...Object.fromEntries(Object.entries(datos).filter(([, v]) => v !== undefined && v !== null)) };
  // Las fotos se suben aparte (POST /api/projects/:id/fotos), nunca con el alta
  if (fila.rubro_data) delete fila.rubro_data.fotos;
  // Lista con la que arranca, según lo que se vendió (la define la plantilla)
  const base = perfilDe(workspace).proyectos.entregables;
  const lista = base[fila.servicio] ?? base._todos;
  if (!fila.entregables && Array.isArray(lista)) {
    fila.entregables = lista.map((texto, i) => ({ id: `e${i + 1}`, texto, hecho: false }));
  }
  const para = fila.assigned_to ?? user.memberId ?? null;
  const { data, error } = await supabase
    .from('projects')
    // Tanda 16: quién se lo pasó (para el aviso y "Te asignaron" en Hoy)
    .insert({ ...fila, stage: fila.stage ?? etapas[0].id, workspace_id: ws, assigned_to: para, ...marcaDeAsignacion(para, user), created_by: null })
    .select(CAMPOS)
    .single();
  if (error) return supaErr(res, error);
  await avisarAsignacion({ ws, que: 'proyecto', id: data.id, titulo: data.name, para: data.assigned_to, user, cuerpo: data.client_name || data.contact?.name || null, palabra: perfilDe(workspace).textos?.proyecto });
  if (data.contact_id || data.lead_id) {
    await registrarActividad({ workspaceId: ws, contactId: data.contact_id, leadId: data.lead_id, tipo: 'proyecto', detalle: { id: data.id, nombre: data.name }, user });
  }
  if (data.rubro_data?.direccion && hayGoogle()) {
    const u = await actualizarUbicacion(ws, data.id).catch((err) => console.warn('[propiedades] no se pudo ubicar:', err.message));
    if (u) data.rubro_data = { ...data.rubro_data, ...u };
  }
  json(res, 201, await sinMontosSi(user, { ok: true, project: data }));
};

export const handleUpdateProject = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const datos = validar(res, esquemaCambio, await readBody(req));
  if (!datos) return;
  if (!(await puede(user, 'montos'))) {
    for (const k of ['monto', 'moneda', 'cobrado']) delete datos[k];
    if (!Object.keys(datos).length) return json(res, 403, { ok: false, error: 'Los montos los cargan el dueño o quien tenga ese permiso.' });
  }
  const ws = wsId(user);
  const { data: antes } = await supabase.from('projects').select('id, stage, share_campos, rubro_data, assigned_to').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  if (!antes) return json(res, 404, { ok: false, error: 'Proyecto no encontrado' });
  const problema = await revisarVinculos(ws, datos);
  if (problema) return json(res, 404, { ok: false, error: problema });
  if (await vinculoAjeno(user, { lead_id: datos.lead_id })) return json(res, 404, { ok: false, error: 'Oportunidad no encontrada' });
  const workspace = await workspaceConEmbudo(ws);
  const cambio = { ...datos, updated_at: new Date().toISOString() };
  // Tanda 16: pasa a otra persona → quién se lo pasó y cuándo
  const reasigna = datos.assigned_to !== undefined && (datos.assigned_to ?? null) !== (antes.assigned_to ?? null);
  if (reasigna) Object.assign(cambio, marcaDeAsignacion(datos.assigned_to ?? null, user));
  if (datos.share_campos) cambio.share_campos = { ...(antes.share_campos ?? {}), ...datos.share_campos };
  if (datos.rubro_data) {
    // La ubicación y "qué hay cerca" las pone el servidor: se buscan una vez, cuando cambia la dirección
    const { rubro, recalcular } = ubicacionAlGuardar(antes, fotosAlGuardar(ws, antes, datos.rubro_data));
    cambio.rubro_data = rubro;
    if (recalcular) {
      try {
        Object.assign(cambio.rubro_data, (await calcularUbicacion(rubro, workspace?.config?.negocio?.ciudad)) ?? {});
      } catch (err) {
        console.warn('[propiedades] no se pudo ubicar:', err.message);
      }
    }
  }
  if (datos.stage !== undefined && datos.stage !== antes.stage) {
    const e = etapaProyecto(workspace, datos.stage);
    if (!e || !etapasProyectoDe(workspace).some((x) => x.id === datos.stage)) return json(res, 400, { ok: false, error: 'Esa etapa no existe' });
    cambio.etapa_cambiada_at = new Date().toISOString();
    cambio.terminado_at = e.tipo === 'terminada' ? new Date().toISOString() : null;
  }
  const { data, error } = await supabase.from('projects').update(cambio).eq('id', id).eq('workspace_id', ws).select(CAMPOS).maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Proyecto no encontrado' });
  if (datos.stage !== undefined && datos.stage !== antes.stage && (data.contact_id || data.lead_id)) {
    await registrarActividad({ workspaceId: ws, contactId: data.contact_id, leadId: data.lead_id, tipo: 'proyecto', detalle: { id, nombre: data.name, de: antes.stage, a: data.stage }, user });
  }
  if (reasigna && !data.terminado_at) await avisarAsignacion({ ws, que: 'proyecto', id, titulo: data.name, para: data.assigned_to, antes: antes.assigned_to, user, cuerpo: data.client_name || data.contact?.name || null, palabra: perfilDe(workspace).textos?.proyecto });
  json(res, 200, await sinMontosSi(user, { ok: true, project: await conLinkPublico(ws, await conFotos(ws, data)) }));
};

export const handleDeleteProject = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const { data, error } = await supabase.from('projects').update({ deleted_at: new Date().toISOString(), share_enabled: false }).eq('id', id).eq('workspace_id', wsId(user)).is('deleted_at', null).select('id').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Proyecto no encontrado' });
  json(res, 200, { ok: true });
};

// ─── Fotos (inmobiliaria) ──────────────────────────────────────────────────

/** Sube una foto (el cuerpo es la imagen; content-type image/jpeg|png|webp). */
export const handleSubirFoto = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const ws = wsId(user);
  const { data: p } = await supabase.from('projects').select('id').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  if (!p) return json(res, 404, { ok: false, error: 'Propiedad no encontrada' });
  const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!MIMES_FOTO.has(mime)) return json(res, 415, { ok: false, error: 'La foto tiene que ser JPG, PNG o WebP.' });
  let buffer;
  try {
    buffer = await leerCrudo(req, MAX_BYTES);
  } catch {
    return json(res, 413, { ok: false, error: 'La foto es muy pesada (hasta 8 MB).' });
  }
  if (!buffer.length || !esImagen(buffer, mime)) return json(res, 400, { ok: false, error: 'Ese archivo no es una foto válida.' });
  const fotos = await agregarFoto({ ws, id, buffer, mime });
  if (!fotos) return json(res, 409, { ok: false, error: `Hasta ${MAX_FOTOS} fotos por propiedad.` });
  const { data } = await supabase.from('projects').select(CAMPOS).eq('id', id).eq('workspace_id', ws).maybeSingle();
  json(res, 201, await sinMontosSi(user, { ok: true, project: await conFotos(ws, data) }));
};

/** Saca una foto (?ruta=…). */
export const handleQuitarFoto = async (_req, res, { id }, url, user) => {
  if (!puedeEscribir(user, res)) return;
  const ws = wsId(user);
  const ruta = url.searchParams.get('ruta') || '';
  if (!(await quitarFoto({ ws, id, ruta }))) return json(res, 404, { ok: false, error: 'Esa foto no está en la propiedad' });
  const { data } = await supabase.from('projects').select(CAMPOS).eq('id', id).eq('workspace_id', ws).maybeSingle();
  json(res, 200, await sinMontosSi(user, { ok: true, project: await conFotos(ws, data) }));
};

/** POST /api/projects/:id/ubicacion — busca de nuevo la ubicación y lo que hay cerca (Google). */
export const handleUbicar = async (_req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const ws = wsId(user);
  const { data: propia } = await supabase.from('projects').select('id').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  if (!propia) return json(res, 404, { ok: false, error: 'Propiedad no encontrada' });
  if (!hayGoogle()) return json(res, 503, { ok: false, error: 'La búsqueda de ubicación todavía no está activa.' });
  if (!dentroDelLimite(`ubicar:${ws}`, 30, 60 * 60_000)) return json(res, 429, { ok: false, error: 'Ya buscaste muchas ubicaciones seguidas. Probá en un rato.' });
  let u;
  try {
    u = await actualizarUbicacion(ws, id);
  } catch (err) {
    return json(res, 422, { ok: false, error: `No encontramos esa dirección en el mapa. Revisala y probá de nuevo. (${err.message})` });
  }
  if (!u) return json(res, 400, { ok: false, error: 'Cargá la dirección de la propiedad primero.' });
  const { data } = await supabase.from('projects').select(CAMPOS).eq('id', id).eq('workspace_id', ws).maybeSingle();
  json(res, 200, await sinMontosSi(user, { ok: true, project: await conLinkPublico(ws, await conFotos(ws, data)) }));
};

// ─── Link para el cliente ──────────────────────────────────────────────────

async function compartir(res, id, user, { nuevo = false, activo = true }) {
  if (!puedeEscribir(user, res)) return;
  const { data: p } = await supabase.from('projects').select('share_token').eq('id', id).eq('workspace_id', wsId(user)).is('deleted_at', null).maybeSingle();
  if (!p) return json(res, 404, { ok: false, error: 'Proyecto no encontrado' });
  const token = nuevo || !p.share_token ? crypto.randomBytes(24).toString('base64url') : p.share_token;
  const { error } = await supabase.from('projects').update({ share_token: token, share_enabled: activo }).eq('id', id).eq('workspace_id', wsId(user));
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, share_token: activo ? token : null, share_enabled: activo });
}
export const handleEnableProjectShare = (_req, res, { id }, _url, user) => compartir(res, id, user, {});
export const handleDisableProjectShare = (_req, res, { id }, _url, user) => compartir(res, id, user, { activo: false });
export const handleRegenerateProjectShare = (_req, res, { id }, _url, user) => compartir(res, id, user, { nuevo: true });

/**
 * GET /api/projects/:id/share/envio — CV-165: el link para mandarle al cliente,
 * con su código (para saber si lo abrió), y cuándo lo abrió.
 */
export const handleEnvioProjectShare = async (_req, res, { id }, _url, user) => {
  const ws = wsId(user);
  const { data: p } = await supabase.from('projects').select('id, share_token, share_enabled').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  if (!p) return json(res, 404, { ok: false, error: 'Proyecto no encontrado' });
  const abierto = await aperturasDe({ ws, tipo: 'proyecto', refId: p.id });
  if (!p.share_enabled || !p.share_token) return json(res, 200, { ok: true, codigo: null, abierto });
  const codigo = await codigoParaCompartir({ ws, tipo: 'proyecto', refId: p.id }).catch(() => null);
  json(res, 200, { ok: true, codigo, abierto });
};

/** PÚBLICO (sin login): solo el avance. Nada de notas, montos ni datos del contacto. */
export const handlePublicGetProject = async (req, res, { token }, url, _user) => {
  if (!dentroDelLimite(`pub-proyecto:${ipParaLimite(req)}`, 60, 10 * 60_000)) return json(res, 429, { ok: false, error: 'Muchos pedidos seguidos. Esperá unos minutos.' });
  if (!token || token.length < 20 || token.length > 100) return json(res, 404, { ok: false, error: 'Link inválido' });
  const { data: p, error } = await supabase
    .from('projects')
    .select('id, name, stage, servicio, entregables, delivery_date, client_name, updated_at, workspace_id, share_enabled, share_campos, share_vence_at, rubro_data')
    .eq('share_token', token)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) return json(res, 404, { ok: false, error: 'Link inactivo o inexistente' });
  if (!p || !p.share_enabled) return json(res, 404, { ok: false, error: 'Link inactivo o inexistente' });
  if (p.share_vence_at && new Date(p.share_vence_at) < new Date()) return json(res, 404, { ok: false, error: 'Este link venció. Pedile uno nuevo a quien te lo mandó.' });
  // CV-165: si es el link con código que se le mandó al cliente, se anota que lo abrió
  const codigo = url?.searchParams?.get('e');
  if (codigo) anotarApertura({ codigo, tipo: 'proyecto', refId: p.id }).catch(() => {});
  const ver = { entregables: true, entrega: true, cliente: true, propiedad: false, ...(p.share_campos ?? {}) };
  const r = p.rubro_data ?? {};
  const { data: w } = await supabase.from('workspaces').select('name, commercial_name, logo_url, brand_color, config, plantillas').eq('id', p.workspace_id).maybeSingle();
  // Los estados de una propiedad son internos (PP4): en lo publicado no van
  const inmobiliaria = perfilDe(w).principal === 'inmobiliaria';
  const etapas = inmobiliaria ? [] : etapasProyectoDe(w).map(({ id, nombre, tipo }) => ({ id, nombre, tipo }));
  json(res, 200, {
    ok: true,
    project: {
      name: p.name,
      stage: inmobiliaria ? null : p.stage,
      servicio: p.servicio,
      entregables: ver.entregables ? (p.entregables ?? []).map(({ texto, hecho }) => ({ texto, hecho })) : [],
      delivery_date: ver.entrega ? p.delivery_date : null,
      client_name: ver.cliente ? p.client_name : null,
      propiedad: ver.propiedad
        ? { tipo: r.tipo ?? null, operacion: r.operacion ?? null, direccion: r.direccion ?? null, ambientes: r.ambientes ?? null, m2_cubiertos: r.m2_cubiertos ?? null, precio: r.precio ?? null, moneda: r.moneda_precio ?? null, periodo: periodoDelPrecio(r), descripcion: typeof r.descripcion === 'string' ? r.descripcion.slice(0, 2000) : null }
        : null,
      updated_at: p.updated_at,
    },
    etapas,
    workspace: { nombre: w?.commercial_name || w?.name, logo_url: w?.logo_url ?? null, brand_color: w?.brand_color ?? null },
  });
};

// ─── Etapas de proyectos (Configuración) ───────────────────────────────────

const esquemaEtapas = z.object({
  etapas: z
    .array(
      z.object({
        id: z.string().trim().max(40).regex(/^[a-z0-9_-]*$/).optional(),
        nombre: z.string().trim().min(1).max(40),
        tipo: z.enum(['activa', 'terminada']),
        ayuda: textoOpcional(200),
      }),
    )
    .min(2)
    .max(12),
});

const aId = (n) =>
  n
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40) || 'etapa';

export const handleEtapasProyecto = async (_req, res, _params, _url, user) => {
  json(res, 200, { ok: true, etapas: etapasProyectoDe(await workspaceConEmbudo(wsId(user))) });
};

export const handleGuardarEtapasProyecto = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, esquemaEtapas, await readBody(req));
  if (!datos) return;
  if (!datos.etapas.some((e) => e.tipo === 'activa') || !datos.etapas.some((e) => e.tipo === 'terminada')) {
    return json(res, 400, { ok: false, error: 'Tiene que haber al menos una etapa en curso y una de terminado' });
  }
  const ws = wsId(user);
  const usados = new Set();
  const etapas = datos.etapas.map((e) => {
    let id = e.id || aId(e.nombre);
    while (usados.has(id)) id = `${id}_2`;
    usados.add(id);
    return { id, nombre: e.nombre, tipo: e.tipo, ...(e.ayuda ? { ayuda: e.ayuda } : {}) };
  });
  const { data: w } = await supabase.from('workspaces').select('config, plantillas').eq('id', ws).maybeSingle();
  const quitadas = etapasProyectoDe(w).filter((e) => !usados.has(e.id)).map((e) => e.id);
  if (quitadas.length) {
    const { count } = await supabase.from('projects').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('deleted_at', null).in('stage', quitadas);
    if (count) return json(res, 409, { ok: false, error: `Hay ${count === 1 ? 'un proyecto' : `${count} proyectos`} en las etapas que sacaste. Movelos antes.` });
  }
  const config = { ...(w?.config ?? {}), proyectos: { ...(w?.config?.proyectos ?? {}), etapas } };
  const { error } = await guardarConfig(ws, w?.config, config);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, etapas });
};

/**
 * PUT /api/proyectos/usar { usar } — 09/10: prender o apagar Proyectos en una
 * empresa que vende (un almacén no entrega proyectos: sale del menú). Los
 * proyectos que haya quedan guardados; la inmobiliaria no lo puede apagar.
 */
export const handleUsarProyectos = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, z.object({ usar: z.boolean() }), await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  const { data: w } = await supabase.from('workspaces').select('config, plantillas').eq('id', ws).maybeSingle();
  const perfil = perfilDe(w ?? {});
  if (!perfil.ventas) return json(res, 400, { ok: false, error: 'Tu negocio no tiene proyectos.' });
  if (perfil.principal === 'inmobiliaria') return json(res, 400, { ok: false, error: 'Las propiedades no se pueden sacar del menú.' });
  const config = { ...(w?.config ?? {}), proyectos: { ...(w?.config?.proyectos ?? {}), usar: d.usar } };
  const { error } = await guardarConfig(ws, w?.config, config);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, usar: d.usar });
};

/**
 * Auditoría 05/10 (alto 4): "solo lo suyo" vale también al cambiar, borrar,
 * subir fotos, ubicar y compartir (antes solo en la lista y la ficha). Con la
 * oportunidad de otro, el proyecto no existe para quien pide (404).
 */
const soloSiEsSuyo = (handler) => async (req, res, params, url, user) => {
  const ajenos = await ajenosPara(user);
  if (ajenos) {
    const { data } = await supabase.from('projects').select('lead_id').eq('id', params.id).eq('workspace_id', wsId(user)).maybeSingle();
    if (data && esAjena(ajenos, data)) return json(res, 404, { ok: false, error: 'Proyecto no encontrado' });
  }
  return handler(req, res, params, url, user);
};

/**
 * PUT /api/proyectos/nombre { nombre } — Maxi (11/10): cómo se llama la sección
 * (Proyectos, Trabajos, Pedidos o Encargos). Con pedidos o encargos, si la
 * empresa nunca cambió las etapas y no tiene ninguno cargado, arranca con las
 * etapas de un pedido (Recibido, Preparando, Listo para entregar, Entregado);
 * al volver a proyectos o trabajos, si seguían esas, vuelven las de siempre.
 */
export const handleNombreProyectos = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, z.object({ nombre: z.enum(Object.keys(NOMBRES_PROYECTOS)) }), await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  const { data: w } = await supabase.from('workspaces').select('config, plantillas').eq('id', ws).maybeSingle();
  const perfil = perfilDe(w ?? {});
  if (!perfil.ventas || perfil.principal === 'inmobiliaria') return json(res, 400, { ok: false, error: 'En tu negocio esta sección no cambia de nombre.' });
  const cfg = w?.config ?? {};
  const proyectos = { ...(cfg.proyectos ?? {}) };
  const dePedido = d.nombre === 'pedidos' || d.nombre === 'encargos';
  const guardadas = proyectos.etapas;
  // Por los ids (la base guarda las claves en otro orden: el texto entero no coincide)
  const ids = (l) => l.map((e) => `${e.id}:${e.nombre}`).join('|');
  const sonDePedido = Array.isArray(guardadas) && ids(guardadas) === ids(ETAPAS_PEDIDOS);
  if (dePedido !== sonDePedido && (dePedido ? !Array.isArray(guardadas) || !guardadas.length : true)) {
    const { count } = await supabase.from('projects').select('id', { count: 'exact', head: true }).eq('workspace_id', ws);
    if (!count) {
      if (dePedido) proyectos.etapas = ETAPAS_PEDIDOS;
      else delete proyectos.etapas;
    }
  }
  const config = { ...cfg, proyectos, textos: { ...(cfg.textos ?? {}), ...NOMBRES_PROYECTOS[d.nombre] } };
  const { error } = await guardarConfig(ws, cfg, config);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, nombre: d.nombre, textos: NOMBRES_PROYECTOS[d.nombre] });
};

export const rutas = [
  ['GET', '/api/projects', handleGetProjects],
  ['POST', '/api/projects', handleCreateProject],
  ['GET', '/api/proyectos/etapas', handleEtapasProyecto],
  ['PUT', '/api/proyectos/usar', handleUsarProyectos],
  ['PUT', '/api/proyectos/nombre', handleNombreProyectos],
  ['PUT', '/api/proyectos/etapas', handleGuardarEtapasProyecto],
  ['GET', '/api/projects/:id', handleGetProject],
  ['PATCH', '/api/projects/:id', soloSiEsSuyo(handleUpdateProject)],
  ['DELETE', '/api/projects/:id', soloSiEsSuyo(handleDeleteProject)],
  ['POST', '/api/projects/:id/fotos', soloSiEsSuyo(handleSubirFoto)],
  ['POST', '/api/projects/:id/ubicacion', soloSiEsSuyo(handleUbicar)],
  ['DELETE', '/api/projects/:id/fotos', soloSiEsSuyo(handleQuitarFoto)],
  ['POST', '/api/projects/:id/share', soloSiEsSuyo(handleEnableProjectShare)],
  ['DELETE', '/api/projects/:id/share', soloSiEsSuyo(handleDisableProjectShare)],
  ['POST', '/api/projects/:id/share/regenerate', soloSiEsSuyo(handleRegenerateProjectShare)],
  ['GET', '/api/projects/:id/share/envio', soloSiEsSuyo(handleEnvioProjectShare)],
];
