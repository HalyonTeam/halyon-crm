// CV-63: la dirección de la página de un negocio, una sola en todos lados.
// La propia (negocio.tudominio.com) cuando el Worker de
// Cloudflare está andando (PAGINAS_PROPIAS=si); si no, la de la app.
import { DOMINIO_PAGINAS, PAGINAS_URL } from '../config.js';
import { esSubdominioReservado } from './subdominios.js';

export function linkDeLaPagina(slug, env = process.env) {
  if (!slug) return null;
  if (env.PAGINAS_PROPIAS === 'si' && !esSubdominioReservado(slug)) return `https://${slug}.${DOMINIO_PAGINAS}`;
  return `${PAGINAS_URL}/reservar/${slug}`;
}
