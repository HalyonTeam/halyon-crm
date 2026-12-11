// Página pública de propiedades (inmobiliaria, plan del 04/10): el catálogo en
// la raíz de negocio.tudominio.com y el aviso de cada propiedad en
// /propiedad/<nombre>. Los datos de la página (título, bienvenida, contactos,
// portada) son los mismos de config.pagina que usa Turnos: cada empresa tiene
// un solo rubro. Lo público nunca lleva lo interno (dueño, comisión, notas,
// etapa) ni la dirección cuando la propiedad no la muestra exacta.
import { anotarApertura } from '../services/links-enviados.js';
import { requireRole, wsId } from '../auth.js';
import { periodoDelPrecio } from '../services/precio-propiedad.js';
import { DOMINIO_PAGINAS, PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { esSubdominioReservado } from '../lib/subdominios.js';
import { nombreDeAfuera, sinComodines, validar, z } from '../lib/validar.js';
import { registrarActividad } from '../services/actividad.js';
import { guardarConfig } from '../services/config-empresa.js';
import { etapaProyecto } from '../services/embudo.js';
import { cambiarDireccion, empresaPorDireccion } from '../services/empresas.js';
import { fotosPropias } from '../services/fotos-propiedad.js';
import { lugaresSinDistancia } from '../services/ubicacion-propiedad.js';
import { linksFirmados } from '../services/medios.js';
import { avisar } from '../services/notificaciones.js';
import { perfilDe } from '../services/plantillas.js';
import { contactoPorTelefono } from '../services/turnos.js';
import { normalizarTelefono } from './contacts.js';
import { resumenHorarios } from './turnos.js';
import { contactoDelNegocio, redesPublicas } from '../services/datos-negocio.js';
import { monedaDePropiedad, textoPrecio } from '../lib/monedas.js';

const CAMPOS_EMPRESA = 'id, name, slug, commercial_name, logo_url, brand_color, config, plantillas, suspendida_at';
const CAMPOS_PROPIEDAD = 'id, name, stage, rubro_data, assigned_to, updated_at';
const NO_ENCONTRADA = 'Esta página no existe o no está activa.';
const NO_ENCONTRADA_PROPIEDAD = 'Esta propiedad ya no está publicada. Mirá las demás de la inmobiliaria.';

const esInmobiliaria = (w) => !!w && perfilDe(w).principal === 'inmobiliaria';

// ─── Links ──────────────────────────────────────────────────────────────────

const sinAcentos = (t) =>
  String(t ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/**
 * La parte de la dirección de cada propiedad: el nombre y el comienzo del id
 * ("depto-2-ambientes-en-san-martin-al-800-3f9a2c1d"). Si cambia el nombre, el
 * link viejo sigue andando porque se busca por el id.
 */
export function slugDePropiedad(p) {
  const nombre = sinAcentos(p.name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
  return `${nombre || 'propiedad'}-${String(p.id).slice(0, 8)}`;
}

const idDeSlug = (slug) => String(slug ?? '').match(/(?:^|-)([0-9a-f]{8})$/i)?.[1]?.toLowerCase() ?? null;

/** El link del catálogo (y de una propiedad): la dirección propia si está andando; si no, la de la app. */
export function linkDePropiedades(slug, propiedad = null, env = process.env) {
  if (!slug) return null;
  if (env.PAGINAS_PROPIAS === 'si' && !esSubdominioReservado(slug)) return `https://${slug}.${DOMINIO_PAGINAS}${propiedad ? `/propiedad/${propiedad}` : ''}`;
  return `${PAGINAS_URL}/propiedades/${slug}${propiedad ? `/${propiedad}` : ''}`;
}

/**
 * CV-200 (12/10): el link de la tienda. En la dirección propia, la raíz (o
 * /tienda si el negocio da turnos: su raíz es la página de turnos).
 */
export function linkDeTienda(slug, { conTurnos = false } = {}, env = process.env) {
  if (!slug) return null;
  if (env.PAGINAS_PROPIAS === 'si' && !esSubdominioReservado(slug)) return `https://${slug}.${DOMINIO_PAGINAS}${conTurnos ? '/tienda' : ''}`;
  return `${PAGINAS_URL}/tienda/${slug}`;
}

/** CV-200: ¿tiene la tienda web prendida? (cualquier negocio con Pedidos menos la inmobiliaria) */
const conTiendaWeb = (w) => !!w && !esInmobiliaria(w) && w.config?.pedidos?.usar === true && w.config?.pedidos?.web === true;

// ─── Qué se publica y cómo ─────────────────────────────────────────────────

/**
 * ¿Va en la página? La casilla "Mostrar en mi página" manda; sin tocarla, solo
 * las que están Publicadas. Las vendidas, alquiladas o pausadas nunca.
 */
export function enLaPagina(workspace, p) {
  const e = etapaProyecto(workspace, p.stage);
  if (e?.tipo === 'terminada') return false;
  const casilla = p.rubro_data?.en_pagina;
  if (casilla === false) return false;
  if (casilla === true) return true;
  return e?.id === 'publicada' || e?.publica === true;
}

const numero = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
const texto = (v, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** El barrio: el campo propio o, si no, lo que va después de la coma en la dirección ("San Martín 450, Centro"). */
export function barrioDe(r) {
  return texto(r.barrio, 80) ?? texto(String(r.direccion ?? '').split(',').slice(1).join(',').trim(), 80);
}

function tarjeta(w, p, fotos) {
  const r = p.rubro_data ?? {};
  const mostrarPrecios = w.config?.pagina_propiedades?.mostrar_precios !== false;
  return {
    slug: slugDePropiedad(p),
    titulo: p.name,
    tipo: texto(r.tipo, 40),
    operacion: texto(r.operacion, 40),
    precio: mostrarPrecios ? numero(r.precio) : null,
    moneda: monedaDePropiedad(r.moneda_precio),
    // 09/10: "/ mes" en los alquileres; en el temporario, por noche, semana o mes
    periodo: periodoDelPrecio(r),
    barrio: barrioDe(r),
    localidad: texto(r.localidad, 80) ?? texto(w.config?.negocio?.ciudad, 80),
    ambientes: numero(r.ambientes),
    dormitorios: numero(r.dormitorios),
    banos: numero(r.banos),
    m2: numero(r.m2_cubiertos) ?? numero(r.m2_totales),
    foto: fotos[0] ?? null,
    fotos: fotos.length,
  };
}

/** Lo que se ve en el aviso. La dirección y el punto exacto, solo si la propiedad lo permite. */
function aviso(w, p, fotos) {
  const r = p.rubro_data ?? {};
  const base = tarjeta(w, p, fotos);
  const exacta = r.direccion_exacta === true;
  const lat = Number(r.lat);
  const lng = Number(r.lng);
  const conPunto = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
  const zona = [base.barrio, base.localidad].filter(Boolean).join(', ');
  return {
    ...base,
    fotos,
    expensas: w.config?.pagina_propiedades?.mostrar_precios !== false ? numero(r.expensas) : null,
    cocheras: numero(r.cocheras),
    antiguedad: Number.isFinite(Number(r.antiguedad)) && r.antiguedad !== null && r.antiguedad !== '' ? Number(r.antiguedad) : null,
    m2_cubiertos: numero(r.m2_cubiertos),
    m2_totales: numero(r.m2_totales),
    detalles: String(r.amenities ?? '')
      .split(/[,;·\n]/)
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 12)
      .map((x) => x.charAt(0).toUpperCase() + x.slice(1, 60)),
    descripcion: texto(r.descripcion, 4000),
    ubicacion: {
      exacta,
      direccion: exacta ? texto(r.direccion, 160) : null,
      zona: zona || null,
      // Sin dirección exacta, el punto se redondea (unos cientos de metros): el mapa muestra la zona
      lat: conPunto ? (exacta ? lat : Math.round(lat * 200) / 200) : null,
      lng: conPunto ? (exacta ? lng : Math.round(lng * 200) / 200) : null,
      // Lo que se busca en el mapa cuando todavía no hay punto
      buscar: (exacta ? [texto(r.direccion, 160), base.localidad] : [base.barrio, base.localidad]).filter(Boolean).concat('Argentina').join(', '),
    },
    // Auditoría 14/10: sin dirección exacta, lo cercano va sin distancias y en orden fijo, y sin la
    // distancia al centro (todo sale del punto exacto y dejaba ubicar la casa)
    cerca: Array.isArray(r.cerca) ? (exacta ? r.cerca.slice(0, 12) : lugaresSinDistancia(r.cerca.slice(0, 12))) : null,
    cerca_destacado: exacta ? texto(r.cerca_destacado, 120) : null,
  };
}

/** Links firmados (1 hora) de las fotos de cada propiedad, en orden. */
async function fotosDe(ws, propiedades) {
  const rutas = propiedades.flatMap((p) => fotosPropias(ws, p));
  const links = rutas.length ? await linksFirmados(rutas) : new Map();
  return new Map(propiedades.map((p) => [p.id, fotosPropias(ws, p).map((ruta) => links.get(ruta)).filter(Boolean)]));
}

function contactoDe(w) {
  const p = w.config?.pagina ?? {};
  const wa = String(normalizarTelefono(p.whatsapp) || '').replace(/\D/g, '');
  return {
    whatsapp: wa.length >= 8 ? wa : null,
    telefono: texto(p.telefono, 40),
    mail: texto(p.mail, 200),
    // CV-161: si la página no tiene las suyas, la dirección y las redes de la empresa
    instagram: texto(p.instagram, 60) ?? contactoDelNegocio(w).redes.instagram,
    direccion: texto(p.direccion, 160) ?? contactoDelNegocio(w).direccion,
    ...redesPublicas(w),
    horarios: (() => {
      const h = w.config?.negocio?.horarios ?? w.config?.turnos?.horarios;
      return p.mostrar_horarios === false || !h || typeof h !== 'object' ? null : resumenHorarios(h) || null;
    })(),
  };
}

const marca = (w) => ({ nombre: w.commercial_name || w.name, slug: w.slug, logo_url: w.logo_url, color: w.brand_color });

/** Lo que se muestra arriba de la página pública (CV-200: también la tienda, con su portada en /api/public/negocio). */
export function paginaPublica(w) {
  const p = w.config?.pagina ?? {};
  const base = esInmobiliaria(w) ? 'propiedades' : 'negocio';
  return {
    titulo: texto(p.titulo, 80),
    bienvenida: texto(p.bienvenida, 600),
    portada: p.portada ? `/api/public/${base}/${w.slug}/portada?v=${p.portada_version ?? 1}` : null,
    ...contactoDe(w),
  };
}

async function inmobiliariaPublica(slug) {
  const w = await empresaPorDireccion(slug, CAMPOS_EMPRESA);
  if (!w || w.suspendida_at || !esInmobiliaria(w) || w.config?.pagina_propiedades?.activa === false) return null;
  return w;
}

async function publicadasDe(w) {
  const { data } = await supabase
    .from('projects')
    .select(CAMPOS_PROPIEDAD)
    .eq('workspace_id', w.id)
    .is('deleted_at', null)
    .order('updated_at', { ascending: false })
    .limit(500);
  return (data ?? []).filter((p) => enLaPagina(w, p));
}

function limitar(req, res, clave, maximo, ventanaMs) {
  if (dentroDelLimite(`${clave}:${ipParaLimite(req)}`, maximo, ventanaMs)) return true;
  json(res, 429, { ok: false, error: 'Hiciste muchos pedidos seguidos. Esperá unos minutos y probá de nuevo.' });
  return false;
}

/**
 * Inmobiliaria: a cada propiedad le suma si está en la página (`en_pagina`) y
 * el link de su aviso (`link_publico`), para la ficha y el "Copiar link" de la lista.
 */
export async function conLinkPublico(ws, proyectos) {
  const lista = (Array.isArray(proyectos) ? proyectos : [proyectos]).filter(Boolean);
  if (!lista.length) return proyectos;
  const { data: w } = await supabase.from('workspaces').select('id, slug, config, plantillas').eq('id', ws).maybeSingle();
  if (!esInmobiliaria(w)) return proyectos;
  for (const p of lista) {
    p.en_pagina = enLaPagina(w, p);
    p.link_publico = p.en_pagina && w.config?.pagina_propiedades?.activa !== false ? linkDePropiedades(w.slug, slugDePropiedad(p)) : null;
  }
  return proyectos;
}

// ─── Públicas (sin login) ──────────────────────────────────────────────────

/** GET /api/public/negocio/:empresa — qué página tiene el negocio (la app elige cuál mostrar en su dirección). */
export const handlePublicoNegocio = async (req, res, { empresa: slug }) => {
  if (!limitar(req, res, 'pub-negocio', 240, 10 * 60_000)) return;
  const w = await empresaPorDireccion(slug, CAMPOS_EMPRESA);
  if (!w || w.suspendida_at) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const perfil = perfilDe(w);
  // CV-170: la tienda o el menú web, si la empresa vende con Pedidos y la prendió
  // CV-176: también un negocio de turnos o reservas con Pedidos (su dirección muestra los turnos y suma "Hacer un pedido")
  const tienda = perfil.principal !== 'inmobiliaria' && w.config?.pedidos?.usar === true && w.config?.pedidos?.web === true;
  const tipo = perfil.principal === 'inmobiliaria' ? 'propiedades' : perfil.turnos ? 'turnos' : tienda ? 'tienda' : null;
  if (!tipo) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  json(res, 200, { ok: true, tipo, slug: w.slug, tienda });
};

/** GET /api/public/propiedades/:empresa — el catálogo. */
export const handlePublicoCatalogo = async (req, res, { empresa: slug }) => {
  if (!limitar(req, res, 'pub-propiedades', 180, 10 * 60_000)) return;
  const w = await inmobiliariaPublica(slug);
  if (!w) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const lista = await publicadasDe(w);
  const fotos = await fotosDe(w.id, lista);
  json(res, 200, { ok: true, empresa: marca(w), pagina: paginaPublica(w), link: linkDePropiedades(w.slug), propiedades: lista.map((p) => tarjeta(w, p, fotos.get(p.id) ?? [])) });
};

/** GET /api/public/propiedades/:empresa/:propiedad — el aviso, con tres más de la misma inmobiliaria. */
export const handlePublicoAviso = async (req, res, { empresa: slug, propiedad }, url) => {
  if (!limitar(req, res, 'pub-propiedades', 180, 10 * 60_000)) return;
  const w = await inmobiliariaPublica(slug);
  if (!w) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const id = idDeSlug(propiedad);
  const lista = await publicadasDe(w);
  const p = id && lista.find((x) => String(x.id).toLowerCase().startsWith(id));
  if (!p) return json(res, 404, { ok: false, code: 'no_publicada', error: NO_ENCONTRADA_PROPIEDAD, empresa: marca(w) });
  // Primero las de la misma operación
  const r = p.rubro_data ?? {};
  const otras = lista
    .filter((x) => x.id !== p.id)
    .sort((a, b) => Number((b.rubro_data?.operacion ?? '') === r.operacion) - Number((a.rubro_data?.operacion ?? '') === r.operacion))
    .slice(0, 3);
  const fotos = await fotosDe(w.id, [p, ...otras]);
  const a = aviso(w, p, fotos.get(p.id) ?? []);
  // CV-165: si vino del link que mandó el agente en una charla, se anota que lo abrió
  const codigo = url?.searchParams?.get('e');
  if (codigo) anotarApertura({ codigo, tipo: 'propiedad', refId: p.id }).catch(() => {});
  json(res, 200, {
    ok: true,
    empresa: marca(w),
    pagina: paginaPublica(w),
    link: linkDePropiedades(w.slug, a.slug),
    catalogo: linkDePropiedades(w.slug),
    total: lista.length,
    propiedad: a,
    otras: otras.map((x) => tarjeta(w, x, fotos.get(x.id) ?? [])),
  });
};

/** GET /api/public/propiedades/:empresa/portada — la foto de arriba del catálogo. */
export const handlePublicoPortada = async (req, res, { empresa: slug }) => {
  if (!limitar(req, res, 'pub-propiedades', 180, 10 * 60_000)) return;
  servirPortada(res, await inmobiliariaPublica(slug));
};

/** GET /api/public/negocio/:empresa/portada — CV-200: la portada de la tienda. */
export const handlePublicoPortadaNegocio = async (req, res, { empresa: slug }) => {
  if (!limitar(req, res, 'pub-propiedades', 180, 10 * 60_000)) return;
  const w = await empresaPorDireccion(slug, CAMPOS_EMPRESA);
  servirPortada(res, w && !w.suspendida_at && !w.archivada_at && conTiendaWeb(w) ? w : null);
};

function servirPortada(res, w) {
  const m = String(w?.config?.pagina?.portada ?? '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return json(res, 404, { ok: false, error: 'Sin portada' });
  const imagen = Buffer.from(m[2], 'base64');
  res.writeHead(200, { 'Content-Type': m[1], 'Content-Length': imagen.length, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
  res.end(imagen);
}

const esquemaConsulta = z.object({
  nombre: nombreDeAfuera(),
  contacto: z.string().trim().min(6).max(200),
  mensaje: z.string().trim().max(1000).optional(),
  // Trampa para robots: un campo que la persona no ve y tiene que llegar vacío
  sitio: z.string().max(200).optional(),
});

const NECESIDAD = { venta: 'compra', alquiler: 'alquiler', alquiler_temporario: 'alquiler' };

/** El contacto por mail (si ya está en la empresa, el mismo). */
// Auditoría 05/10 (medio 7): el mail sin comodines ("_" y "%" de ilike unían consultas a otro contacto)
async function contactoPorMail(ws, { nombre, email }) {
  // Auditoría 14/10: un mail que el cliente solo dijo en un chat no une consultas
  const { data: ya } = await supabase.from('contacts').select('id, name, phone, email').eq('workspace_id', ws).ilike('email', sinComodines(email)).is('deleted_at', null).eq('email_dicho', false).limit(1).maybeSingle();
  if (ya) return ya;
  const { data, error } = await supabase.from('contacts').insert({ workspace_id: ws, name: nombre, email, source: 'otro' }).select('id, name, phone, email').single();
  if (error) throw new Error(`No se pudo guardar el contacto: ${error.message}`);
  return { ...data, nuevo: true };
}

/**
 * POST /api/public/propiedades/:empresa/:propiedad/consulta — el formulario
 * del aviso: crea (o encuentra) el contacto y una oportunidad con la propiedad,
 * para quien la lleva, y avisa en la campana.
 */
export const handlePublicoConsulta = async (req, res, { empresa: slug, propiedad }) => {
  if (!limitar(req, res, 'pub-consulta', 6, 10 * 60_000)) return;
  const w = await inmobiliariaPublica(slug);
  if (!w) return json(res, 404, { ok: false, error: NO_ENCONTRADA });
  const id = idDeSlug(propiedad);
  const p = id && (await publicadasDe(w)).find((x) => String(x.id).toLowerCase().startsWith(id));
  if (!p) return json(res, 404, { ok: false, error: NO_ENCONTRADA_PROPIEDAD });
  const d = validar(res, esquemaConsulta, await readBody(req));
  if (!d) return;
  // El robot que llenó la trampa ve que salió bien, pero no se guarda nada
  if (d.sitio) return json(res, 201, { ok: true });
  const esMail = d.contacto.includes('@');
  const email = esMail ? d.contacto.toLowerCase() : null;
  if (esMail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(res, 400, { ok: false, error: 'Revisá el mail: parece que le falta algo.' });
  const telefono = esMail ? null : normalizarTelefono(d.contacto);
  if (!esMail && String(telefono).replace(/\D/g, '').length < 8) return json(res, 400, { ok: false, error: 'Revisá el teléfono: poné el número con característica.' });
  // Un mismo teléfono o mail no llena el embudo de consultas
  if (!dentroDelLimite(`pub-consulta-de:${w.id}:${(email ?? telefono).slice(-40)}`, 5, 24 * 60 * 60_000)) {
    return json(res, 429, { ok: false, error: 'Ya recibimos tus consultas. Te vamos a responder pronto.' });
  }

  const contacto = esMail ? await contactoPorMail(w.id, { nombre: d.nombre, email }) : await contactoPorTelefono(w.id, { nombre: d.nombre, telefono, origen: 'otro' });
  const r = p.rubro_data ?? {};
  const perfil = perfilDe(w);
  const etapa = perfil.embudo.etapas.find((e) => e.tipo === 'abierta')?.id ?? 'contactado';
  const precio = numero(r.precio);
  const { data: lead, error } = await supabase
    .from('leads')
    .insert({
      workspace_id: w.id,
      contact_id: contacto.id,
      title: `Consulta por ${p.name}`.slice(0, 200),
      stage: etapa,
      channel: 'landing',
      necesidad: NECESIDAD[r.operacion] ?? null,
      campos: {
        zona: barrioDe(r) ?? texto(r.localidad, 80) ?? undefined,
        ambientes: numero(r.ambientes) ? String(numero(r.ambientes)) : undefined,
        presupuesto: precio ? `${textoPrecio(precio, monedaDePropiedad(r.moneda_precio))}${periodoDelPrecio(r) ? ` por ${periodoDelPrecio(r)}` : ''}` : undefined,
        propiedad_id: p.id,
        propiedad: p.name,
      },
      notes: d.mensaje || null,
      assigned_to: p.assigned_to ?? null,
      contact_name: contacto.name ?? d.nombre,
      contact_phone: contacto.phone ?? null,
    })
    .select('id')
    .single();
  if (error) return supaErr(res, error);
  await registrarActividad({ workspaceId: w.id, contactId: contacto.id, leadId: lead.id, tipo: 'oportunidad_creada', detalle: { etapa, origen: 'pagina', propiedad: p.name } });
  await avisar({
    workspaceId: w.id,
    tipo: 'consulta',
    titulo: `Consulta por la página: ${d.nombre}`,
    cuerpo: `${p.name}${d.mensaje ? ` · "${d.mensaje.slice(0, 120)}"` : ''}`,
    link: `/crm/embudo?oportunidad=${lead.id}`,
    responsable: p.assigned_to ?? null,
  });
  json(res, 201, { ok: true });
};

// ─── Configuración → Tu página de propiedades (con login) ───────────────────

/** La empresa si tiene página propia: la inmobiliaria (propiedades) o quien usa Pedidos (CV-200: la tienda). */
async function inmobiliariaDe(res, user) {
  const { data: w } = await supabase.from('workspaces').select(CAMPOS_EMPRESA).eq('id', wsId(user)).maybeSingle();
  if (!esInmobiliaria(w) && w?.config?.pedidos?.usar !== true) {
    json(res, 403, { ok: false, error: 'La página es de la inmobiliaria o de la tienda (con Pedidos).' });
    return null;
  }
  return w;
}

function configDe(w, publicadas) {
  const { portada, ...p } = w.config?.pagina ?? {};
  return {
    ok: true,
    pagina: {
      titulo: '',
      bienvenida: '',
      direccion: '',
      whatsapp: '',
      instagram: '',
      telefono: '',
      mail: '',
      mostrar_horarios: true,
      ...p,
      portada: !!portada,
      mostrar_precios: w.config?.pagina_propiedades?.mostrar_precios !== false,
    },
    slug: w.slug,
    tipo: esInmobiliaria(w) ? 'propiedades' : 'tienda',
    link: esInmobiliaria(w) ? linkDePropiedades(w.slug) : linkDeTienda(w.slug, { conTurnos: perfilDe(w).turnos }),
    dominio: process.env.PAGINAS_PROPIAS === 'si' ? DOMINIO_PAGINAS : null,
    publicadas,
  };
}

async function responderConfig(res, w) {
  if (esInmobiliaria(w)) return json(res, 200, configDe(w, (await publicadasDe(w)).length));
  // CV-200: en la tienda, cuántos productos se ven (activos y con precio), contados en la base
  const { count } = await supabase.from('products').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).eq('active', true).is('deleted_at', null).gt('precio', 0);
  json(res, 200, configDe(w, count ?? 0));
}

export const handleVerPagina = async (_req, res, _params, _url, user) => {
  const w = await inmobiliariaDe(res, user);
  if (w) await responderConfig(res, w);
};

const esquemaPagina = z
  .object({
    titulo: z.string().trim().max(80).optional(),
    bienvenida: z.string().trim().max(600).optional(),
    direccion: z.string().trim().max(160).optional(),
    whatsapp: z.string().trim().max(40).regex(/^[+\d\s()-]*$/, 'Solo números').optional(),
    instagram: z.string().trim().max(60).regex(/^@?[A-Za-z0-9._]*$/, 'Usuario de Instagram sin espacios').optional(),
    telefono: z.string().trim().max(40).regex(/^[+\d\s()-]*$/, 'Solo números').optional(),
    mail: z.union([z.literal(''), z.string().trim().toLowerCase().email().max(200)]).optional(),
    mostrar_horarios: z.boolean().optional(),
    mostrar_precios: z.boolean().optional(),
    // 13/10 (CV-208): el color de la tienda; vacío = el de la marca (Configuración → Empresa)
    color: z.union([z.literal(''), z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Un color como #7A3B2E')]).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['titulo'] });

export const handleGuardarPagina = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await inmobiliariaDe(res, user);
  if (!w) return;
  const d = validar(res, esquemaPagina, await readBody(req));
  if (!d) return;
  const { mostrar_precios, ...comunes } = d;
  if (comunes.instagram !== undefined) comunes.instagram = comunes.instagram.replace(/^@/, '');
  const config = {
    ...(w.config ?? {}),
    pagina: { ...(w.config?.pagina ?? {}), ...comunes },
    ...(mostrar_precios !== undefined ? { pagina_propiedades: { ...(w.config?.pagina_propiedades ?? {}), mostrar_precios } } : {}),
  };
  const { error } = await guardarConfig(w.id, w.config, config);
  if (error) return supaErr(res, error);
  await responderConfig(res, { ...w, config });
};

const PORTADA = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export const handleGuardarPortada = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await inmobiliariaDe(res, user);
  if (!w) return;
  const d = validar(res, z.object({ imagen: z.string().max(1_200_000).nullable() }), await readBody(req, { limite: 1_300_000 }));
  if (!d) return;
  if (d.imagen && !PORTADA.test(d.imagen)) return json(res, 400, { ok: false, error: 'La portada tiene que ser una imagen JPG, PNG o WebP.' });
  const { portada: _vieja, ...resto } = w.config?.pagina ?? {};
  const pagina = d.imagen ? { ...resto, portada: d.imagen, portada_version: Date.now() } : resto;
  const config = { ...(w.config ?? {}), pagina };
  const { error } = await guardarConfig(w.id, w.config, config);
  if (error) return supaErr(res, error);
  await responderConfig(res, { ...w, config });
};

export const handleCambiarDireccion = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const w = await inmobiliariaDe(res, user);
  if (!w) return;
  const d = validar(res, z.object({ direccion: z.string().trim().toLowerCase().min(2).max(50) }), await readBody(req));
  if (!d) return;
  const r = await cambiarDireccion(w.id, d.direccion);
  if (r.error) return json(res, r.status, { ok: false, code: 'direccion', error: r.error });
  json(res, 200, { ok: true, direccion: r.slug, link: esInmobiliaria(w) ? linkDePropiedades(r.slug) : linkDeTienda(r.slug, { conTurnos: perfilDe(w).turnos }) });
};

export const rutas = [
  ['GET', '/api/propiedades/pagina', handleVerPagina],
  ['PUT', '/api/propiedades/pagina', handleGuardarPagina],
  ['PUT', '/api/propiedades/pagina/portada', handleGuardarPortada],
  ['PUT', '/api/propiedades/pagina/direccion', handleCambiarDireccion],
];

export const rutasPublicas = [
  ['GET', '/api/public/negocio/:empresa', handlePublicoNegocio],
  ['GET', '/api/public/propiedades/:empresa', handlePublicoCatalogo],
  ['GET', '/api/public/propiedades/:empresa/portada', handlePublicoPortada],
  ['GET', '/api/public/negocio/:empresa/portada', handlePublicoPortadaNegocio],
  ['GET', '/api/public/propiedades/:empresa/:propiedad', handlePublicoAviso],
  ['POST', '/api/public/propiedades/:empresa/:propiedad/consulta', handlePublicoConsulta],
];
