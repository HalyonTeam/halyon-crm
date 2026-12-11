// La foto de cada servicio (10/10): un archivo en el bucket privado "medios",
// carpeta <empresa>/servicios/<servicio>/, con la ruta en services.foto_path.
// Se muestra con links firmados de 1 hora (en la configuración y en la página
// pública). Nunca se firma una ruta fuera de la carpeta de esa empresa y ese servicio.
import { randomBytes } from 'node:crypto';
import { supabase } from '../db.js';
import { BUCKET, linksFirmados } from './medios.js';

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const carpeta = (ws, id) => `${ws}/servicios/${id}/`;
/** La ruta de la foto, solo si es de esa empresa y ese servicio. */
const rutaPropia = (ws, s) => (typeof s?.foto_path === 'string' && s.foto_path.startsWith(carpeta(ws, s.id)) && !s.foto_path.includes('..') ? s.foto_path : null);

/** Agrega `foto_url` (link firmado o null) a cada servicio. */
export async function conFotoServicio(ws, servicios) {
  const lista = servicios ?? [];
  const links = await linksFirmados(lista.map((s) => rutaPropia(ws, s)).filter(Boolean));
  return lista.map((s) => {
    const ruta = rutaPropia(ws, s);
    return { ...s, foto_url: ruta ? (links.get(ruta) ?? null) : null };
  });
}

/** Sube la foto nueva, la deja en el servicio y borra la anterior. */
export async function cambiarFotoServicio({ ws, servicio, buffer, mime }) {
  const ruta = `${carpeta(ws, servicio.id)}${Date.now()}-${randomBytes(6).toString('hex')}.${EXT[mime]}`;
  const { error } = await supabase.storage.from(BUCKET).upload(ruta, buffer, { contentType: mime, upsert: false });
  if (error) throw new Error(`No se pudo guardar la foto: ${error.message}`);
  const { error: e2 } = await supabase.from('services').update({ foto_path: ruta, updated_at: new Date().toISOString() }).eq('id', servicio.id).eq('workspace_id', ws);
  if (e2) {
    await supabase.storage.from(BUCKET).remove([ruta]);
    throw new Error(e2.message);
  }
  const vieja = rutaPropia(ws, servicio);
  if (vieja) await supabase.storage.from(BUCKET).remove([vieja]);
  return ruta;
}

/** Saca la foto del servicio y borra el archivo. */
export async function quitarFotoServicio({ ws, servicio }) {
  const { error } = await supabase.from('services').update({ foto_path: null, updated_at: new Date().toISOString() }).eq('id', servicio.id).eq('workspace_id', ws);
  if (error) throw new Error(error.message);
  const vieja = rutaPropia(ws, servicio);
  if (vieja) await supabase.storage.from(BUCKET).remove([vieja]);
}
