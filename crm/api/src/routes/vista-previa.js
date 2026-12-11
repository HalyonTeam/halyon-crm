// CV-14: la vista previa de la página de cada negocio al compartir el link
// (WhatsApp, Instagram, Facebook, Google). Esos lectores no ejecutan la app:
// Vercel les manda a esta página chica (por su user-agent, en
// crm/app/vercel.json) con el nombre, la descripción y el logo o la foto del
// negocio. Una persona que llegue acá igual sigue a la página de verdad
// (con ?ver=1, que la regla de Vercel saltea: así nunca da vueltas).
import { API_PUBLIC_URL, MARCA, PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { json } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { perfilDe } from '../services/plantillas.js';
import { conFotos } from './productos-ventas.js';
import { empresaPorDireccion } from '../services/empresas.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const SLUG = /^[a-z0-9-]{1,80}$/i;

async function empresa(slug) {
  if (!SLUG.test(slug || '')) return null;
  const w = await empresaPorDireccion(slug, 'id, name, slug, commercial_name, logo_url, config, plantillas, suspendida_at');
  if (!w || w.suspendida_at || !perfilDe(w).turnos) return null;
  return w;
}

/** Lo que dice la vista previa: título, descripción e imagen. */
export async function vistaPreviaDe(slug, servicioSlug = null) {
  const w = await empresa(slug);
  if (!w) return null;
  const nombre = w.commercial_name || w.name;
  const tipo = w.config?.turnos?.tipo;
  const accion = tipo === 'gastronomia' ? 'Reservá tu mesa' : tipo === 'clases' ? 'Anotate a una clase' : 'Sacá tu turno';
  let servicio = null;
  if (servicioSlug && SLUG.test(servicioSlug)) {
    const { data } = await supabase.from('services').select('name, description').eq('workspace_id', w.id).eq('slug', servicioSlug).eq('active', true).is('deleted_at', null).maybeSingle();
    servicio = data;
  }
  const pagina = w.config?.pagina ?? {};
  const descripcion = (servicio?.description || pagina.bienvenida || w.config?.negocio?.descripcion || `${accion} online en ${nombre}.`).trim().slice(0, 200);
  const imagen = pagina.portada ? `${API_PUBLIC_URL}/api/public/turnos/${w.slug}/portada` : w.logo_url ? `${API_PUBLIC_URL}/api/public/turnos/${w.slug}/logo` : `${PAGINAS_URL}/brand/halyon-letras-mail.png`;
  return {
    titulo: servicio ? `${servicio.name} · ${nombre}` : `${nombre} · ${accion}`,
    descripcion,
    imagen,
    icono: w.logo_url ? `${API_PUBLIC_URL}/api/public/turnos/${w.slug}/logo` : null,
    url: `${PAGINAS_URL}/reservar/${w.slug}${servicio ? `/${servicioSlug}` : ''}`,
    nombre,
  };
}

// CV-14 · los links personales (turno, reserva, clases fijas, tarjeta, gift
// card) y el de un producto. La vista previa muestra el negocio, nunca datos
// del cliente (ni su nombre, ni su saldo, ni el día del turno).
const TOKEN = /^[A-Za-z0-9_-]{12,64}$/;
const POR_LINK = {
  turno: { tabla: 'appointments', titulo: (n) => `Tu turno en ${n}`, descripcion: 'Mirá el día y la hora, o cancelalo si no podés ir.' },
  reserva: { tabla: 'reservations', titulo: (n) => `Tu reserva en ${n}`, descripcion: 'Mirá el día y la hora, o cancelala si no podés ir.' },
  fijo: { tabla: 'inscripciones_fijas', titulo: (n) => `Tus clases en ${n}`, descripcion: 'Mirá tus próximas clases o avisá si faltás.' },
  tarjeta: { tabla: 'fidelidad_tarjetas', titulo: (n) => `Tu tarjeta de ${n}`, descripcion: 'Mirá cuánto te falta para el premio.' },
  regalo: { tabla: 'gift_cards', titulo: (n) => `Una gift card de ${n}`, descripcion: 'Te regalaron una gift card. Mirala acá.' },
  producto: { tabla: 'products', columna: 'share_token' },
};

/** Lo que dice la vista previa de un link personal o de un producto. */
export async function vistaPreviaDeLink(tipo, token) {
  const t = POR_LINK[tipo];
  if (!t || !TOKEN.test(token || '')) return null;
  // CV-67: del turno se mira si es una clase (cupo), para no decirle "turno" a un alumno
  const campos = tipo === 'producto' ? 'workspace_id, name, description, image_url, image_path, active' : tipo === 'turno' ? 'workspace_id, service:services(cupo)' : 'workspace_id';
  let q = supabase.from(t.tabla).select(campos).eq(t.columna ?? 'token', token);
  if (tipo !== 'tarjeta' && tipo !== 'regalo') q = q.is('deleted_at', null);
  const { data: fila } = await q.maybeSingle();
  if (!fila || (tipo === 'producto' && fila.active === false)) return null;
  const { data: w } = await supabase.from('workspaces').select('name, slug, commercial_name, logo_url, config, suspendida_at, archivada_at').eq('id', fila.workspace_id).maybeSingle();
  if (!w || w.suspendida_at || w.archivada_at) return null;
  const nombre = w.commercial_name || w.name;
  const esClase = tipo === 'turno' && Number(fila.service?.cupo) > 1;
  const logo = w.logo_url ? `${API_PUBLIC_URL}/api/public/logo/${w.slug}` : null;
  let foto = null;
  if (tipo === 'producto') foto = (await conFotos([fila]).catch(() => [fila]))[0]?.image_url ?? null;
  const portada = w.config?.pagina?.portada ? `${API_PUBLIC_URL}/api/public/turnos/${w.slug}/portada` : null;
  return {
    titulo: tipo === 'producto' ? `${fila.name} · ${nombre}` : esClase ? `Tu clase en ${nombre}` : t.titulo(nombre),
    descripcion: (tipo === 'producto' ? fila.description || `Mirá ${fila.name} en ${nombre}.` : esClase ? 'Mirá el día y la hora, o liberá tu lugar si no podés ir.' : t.descripcion).trim().slice(0, 200),
    imagen: (/^https:\/\//.test(foto ?? '') ? foto : null) || (tipo === 'producto' ? null : portada) || logo || `${PAGINAS_URL}/brand/halyon-letras-mail.png`,
    icono: logo,
    url: `${PAGINAS_URL}/${tipo}/${token}`,
    nombre,
  };
}

function paginaDeVistaPrevia(res, v) {
  if (!v) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><meta charset="utf-8"><title>${esc(MARCA.nombreCorto)}</title>`);
  }
  const html = `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8">
<title>${esc(v.titulo)}</title>
<meta name="description" content="${esc(v.descripcion)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(v.nombre)}">
<meta property="og:title" content="${esc(v.titulo)}">
<meta property="og:description" content="${esc(v.descripcion)}">
<meta property="og:image" content="${esc(v.imagen)}">
<meta property="og:url" content="${esc(v.url)}">
<meta name="twitter:card" content="summary_large_image">
${v.icono ? `<link rel="icon" href="${esc(v.icono)}"><link rel="apple-touch-icon" href="${esc(v.icono)}">` : ''}
<link rel="canonical" href="${esc(v.url)}">
<meta http-equiv="refresh" content="0; url=${esc(`${v.url}?ver=1`)}">
</head><body><a href="${esc(`${v.url}?ver=1`)}">${esc(v.titulo)}</a></body></html>`;
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600' });
  res.end(html);
}

// 10/10: públicas, con un límite generoso por IP (los que arman las vistas previas, como
// WhatsApp, piden desde pocas IP; más que esto ya no es compartir un link)
const muchos = (req, res) => !dentroDelLimite(`vista-previa:${ipParaLimite(req)}`, 300, 10 * 60_000) && (json(res, 429, { ok: false, error: 'Muchos pedidos seguidos.' }), true);

/** GET /api/public/vista-previa/reservar/:empresa[/:servicio] — HTML con las etiquetas para compartir. */
export const handleVistaPrevia = async (req, res, { empresa: slug, servicio }) => muchos(req, res) || paginaDeVistaPrevia(res, await vistaPreviaDe(slug, servicio ?? null));

/** GET /api/public/vista-previa/:tipo/:token — lo mismo para un link personal o un producto. */
export const handleVistaPreviaDeLink = async (req, res, { tipo, token }) => muchos(req, res) || paginaDeVistaPrevia(res, await vistaPreviaDeLink(tipo, token));

/** ¿El link es de nuestro almacenamiento (Supabase del proyecto)? */
export function esDeNuestroAlmacenamiento(url) {
  try {
    return new URL(url).origin === new URL(process.env.SUPABASE_URL || '').origin;
  } catch {
    return false;
  }
}

/** GET /api/public/turnos/:empresa/logo y /api/public/logo/:empresa — el logo del negocio como imagen (para la vista previa y el ícono). */
export const handleLogoPublico = async (req, res, { empresa: slug }) => {
  if (muchos(req, res)) return;
  let w = null;
  if (SLUG.test(slug || '')) {
    const { data } = await supabase.from('workspaces').select('logo_url, suspendida_at, archivada_at').eq('slug', slug).maybeSingle();
    if (data && !data.suspendida_at && !data.archivada_at) w = data;
  }
  const logo = String(w?.logo_url ?? '');
  // 14/10: solo png, jpg y webp (lo mismo que acepta Branding); un svg no se sirve
  const m = logo.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (m) {
    const imagen = Buffer.from(m[2], 'base64');
    res.writeHead(200, { 'Content-Type': m[1], 'Content-Length': imagen.length, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    return res.end(imagen);
  }
  // Auditoría 14/10: solo se redirige a nuestro almacenamiento. Antes iba a
  // cualquier https que cargara el negocio: un link de la propia API que
  // llevaba a cualquier sitio (sirve para engañar a alguien).
  if (/^https:\/\/\S+$/.test(logo) && esDeNuestroAlmacenamiento(logo)) {
    res.writeHead(302, { Location: logo, 'Cache-Control': 'public, max-age=3600' });
    return res.end();
  }
  json(res, 404, { ok: false, error: 'Sin logo' });
};

export const rutasPublicas = [
  ['GET', '/api/public/vista-previa/reservar/:empresa', handleVistaPrevia],
  ['GET', '/api/public/vista-previa/reservar/:empresa/:servicio', handleVistaPrevia],
  ['GET', '/api/public/vista-previa/:tipo/:token', handleVistaPreviaDeLink],
  ['GET', '/api/public/turnos/:empresa/logo', handleLogoPublico],
  ['GET', '/api/public/logo/:empresa', handleLogoPublico],
];
