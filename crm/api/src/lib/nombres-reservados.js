// Nombres que ningún negocio puede usar como dirección de su página pública
// (ON6). Con el cambio de dominio, las páginas pasan a `<dominio>/<negocio>`
// (por ejemplo tudominio.com/estudio-sol) y conviven con las rutas del producto
// (/entrar, /registro, /crm…): un negocio llamado "entrar" pisaría el login.
// También van los subdominios de Halyon (lib/subdominios.js), que valen para
// la dirección propia `negocio.tudominio.com`.
//
// La misma lista está en la app (crm/app/src/lib/nombres-reservados.ts):
// test-base/nombres-reservados.test.mjs revisa que sean iguales. Al sumar una
// ruta nueva a la app, va en las dos.
import { SUBDOMINIOS_RESERVADOS } from './subdominios.js';

export const RUTAS_RESERVADAS = [
  // Rutas del producto
  'crm', 'entrar', 'login', 'salir', 'registro', 'registrarse', 'precios', 'planes', 'ayuda', 'soporte',
  'terminos', 'privacidad', 'legales', 'contacto', 'super', 'admin', 'app', 'api', 'www', 'hoy',
  // Páginas públicas de los negocios (links de turnos, tarjetas, productos…)
  'reservar', 'turno', 'reserva', 'tarjeta', 'regalo', 'fijo', 'producto', 'p', 'propiedad', 'propiedades', 'presentacion',
  'pedido', 'pedidos', 'tienda', 'pos',
  // Técnicas (archivos y servicios)
  'assets', 'brand', 'fonts', 'icons', 'static', 'cdn', 'dev', 'webhooks', 'public', 'auth', 'oauth',
  'callback', 'manifest', 'robots', 'sitemap', 'favicon', 'sw', 'version', 'status', 'estado', 'docs', 'blog',
  // De la marca y los canales (nadie se hace pasar por Halyon ni por un canal)
  'halyon', 'halyon-team', 'halyon-crm', 'oficial', 'seguridad', 'cuenta', 'pagos', 'checkout',
  'whatsapp', 'instagram', 'facebook', 'google', 'meta',
];

export const NOMBRES_RESERVADOS = [...new Set([...RUTAS_RESERVADAS, ...SUBDOMINIOS_RESERVADOS])].sort();

const reservados = new Set(NOMBRES_RESERVADOS);

/** ¿Ese nombre no puede ser la dirección de un negocio? */
export const esNombreReservado = (s) => reservados.has(String(s ?? '').trim().toLowerCase());

/** Formato de una dirección: minúsculas, números y guiones (sin guion al principio ni al final). */
export const FORMATO_DIRECCION = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;

/**
 * Qué tiene de malo una dirección (o null si sirve): el formato y los
 * reservados. Que no la use otra empresa se revisa en la base.
 */
export function problemaDeDireccion(s) {
  const d = String(s ?? '').trim().toLowerCase();
  if (d.length < 2) return 'La dirección tiene que tener al menos 2 letras o números.';
  if (!FORMATO_DIRECCION.test(d)) return 'Usá solo letras minúsculas, números y guiones (sin espacios ni acentos).';
  if (esNombreReservado(d)) return `"${d}" es una dirección reservada del sistema. Elegí otra (por ejemplo, con el nombre de tu negocio).`;
  return null;
}
