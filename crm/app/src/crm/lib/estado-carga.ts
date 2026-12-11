/**
 * Qué mostrar mientras se trae una lista (AU-56): un error de conexión no
 * puede verse como "está todo al día" ni como "no hay nada". Si falló y no hay
 * nada para mostrar, se dice que falló.
 */
export type EstadoCarga = 'cargando' | 'fallo' | 'vacio' | 'lista';

export function estadoDeCarga({ cargando, fallo, cantidad }: { cargando: boolean; fallo: boolean; cantidad: number }): EstadoCarga {
  if (cantidad > 0) return 'lista';
  if (cargando) return 'cargando';
  return fallo ? 'fallo' : 'vacio';
}
