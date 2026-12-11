// Fotos de las propiedades (inmobiliaria): archivos en el bucket privado
// "medios", carpeta <empresa>/propiedades/<propiedad>/, y la lista de rutas en
// rubro_data.fotos (la primera es la principal). Se muestran con links
// firmados de 1 hora.
//
// Seguridad: rubro_data lo puede escribir la app, así que nunca se firma una
// ruta que no esté en la carpeta de esa empresa y esa propiedad.
import { randomBytes } from 'node:crypto';
import { supabase } from '../db.js';
import { BUCKET, linksFirmados } from './medios.js';

export const MAX_FOTOS = 15;
export const MAX_BYTES = 8 * 1024 * 1024;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const MIMES_FOTO = new Set(Object.keys(EXT));

const carpeta = (ws, id) => `${ws}/propiedades/${id}/`;
const fotosDe = (p) => (Array.isArray(p?.rubro_data?.fotos) ? p.rubro_data.fotos.filter((f) => typeof f === 'string') : []);
/** Rutas válidas de esa propiedad (las demás se ignoran). */
export const fotosPropias = (ws, p) => fotosDe(p).filter((f) => f.startsWith(carpeta(ws, p.id)) && !f.includes('..'));

/** ¿Los primeros bytes son de verdad una imagen JPG, PNG o WebP? */
export function esImagen(buffer, mime) {
  if (mime === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mime === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/webp') return buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP';
  return false;
}

/** Agrega `fotos_urls` (links firmados, en orden) a cada proyecto. */
export async function conFotos(ws, proyectos) {
  const lista = Array.isArray(proyectos) ? proyectos : [proyectos];
  const rutas = lista.flatMap((p) => (p ? fotosPropias(ws, p) : []));
  const links = rutas.length ? await linksFirmados(rutas) : new Map();
  for (const p of lista) {
    if (!p) continue;
    p.fotos_urls = fotosPropias(ws, p)
      .map((ruta) => ({ ruta, url: links.get(ruta) }))
      .filter((f) => f.url);
  }
  return proyectos;
}

/** Sube una foto y la suma al final. Devuelve la lista nueva o null si ya hay muchas. */
export async function agregarFoto({ ws, id, buffer, mime }) {
  const ruta = `${carpeta(ws, id)}${Date.now()}-${randomBytes(6).toString('hex')}.${EXT[mime]}`;
  const { error } = await supabase.storage.from(BUCKET).upload(ruta, buffer, { contentType: mime, upsert: false });
  if (error) throw new Error(`No se pudo guardar la foto: ${error.message}`);
  const { data, error: e2 } = await supabase.rpc('halyon_agregar_foto', { p_proyecto: id, p_ws: ws, p_ruta: ruta, p_max: MAX_FOTOS });
  if (e2 || data == null) {
    await supabase.storage.from(BUCKET).remove([ruta]);
    if (e2) throw new Error(e2.message);
    return null;
  }
  return data;
}

/** Saca una foto de la lista y borra el archivo. false si no era de esa propiedad. */
export async function quitarFoto({ ws, id, ruta }) {
  if (!ruta.startsWith(carpeta(ws, id))) return false;
  const { data, error } = await supabase.rpc('halyon_quitar_foto', { p_proyecto: id, p_ws: ws, p_ruta: ruta });
  if (error) throw new Error(error.message);
  if (data == null) return false;
  await supabase.storage.from(BUCKET).remove([ruta]);
  return true;
}

/**
 * Al guardar rubro_data desde la app, las fotos no se agregan ni se pierden
 * por ahí: solo se acepta otro orden de las mismas (para elegir la principal).
 */
export function fotosAlGuardar(ws, antes, nuevo) {
  const guardadas = fotosDe(antes);
  const pedidas = Array.isArray(nuevo?.fotos) ? nuevo.fotos : null;
  const mismoConjunto = pedidas && pedidas.length === guardadas.length && pedidas.every((f) => guardadas.includes(f));
  const { fotos: _ignorar, ...resto } = nuevo ?? {};
  return guardadas.length || pedidas ? { ...resto, fotos: mismoConjunto ? pedidas : guardadas } : resto;
}
