/**
 * 14/10 (Maxi): la hora del negocio en las páginas públicas (sacar turno, reservar, ver tu
 * turno). El cliente puede abrirlas desde otro país: las horas se muestran en la del negocio.
 * La API manda la zona en cada respuesta (encabezado x-halyon-zona); sin ella, Argentina.
 */
let zona = 'America/Argentina/Buenos_Aires';

/** La guarda la llamada a la API pública al recibir la respuesta. */
export function fijarZonaNegocio(z: string | null | undefined) {
  if (!z) return;
  try {
    new Intl.DateTimeFormat('es-AR', { timeZone: z });
    zona = z;
  } catch {
    /* una zona que el navegador no conoce: queda la de antes */
  }
}

export const zonaNegocio = () => zona;

const cache = new Map<string, Intl.DateTimeFormat>();
/** Un formato de fecha en la zona del negocio (mismo uso que Intl.DateTimeFormat: `.format(fecha)`). */
export function formatoNegocio(locale: string, opciones: Intl.DateTimeFormatOptions) {
  return {
    format: (d: Date | number) => {
      const clave = `${zona}|${locale}|${JSON.stringify(opciones)}`;
      let f = cache.get(clave);
      if (!f) {
        f = new Intl.DateTimeFormat(locale, { ...opciones, timeZone: zona });
        cache.set(clave, f);
      }
      return f.format(d);
    },
  };
}

/** Hoy en el negocio (AAAA-MM-DD), no en UTC ni en el navegador. */
export const hoyNegocio = () => new Intl.DateTimeFormat('en-CA', { timeZone: zona }).format(new Date());
