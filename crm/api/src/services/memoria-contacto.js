// La memoria de IA de un contacto (PR-2, "Ponerme al día") sale de sus
// charlas. AU-02: quien no ve todas esas charlas no ve la memoria, porque
// podría contar lo de una charla asignada a otra persona.
//  - La memoria guarda de qué charlas salió (memoria.charlas).
//  - Un rol sin Chats no la ve nunca.
//  - Quien ve "solo lo suyo" la ve solo si todas sus charlas son suyas o de
//    nadie. Una memoria vieja (sin la lista de charlas) no la ve: no se sabe
//    de dónde salió.
import { accesosDe } from './accesos.js';
import { ajenosPara } from './permisos.js';

/**
 * Devuelve una función memoria → ¿la puede ver esta persona?
 * accesos: los de la persona, si ya se tienen (para no leerlos dos veces).
 */
export async function filtroDeMemoria(user, accesos = null) {
  const acc = accesos ?? (await accesosDe(user));
  if (acc?.charlas === 'no') return () => false;
  // Auditoría 05/10 (medio 9): sin Embudo, tampoco la memoria que salió con una oportunidad
  const sinEmbudo = acc?.embudo === 'no';
  const conOportunidad = (m) => Array.isArray(m?.oportunidades) && m.oportunidades.length > 0;
  const ajenos = await ajenosPara(user);
  if (!ajenos) return (m) => !(sinEmbudo && conOportunidad(m));
  // Si no se pudo leer qué es de otras personas, se cierra
  if (ajenos.todo) return () => false;
  return (m) => memoriaSinAjenas(m, ajenos.charlas, ajenos.leads) && !(sinEmbudo && conOportunidad(m));
}

/** ¿Esta memoria salió solo de charlas (y oportunidades) que no son de otra persona? */
export function memoriaSinAjenas(memoria, charlasAjenas, leadsAjenos = new Set()) {
  if (!memoria) return false;
  if (!Array.isArray(memoria.charlas) || memoria.previas_sin_registro) return false;
  return memoria.charlas.every((c) => !charlasAjenas.has(c)) && (memoria.oportunidades ?? []).every((l) => !leadsAjenos.has(l));
}

/** El contacto con su memoria, o con memoria null si esta persona no la puede ver. */
export function contactoConMemoria(contacto, ve) {
  if (!contacto || !('memoria' in contacto) || contacto.memoria == null) return contacto;
  return ve(contacto.memoria) ? contacto : { ...contacto, memoria: null };
}
