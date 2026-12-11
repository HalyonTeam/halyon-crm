import type { Aviso } from '@/lib/crm-api';

/** Un aviso de la campana con cuántas veces llegó igual (A8). */
export type AvisoAgrupado = Aviso & { veces: number };

/**
 * A8: la campana junta los avisos repetidos (mismo tipo y mismo título) en
 * uno solo, el más nuevo, con cuántas veces llegó ("×4"). Queda sin leer si
 * alguno de los repetidos no se leyó. Mantiene el orden en que vienen (del
 * más nuevo al más viejo).
 */
export function agruparAvisos(avisos: Aviso[]): AvisoAgrupado[] {
  const grupos = new Map<string, AvisoAgrupado>();
  for (const a of avisos) {
    const clave = `${a.tipo}\u0000${a.titulo}`;
    const g = grupos.get(clave);
    if (!g) {
      grupos.set(clave, { ...a, veces: 1 });
      continue;
    }
    g.veces += 1;
    if (!a.leida_at) g.leida_at = null;
  }
  return [...grupos.values()];
}
