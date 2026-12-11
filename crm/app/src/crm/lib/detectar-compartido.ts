import { iaTodosApi, type Deteccion } from '@/lib/crm-api';

/**
 * CV-08: "Encontré información nueva" y "Agregar a contactos" miran la misma
 * detección de Pipo. Se pide una sola vez por charla y mensaje, así no se
 * paga la IA dos veces. Sin `clave` (Agregar a contactos) usa la que haya.
 */
const enCurso = new Map<string, { clave: string; p: Promise<Deteccion> }>();

export function detectarCompartido(convId: string, clave?: string): Promise<Deteccion> {
  const e = enCurso.get(convId);
  if (e && (!clave || !e.clave || e.clave === clave)) {
    if (clave && !e.clave) e.clave = clave;
    return e.p;
  }
  const p = iaTodosApi.detectar(convId);
  enCurso.set(convId, { clave: clave ?? '', p });
  p.catch(() => enCurso.delete(convId));
  return p;
}
