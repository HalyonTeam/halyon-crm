// Archivos de las charlas: bucket privado "medios" de Supabase Storage, con
// links firmados de corta duración. Las notas de voz grabadas en el navegador
// se pasan a OGG/Opus (lo que WhatsApp muestra como nota de voz).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { supabase } from '../db.js';

export const BUCKET = 'medios';
const DURA_LINK_S = 60 * 60;

const EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/amr': 'amr',
  'audio/webm': 'webm',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
  'video/quicktime': 'mov',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/csv': 'csv',
};

/** Tipo de mensaje de WhatsApp según el archivo. */
export function tipoDeMime(mime) {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  return 'document';
}

/** Límites de WhatsApp por tipo. */
export const LIMITE_POR_TIPO = { image: 5 * 1024 * 1024, audio: 16 * 1024 * 1024, video: 16 * 1024 * 1024, document: 100 * 1024 * 1024 };

/** Tipos que se pueden mandar (los demás se rechazan). */
export const MIMES_PERMITIDOS = new Set([
  'image/jpeg', 'image/png', 'image/webp',
  'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'audio/webm',
  'video/mp4', 'video/3gpp',
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain', 'text/csv',
]);

/** Sube un archivo con nombre al azar y devuelve la ruta. */
export async function guardarMedio({ workspaceId, conversacionId, buffer, mime }) {
  const ext = EXT[mime] || 'bin';
  const ruta = `${workspaceId}/${conversacionId || 'suelto'}/${Date.now()}-${randomBytes(8).toString('hex')}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(ruta, buffer, { contentType: mime, upsert: false });
  if (error) throw new Error(`No se pudo guardar el archivo: ${error.message}`);
  return ruta;
}

/** Borra un archivo que ya no se usa (la foto anterior de un producto). Solo dentro de la carpeta de esa empresa. Nunca corta lo que lo llamó. */
export async function borrarMedio(workspaceId, ruta) {
  if (!ruta || !String(ruta).startsWith(`${workspaceId}/`) || String(ruta).includes('..')) return false;
  const { error } = await supabase.storage.from(BUCKET).remove([ruta]);
  if (error) console.warn('[medios] no se pudo borrar:', error.message);
  return !error;
}

/** Links firmados (1 h) para varias rutas de una vez. */
export async function linksFirmados(rutas) {
  const unicas = [...new Set(rutas.filter(Boolean))];
  if (!unicas.length) return new Map();
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(unicas, DURA_LINK_S);
  if (error) {
    console.warn('[medios] no se pudieron firmar links:', error.message);
    return new Map();
  }
  return new Map((data ?? []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
}

// Auditoría 05/10 (medio 6): a lo sumo 2 ffmpeg a la vez; los demás esperan su turno
const FFMPEG_A_LA_VEZ = 2;
let ffmpegCorriendo = 0;
const ffmpegEnEspera = [];
async function turnoDeFfmpeg(fn) {
  if (ffmpegCorriendo >= FFMPEG_A_LA_VEZ) await new Promise((ok) => ffmpegEnEspera.push(ok));
  ffmpegCorriendo++;
  try {
    return await fn();
  } finally {
    ffmpegCorriendo--;
    ffmpegEnEspera.shift()?.();
  }
}

/**
 * Convierte audio (webm/opus o mp4/aac del navegador) a OGG/Opus mono,
 * el formato de las notas de voz de WhatsApp.
 */
export function aNotaDeVoz(buffer) {
  return turnoDeFfmpeg(() => convertirANotaDeVoz(buffer));
}

/** Los formatos de audio que se convierten a nota de voz (los demás, ffmpeg los rechaza). */
export const FORMATOS_DE_AUDIO = 'matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,ogg,mp3,wav,aac,flac,amr,caf';

function convertirANotaDeVoz(buffer) {
  return new Promise((resolve, reject) => {
    const ff = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error',
      // Auditoría 14/10: ffmpeg solo lee lo que le pasamos (nada de abrir otros archivos o
      // direcciones desde una lista de reproducción) y solo formatos de audio
      '-protocol_whitelist', 'pipe',
      '-format_whitelist', FORMATOS_DE_AUDIO,
      '-i', 'pipe:0',
      '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', '-application', 'voip',
      '-f', 'ogg', 'pipe:1',
    ]);
    const out = [];
    let err = '';
    const t = setTimeout(() => {
      ff.kill('SIGKILL');
      reject(new Error('La conversión del audio tardó demasiado'));
    }, 60_000);
    ff.stdout.on('data', (c) => out.push(c));
    ff.stderr.on('data', (c) => { err += c; });
    ff.on('error', (e) => {
      clearTimeout(t);
      reject(new Error(`ffmpeg no está disponible: ${e.message}`));
    });
    ff.on('close', (code) => {
      clearTimeout(t);
      if (code === 0 && out.length) resolve(Buffer.concat(out));
      else reject(new Error(`No se pudo convertir el audio: ${err.slice(0, 200)}`));
    });
    ff.stdin.on('error', () => {});
    ff.stdin.end(buffer);
  });
}

/** Borra todos los archivos de una empresa en el bucket (al eliminarla, P8). Devuelve cuántos borró. */
export async function borrarMediosDeEmpresa(workspaceId) {
  const rutas = [];
  const recorrer = async (prefijo) => {
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await supabase.storage.from(BUCKET).list(prefijo, { limit: 1000, offset: desde });
      if (error) throw new Error(`No se pudieron listar los archivos: ${error.message}`);
      for (const it of data ?? []) {
        const ruta = `${prefijo}/${it.name}`;
        if (it.id) rutas.push(ruta);
        else await recorrer(ruta);
      }
      if ((data ?? []).length < 1000) return;
    }
  };
  await recorrer(workspaceId);
  for (let i = 0; i < rutas.length; i += 500) {
    const { error } = await supabase.storage.from(BUCKET).remove(rutas.slice(i, i + 500));
    if (error) throw new Error(`No se pudieron borrar los archivos: ${error.message}`);
  }
  return rutas.length;
}
