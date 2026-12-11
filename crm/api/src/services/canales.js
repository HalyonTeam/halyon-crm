import { whatsappPrincipal } from '../canales/index.js';

/** WhatsApp principal de la empresa, como clave de cuenta (null si no tiene). */
export async function cuentaWhatsapp(workspaceId) {
  return (await whatsappPrincipal(workspaceId))?.clave ?? null;
}
