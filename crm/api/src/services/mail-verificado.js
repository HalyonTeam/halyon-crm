// CV-108 · Lo que pide el mail confirmado.
//
// Con el alta nueva, quien se registra con mail y contraseña entra enseguida
// y confirma el mail adentro, con el código de 6 números. Mientras no lo
// confirma puede armar su empresa y usar el CRM, pero no lo que sale afuera a
// nombre de ese mail o le da acceso a terceros: conectar canales, la casilla
// de mail o Google Calendar, invitar gente, ni crear otra empresa. Así
// una cuenta hecha con un mail ajeno no sirve para escribirle a nadie ni para
// sumar personas. (Con Google o con el link del mail, el mail ya viene
// confirmado y no cambia nada.)
//
// La lista va por método y patrón de ruta, igual que ROUTES. Halyon entrando
// como soporte no se frena acá: su propio mail ya está confirmado.

export const RUTAS_CON_MAIL_CONFIRMADO = new Set([
  // Canales (WhatsApp, Instagram, Facebook) y el WhatsApp heredado
  'POST /api/canales/conectar',
  'POST /api/canales/:id/confirmar',
  'GET /api/integrations/meta/auth-url',
  'POST /api/integrations/meta/confirmar',
  'POST /api/whatsapp/plantillas/pedir',
  'POST /api/whatsapp/plantillas/enviar',
  // Casilla de mail y Google Calendar
  'PUT /api/integrations/email-imap',
  'POST /api/integrations/email-imap/test',
  'POST /api/conversaciones/nuevo-mail',
  'GET /api/integrations/google/auth-url',
  'POST /api/integrations/google/confirmar',
  // Sumar gente
  'POST /api/team/invite',
  'POST /api/team/:id/reenviar',
  'POST /api/team/pending-signups/:id/approve',
  // Otra empresa
  'POST /api/me/empresas',
]);

export const MAIL_SIN_CONFIRMAR = {
  ok: false,
  code: 'mail_sin_verificar',
  error: 'Primero confirmá tu mail con el código de 6 números que te mandamos (está en el aviso "Confirmá tu mail", arriba). Después podés hacer esto.',
};

/** true si esta persona todavía no confirmó su mail y la ruta lo pide. */
export function pideMailConfirmado(user, metodo, patron) {
  if (!user || user.email_verified === true || user.soporte) return false;
  return RUTAS_CON_MAIL_CONFIRMADO.has(`${metodo} ${patron}`);
}
