/**
 * Dirección de la página pública de un negocio. Hay dos formas:
 * - Con subdominio propio (VITE_DOMINIO_PAGINAS configurado): negocio.tudominio.com
 *   muestra la página del negocio "negocio". Necesita DNS y certificado comodín.
 * - Sin configurar (lo normal en una instalación propia): la página vive en
 *   app.tudominio.com/reservar/negocio, sin nada más que armar.
 */
import { urlDeLaApp } from './marca';

const hostDe = (url: string | undefined) => {
  try {
    return url ? new URL(url).hostname.toLowerCase() : '';
  } catch {
    return '';
  }
};
const CONFIGURADO = (import.meta.env.VITE_DOMINIO_PAGINAS || '').trim().toLowerCase();
/** ¿Cada negocio tiene su subdominio? Solo si se configuró VITE_DOMINIO_PAGINAS. */
export const PAGINAS_CON_SUBDOMINIO = !!CONFIGURADO;
const DOMINIO = CONFIGURADO || hostDe(import.meta.env.VITE_APP_URL) || 'localhost';
/** El dominio de las páginas públicas (VITE_DOMINIO_PAGINAS, o el de la app). */
export const DOMINIO_PAGINAS = DOMINIO;

/**
 * Cómo se muestra la dirección alrededor del nombre que elige el negocio:
 * «negocio» + «.tudominio.com», o «app.tudominio.com/reservar/» + «negocio».
 */
export const partesDireccion = PAGINAS_CON_SUBDOMINIO
  ? { antes: '', despues: `.${DOMINIO}` }
  : { antes: `${hostDe(urlDeLaApp(DOMINIO)) || DOMINIO}/reservar/`, despues: '' };

/** La dirección para mostrar (sin https://). */
export const direccionVisible = (slug: string) => `${partesDireccion.antes}${slug}${partesDireccion.despues}`;
// Misma lista que crm/api/src/lib/subdominios.js (una prueba revisa que coincidan)
const RESERVADOS = new Set([
  'www', 'crm', 'api', 'panel', 'preview', 'wolf', 'app', 'admin', 'mail',
  'prueba', 'api-prueba', 'n8n', 'evolution', 'dokploy', 'status', 'ayuda', 'soporte',
  'docs', 'blog', 'login', 'auth', 'webmail', 'smtp', 'imap', 'cdn', 'static',
]);

/** Los subdominios de Halyon (para la lista de nombres reservados, ON6). */
export const SUBDOMINIOS: readonly string[] = [...RESERVADOS];

/** El negocio de la dirección propia, o null si no es una. */
export function negocioDelDominio(host = typeof window !== 'undefined' ? window.location.hostname : ''): string | null {
  if (!PAGINAS_CON_SUBDOMINIO) return null;
  const h = host.toLowerCase();
  if (!h.endsWith(`.${DOMINIO}`)) return null;
  const sub = h.slice(0, -(DOMINIO.length + 1));
  if (!/^[a-z0-9-]{1,63}$/.test(sub) || RESERVADOS.has(sub)) return null;
  return sub;
}

/** Ruta de la página de un negocio (y de un servicio), según dónde se abra. */
export function rutaReserva(slug: string, servicio?: string | null) {
  if (negocioDelDominio() === slug) return servicio ? `/${servicio}` : '/';
  return servicio ? `/reservar/${slug}/${servicio}` : `/reservar/${slug}`;
}

/**
 * En la dirección propia de un negocio solo vive su página de turnos. Si
 * alguien entra a /login, /entrar o /crm (el dueño que quiere entrar), lo
 * mandamos al CRM, que está en la dirección de la app (P32).
 */
export function aDondeVaEnElSubdominio(ruta: string): string | null {
  if (!/^\/(login|entrar|crm)(\/|$|\?)/.test(ruta)) return null;
  const destino = ruta.startsWith('/entrar') ? ruta.replace(/^\/entrar/, '/login') : ruta;
  return `${urlDeLaApp(DOMINIO)}${destino}`;
}

/** Dirección del negocio (para mostrarla y copiarla): su subdominio o /reservar/ en la app. */
export const direccionPropia = (slug: string) => (PAGINAS_CON_SUBDOMINIO ? `https://${slug}.${DOMINIO}` : `${urlDeLaApp(DOMINIO)}/reservar/${slug}`);

/**
 * CV-68: el negocio cambió la dirección de su página. Quien entra por la vieja
 * va a la nueva (en su subdominio o en /reservar/…), con la misma ruta.
 */
export function urlConDireccionNueva(vieja: string, nueva: string, loc: Pick<Location, 'pathname' | 'search' | 'hostname'> = window.location): string {
  if (negocioDelDominio(loc.hostname) === vieja) return `${direccionPropia(nueva)}${loc.pathname}${loc.search}`;
  return `${loc.pathname.replace(`/reservar/${vieja}`, `/reservar/${nueva}`)}${loc.search}`;
}
