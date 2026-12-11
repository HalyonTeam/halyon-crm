// Practicar charlas en el Laboratorio de Pipo (P4, Bloque 16 de la etapa 5):
// la IA hace de cliente según el rubro y el tipo de negocio, y al final
// corrige. Antes un restaurante o un estudio de clases practicaba "sacar un
// turno" y una empresa con ventas y turnos solo practicaba ventas.
import { rubrosDe } from './pipo-rubro.js';

/**
 * Cada práctica: a quién se atiende, los personajes (arrancan con "querés…",
 * "tenés…" o "sos…"), las actitudes, qué hay que averiguar y si se corrige
 * con el semáforo. `simulado`: lo que dice el cliente con la IA simulada.
 */
export const PRACTICAS = {
  ventas: {
    nombre: 'Ventas',
    cliente: 'un posible cliente que consulta por lo que vende la empresa',
    entrenador: 'ventas',
    personajes: ['tenés una veterinaria', 'tenés un local de ropa', 'tenés una panadería', 'tenés una peluquería', 'tenés un estudio contable', 'tenés una ferretería', 'tenés un gimnasio', 'tenés un taller mecánico'],
    actitudes: [
      'Te interesa pero preguntás el precio enseguida.',
      'Pedís "mandame información" y respondés corto.',
      'Estás apurado y decís que lo vas a pensar.',
      'Ya trabajás con otro proveedor y no estás del todo conforme.',
      'Tenés una necesidad rara que no sabés explicar bien.',
      'Te interesa mucho y querés avanzar ya.',
    ],
    falta: 'qué necesita, para cuándo y si decide él o ella',
    semaforo: true,
    simulado: ['hola buenas, queria consultar por lo que hacen, cuanto sale?', 'y mas o menos cuanto seria?'],
  },
  inmobiliaria: {
    nombre: 'Inmobiliaria',
    cliente: 'alguien que quiere comprar, alquilar, vender o tasar una propiedad',
    entrenador: 'atención de una inmobiliaria',
    personajes: [
      'sos una pareja joven que busca alquilar su primer departamento',
      'sos un jubilado que quiere vender su casa y no sabe cuánto vale',
      'viste un aviso de un departamento en un portal',
      'querés comprar un departamento chico para alquilarlo',
      'te mudás por trabajo y necesitás alquilar rápido',
      'buscás una casa con patio para tu familia',
    ],
    actitudes: ['Preguntás si la propiedad sigue disponible y cuánto sale.', 'Tu presupuesto es justo para lo que buscás.', 'Al principio no querés dar tus datos.', 'Querés ver la propiedad hoy mismo.', 'Estás mirando con otras inmobiliarias también.'],
    falta: 'si compra, alquila, vende o tasa; la zona; el presupuesto; los ambientes y para cuándo',
    semaforo: true,
    simulado: ['hola, vi un depto de 2 ambientes en el centro, sigue disponible?', 'y cuanto sale el alquiler?'],
  },
  servicios: {
    nombre: 'Turnos',
    cliente: 'un cliente que quiere sacar un turno',
    entrenador: 'atención',
    personajes: ['querés un turno para esta semana', 'es la primera vez que vas', 'querés cambiar un turno que ya tenías', 'querés saber precios antes de sacar turno', 'querés un turno con una persona en particular'],
    actitudes: ['Escribís todo en un solo mensaje largo.', 'Solo podés a la tarde después de las 18.', 'Respondés con audios cortos (escribilos como "[audio]: ...").', 'Estás apurado.'],
    falta: 'qué servicio, con quién (si le da igual o no), qué día y horario le queda y su nombre',
    semaforo: false,
    simulado: ['hola! queria sacar un turno para esta semana', 'puede ser el jueves a la tarde?'],
  },
  clases: {
    nombre: 'Clases',
    cliente: 'alguien que quiere anotarse a una clase',
    entrenador: 'atención',
    personajes: ['querés probar una clase por primera vez', 'querés anotarte a la clase del martes', 'querés saber si queda lugar en la clase de hoy', 'no sabés qué nivel de clase te conviene', 'querés darte de baja de una clase a la que estabas anotado'],
    actitudes: ['Preguntás cuánto sale la cuota antes que nada.', 'Solo podés a la mañana temprano.', 'Estás apurado y querés que te anoten ya.', 'Tenés una lesión y no sabés si podés hacer la clase.'],
    falta: 'a qué clase, qué día y horario, si es la primera vez y su nombre',
    semaforo: false,
    simulado: ['hola, queda lugar en la clase de hoy?', 'y a que hora es?'],
  },
  gastronomia: {
    nombre: 'Reservas',
    cliente: 'alguien que quiere reservar una mesa',
    entrenador: 'atención',
    personajes: ['querés reservar una mesa para el sábado a la noche', 'es un cumpleaños y son 8 personas', 'querés saber si hay mesa ahora mismo', 'preguntás si tienen opciones sin TACC antes de reservar', 'querés cambiar la hora de tu reserva'],
    actitudes: ['Escribís todo en un solo mensaje largo.', 'No sabés todavía cuántos van a ser.', 'Querés una mesa afuera sí o sí.', 'Estás apurado.'],
    falta: 'cuántos son, qué día, a qué hora y a nombre de quién',
    semaforo: false,
    simulado: ['hola! tienen mesa para el sabado a la noche?', 'somos 4, tipo 21'],
  },
};

/** Las prácticas de esta empresa (una por rubro; con turnos, la de su tipo). */
export function practicasDe(perfil) {
  const r = rubrosDe(perfil);
  const out = [];
  if (r.ventas) out.push('ventas');
  if (r.inmobiliaria) out.push('inmobiliaria');
  if (r.turnos) out.push(PRACTICAS[r.tipo] ? r.tipo : 'servicios');
  return out.length ? out : ['ventas'];
}

/**
 * La práctica de esta vuelta: la que eligió la persona (si es de la empresa)
 * o, con más de un rubro, una por vez según la semilla. De ahí salen el
 * personaje y la actitud.
 */
export function elegirPractica(perfil, semilla = 0, pedida = null) {
  const propias = practicasDe(perfil);
  const clave = pedida && propias.includes(pedida) ? pedida : propias[semilla % propias.length];
  const p = PRACTICAS[clave];
  const vuelta = pedida && propias.includes(pedida) ? semilla : Math.floor(semilla / propias.length);
  return {
    clave,
    ...p,
    personaje: p.personajes[vuelta % p.personajes.length],
    actitud: p.actitudes[Math.floor(vuelta / p.personajes.length) % p.actitudes.length],
  };
}
