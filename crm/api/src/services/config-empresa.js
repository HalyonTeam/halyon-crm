// La configuración de la empresa (workspaces.config) junta muchas cosas:
// roles, turnos, fidelización, bot, embudo, plan… Cada pantalla lee todo,
// cambia lo suyo y guarda. Para que dos guardados a la vez no se pisen, acá se
// guarda SOLO lo que cambió, sobre lo que hay en la base en ese momento
// (función halyon_config_cambiar, migración 0041).
import { supabase } from '../db.js';

const esGrupo = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const TRAEN_PLANTILLAS = new Set(['pedidos', 'fidelidad', 'turnos']);
const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Qué cambió entre la configuración que se leyó (antes) y la que se quiere
 * guardar (despues), mirando hasta dos niveles: "equipo.permisos" y
 * "equipo.roles_personalizados" son cambios distintos y no se pisan.
 * Devuelve [{ ruta: [..], valor } | { ruta: [..], quitar: true }].
 */
export function cambiosEntre(antes, despues) {
  const a = esGrupo(antes) ? antes : {};
  const d = esGrupo(despues) ? despues : {};
  const cambios = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(d)])) {
    if (d[k] === undefined) {
      if (a[k] !== undefined) cambios.push({ ruta: [k], quitar: true });
      continue;
    }
    if (igual(a[k], d[k])) continue;
    if (!esGrupo(a[k]) || !esGrupo(d[k])) {
      cambios.push({ ruta: [k], valor: d[k] });
      continue;
    }
    for (const s of new Set([...Object.keys(a[k]), ...Object.keys(d[k])])) {
      if (d[k][s] === undefined) {
        if (a[k][s] !== undefined) cambios.push({ ruta: [k, s], quitar: true });
      } else if (!igual(a[k][s], d[k][s])) cambios.push({ ruta: [k, s], valor: d[k][s] });
    }
  }
  return cambios;
}

/**
 * Guarda los cambios de la configuración sin pisar lo que otro guardó a la
 * vez. antes: la configuración tal como se leyó; despues: como se quiere
 * dejar. Devuelve { data, error } (data: la configuración como quedó en la
 * base), igual que el cliente de la base.
 */
export async function guardarConfig(ws, antes, despues) {
  const cambios = cambiosEntre(antes, despues);
  if (!cambios.length) return { data: esGrupo(despues) ? despues : {}, error: null };
  const { data, error } = await supabase.rpc('halyon_config_cambiar', { p_ws: ws, p_cambios: cambios });
  // 13/10: si prendió algo que trae plantillas de WhatsApp (Pedidos, Fidelización, tipo de negocio), se piden ya
  if (!error && cambios.some((c) => TRAEN_PLANTILLAS.has(c.ruta[0]))) {
    import('./plantillas-whatsapp.js')
      .then((m) => m.alCambiarConfig(ws, antes, data))
      .catch((err) => console.warn('[plantillas] al cambiar la configuración:', err.message));
  }
  return { data: error ? null : data, error };
}
