/**
 * El saludo chico de Pipo en el celular (UI1, Bloque 17): se ve las primeras
 * veces (hasta 3 sesiones) y nunca más después de que la persona lo abre. Se
 * cuenta una vez por pestaña. Comparte "ya lo conoce" con la leyenda del botón
 * de la compu. Si el navegador no deja guardar, no saluda (mejor callado que
 * insistente).
 */
export const CLAVE_CONOCIDO = 'halyon:pipo-conocido';
const CLAVE_VECES = 'halyon:pipo-saludos';
const CLAVE_SESION = 'halyon:pipo-saludo-sesion';
export const MAXIMO_SALUDOS = 3;

type Almacen = Pick<Storage, 'getItem' | 'setItem'>;
const local = (): Almacen | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
const sesion = (): Almacen | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

/** ¿Saluda ahora? Si sí, cuenta esta vez (una por pestaña). */
export function saludoDePipo(l: Almacen | null = local(), s: Almacen | null = sesion()): boolean {
  try {
    if (!l || l.getItem(CLAVE_CONOCIDO) === '1') return false;
    if (s?.getItem(CLAVE_SESION) === '1') return true;
    const veces = Number(l.getItem(CLAVE_VECES)) || 0;
    if (veces >= MAXIMO_SALUDOS) return false;
    l.setItem(CLAVE_VECES, String(veces + 1));
    s?.setItem(CLAVE_SESION, '1');
    return true;
  } catch {
    return false;
  }
}

/** La persona ya abrió a Pipo: no saluda más. */
export function conocerSaludoDePipo(l: Almacen | null = local()) {
  try {
    l?.setItem(CLAVE_CONOCIDO, '1');
  } catch {
    /* sin almacenamiento */
  }
}
