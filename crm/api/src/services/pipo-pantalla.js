// Pipo según la pantalla (P2, Bloque 17 de la etapa 5).
//
// La app le dice a Pipo en qué pantalla está la persona. Eso viene del
// navegador, así que acá se valida: la pantalla solo vale si la empresa la usa
// y el rol la ve (las mismas secciones del 15 bis); si no, Pipo trabaja como en
// Hoy. Los ids (la charla o el mail abierto) se revisan aparte, contra la
// empresa y "solo lo suyo".
import { herramienta } from './ia.js';
import { palabrasTurnos, rubrosDe } from './pipo-rubro.js';

export const PANTALLAS = ['general', 'hoy', 'embudo', 'chats', 'correo', 'contacto', 'productos', 'propiedades', 'turnos', 'reportes', 'pedidos'];

const ve = (accesos, s) => !accesos || accesos[s] !== 'no';

/**
 * La pantalla que vale para esta persona. Lo que no corresponde (otra
 * sección, otro rubro, Reportes sin ser dueño) queda en "general".
 */
export function pantallaPermitida(pedida, { user, accesos, perfil, modulos = {} }) {
  if (!PANTALLAS.includes(pedida)) return 'general';
  const r = rubrosDe(perfil);
  const gestion = ['owner', 'admin'].includes(user?.role);
  const ok = {
    general: true,
    hoy: true,
    embudo: (r.ventas || r.inmobiliaria) && ve(accesos, 'embudo'),
    chats: ve(accesos, 'charlas'),
    correo: ve(accesos, 'charlas'),
    contacto: ve(accesos, 'contactos'),
    // El catálogo lo carga quien administra (la pantalla es solo de gestión)
    productos: gestion && !!modulos.productos,
    propiedades: r.inmobiliaria && ve(accesos, 'proyectos'),
    turnos: r.turnos && ve(accesos, 'turnos'),
    // Explicar los números: solo dueños y administradores
    reportes: gestion,
    // CV-170: Pedidos, con los accesos de Proyectos
    pedidos: r.ventas && !!perfil?.pedidos && ve(accesos, 'proyectos'),
  }[pedida];
  return ok ? pedida : 'general';
}

/** Qué hace Pipo en cada pantalla (va en sus instrucciones). */
export function instruccionesDePantalla(pantalla, perfil, { conCharla = false } = {}) {
  const r = rubrosDe(perfil);
  const p = palabrasTurnos(perfil);
  const oportunidades = (perfil.textos?.oportunidades || 'oportunidades').toLowerCase();
  const t = {
    general: '',
    hoy: 'Está en Hoy: ayudalo a ordenar el día (qué responder primero, qué está atrasado, qué sigue).',
    embudo: `Está en el ${perfil.textos?.embudo || 'Embudo'}: ayudalo a ver cómo viene (usá como_viene_el_embudo), qué ${oportunidades} están trabadas, qué mover primero y a preparar seguimientos. Si conviene mover una etapa o poner un próximo paso, proponelo (la persona confirma).`,
    chats: conCharla
      ? `Está en Chats con una charla abierta (abajo). Trabajá sobre esa charla: qué le contesta, qué le falta preguntar, un resumen o ponerlo al día. Si te pide una respuesta para el cliente, dejala lista con proponer_respuesta (no se manda sola: la pasa al cuadro para escribir).${perfil?.pedidos && r.ventas ? ' Si el cliente está haciendo un pedido, proponé cargarlo con proponer_pedido con lo que pidió en la charla.' : ''}`
      : 'Está en Chats, sin una charla abierta: ayudalo a ver a quién responder primero.',
    correo: conCharla
      ? 'Está en Correo con un mail abierto (abajo). Podés resumir el hilo y proponer la respuesta del mail con proponer_respuesta (con saludo, cuerpo en párrafos cortos y despedida; no se manda sola).'
      : 'Está en Correo, sin un mail abierto.',
    contacto: `Está mirando la ficha de un ${(perfil.textos?.contacto || 'contacto').toLowerCase()}: ayudalo con lo de esa persona y proponé las acciones que haga falta (tarea, nota, próximo paso, ${perfil.bot?.cita === 'visita' ? 'una visita' : r.turnos && !r.ventas ? (r.tipo === 'servicios' ? `un ${p.uno}` : `una ${p.uno}`) : 'una reunión'}).`,
    productos: 'Está en Productos: ayudalo con el catálogo (buscar productos, textos para mandar por WhatsApp). La descripción de cada producto se escribe con "Escribir con Pipo" en el formulario.',
    propiedades: 'Está en Propiedades: ayudalo a buscar en la cartera y a saber a quién ofrecerle cada propiedad. La descripción del aviso se escribe con "Escribir con Pipo" en la ficha de la propiedad.',
    turnos: `Está en ${p.seccion}: ayudalo con la agenda del día, ${r.tipo === 'gastronomia' ? 'las' : 'los'} ${p.libres}, lo que falta confirmar y a qué ${p.clientes} recuperar porque hace rato que no vienen.${r.tipo === 'gastronomia' ? ' Para una reserva nueva, proponela con proponer_turno.' : r.tipo === 'clases' ? ' Para anotar a alguien en una clase, proponelo con proponer_turno.' : ` Para un ${p.uno} nuevo, proponelo con proponer_turno.`}`,
    pedidos: 'Está en Pedidos: ayudalo a ver cómo vienen (usá como_van_los_pedidos): qué hay para confirmar, qué está atrasado, cuánto se vendió y qué es lo más pedido. Para cargar un pedido, proponelo con proponer_pedido; para mover uno de estado, con proponer_estado_pedido (al cliente le llega su aviso).',
    reportes: 'Está en Reportes. Explicale los números en simple, como a alguien que no es de números: qué está bien, qué preocupa y una idea concreta para mejorar. Usá numeros_del_reporte para leer los números reales; no inventes ninguno.',
  }[pantalla];
  return t ?? '';
}

/** Herramientas propias de la pantalla (de lectura). */
export function herramientasDePantalla(pantalla, { perfil }) {
  const out = [];
  if (pantalla === 'embudo') {
    out.push(herramienta('como_viene_el_embudo', `Cuántas ${(perfil.textos?.oportunidades || 'oportunidades').toLowerCase()} abiertas hay en cada etapa y cuáles están trabadas (sin próximo paso, atrasadas o quietas hace días).`, {}));
  }
  if (pantalla === 'reportes') {
    out.push(
      herramienta('numeros_del_reporte', 'Los números de Reportes: charlas, respuestas, embudo, ventas y, si da turnos, los turnos. Sin período, los últimos 30 días. Para comparar este mes con el anterior, pedí "mes" y "mes_anterior" (avisá que el mes en curso todavía no terminó).', {
        periodo: { type: 'string', enum: ['7d', '30d', 'mes', 'mes_anterior', '90d', 'anio'] },
      }),
    );
  }
  return out;
}
