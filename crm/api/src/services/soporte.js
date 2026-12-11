// Modo soporte (B2 de la preparación de la beta): el Super Admin trabaja
// dentro de una empresa con permisos de dueño, sin ser parte de ella.
//
// Reglas (se revisan en app.js antes de cada ruta, y en la capa de envío):
// - Lo que sale afuera (mensajes y mails a clientes, plantillas a Meta, el
//   bot, conectar o desconectar un canal) se frena con 409
//   `soporte_confirmar` hasta que la persona confirma en la app ("Estás como
//   soporte en X"). La app reintenta con `X-Halyon-Soporte-Confirmado: 1`.
// - Lo que es de una persona (avisos al celular, su calendario, su perfil)
//   no se usa como soporte: Halyon no es miembro de la empresa.
// - Red de seguridad: si algo manda a un cliente por otro camino (una
//   confirmación automática, un sello), la capa de envío lo frena igual.
import { MARCA } from '../config.js';
import { soporteActual } from '../ia/contexto.js';

/** Rutas que mandan algo afuera o prenden algo que manda: piden confirmar. */
export const SALEN_AFUERA = [
  ['POST', '/api/conversaciones/:id/mensajes'],
  ['POST', '/api/conversaciones/:id/archivo'],
  ['POST', '/api/conversaciones/:id/mensajes/:mensaje/reaccion'],
  ['POST', '/api/comentarios/:id/me-gusta'],
  ['POST', '/api/contacts/:id/cuenta/enviar'],
  ['POST', '/api/conversaciones/:id/plantilla'],
  ['POST', '/api/conversaciones/nueva'],
  ['POST', '/api/conversaciones/nuevo-mail'],
  ['POST', '/api/comentarios/:id/responder'],
  ['POST', '/api/comentarios/:id/ocultar'],
  ['POST', '/api/turnos/:id/avisar'],
  ['POST', '/api/turnos/salon/reservas/:id/avisar'],
  ['POST', '/api/turnos/clases/sesion'],
  ['POST', '/api/whatsapp/plantillas/enviar'],
  ['POST', '/api/whatsapp/plantillas/pedir'],
  ['PUT', '/api/ajustes/bot'],
  ['PUT', '/api/ajustes/bot/numero/:id'],
  ['POST', '/api/canales/conectar'],
  ['DELETE', '/api/canales/:id'],
];

/** Rutas de la persona (no de la empresa): como soporte no se usan. */
export const SOLO_DE_LA_PERSONA = [
  ['PUT', '/api/yo/avisos'],
  ['POST', '/api/yo/avisos/dispositivos'],
  ['PATCH', '/api/yo/avisos/dispositivos/:id'],
  ['DELETE', '/api/yo/avisos/dispositivos/:id'],
  ['POST', '/api/yo/avisos/prueba'],
  ['PATCH', '/api/yo'],
  ['POST', '/api/me/calendario'],
  ['DELETE', '/api/me/calendario'],
  ['POST', '/api/me/empresas'],
];

/**
 * En una empresa demo (config.demo, lo decide la API) Halyon actúa como su
 * dueño: lo personal se usa (queda en el dueño demo) y lo que "sale afuera"
 * va a las cuentas de prueba, que no mandan nada. Igual se confirma esto, que
 * toca algo real: conectar o desconectar un canal, las plantillas de Meta y
 * mandar un mail. Crear otra empresa tampoco se puede.
 */
export const EN_DEMO_SIGUE_CONFIRMANDO = [
  ['POST', '/api/canales/conectar'],
  ['DELETE', '/api/canales/:id'],
  ['POST', '/api/whatsapp/plantillas/enviar'],
  ['POST', '/api/whatsapp/plantillas/pedir'],
  ['POST', '/api/conversaciones/nuevo-mail'],
];
export const EN_DEMO_NO_SE_USA = [['POST', '/api/me/empresas']];

/**
 * Quién es del equipo y con qué rol lo decide la empresa (migración 0051:
 * soporte "no da ni saca roles"). El equipo de soporte no invita, aprueba,
 * cambia ni saca personas, ni toca los roles: si lo hiciera, se podría dejar
 * adentro como dueño y seguir entrando después de que le saquen el soporte.
 * Vale en empresas reales y demo. El Super Admin sí puede (es el dueño de la
 * instalación).
 */
export const SOPORTE_NO_TOCA_EL_EQUIPO = [
  ['POST', '/api/team/invite'],
  ['POST', '/api/team/pending-signups/:id/approve'],
  ['POST', '/api/team/pending-signups/:id/reject'],
  ['POST', '/api/team/:id/reenviar'],
  ['PATCH', '/api/team/:id'],
  ['DELETE', '/api/team/:id'],
  ['PUT', '/api/team/seguridad'],
  ['PUT', '/api/team/permisos'],
  ['PUT', '/api/team/visibilidad'],
  ['POST', '/api/team/cerrar-sesiones'],
  ['POST', '/api/roles'],
  ['PUT', '/api/roles/:id'],
  ['DELETE', '/api/roles/:id'],
];

const esta = (lista, metodo, patron) => lista.some(([m, p]) => m === metodo && p === patron);

export const textoConfirmar = (empresa) =>
  `Estás como soporte en ${empresa || 'esta empresa'}. Esto le llega a sus clientes (o cambia lo que les llega). ¿Seguro que lo querés hacer vos?`;

/**
 * Qué hacer con un pedido de soporte antes de la ruta. Devuelve null (sigue)
 * o { status, body } para responder.
 */
export function reglaDeSoporte(user, metodo, patron) {
  if (!user?.soporte) return null;
  if (user.plataforma !== 'super' && esta(SOPORTE_NO_TOCA_EL_EQUIPO, metodo, patron)) {
    return { status: 403, body: { ok: false, code: 'soporte_sin_equipo', error: `Como soporte no se suman, cambian ni sacan personas del equipo de ${user.soporteEmpresa || 'esta empresa'}: lo hace su dueño.` } };
  }
  if (user.soporteDemo) {
    if (esta(EN_DEMO_NO_SE_USA, metodo, patron)) return { status: 403, body: { ok: false, code: 'soporte_sin_persona', error: 'En una empresa demo no se crean otras empresas.' } };
    if (esta(EN_DEMO_SIGUE_CONFIRMANDO, metodo, patron) && !user.soporteConfirmado) {
      return { status: 409, body: { ok: false, code: 'soporte_confirmar', empresa: user.soporteEmpresa ?? null, error: textoConfirmar(user.soporteEmpresa) } };
    }
    return null;
  }
  if (esta(SOLO_DE_LA_PERSONA, metodo, patron)) {
    return { status: 403, body: { ok: false, code: 'soporte_sin_persona', error: `Como soporte no sos parte del equipo de ${user.soporteEmpresa || 'esta empresa'}: los avisos, el calendario y el perfil son de cada persona.` } };
  }
  if (esta(SALEN_AFUERA, metodo, patron) && !user.soporteConfirmado) {
    return { status: 409, body: { ok: false, code: 'soporte_confirmar', empresa: user.soporteEmpresa ?? null, error: textoConfirmar(user.soporteEmpresa) } };
  }
  return null;
}

/** ¿La ruta sale afuera? (para marcarlo en la auditoría) */
export const saleAfuera = (metodo, patron) => esta(SALEN_AFUERA, metodo, patron);

export class SoporteSinConfirmar extends Error {
  constructor(empresa) {
    super(`No se mandó: estás como soporte (${MARCA.nombreCorto}) en ${empresa || 'esta empresa'} y no se confirmó el envío.`);
    this.code = 'soporte_confirmar';
    this.status = 409;
  }
}

/**
 * Red de seguridad en la capa de envío: si el pedido es de soporte y no se
 * confirmó, no sale nada a un cliente (tira SoporteSinConfirmar). Sin
 * soporte (la gente, el agente, los trabajos de fondo) no hace nada.
 */
export function frenarSiEsSoporte() {
  const s = soporteActual();
  if (s && !s.confirmado) throw new SoporteSinConfirmar(s.empresa);
}
