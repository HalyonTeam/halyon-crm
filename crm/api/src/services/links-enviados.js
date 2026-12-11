// CV-165 (11/10): los links que salen desde una charla llevan un código corto
// (?e=…). Cuando el cliente abre la página pública, se anota: la primera vez,
// la última y cuántas veces. En el chat, debajo de la burbuja, se ve
// "Abrió el link · hace 5 min".
import { randomBytes } from 'node:crypto';
import { supabase } from '../db.js';

const LETRAS = 'abcdefghijkmnpqrstuvwxyz23456789';
/** Un código de 8 letras y números (sin los que se confunden: l, o, 0, 1). */
export const codigoNuevo = () => [...randomBytes(8)].map((b) => LETRAS[b % LETRAS.length]).join('');

/** Arma el código para un link que sale desde esta charla. Si algo falla, el link sale igual (sin código). */
export async function codigoParaCharla({ ws, conversacionId, tipo, refId }) {
  if (!conversacionId) return null;
  const { data: c } = await supabase.from('conversaciones').select('id').eq('id', conversacionId).eq('workspace_id', ws).maybeSingle();
  if (!c) return null;
  const codigo = codigoNuevo();
  const { error } = await supabase.from('links_enviados').insert({ codigo, workspace_id: ws, conversacion_id: c.id, tipo, ref_id: refId ?? null });
  if (error) {
    console.warn('[links] no se pudo anotar:', error.message);
    return null;
  }
  return codigo;
}

/** Agrega el código al link (?e=… o &e=…). */
export const conCodigo = (link, codigo) => (codigo ? `${link}${link.includes('?') ? '&' : '?'}e=${codigo}` : link);

/**
 * Se abrió la página pública con un código: se anota. La misma persona
 * recargando la página no suma: dentro de los 10 minutos cuenta como una vez.
 */
export async function anotarApertura({ codigo, tipo, refId, ahora = new Date() }) {
  if (!codigo || !/^[a-z0-9]{6,16}$/.test(codigo)) return false;
  const { data: l } = await supabase.from('links_enviados').select('codigo, tipo, ref_id, abierto_at, ultima_at, veces').eq('codigo', codigo).maybeSingle();
  if (!l || l.tipo !== tipo || (refId && l.ref_id && l.ref_id !== refId)) return false;
  if (l.ultima_at && ahora.getTime() - new Date(l.ultima_at).getTime() < 10 * 60_000) return false;
  const { error } = await supabase
    .from('links_enviados')
    .update({ abierto_at: l.abierto_at ?? ahora.toISOString(), ultima_at: ahora.toISOString(), veces: (l.veces ?? 0) + 1 })
    .eq('codigo', codigo);
  if (error) console.warn('[links] no se pudo anotar la apertura:', error.message);
  return !error;
}

/** Los links de una charla con sus aperturas (para mostrarlos debajo de cada burbuja). */
export async function linksDeLaCharla(ws, conversacionId) {
  const { data } = await supabase.from('links_enviados').select('codigo, tipo, creado_at, abierto_at, ultima_at, veces').eq('workspace_id', ws).eq('conversacion_id', conversacionId).order('creado_at', { ascending: false }).limit(200);
  return data ?? [];
}

/**
 * CV-165 (proyectos): el link para el cliente se copia a mano, sin charla.
 * Lleva un código propio (se reusa el último que nadie abrió todavía), así
 * cuenta solo cuando lo abre quien lo recibió (no el equipo mirando el link
 * desde la app). Devuelve el código y las aperturas de todos sus links.
 */
export async function codigoParaCompartir({ ws, tipo, refId }) {
  const { data: libres } = await supabase.from('links_enviados').select('codigo').eq('workspace_id', ws).eq('tipo', tipo).eq('ref_id', refId).is('conversacion_id', null).is('abierto_at', null).order('creado_at', { ascending: false }).limit(1);
  if (libres?.[0]) return libres[0].codigo;
  const codigo = codigoNuevo();
  const { error } = await supabase.from('links_enviados').insert({ codigo, workspace_id: ws, conversacion_id: null, tipo, ref_id: refId });
  if (error) {
    console.warn('[links] no se pudo anotar:', error.message);
    return null;
  }
  return codigo;
}

/** Cuándo lo abrieron por última vez y cuántas veces (sumando todos sus links). */
export async function aperturasDe({ ws, tipo, refId }) {
  const { data } = await supabase.from('links_enviados').select('abierto_at, ultima_at, veces').eq('workspace_id', ws).eq('tipo', tipo).eq('ref_id', refId).not('abierto_at', 'is', null);
  if (!data?.length) return null;
  const ultima = data.map((l) => l.ultima_at ?? l.abierto_at).sort().at(-1);
  return { ultima_at: ultima, veces: data.reduce((n, l) => n + (l.veces ?? 0), 0) };
}
