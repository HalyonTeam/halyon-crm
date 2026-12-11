import { json } from '../lib/http.js';
import { dentroDelLimite } from '../lib/limite.js';
import { traerSeguro, UrlNoPermitida } from '../lib/red-segura.js';


// ─── Unfurl de URLs externas (Sprint 103, Maxi 2026-05-21) ────────────────
//
// Scrappea HTML de cualquier URL pública y devuelve metadata: og:image,
// og:title, og:description, precio (regex). Pensado para que el usuario
// pegue links de portales (Argenprop / Zonaprop / Inmuebles24 / Meli /
// internacional) y vea preview embebido en el proyecto inmobiliario.
//
// Cache module-level simple (15 min) para evitar martillar a los sites.

export const _unfurlCache = new Map();

export const UNFURL_TTL_MS = 15 * 60 * 1000;


// Auditoría 14/10: antes eran expresiones regulares sobre toda la página, y una
// página armada a propósito (miles de "<meta" sin cerrar) trababa la API varios
// minutos. Ahora se recorre una vez: cada etiqueta, como mucho 4000 caracteres.
function metasDe(html) {
  const out = [];
  const inicio = /<meta\b/gi;
  let m;
  while ((m = inicio.exec(html)) !== null) {
    const fin = html.indexOf('>', m.index);
    if (fin === -1) break;
    const tag = html.slice(m.index, Math.min(fin, m.index + 4000));
    const attrs = {};
    for (const a of tag.matchAll(/(?<![\w:-])([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1].toLowerCase()] ??= a[2] ?? a[3];
    out.push(attrs);
    inicio.lastIndex = fin + 1;
  }
  return out;
}

/** Soporta <meta property="og:..." content="X"> y name="...", en cualquier orden. */
export function _extractMeta(html, prop) {
  const p = prop.toLowerCase();
  const m = metasDe(html).find((a) => String(a.property ?? a.name ?? '').toLowerCase() === p && a.content != null);
  return m ? m.content : null;
}


export function _extractTitle(html) {
  const abre = /<title\b[^>]{0,200}>/i.exec(html);
  if (!abre) return null;
  const desde = abre.index + abre[0].length;
  const resto = html.slice(desde, desde + 2000);
  const cierra = resto.search(/<\/title>/i);
  const texto = (cierra === -1 ? '' : resto.slice(0, cierra)).trim();
  return texto && !texto.includes('<') ? texto : null;
}


export function _extractPrice(html) {
  // Heurística simple: buscar el primer "USD XXX.XXX" o "$ XXX.XXX" en
  // chunks razonables. Cubre la mayoría de portales LATAM.
  const candidates = [
    /(?:USD|US\$|U\$S)\s*[\d.,]{4,15}/i,
    /\$\s*[\d.,]{4,15}/,
    /€\s*[\d.,]{4,15}/,
    /R\$\s*[\d.,]{4,15}/,
  ];
  for (const re of candidates) {
    const m = html.match(re);
    if (m) return m[0].trim();
  }
  return null;
}


export const handleUnfurl = async (_req, res, _params, url, user) => {
  const target = url.searchParams.get('url');
  if (!target || !/^https?:\/\//i.test(target) || target.length > 2000) {
    return json(res, 400, { ok: false, error: 'Pegá un link que empiece con http:// o https://' });
  }
  if (!dentroDelLimite(`unfurl:${user.uid}`, 30, 10 * 60_000)) {
    return json(res, 429, { ok: false, error: 'Pediste muchas vistas previas seguidas. Esperá unos minutos.' });
  }

  const now = Date.now();
  const cached = _unfurlCache.get(target);
  if (cached && now - cached.at < UNFURL_TTL_MS) {
    return json(res, 200, { ok: true, preview: cached.preview, cached: true });
  }

  try {
    const r = await traerSeguro(target, {
      encabezados: { 'User-Agent': 'Mozilla/5.0 (compatible; HalyonCRM-Vista/1.0)', Accept: 'text/html,application/xhtml+xml' },
    });
    if (r.status < 200 || r.status >= 300) return json(res, 502, { ok: false, error: `El sitio respondió ${r.status}` });
    if (!/html/i.test(r.tipo)) return json(res, 422, { ok: false, error: 'Ese link no es una página' });
    const html = r.cuerpo;
    const limpio = (v) => (v ? String(v).slice(0, 500) : null);
    const imagen = _extractMeta(html, 'og:image');
    const preview = {
      url: target,
      finalUrl: r.url,
      title: limpio(_extractMeta(html, 'og:title') || _extractTitle(html)),
      description: limpio(_extractMeta(html, 'og:description') || _extractMeta(html, 'description')),
      image: imagen && /^https:\/\//i.test(imagen) ? limpio(imagen) : null,
      siteName: limpio(_extractMeta(html, 'og:site_name')),
      price: _extractPrice(html),
    };
    if (_unfurlCache.size > 500) _unfurlCache.clear();
    _unfurlCache.set(target, { preview, at: now });
    json(res, 200, { ok: true, preview, cached: false });
  } catch (err) {
    if (err instanceof UrlNoPermitida) return json(res, 400, { ok: false, error: err.message });
    json(res, 502, { ok: false, error: err.code === 'TIMEOUT' ? 'El sitio tardó demasiado' : 'No se pudo abrir el link' });
  }
};


export const rutas = [
  ['GET', '/api/unfurl', handleUnfurl],
];
