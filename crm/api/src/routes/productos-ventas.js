// Productos dentro de Ventas (V1, Bloque 11): la foto subida, el link público
// del producto (/producto/<token>) y el texto listo para mandarlo por el chat.
// Las rutas viejas del catálogo siguen en products.js.
import { puedeEscribir, wsId } from '../auth.js';
import { PAGINAS_URL } from '../config.js';
import { supabase } from '../db.js';
import { json, leerCrudo } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { borrarMedio, guardarMedio, linksFirmados } from '../services/medios.js';
import { cuentaWhatsapp } from '../services/plantillas-whatsapp.js';
import { monedaValida, textoPrecio } from '../lib/monedas.js';
import { anotarApertura, codigoParaCharla, conCodigo } from '../services/links-enviados.js';

const FOTOS = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FOTO = 5 * 1024 * 1024;

/** ¿El archivo es de verdad esa imagen? Se miran sus primeros bytes, no solo lo que dice el pedido. */
export function esEsaImagen(buffer, mime) {
  if (!buffer || buffer.length < 12) return false;
  const h = buffer.subarray(0, 12);
  if (mime === 'image/jpeg') return h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff;
  if (mime === 'image/png') return h.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/webp') return h.subarray(0, 4).toString('latin1') === 'RIFF' && h.subarray(8, 12).toString('latin1') === 'WEBP';
  return false;
}

/** Precio para mostrar: "$ 45.000", "USD 120" (o la moneda que sea), o "a consultar". */
export function precioTexto(p) {
  if (p.precio === null || p.precio === undefined || Number(p.precio) <= 0) return 'a consultar';
  return textoPrecio(p.precio, p.moneda);
}

/** El link público del producto. */
export const linkDeProducto = (p) => `${PAGINAS_URL}/producto/${p.share_token}`;

/** Completa los productos con el link firmado de la foto subida (si la hay). */
export async function conFotos(productos) {
  const rutas = productos.map((p) => p.image_path).filter(Boolean);
  const links = await linksFirmados(rutas);
  return productos.map((p) => ({ ...p, image_url: p.image_path ? (links.get(p.image_path) ?? null) : p.image_url }));
}

/** POST /api/products/:id/foto — el cuerpo es la imagen (jpg, png o webp, hasta 5 MB). */
export const handleFotoProducto = async (req, res, { id }, _url, user) => {
  if (!puedeEscribir(user, res)) return;
  const ws = wsId(user);
  const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!FOTOS.has(mime)) return json(res, 415, { ok: false, error: 'La foto tiene que ser JPG, PNG o WebP' });
  const { data: p } = await supabase.from('products').select('id, image_path').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  if (!p) return json(res, 404, { ok: false, error: 'Producto no encontrado' });
  const buffer = await leerCrudo(req, MAX_FOTO);
  if (!buffer.length) return json(res, 400, { ok: false, error: 'La foto está vacía' });
  if (!esEsaImagen(buffer, mime)) return json(res, 415, { ok: false, error: 'El archivo no es una foto JPG, PNG o WebP' });
  const ruta = await guardarMedio({ workspaceId: ws, conversacionId: 'productos', buffer, mime });
  const { data, error } = await supabase.from('products').update({ image_path: ruta, updated_at: new Date().toISOString() }).eq('id', id).eq('workspace_id', ws).select('*, category:product_categories(id, name, color)').single();
  if (error) return json(res, 500, { ok: false, error: 'No se pudo guardar la foto' });
  // La foto anterior ya no se usa: se borra para no juntar archivos sueltos
  if (p.image_path && p.image_path !== ruta) await borrarMedio(ws, p.image_path);
  json(res, 200, { ok: true, product: (await conFotos([data]))[0] });
};

/** GET /api/products/:id/para-el-chat — texto con nombre, precio, descripción y link, más la foto (link firmado). */
export const handleProductoParaElChat = async (_req, res, { id }, url, user) => {
  const ws = wsId(user);
  const { data: p } = await supabase.from('products').select('*').eq('id', id).eq('workspace_id', ws).is('deleted_at', null).maybeSingle();
  if (!p) return json(res, 404, { ok: false, error: 'Producto no encontrado' });
  const [conFoto] = await conFotos([p]);
  // CV-165: desde una charla, el link lleva su código para saber si lo abrió
  const codigo = await codigoParaCharla({ ws, conversacionId: url?.searchParams?.get('conversacion') || null, tipo: 'producto', refId: p.id }).catch(() => null);
  const link = conCodigo(linkDeProducto(p), codigo);
  const texto = [`${p.name} · ${precioTexto(p)}`, p.description?.trim() || null, p.stock !== null && p.stock <= 0 ? (p.kind === 'fisico' ? 'Por ahora sin stock: avisame si querés que te reserve uno.' : 'Por ahora no hay disponibles: avisame si querés que te avise cuando haya.') : null, link].filter(Boolean).join('\n');
  json(res, 200, { ok: true, texto, link, foto: conFoto.image_url ?? null });
};

/**
 * GET /api/public/productos/:token — la página pública del producto (sin
 * login): nombre, foto, precio, descripción, si hay stock y el WhatsApp de la
 * empresa para consultar. Solo productos activos.
 */
export const handleProductoPublico = async (req, res, { token }, url) => {
  if (!dentroDelLimite(`pub-producto:${ipParaLimite(req)}`, 120, 10 * 60_000)) return json(res, 429, { ok: false, error: 'Muchos pedidos seguidos. Esperá unos minutos.' });
  if (!token || !/^[a-f0-9]{32}$/.test(token)) return json(res, 404, { ok: false, error: 'Ese link no existe' });
  const { data: p } = await supabase.from('products').select('id, workspace_id, name, description, precio, moneda, kind, stock, image_url, image_path, active').eq('share_token', token).is('deleted_at', null).maybeSingle();
  if (!p || !p.active) return json(res, 404, { ok: false, error: 'Ese producto ya no está disponible' });
  const [{ data: w }, [conFoto], cuenta] = await Promise.all([
    supabase.from('workspaces').select('name, commercial_name, logo_url, brand_color, suspendida_at, archivada_at').eq('id', p.workspace_id).maybeSingle(),
    conFotos([p]),
    cuentaWhatsapp(p.workspace_id).catch(() => null),
  ]);
  if (!w || w.suspendida_at || w.archivada_at) return json(res, 404, { ok: false, error: 'Ese producto ya no está disponible' });
  const numero = cuenta?.datos?.numero ? String(cuenta.datos.numero).replace(/\D/g, '') : null;
  // CV-165: si vino de un link mandado desde una charla, se anota que lo abrió
  const codigo = url?.searchParams?.get('e');
  if (codigo) anotarApertura({ codigo, tipo: 'producto', refId: p.id }).catch(() => {});
  json(res, 200, {
    ok: true,
    producto: {
      nombre: p.name,
      descripcion: p.description,
      precio: p.precio === null ? null : Number(p.precio),
      moneda: monedaValida(p.moneda),
      foto: conFoto.image_url ?? null,
      // Maxi (11/10): el stock (o los cupos) vale para los tres tipos, no solo los físicos
      hay_stock: p.stock !== null ? p.stock > 0 : null,
      empresa: { nombre: w.commercial_name || w.name, logo: w.logo_url, color: w.brand_color, whatsapp: numero },
    },
  });
};

export const rutas = [
  ['POST', '/api/products/:id/foto', handleFotoProducto],
  ['GET', '/api/products/:id/para-el-chat', handleProductoParaElChat],
];

export const rutasPublicas = [['GET', '/api/public/productos/:token', handleProductoPublico]];
