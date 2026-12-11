// Lo que comparten los demos para mostrar a clientes (05/10, Maxi): ids fijos,
// fechas relativas a hoy en hora de Argentina, insertar en tandas, las
// cuentas de prueba (no mandan nada afuera) y las charlas.
//
// Cada demo es una empresa marcada demo (config.demo = true), con ids fijos
// para que "volver a cero" la deje siempre igual: misma dirección, mismas
// propiedades y los mismos links.
import { readFile } from 'node:fs/promises';
import { supabase } from '../db.js';
import { BUCKET } from '../services/medios.js';

export const OFFSET_H = 3; // Argentina, UTC-3

/** Id fijo de la cosa `k` del demo `n` (n: 10 a 99). */
export const idDemo = (n, k = 0) => `de0000${String(n).padStart(2, '0')}-0000-4000-8000-${String(k).padStart(12, '0')}`;
/**
 * Id fijo de una propiedad (o producto) del demo: el link público usa los
 * primeros 8 caracteres del id, así que acá cambian con cada una.
 */
export const idPublico = (n, k) => `b${String(n).padStart(2, '0')}${String(k).padStart(5, '0')}-d3a0-4000-8000-${String(n * 1000 + k).padStart(12, '0')}`;

/** Día de hoy en Argentina + n días, a las hh:mm (hora de Argentina) → ISO. */
export function a(n, hhmm = '10:00') {
  const ar = new Date(Date.now() - OFFSET_H * 3_600_000);
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), ar.getUTCDate() + n, h + OFFSET_H, m)).toISOString();
}
/** Hace `min` minutos → ISO. */
export const hace = (min) => new Date(Date.now() - min * 60_000).toISOString();
/** Hace `d` días → ISO. */
export const haceDias = (d) => hace(d * 24 * 60);
export const mas = (iso, min) => new Date(new Date(iso).getTime() + min * 60_000).toISOString();
/** Día de la semana (0 = domingo) de hoy + n, en Argentina. */
export const diaSemana = (n) => new Date(Date.now() - OFFSET_H * 3_600_000 + n * 86_400_000).getUTCDay();
/** Cuántos días faltan para el próximo `dow` (1 a 7, nunca hoy). */
export const hasta = (dow) => (dow - diaSemana(0) + 7) % 7 || 7;
/** El próximo día hábil desde hoy + n (si cae domingo, el lunes). */
export const habil = (n) => (diaSemana(n) === 0 ? n + 1 : n);

/** Inserta filas en tandas; corta con un error claro si algo falla. */
export async function insertar(tabla, filas) {
  for (let i = 0; i < filas.length; i += 200) {
    const { error } = await supabase.from(tabla).insert(filas.slice(i, i + 200));
    if (error) throw new Error(`Demo, ${tabla}: ${error.message}`);
  }
}

const ARCHIVOS = new URL('./archivos/', import.meta.url);
/** Lee un archivo del demo (logos, fotos). */
export const archivo = (ruta) => readFile(new URL(ruta, ARCHIVOS));

/** Sube un archivo del demo a Storage (pisa si ya estaba). Devuelve la ruta. */
export async function subir(rutaLocal, destino, mime = 'image/jpeg') {
  const { error } = await supabase.storage.from(BUCKET).upload(destino, await archivo(rutaLocal), { contentType: mime, upsert: true });
  if (error) throw new Error(`Demo, archivo ${rutaLocal}: ${error.message}`);
  return destino;
}

/** El logo como data URL (workspaces.logo_url acepta hasta 300 KB). */
export async function logoDataUrl(nombre) {
  return `data:image/jpeg;base64,${(await archivo(`logos/${nombre}`)).toString('base64')}`;
}

/**
 * Las dos cuentas de prueba del demo (proveedor `simulado` y datos.prueba): se
 * ven como un WhatsApp y un Instagram de verdad, pero lo que se "manda" no
 * sale a ningún lado (canales/prueba.js) y se puede hablar como el cliente.
 */
export function cuentasDePrueba(n, ws, { nombre, numero, usuarioIg }) {
  return {
    whatsapp: { id: idDemo(n, 400), workspace_id: ws, canal: 'whatsapp', nombre: `WhatsApp ${nombre}`, clave: 'prueba:whatsapp', proveedor: 'simulado', estado: 'conectada', datos: { prueba: true, nombre_visible: nombre, numero }, conectada_at: haceDias(40) },
    instagram: { id: idDemo(n, 401), workspace_id: ws, canal: 'instagram', nombre: `@${usuarioIg}`, clave: 'prueba:instagram', proveedor: 'simulado', estado: 'conectada', datos: { prueba: true, nombre_visible: nombre, usuario: usuarioIg }, conectada_at: haceDias(40) },
  };
}

/**
 * Los mensajes de una charla, en orden. Cada mensaje: [hace minutos, 'in' | 'bot' | miembroId, texto].
 * La charla la arma la base (disparador de mensajes); la referencia del
 * contacto es el teléfono o `ig:usuario`.
 */
export function mensajesDeCharla({ n, ws, cuenta, ref, contactoId, perfil, mensajes, base }) {
  return mensajes.map(([min, quien, texto], k) => {
    const entra = quien === 'in';
    return {
      id: idDemo(n, base + k),
      workspace_id: ws,
      channel: cuenta.canal,
      direction: entra ? 'inbound' : 'outbound',
      waba_phone: cuenta.clave,
      contact_phone: ref,
      contact_id: contactoId,
      external_id: `demo-${n}-${base + k}`,
      type: 'text',
      body: texto,
      status: entra ? 'received' : 'read',
      sent_by: entra ? null : quien === 'bot' ? 'bot' : `miembro:${quien}`,
      sent_at: hace(min),
      created_at: hace(min),
      raw: { prueba: true, ...(entra ? { perfil } : {}) },
    };
  });
}

/** Números al azar pero siempre los mismos (para que cada demo quede igual al volver a cero). */
export function azar(semilla) {
  let t = semilla;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
