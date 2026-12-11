/**
 * Nombre comercial del producto, quién lo hace y cómo se lo contacta, en un
 * solo lugar (ON6, Bloque 18 A). Se cambia con las variables VITE_MARCA_* al compilar, sin tocar el código.
 * Los mismos valores están en la API (crm/api/src/config.js, MARCA_*).
 * `marca.test.ts` revisa que el nombre no quede escrito en el resto de la app.
 */
const valor = (v: string | undefined, porDefecto: string) => (v && v.trim() ? v.trim() : porDefecto);

export const MARCA = {
  /** Nombre comercial: "Halyon" a secas (decisión de Maxi, 03/10). */
  nombre: valor(import.meta.env.VITE_MARCA_NOMBRE, 'Halyon'),
  /** Nombre corto (el ícono del celular, "Instalá Halyon"). */
  nombreCorto: valor(import.meta.env.VITE_MARCA_NOMBRE_CORTO, 'Halyon'),
  /**
   * La empresa que opera esta instalación (textos legales, mails). No es la firma del pie.
   * Sin variable, los términos dicen «quien administra esta instalación»: nunca
   * nombran a Halyon Team como responsable de una instalación ajena.
   */
  empresa: valor(import.meta.env.VITE_MARCA_EMPRESA, 'quien administra esta instalación'),
  /** La web de esa empresa. Sin variable: la propia instalación. */
  urlEmpresa: valor(import.meta.env.VITE_MARCA_URL_EMPRESA, typeof window !== 'undefined' ? window.location.origin : ''),
  /** Mail de soporte (P28: el soporte es por mail). */
  soporte: valor(import.meta.env.VITE_MARCA_SOPORTE, 'soporte@example.com').toLowerCase(),
  /** CV-58: el sitio de la documentación de esta instalación. Vacío: no se muestran links a la guía. */
  ayuda: valor(import.meta.env.VITE_MARCA_AYUDA, '').replace(/\/$/, ''),
  /** WhatsApp de ventas (y del botón de feedback de la beta). Vacío: esos botones no se muestran. */
  whatsappVentas: valor(import.meta.env.VITE_MARCA_WHATSAPP, '').replace(/\D/g, ''),
} as const;

/**
 * La atribución del pie («Desarrollado por Halyon Team · Hecho en Argentina»).
 * Es fija: la licencia (AGPL-3.0 con atribución, sección 7(b)) pide que quede
 * visible en toda instalación. No sale de las variables de la marca.
 */
export const ATRIBUCION = { nombre: 'Halyon Team', url: 'https://halyon.team' } as const;

/** El nombre partido para mostrarlo con dos pesos: "Halyon" + "CRM". */
export function partesDelNombre(nombre: string = MARCA.nombre): [string, string] {
  const i = nombre.indexOf(' ');
  return i > 0 ? [nombre.slice(0, i), nombre.slice(i + 1)] : [nombre, ''];
}

/** El título de la pestaña: "Chats · Halyon". */
export const tituloDePagina = (pagina?: string | null) => (pagina ? `${pagina} · ${MARCA.nombre}` : MARCA.nombre);

/**
 * Dónde vive la app (para armar links a ella desde otra dirección, como la
 * página propia de un negocio). Por defecto, app.<dominio de las páginas>.
 */
export const urlDeLaApp = (dominioPaginas: string) => valor(import.meta.env.VITE_APP_URL, `https://app.${dominioPaginas}`).replace(/\/$/, '');
