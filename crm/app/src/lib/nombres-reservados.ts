/**
 * Nombres que ningún negocio puede usar como dirección de su página (ON6,
 * Bloque 18 A): las rutas del producto (/entrar, /registro, /crm…) y los
 * subdominios de Halyon. Con el cambio de dominio, las páginas pasan a
 * <dominio>/<negocio> y un negocio llamado "entrar" pisaría el login.
 * La misma lista está en la API (crm/api/src/lib/nombres-reservados.js): una
 * prueba de la API revisa que sean iguales. La API es la que decide; acá es
 * para avisar antes de guardar.
 */
import { SUBDOMINIOS } from './pagina-propia';

export const RUTAS_RESERVADAS = [
  'crm', 'entrar', 'login', 'salir', 'registro', 'registrarse', 'precios', 'planes', 'ayuda', 'soporte',
  'terminos', 'privacidad', 'legales', 'contacto', 'super', 'admin', 'app', 'api', 'www', 'hoy', 'reservar',
  'turno', 'reserva', 'tarjeta', 'regalo', 'fijo', 'producto', 'p', 'propiedad', 'propiedades', 'presentacion',
  'pedido', 'pedidos', 'tienda', 'pos', 'assets', 'brand', 'fonts', 'icons',
  'static', 'cdn', 'dev', 'webhooks', 'public', 'auth', 'oauth', 'callback', 'manifest', 'robots', 'sitemap',
  'favicon', 'sw', 'version', 'status', 'estado', 'docs', 'blog', 'halyon', 'halyon-team', 'halyon-crm',
  'oficial', 'seguridad', 'cuenta', 'pagos', 'checkout', 'whatsapp', 'instagram', 'facebook', 'google', 'meta',
];

const reservados = new Set([...RUTAS_RESERVADAS, ...SUBDOMINIOS]);

export const esNombreReservado = (s: string) => reservados.has(s.trim().toLowerCase());

/** Qué tiene de malo una dirección (o null si sirve). Los mismos textos que la API. */
export function problemaDeDireccion(s: string): string | null {
  const d = s.trim().toLowerCase();
  if (d.length < 2) return 'La dirección tiene que tener al menos 2 letras o números.';
  if (!/^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/.test(d)) return 'Usá solo letras minúsculas, números y guiones (sin espacios ni acentos).';
  if (esNombreReservado(d)) return `"${d}" es una dirección reservada del sistema. Elegí otra (por ejemplo, con el nombre de tu negocio).`;
  return null;
}
