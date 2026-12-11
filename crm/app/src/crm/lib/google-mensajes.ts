/**
 * Google Calendar: un mensaje distinto para cada problema, cada uno con qué
 * hacer (Bloque 17; antes todo terminaba en "No se pudo conectar Google
 * Calendar"). La API vuelve de Google con `?google=<código>` y el estado dice
 * si la conexión se cortó (`vencida`).
 */
import { MARCA } from '@/lib/marca';
import { MAIL_AYUDA } from './ayuda';

export type CodigoGoogle = 'connected' | 'no_autorizada' | 'vencida' | 'invalid_state' | 'missing_code' | 'error';

export interface MensajeGoogle {
  tono: 'bien' | 'aviso' | 'error';
  titulo: string;
  queHacer: string;
}

/**
 * A22: qué hace Google Calendar, según el rubro. Quien vende arma reuniones con
 * Meet; en un negocio de turnos lo ocupado en el calendario no se ofrece como
 * turno (clase o reserva) libre.
 */
export function ayudaGoogleCalendar({ vende, turnos, uno }: { vende: boolean; turnos: boolean; uno: string }): string {
  // CV-122 (10/10): primero, en una línea, para qué sirve (va y viene); después el detalle
  const cuenta = 'Sirve cualquier cuenta de Google (Gmail o de empresa), aunque entres al CRM con otro mail. Solo pedimos permiso para los eventos del calendario.';
  if (turnos && !vende) return `Conecta tu Google con el CRM, en las dos direcciones: lo que tengas ocupado en tu Google Calendar no se ofrece como ${uno} libre. ${cuenta}`;
  return `Conecta tu Google con el CRM, en las dos direcciones: las reuniones se crean en tu calendario con link de Meet y la invitación le llega al cliente por mail. ${cuenta} Si solo querés ver la agenda en el celular, usá lo de abajo.`;
}

/** A22: la pregunta antes de desconectar, según el rubro. */
export function preguntaDesconectarGoogle({ vende, turnos, uno }: { vende: boolean; turnos: boolean; uno: string }): string {
  if (turnos && !vende) return `¿Desconectar Google Calendar? Lo que tengas ocupado allá se va a poder ofrecer como ${uno} libre.`;
  return '¿Desconectar Google Calendar? Las reuniones nuevas quedan solo en el CRM, sin Meet.';
}

export function mensajeGoogle(codigo: string | null | undefined): MensajeGoogle | null {
  switch (codigo) {
    case null:
    case undefined:
    case '':
      return null;
    case 'connected':
      return { tono: 'bien', titulo: 'Google Calendar conectado', queHacer: 'Las reuniones nuevas se crean en tu calendario, con link de Meet.' };
    case 'no_autorizada':
      return {
        tono: 'error',
        titulo: 'Google no dejó conectar esa cuenta',
        queHacer: `La app de ${MARCA.nombreCorto} todavía está en revisión de Google y esa cuenta no está autorizada (o se tocó "Volver" o "Cancelar"). Escribinos a ${MAIL_AYUDA} con el mail de Google que querés usar y la habilitamos.`,
      };
    case 'vencida':
      return {
        tono: 'aviso',
        titulo: 'Google Calendar se desconectó',
        queHacer: `Mientras la app de ${MARCA.nombreCorto} está en revisión de Google, la conexión se corta a los 7 días (también si se quitó el permiso desde la cuenta de Google). Tocá "Volver a conectar": en un minuto queda como antes.`,
      };
    case 'invalid_state':
    case 'missing_code':
      return { tono: 'error', titulo: 'La conexión con Google quedó a medias', queHacer: 'Pasó mucho tiempo o se abrió en otra pestaña. Tocá "Conectar Google Calendar" de nuevo y terminá en la misma ventana.' };
    default:
      return { tono: 'error', titulo: 'No se pudo conectar Google Calendar', queHacer: `Probá de nuevo en un rato. Si sigue igual, escribinos a ${MAIL_AYUDA}.` };
  }
}
