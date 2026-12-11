import { createClient } from '@supabase/supabase-js';

// Node 20 no tiene WebSocket nativo; el cliente de Supabase lo pide al crearse.
import { WebSocket } from 'ws';
if (!globalThis.WebSocket) globalThis.WebSocket = WebSocket;


/**
 * 14/10 (prueba de carga): con muchos pedidos a la vez, Supabase a veces corta
 * la conexión HTTP/2 (GOAWAY) y el pedido falla con "fetch failed" sin haber
 * llegado. Las lecturas (GET y HEAD) se reintentan una vez; las escrituras no,
 * porque podrían haberse hecho.
 */
export async function fetchConReintento(url, opciones = {}, pedir = fetch) {
  try {
    return await pedir(url, opciones);
  } catch (err) {
    const metodo = String(opciones.method ?? 'GET').toUpperCase();
    if ((metodo !== 'GET' && metodo !== 'HEAD') || opciones.signal?.aborted) throw err;
    await new Promise((r) => setTimeout(r, 50));
    return pedir(url, opciones);
  }
}

export const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY,
  { global: { fetch: (url, opciones) => fetchConReintento(url, opciones) } },
);

/**
 * Una lectura que no puede fallar en silencio: si la base no contesta, se
 * corta con error en vez de devolver una lista vacía. Una agenda o un salón
 * "vacíos" por un corte se leen como "todo libre".
 */
export async function leer(consulta, que = 'los datos') {
  const { data, error } = await consulta;
  // El motivo puede ser una página entera (un corte del proveedor): se guarda corto
  if (error) throw new Error(`No se pudo leer ${que}: ${String(error.message ?? error).replace(/\s+/g, ' ').slice(0, 160)}`);
  return data ?? [];
}

