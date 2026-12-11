/**
 * Estado de lo que se guarda solo (EXP-04): los campos de las fichas se
 * guardan al salir, y hay que ver si se guardó o si falló. Puede haber varios
 * guardados a la vez (uno por campo): mientras quede alguno, "Guardando…";
 * si alguno falló, queda el error a la vista (con Reintentar) hasta que ese
 * mismo campo se guarde bien.
 */
export type EstadoGuardado =
  | { tipo: 'quieto' }
  | { tipo: 'guardando' }
  | { tipo: 'guardado' }
  | { tipo: 'error'; mensaje: string; reintentar: () => void };

export function crearGuardado(avisar: (e: EstadoGuardado) => void) {
  let enCurso = 0;
  const errores = new Map<
    string,
    { mensaje: string; reintentar: () => void }
  >();

  const informar = () => {
    if (enCurso > 0) return avisar({ tipo: 'guardando' });
    const [primero] = errores.values();
    if (primero) return avisar({ tipo: 'error', ...primero });
    avisar({ tipo: 'guardado' });
  };

  /** Guarda con `fn`; `clave` identifica el campo (para saber qué falló). */
  async function guardar<T>(
    clave: string,
    fn: () => Promise<T>,
  ): Promise<T | undefined> {
    enCurso++;
    informar();
    try {
      const r = await fn();
      errores.delete(clave);
      return r;
    } catch (e) {
      errores.set(clave, {
        mensaje: (e as Error)?.message || 'No se pudo guardar',
        reintentar: () => void guardar(clave, fn),
      });
      return undefined;
    } finally {
      enCurso--;
      informar();
    }
  }
  return guardar;
}
