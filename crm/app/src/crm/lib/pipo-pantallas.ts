/**
 * Pipo según la pantalla (P2, Bloque 17). Qué pantalla le cuenta la app a
 * Pipo según la dirección, y dónde va el botón flotante de la compu. La API
 * valida la pantalla contra el rol (no alcanza con decirla desde acá).
 *
 * Antes (AU-19, Bloque 15 bis) Pipo no se abría en Chats ni en Correo; desde
 * el Bloque 17 vuelve y trabaja sobre la charla o el mail abierto.
 */
import type { PantallaPipo } from '@/lib/crm-api';

const empieza = (pathname: string, ruta: string) => pathname === ruta || pathname.startsWith(`${ruta}/`) || pathname.startsWith(`${ruta}?`);

/** La pantalla en la que está la persona, por la dirección. */
export function pantallaDe(pathname: string): PantallaPipo {
  if (empieza(pathname, '/crm/hoy')) return 'hoy';
  if (empieza(pathname, '/crm/embudo')) return 'embudo';
  if (empieza(pathname, '/crm/chats')) return 'chats';
  if (empieza(pathname, '/crm/correo')) return 'correo';
  if (/^\/crm\/contactos\/[0-9a-f-]{36}/.test(pathname)) return 'contacto';
  if (empieza(pathname, '/crm/productos')) return 'productos';
  if (empieza(pathname, '/crm/proyectos')) return 'propiedades';
  if (empieza(pathname, '/crm/turnos')) return 'turnos';
  if (empieza(pathname, '/crm/reportes')) return 'reportes';
  if (empieza(pathname, '/crm/pedidos')) return 'pedidos';
  return 'general';
}
