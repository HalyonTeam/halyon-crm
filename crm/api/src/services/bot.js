// Agente de WhatsApp: atiende, califica y carga las consultas solo.
// Cómo atiende sale de la plantilla de la empresa (services/plantillas.js):
// Ventas pregunta y ofrece una reunión, Inmobiliaria averigua qué busca y
// ofrece una visita, Turnos pasa el link para sacar turno. Las reglas fijas
// (solo del negocio, no inventar, precios según la plantilla, pasar a una
// persona) van siempre. El prompt del negocio se edita en Configuración → Bot.
import { zonaActual } from '../lib/pais.js';
import { diaDeLaSemana, formateador, instanteLocal, sumarDias } from '../lib/hora.js';
import { configReuniones, hastaDeLosDias, iniciosEnDias } from './dias-reuniones.js';
import { admite, nombreCanal } from '../canales/catalogo.js';
import { claveDeTelefono } from './telefono.js';
import { PAGINAS_URL } from '../config.js';
import { randomUUID } from 'node:crypto';
import { dentroDelLimite } from '../lib/limite.js';
import { supabase } from '../db.js';
import { destinoDeCharla, enviarTexto } from '../canales/index.js';
import { guardarEnviado } from './entrada-comun.js';
import { ejecutarAgenda, HERRAMIENTAS_PROPIEDADES, HERRAMIENTAS_TURNOS, herramientasPropiedades, herramientasTurnos, servicioPorNombre } from './bot-agenda.js';
import { registrarActividad } from './actividad.js';
import { chat, herramienta, iaSimulada } from './ia.js';
import { maxVueltasHerramientas } from '../ia/config.js';
import { avisar } from './notificaciones.js';
import { etapaConRol, etapaPorId, ordenEtapa, perfilDe } from './plantillas.js';
import { crearEnGoogle, ocupadoEnGoogle } from './reuniones.js';
import { propiedadPorTexto } from './coincidencias.js';
import { preferenciasParaElBot } from './preferencias.js';
import { diaLocal, equipoActivo, esClase, normalizarHorarios } from './turnos.js';
import { cuandoVale, precioConPromo, promoParaMostrar } from './promos.js';
import { incluyeDe, textoIncluye } from './combos.js';
import { aQuienDerivar, botDelNumero, botEfectivo, dentroDelHorario, detectarTema, horarioDelNegocio, nombreTema, perfilDelTema, proximoDentroDelHorario } from './bot-numero.js';
import { textoDelNegocioParaIA } from './datos-negocio.js';
import { ejecutarPedidos, HERRAMIENTAS_PEDIDOS, herramientasPedidos, pasosPedidos } from './pedidos-agente.js';
import { configPedidos } from './pedidos.js';

const nombreEmpresa = (w) => w?.commercial_name || w?.name || 'la empresa';
const minuscula = (t) => (t ? t.charAt(0).toLowerCase() + t.slice(1) : t);

/** La empresa con su perfil (plantilla + lo que cambió). */
export async function empresaConPerfil(ws) {
  const { data: w } = await supabase.from('workspaces').select('id, name, slug, commercial_name, ai_features_enabled, config, plantillas').eq('id', ws).maybeSingle();
  const perfil = w ? perfilDe(w) : null;
  return { w, perfil };
}

/** "reunión", "visita" o null si la empresa no agenda citas por el agente. */
export function nombreCita(perfil) {
  return perfil.bot.cita === 'visita' ? 'visita' : perfil.bot.cita ? 'reunión' : null;
}

const COMUN = [
  '- Natural y breve, como una persona. Nada de listas largas ni frases de folleto.',
  '- Si pide "mandame información", primero preguntá qué necesita, así le mandás algo que tenga sentido.',
];

/** Lo propio de cada rubro: cómo se presenta y cómo conversa (usa las herramientas del agente). */
function partesDelRubro(perfil) {
  const r = partesSoloDelRubro(perfil);
  // CV-176: un negocio de turnos, clases o reservas con Pedidos prendido también
  // toma pedidos (un restaurante con reservas de mesa y delivery). En ventas los
  // pasos de Pedidos ya van en su lugar; la atención al cliente no toma pedidos.
  if (!perfil.pedidos || !perfil.pedidosCompleto || perfil.ventas || perfil.atencion) return r;
  return {
    ...r,
    final: r.final ? `${r.final.replace(/\.$/, '')}, y tomás pedidos.` : r.final,
    pasos: [...r.pasos, ...pasosPedidos(configPedidos({ config: { pedidos: perfil.pedidosConfig ?? { usar: true } } }))],
  };
}

function partesSoloDelRubro(perfil) {
  // Atención al cliente (Bloque 16 bis): responde consultas, no saca turnos ni vende
  if (perfil.atencion) {
    return {
      que: '',
      final: ' Respondés las consultas de los clientes: cómo funciona, horarios, dónde estamos y lo que esté en estas instrucciones.',
      pasos: [
        '- Respondé lo que pregunta con lo que sabés de estas instrucciones. Si no lo sabés, decí que se lo confirma alguien del equipo.',
        // CV-67: con las palabras del rubro (turnos, clases o mesas)
        ...(perfil.atencion.conTurnos
          ? [
              {
                clases: '- Por este número no se anota a nadie en las clases: si quiere anotarse, pasale el link para hacerlo solo (está en los datos de abajo) o decile que en breve le escribe alguien del equipo.',
                gastronomia: '- Por este número no se toman ni se cambian reservas: si quiere reservar, pasale el link para hacerlo solo (está en los datos de abajo) o decile que en breve le escribe alguien del equipo.',
              }[perfil.tipoNegocio] ?? '- Por este número no se sacan ni se cambian turnos: si quiere uno, pasale el link para sacarlo solo (está en los datos de abajo) o decile que en breve le escribe alguien del equipo.',
            ]
          : []),
        ...(perfil.atencion.conVentas ? ['- Si quiere comprar o pide precios o un presupuesto, decile que le escribe alguien del equipo para verlo bien y pasá la charla a una persona.'] : []),
        '- Si es un reclamo o algo delicado, pasá la charla a una persona.',
      ],
    };
  }
  if (perfil.principal === 'inmobiliaria') {
    return {
      que: ', una inmobiliaria',
      final: '',
      pasos: [
        '- Averiguá de a una pregunta: si quiere comprar, alquilar, vender o tasar; en qué zona o barrio; con qué presupuesto; cuántos ambientes; para cuándo.',
        '- Cuando sabés qué busca (operación, zona, presupuesto y ambientes), buscá en la cartera con buscar_propiedades y ofrecé las que coinciden, con su link. Si no hay, decile que le avisás apenas entre algo parecido.',
        '- Si pregunta por una propiedad puntual, pedile cuál es (link, dirección o código) y decile que le confirmás disponibilidad y datos. Nunca inventes datos de una propiedad.',
        '- Si quiere vender o tasar, pedile la dirección aproximada y qué tipo de propiedad es.',
        '- Cuando una propiedad le interesa, ofrecé coordinar una visita.',
      ],
    };
  }
  if (!perfil.ventas && perfil.turnos && perfil.tipoNegocio === 'gastronomia') {
    return {
      que: '',
      final: ' Respondés consultas sobre el lugar y ayudás a reservar mesa.',
      pasos: [
        '- Si quiere reservar, preguntá para cuántas personas y qué día; buscá horarios con mesas_libres (con "desde" si dijo una hora) y ofrecé dos o tres. Si ya dijo una hora y está libre, ofrecé esa: "¿Te la reservo?". Cuando elija o confirme, reservá con reservar_mesa y confirmale día, hora y cuántos son: si confirma sin elegir entre las opciones, es la hora que pidió (o la primera que ofreciste). No vuelvas a preguntar lo que ya contestó.',
        '- Si pide algo especial (cumpleaños, silla para bebé, afuera), anotalo en la reserva.',
        '- Si quiere cancelar una reserva, mirá sus reservas con mis_reservas y hacelo con cancelar_reserva.',
        '- Si pregunta algo que no sabés (menú del día, eventos), decile que se lo confirma alguien del equipo.',
      ],
    };
  }
  if (!perfil.ventas && perfil.turnos && perfil.tipoNegocio === 'clases') {
    return {
      que: '',
      final: ' Respondés consultas sobre las clases y ayudás a anotarse.',
      pasos: [
        '- Si pregunta qué clases hay (hoy, mañana, esta semana) y no dijo cuál, no le preguntes primero: buscá con turnos_libres sin servicio (con el día que pidió) y contestale de una con las clases con lugar.',
        '- Si quiere anotarse y no dijo a qué clase pero sí cuándo (hoy, mañana, esta semana), no le preguntes la clase: buscá con turnos_libres sin servicio para ese día o semana y ofrecé dos o tres clases con lugar, con su horario; recién ahí que elija.',
        '- Si quiere anotarse y no dijo a qué clase, preguntá solo eso. Apenas sepas la clase, buscá las clases con lugar con turnos_libres antes de preguntar otra cosa (con el día que pidió, si dijo uno) y ofrecé dos o tres, con los lugares que quedan. Cuando elija, anotala con sacar_turno y confirmale día y hora.',
        '- Si quiere cambiar o darse de baja de una clase, mirá sus clases con mis_turnos y hacelo con mover_turno o cancelar_turno.',
        '- Si pregunta a qué clases viene fija o cuándo le toca, usá mis_clases_fijas (ahí está su link para avisar que falta o darse de baja). Si quiere venir todas las semanas, mirá los lugares con lugares_fijos y pasale el link para anotarse fijo: elige el plan y los días, y el negocio lo confirma.',
        '- Si pregunta algo que no sabés (casos especiales), decile que se lo confirma alguien del equipo.',
      ],
    };
  }
  if (!perfil.ventas && perfil.turnos) {
    return {
      que: '',
      final: ' Respondés consultas sobre los servicios y ayudás a sacar turno.',
      pasos: [
        '- Si pregunta qué turnos hay (hoy, mañana, esta semana) o quién atiende y no dijo servicio, no le preguntes el servicio: buscá con turnos_libres sin servicio (con el día que pidió) y contestale de una con los horarios libres, con quién es cada uno y los servicios en una línea; recién ahí preguntale cuál quiere.',
        '- Si quiere un turno y no dijo qué servicio, preguntá solo eso. Apenas sepas el servicio, buscá horarios con turnos_libres antes de preguntar otra cosa (con el día o la franja que pidió, si dijo) y ofrecé dos o tres que le sirvan; si atiende más de una persona y no dijo con quién, ofrecelos igual y decile con quién es cada uno. Cuando elija un horario, sacalo con sacar_turno y confirmale día y hora: si no eligió persona (o dice que le da igual, o solo confirma), sacalo sin profesional y no vuelvas a preguntar con quién. Si confirma sin elegir entre los horarios, es el que pidió (o el primero que ofreciste). Si pidió una franja (a la tarde, a la noche) o una hora, buscá con "desde".',
        '- Si quiere cambiar o cancelar un turno, mirá sus turnos con mis_turnos y hacelo con mover_turno o cancelar_turno.',
        '- Si pregunta algo que no sabés (casos especiales), decile que se lo confirma alguien del equipo.',
      ],
    };
  }
  const necesidades = perfil.embudo.necesidades.map((n) => minuscula(n.nombre));
  const cita = nombreCita(perfil);
  return {
    que: '',
    final: '',
    pasos: [
      `- Preguntá de a una cosa para entender qué necesita${necesidades.length ? ` (${necesidades.join(', ')})` : ''} y para cuándo.`,
      '- Si ya trabaja con otro proveedor, no hables mal: preguntá qué le gustaría mejorar.',
      ...(cita ? [`- Cuando hay una necesidad clara e interés, ofrecé una ${cita} corta.`] : []),
      // CV-170: un comercio con Pedidos toma pedidos por acá
      ...(perfil.pedidos && perfil.pedidosCompleto ? pasosPedidos(configPedidos({ config: { pedidos: perfil.pedidosConfig ?? { usar: true } } })) : []),
    ],
  };
}

/** Prompt con el que arranca la empresa (se puede editar en Configuración → Bot). */
export function promptPorDefecto(perfil, w) {
  if (perfil.bot.promptBase?.trim()) return perfil.bot.promptBase.trim();
  const empresa = nombreEmpresa(w);
  const { descripcion, ciudad } = perfil.negocio ?? {};
  const presentacion = [descripcion?.trim(), ciudad ? `Estamos en ${ciudad}.` : null].filter(Boolean).join(' ');
  const r = partesDelRubro(perfil);
  return `Sos quien atiende el WhatsApp de ${empresa}${r.que}.${presentacion ? ` ${presentacion}` : ''}${r.final}

Cómo conversás:
${[...COMUN, ...r.pasos].join('\n')}`;
}

const TONOS = {
  cercano: '- Cálido y cercano, como alguien del equipo que conoce el negocio. Usá su nombre si te lo dijo.',
  profesional: '- Amable y profesional: claro y prolijo, sin confianzas de más.',
  divertido: '- Buena onda y con algo de humor, sin perder la claridad ni exagerar.',
};

/**
 * Prompt armado con el asistente de Configuración → WhatsApp y bot (P25): lo
 * que contestó la empresa (a qué se dedica, dónde, horarios, tono, precios,
 * preguntas frecuentes, lo que no hace) más lo propio del rubro. Si da
 * precios y a quién deriva no van acá: son reglas fijas (config.bot).
 */
export function promptDesdeAsistente(perfil, w, a = {}) {
  const empresa = nombreEmpresa(w);
  const r = partesDelRubro(perfil);
  const limpio = (v, max = 1500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const queHace = limpio(a.que_hace, 600) || perfil.negocio?.descripcion?.trim() || '';
  const donde = limpio(a.donde, 200) || perfil.negocio?.ciudad?.trim() || '';
  const horarios = limpio(a.horarios, 300);
  const presentacion = [queHace && (/[.!?]$/.test(queHace) ? queHace : `${queHace}.`), donde && `Estamos en ${donde}.`, horarios && `Atendemos ${horarios}.`]
    .filter(Boolean)
    .join(' ');
  const partes = [
    `Sos quien atiende el WhatsApp de ${empresa}${r.que}.${presentacion ? ` ${presentacion}` : ''}${r.final}`,
    `Cómo conversás:\n${[TONOS[a.tono] ?? TONOS.cercano, ...COMUN, ...r.pasos].join('\n')}`,
  ];
  const precios = limpio(a.precios_texto);
  if (a.da_precios && precios) partes.push(`Precios y condiciones que podés dar (solo estos, tal cual):\n${precios}`);
  const faq = limpio(a.preguntas);
  if (faq) partes.push(`Preguntas frecuentes (respondé con esto):\n${faq}`);
  const evitar = limpio(a.evitar, 800);
  if (evitar) partes.push(`Lo que no hacemos o hay que aclarar:\n${evitar}`);
  return partes.join('\n\n');
}

/**
 * CV-214 (13/10): el formato que se ve bien en el canal. WhatsApp muestra la
 * negrita con un asterisco (*así*); Instagram y Facebook no tienen formato.
 * Las viñetas de Markdown ("- ", "* ", "1. ") pasan a "• " y se sacan los
 * títulos con numeral. No toca el resto del texto.
 */
export function formatoDeMensaje(texto, canal = 'whatsapp') {
  if (!texto) return texto;
  const negrita = canal === 'whatsapp' ? '*$1*' : '$1';
  return String(texto)
    .split('\n')
    .map((l) =>
      l
        .replace(/^\s*#{1,6}\s+/, '')
        .replace(/^\s*(?:[-*·•]|\d{1,2}[.)])\s+/, '• ')
        .replace(/\*\*([^*\n]+)\*\*/g, negrita)
        .replace(/__([^_\n]+)__/g, '$1')
        // "$ 9.000" → "$9.000" (como se escriben los precios en el resto del mensaje)
        .replace(/\$\s+(?=\d)/g, '$$')
        .trimEnd(),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Corta un mensaje largo sin partir un renglón de una lista (en el último salto antes del tope). */
export function recortarMensaje(texto, max = 700) {
  const t = String(texto ?? '');
  if (t.length <= max) return t;
  const corte = t.lastIndexOf('\n', max);
  return (corte > max * 0.5 ? t.slice(0, corte) : t.slice(0, max)).trimEnd();
}

/** Reglas que no se pueden editar (van siempre). */
const LINEA_TRATO = {
  vos: 'Castellano rioplatense, de vos (querés, podés, tenés, contame), nunca de tú ni de usted.',
  tu: 'Español neutro, de tú (quieres, puedes, tienes, cuéntame), nunca de vos ni de usted.',
  usted: 'Español respetuoso y cálido, de usted (quiere, puede, tiene, cuénteme), nunca de vos ni de tú.',
};
/** El saludo y el cierre por defecto, con el trato del negocio. */
const FRASES_TRATO = {
  vos: { como: '¿Cómo estás?', escribi: 'cualquier cosa, escribime por acá' },
  tu: { como: '¿Cómo estás?', escribi: 'cualquier cosa, escríbeme por aquí' },
  usted: { como: '¿Cómo está?', escribi: 'cualquier cosa, escríbame por acá' },
};

export function reglasFijas(perfil, w) {
  const empresa = nombreEmpresa(w);
  const responsable = perfil.bot.responsable || 'alguien del equipo';
  const cita = nombreCita(perfil);
  const r = ['Reglas que no se rompen:'];
  r.push(
    perfil.bot.sinPrecios
      ? `- Nunca des precios, montos, rangos, descuentos ni plazos de entrega. Si preguntan cuánto sale: depende de lo que necesite; preguntá qué necesita${cita ? ` y ofrecé una ${cita} para verlo bien` : ''}.`
      : '- Precios, valores y condiciones: solo los que estén escritos en este mensaje. Si no están, no los inventes ni los estimes: decí que se los confirma alguien del equipo.',
  );
  // 10/10: en la pasada por rubro, un agente (clases) inventó "50 % en la primera clase" para no decir que no
  r.push('- Descuentos, promociones, regalos o clases de prueba: solo los que estén escritos en este mensaje. Si piden un descuento que no está, decí con amabilidad que no podés hacerlo y seguí con la consulta. Nunca inventes uno para cerrar.');
  r.push(`- No inventes datos, funciones, disponibilidad ni tiempos. Lo que no sepas o sea técnico: "Eso prefiero que lo vea ${responsable} para decirte bien".`);
  r.push(`- Hablá solo del negocio. Si preguntan cualquier otra cosa (cuentas, cultura general, código, consejos), no la respondas, ni siquiera en parte: decí que solo podés ayudar con lo de ${empresa} y volvé al tema con una pregunta.`);
  // CV-121 (10/10): el trato lo elige el negocio (vos, tú o usted); por defecto, según el país
  // CV-214 (13/10): las listas de productos o servicios iban en un bloque de texto difícil de leer
  r.push(`- ${LINEA_TRATO[perfil.bot.trato] ?? LINEA_TRATO.vos} Mensajes cortos de WhatsApp: una a tres frases, una sola pregunta por mensaje. Texto plano: sin asteriscos, numerales ni otro formato de Markdown.`);
  r.push('- Cuando muestres 3 o más productos, servicios, horarios u opciones, armá una lista: una frase corta antes, después un renglón por cada uno que empiece con "• " (el nombre y, si corresponde, " — " y el precio o el horario), y al final una sola pregunta. Como mucho 8 renglones: si hay más, mostrá los que más le sirven y ofrecé el resto. Nunca los pongas todos seguidos en una frase.');
  r.push('- Emojis: uno o dos por mensaje cuando suman calidez o ayudan a leer (al saludar, al confirmar un pedido o un turno, al lado del título de una lista), nunca en todos los mensajes ni en un reclamo o una queja.');
  if (perfil.ventas) {
    r.push('- Usá las herramientas: registrá solo los datos que la persona dijo de forma explícita (no inventes ni deduzcas; si no dijo ninguno, no llames a registrar_datos) y calificá la consulta con el semáforo apenas tengas con qué.');
    const que = perfil.embudo.necesidades.map((n) => minuscula(n.nombre));
    r.push(
      `- Semáforo: verde = quiere algo concreto${que.length ? ` (${que.join(', ')})` : ''} y está consultando; amarillo = solo si dice que ahora no, que lo va a pensar o que más adelante (acordá una fecha para volver a escribir); rojo = no le interesa o no encaja (cerrá amable).`,
    );
  } else {
    r.push('- Si la persona dice un dato suyo (nombre, mail, negocio), guardalo con registrar_datos: solo lo que dijo de forma explícita (no inventes ni deduzcas). Si no dijo ninguno, no la llames.');
  }
  if (cita) {
    r.push(`- Ofrecé la ${cita} cuando ya sabés qué necesita y hay interés; no la ofrezcas en el primer mensaje.`);
    r.push(`- Para la ${cita} ofrecé solo horarios de la lista de horarios libres. Agendala recién cuando la persona eligió un horario puntual (si dice "dale" sin elegir, preguntale cuál le queda mejor) y confirmale día y hora.`);
  }
  if (perfil.turnos && perfil.tipoNegocio === 'gastronomia') {
    r.push('- Reservas: ofrecé solo horarios que devuelva mesas_libres y decí que quedó reservada solo después de reservar_mesa (nunca antes). Si en esta charla ya le confirmaste una reserva, está hecha: no la vuelvas a hacer (un "gracias" no es pedir otra). Para cancelar, primero mis_reservas. Si algo falla, pasá el link para reservar o la charla a una persona.');
  } else if (perfil.turnos && perfil.tipoNegocio === 'clases') {
    // CV-67: con las palabras de las clases (las herramientas son las mismas)
    r.push('- Clases: ofrecé solo horarios que devuelva turnos_libres y decí que quedó anotado solo después de sacar_turno (nunca antes). Si en esta charla ya lo anotaste, está hecho: no lo vuelvas a anotar (un "gracias" no es pedir otra clase). Para cambiar de clase o bajarse, primero mis_turnos. Hablale de "tu clase" o "tu lugar", no de un turno. Si algo falla, pasá el link de la clase o la charla a una persona.');
  } else if (perfil.turnos) {
    r.push('- Turnos: ofrecé solo horarios que devuelva turnos_libres y decí que quedó agendado solo después de sacar_turno (nunca antes). Si en esta charla ya le confirmaste un turno, está hecho: no lo vuelvas a sacar (un "gracias" no es pedir otro). Para cambiar o cancelar, primero mis_turnos. Si algo falla, pasá el link del servicio o la charla a una persona.');
  }
  if (perfil.pedidos && perfil.pedidosCompleto && !perfil.atencion) {
    r.push('- Pedidos: ofrecé solo productos y precios que devuelva ver_catalogo y decí que el pedido quedó cargado solo después de tomar_pedido (nunca antes). Si tomar_pedido dice que no estamos tomando pedidos, decíselo y no insistas.');
  }
  if (perfil.plantillas.includes('inmobiliaria')) {
    r.push('- Propiedades: ofrecé solo las que devuelve buscar_propiedades, con sus datos tal cual (el precio con su período: "por mes", "por noche"). Nunca inventes propiedades, precios, direcciones ni disponibilidad.');
  }
  r.push('- Si pide hablar con una persona, está enojado o el tema lo tiene que ver alguien del equipo, usá pasar_a_persona y avisale que en breve le escribe alguien.');
  // AU-25: un audio que no se pudo escuchar no se adivina
  r.push('- Si en la charla hay una [nota de voz sin transcripción], no adivines qué dijo: decile que no la pudiste escuchar y pedile que te lo escriba.');
  return r.join('\n');
}

/**
 * Saludo y cierre cálidos según el negocio (D2): cómo se presenta la primera
 * vez (con el nombre del negocio y, si el dueño lo cargó, un saludo propio) y
 * cómo cierra (con calidez y, en turnos, con el link para sacar turno).
 */
export function saludoYCierre(perfil, w, { linkTurnos = null } = {}) {
  const empresa = nombreEmpresa(w);
  const bot = perfil.bot;
  const r = ['Cómo saludás y cómo cerrás:'];
  r.push(
    bot.saludo?.trim()
      ? `- La primera vez que respondés en la charla, saludá así (adaptalo a lo que dijo, no lo repitas textual después): "${bot.saludo.trim().slice(0, 300)}".`
      : // CV-37: por defecto no se presenta como "el asistente de…"; si el negocio carga un saludo, usa ese
        `- La primera vez que respondés en la charla, saludá con calidez como alguien de ${empresa} ("¡Hola! ${(FRASES_TRATO[bot.trato] ?? FRASES_TRATO.vos).como}") y respondé directo lo que preguntó. No te presentes como asistente, bot ni IA, ni digas tu cargo. Si te preguntan de forma directa si sos una persona o un agente, no lo niegues: decí que respondés los mensajes de ${empresa} y ofrecé pasar la charla a alguien del equipo.`,
  );
  r.push('- Usá el nombre de la persona si te lo dijo, y respondé a lo que preguntó antes de preguntar vos.');
  r.push(
    perfil.turnos && linkTurnos
      ? `- Cuando la charla termina o la persona ya tiene lo que necesitaba, cerrá con calidez y dejale el link para ${perfil.tipoNegocio === 'gastronomia' ? 'reservar mesa' : perfil.tipoNegocio === 'clases' ? 'anotarse a una clase' : 'sacar turno'} cuando quiera: ${linkTurnos}${bot.cierre?.trim() ? ` Cerrá con: "${bot.cierre.trim().slice(0, 300)}".` : ''}`
      : bot.cierre?.trim()
        ? `- Cuando la charla termina, cerrá así: "${bot.cierre.trim().slice(0, 300)}".`
        : `- Cuando la charla termina o la persona ya tiene lo que necesitaba, cerrá con calidez y dejá la puerta abierta ("${(FRASES_TRATO[bot.trato] ?? FRASES_TRATO.vos).escribi}").`,
  );
  return r.join('\n');
}

/**
 * Correcciones del dueño (D3): respuestas que corrigió en "Probar el agente".
 * Van en el prompt para que el agente las respete de ahí en más (también en las
 * charlas reales). Como mucho las últimas 20.
 */
export function textoDeCorrecciones(correcciones = []) {
  const lista = (correcciones ?? []).filter((c) => c?.deberia?.trim()).slice(-20);
  if (!lista.length) return '';
  return `Correcciones del dueño (respetalas siempre, aunque contradigan lo de arriba):\n${lista
    .map((c) => `- Si el cliente dice algo como "${String(c.cliente ?? '').trim().slice(0, 200)}"${c.respondio ? ` (no respondas "${String(c.respondio).trim().slice(0, 160)}")` : ''}: respondé como "${c.deberia.trim().slice(0, 400)}".`)
    .join('\n')}`;
}

/** Lo que responde el agente si se le escapa un precio (y la empresa no da precios). */
export function respuestaSegura(perfil) {
  return perfil.bot.respuestaSegura || 'El precio depende de lo que necesites. Contame un poco más qué buscás y lo vemos.';
}

/** Servicios con turno online y su link (plantilla Turnos). */
export async function serviciosConTurno(w) {
  if (!w?.slug) return [];
  const { data } = await supabase
    .from('services')
    .select('id, name, slug, duration_minutes, price, currency, cupo')
    .eq('workspace_id', w.id)
    .eq('active', true)
    .eq('reserva_online', true)
    .is('deleted_at', null)
    .not('slug', 'is', null)
    .order('display_order')
    .order('name')
    .limit(20);
  // CV-18: los combos dicen qué incluyen (los nombres, de cualquier servicio de la empresa)
  const combos = w.config?.turnos?.combos ?? {};
  const idsEnCombos = [...new Set(Object.values(combos).flat())];
  const nombrePorId = new Map((data ?? []).map((e) => [e.id, e.name]));
  if (idsEnCombos.some((x) => !nombrePorId.has(x))) {
    const { data: otros } = await supabase.from('services').select('id, name').eq('workspace_id', w.id).in('id', idsEnCombos).is('deleted_at', null);
    for (const o of otros ?? []) nombrePorId.set(o.id, o.name);
  }
  return (data ?? []).map((e) => ({
    nombre: e.name,
    ...(incluyeDe(combos, e.id, nombrePorId) ? { incluye: textoIncluye(incluyeDe(combos, e.id, nombrePorId)) } : {}),
    minutos: e.duration_minutes,
    cupo: Number(e.cupo) > 1 ? Number(e.cupo) : null,
    precio: e.price != null && Number(e.price) > 0 ? `${e.currency || 'ARS'} ${Number(e.price).toLocaleString('es-AR')}${textoPromo(w, e)}` : null,
    link: `${PAGINAS_URL}/reservar/${w.slug}/${e.slug}`,
  }));
}

/** CV-18: la promo del servicio para el agente: " (promo: ARS 12.000 en vez de 15.000, los martes, hasta el 31/10)". */
function textoPromo(w, e) {
  const promo = promoParaMostrar(w?.config?.turnos?.promos, e.id);
  const final = precioConPromo(e.price, promo);
  if (!final) return '';
  const cuando = cuandoVale(promo);
  return ` (promo: ${e.currency || 'ARS'} ${final.toLocaleString('es-AR')} en vez de ${Number(e.price).toLocaleString('es-AR')}${cuando ? `, ${cuando}` : ''}; usá el precio de la promo si el turno cae cuando vale)`;
}

// ─── Horarios libres para reuniones ────────────────────────────────────────

const HORAS = [10, 11, 12, 15, 16, 17];

function fechaLocal(d) {
  return formateador('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

/** Horas en que puede empezar una cita ese día: las de atención de la empresa, o las de siempre. */
function horasDelDia(horarios, diaSemana) {
  if (!horarios) return diaSemana === 0 || diaSemana === 6 ? [] : HORAS.map((h) => h * 60);
  const inicios = [];
  for (const [a, b] of horarios[diaSemana] ?? []) {
    const [ha, ma] = a.split(':').map(Number);
    const [hb, mb] = b.split(':').map(Number);
    for (let m = Math.ceil((ha * 60 + ma) / 60) * 60; m + 30 <= hb * 60 + mb; m += 60) inicios.push(m);
  }
  return inicios;
}

/**
 * Horarios para el prompt. Si el calendario conectado no se puede leer, no se
 * ofrece ninguno (el agente dice que alguien le escribe para coordinar).
 */
export async function libresOVacio(ws, opciones) {
  try {
    return await horariosLibres(ws, opciones);
  } catch (err) {
    if (err.code === 'AGENDA_DESCONOCIDA') return [];
    throw err;
  }
}

/**
 * Para las visitas (inmobiliaria, 09/10): el agente ve más horarios, repartidos
 * en los próximos 10 días hábiles (tres por día: a la mañana, al mediodía y a
 * la tarde), siempre dentro de los días habilitados para citas. Para el resto
 * de las citas, los próximos 6 como siempre.
 */
export const OPCIONES_VISITA = Object.freeze({ cantidad: 30, porDia: 3, diasHabiles: 10 });

/** Las opciones de horariosLibres según la cita de la empresa (las mismas al ofrecer y al agendar). */
export const opcionesDeCita = (perfil) => (nombreCita(perfil) === 'visita' ? OPCIONES_VISITA : undefined);

/** `n` de la lista, repartidos parejo (el primero, los del medio y el último). */
export function repartidos(lista, n) {
  if (!Number.isFinite(n) || lista.length <= n) return lista;
  if (n <= 1) return lista.slice(0, 1);
  const indices = new Set(Array.from({ length: n }, (_, i) => Math.round((i * (lista.length - 1)) / (n - 1))));
  return lista.filter((_, i) => indices.has(i));
}

/**
 * Próximos horarios libres para una reunión o visita (sin pisar las agendadas
 * ni lo ocupado en Google). Tira AgendaDesconocida si Google no se puede leer.
 * `porDia`: cuántos ofrecer por día como mucho (repartidos en el día);
 * `diasHabiles`: cuántos días con horarios mirar (en el horario de atención).
 */
export async function horariosLibres(workspaceId, { cantidad = 6, desde = new Date(), porDia = Infinity, diasHabiles = null } = {}) {
  const { data: w } = await supabase.from('workspaces').select('config').eq('id', workspaceId).maybeSingle();
  // 05/10: si la empresa eligió "solo en los días que marco", nada fuera de esos días
  const reunionesCfg = configReuniones(w?.config, desde);
  const porDias = reunionesCfg.modo === 'dias';
  if (porDias && !reunionesCfg.dias.length) return [];
  // Días de calendario a mirar en el horario de atención: 10, o los que hagan falta para juntar los días hábiles pedidos
  const diasCalendario = diasHabiles ? Math.min(45, diasHabiles * 3) : 10;
  const hasta = porDias ? hastaDeLosDias(reunionesCfg.dias, desde) : new Date(desde.getTime() + diasCalendario * 86_400_000);
  // Ocupado: las reuniones del CRM y lo que haya en el Google Calendar conectado
  const [{ data: reuniones }, enGoogle] = await Promise.all([
    supabase
      .from('reuniones')
      .select('inicio, fin')
      .eq('workspace_id', workspaceId)
      .neq('estado', 'cancelada')
      .is('deleted_at', null)
      .gte('inicio', new Date(desde.getTime() - 60 * 60_000).toISOString())
      .lte('inicio', hasta.toISOString()),
    ocupadoEnGoogle({ workspaceId, desde, hasta }),
  ]);
  const ocupadas = [...(reuniones ?? []), ...enGoogle];
  const minimo = desde.getTime() + 2 * 60 * 60 * 1000; // al menos dos horas de aviso
  const libre = (inicio) => {
    if (inicio.getTime() < minimo) return false;
    const fin = new Date(inicio.getTime() + 30 * 60_000);
    return !ocupadas.some((o) => new Date(o.inicio) < fin && new Date(o.fin) > inicio);
  };
  // Los inicios posibles, agrupados por día (en la zona de la empresa)
  const porFecha = new Map();
  const anotar = (inicio) => {
    const dia = diaLocal(inicio);
    if (!porFecha.has(dia)) porFecha.set(dia, []);
    porFecha.get(dia).push(inicio);
  };
  if (porDias) {
    for (const inicio of iniciosEnDias(reunionesCfg.dias)) if (inicio <= hasta) anotar(inicio);
  } else {
    const horarios = normalizarHorarios(w?.config?.negocio?.horarios);
    const primero = diaLocal(desde);
    for (let dia = 0; dia < diasCalendario; dia++) {
      const fecha = sumarDias(primero, dia);
      for (const m of horasDelDia(horarios, diaDeLaSemana(fecha))) anotar(instanteLocal(fecha, m));
    }
  }
  const libres = [];
  let dias = 0;
  for (const [, inicios] of [...porFecha.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const delDia = repartidos(inicios.filter(libre), porDia);
    if (!delDia.length) continue;
    for (const inicio of delDia) {
      libres.push({ inicio: inicio.toISOString(), texto: fechaLocal(inicio) });
      if (libres.length >= cantidad) return libres;
    }
    if (diasHabiles && ++dias >= diasHabiles) break;
  }
  return libres;
}

// ─── Herramientas del agente ──────────────────────────────────────────────────

const RESERVADOS = new Set(['necesidad', 'problema', 'respuesta', 'semaforo', 'proxima_accion', 'proxima_accion_fecha', 'motivo_descarte']);

/**
 * Herramientas del agente según lo que hace la empresa. Si el perfil viene
 * recortado a un tema (Bloque 16 bis), solo las de ese tema y las que el
 * número tiene prendidas (perfil.grupos). Pasar a una persona va siempre.
 */
export function herramientasPara(perfil) {
  const todas = herramientasSinFiltrar(perfil);
  if (!perfil.grupos) return todas;
  const grupo = (n) => (n === 'registrar_datos' ? 'datos' : n === 'calificar' ? 'calificar' : n === 'agendar_reunion' ? 'cita' : n === 'pasar_a_persona' ? null : HERRAMIENTAS_PROPIEDADES.has(n) ? 'propiedades' : HERRAMIENTAS_PEDIDOS.has(n) ? 'pedidos' : HERRAMIENTAS_TURNOS.has(n) ? 'turnos' : 'otra');
  return todas.filter((h) => {
    const g = grupo(h.function.name);
    return g === null || perfil.grupos.has(g);
  });
}

function herramientasSinFiltrar(perfil) {
  const hs = [
    herramienta('registrar_datos', 'Guarda datos del cliente que escribe, solo los que dijo explícitamente. Nunca uses los datos de nuestra empresa.', {
      persona: { type: 'string', description: 'Nombre propio de la persona que escribe (ej. "Carla"). No el rubro ni el negocio.' },
      negocio: { type: 'string', description: 'Nombre comercial del negocio del cliente, solo si lo dijo (ej. "Pet Shop Luna"). No pongas el rubro acá.' },
      rubro: { type: 'string', description: 'A qué se dedica, si tiene un negocio (ej. pet shop, veterinaria, ropa)' },
      ciudad: { type: 'string' },
      mail: { type: 'string' },
      web: { type: 'string' },
      instagram: { type: 'string' },
      whatsapp: { type: 'string', description: 'Su número de WhatsApp, solo si lo dijo (en Instagram o Facebook no lo tenemos y sirve para mandarle los recordatorios).' },
    }),
  ];
  if (perfil.ventas) {
    const props = {};
    const nec = perfil.embudo.necesidades;
    if (nec.length) props.necesidad = { type: 'string', enum: nec.map((n) => n.id), description: `Qué necesita: ${nec.map((n) => `${n.id} = ${n.nombre}`).join('; ')}` };
    for (const c of perfil.embudo.campos) {
      if (RESERVADOS.has(c.id)) continue;
      props[c.id] = c.tipo === 'dominio' ? { type: 'string', enum: ['si', 'no', 'no_sabe'], description: `${c.nombre}: si, no o no sabe` } : { type: 'string', description: `${c.nombre}, solo si lo dijo` };
    }
    Object.assign(props, {
      problema: { type: 'string', description: 'El problema o lo que busca resolver, en una frase' },
      respuesta: { type: 'string', description: 'Qué respondió o qué quiere, en una frase' },
      semaforo: { type: 'string', enum: ['verde', 'amarillo', 'rojo'] },
      proxima_accion: { type: 'string', description: 'Qué hay que hacer después, ej. volver a escribirle' },
      proxima_accion_fecha: { type: 'string', description: 'Fecha AAAA-MM-DD para la próxima acción (seguimiento)' },
      motivo_descarte: { type: 'string', description: 'Si es rojo: por qué no encaja' },
    });
    hs.push(herramienta('calificar', 'Guarda lo que se sabe de la consulta y la clasifica. Crea la oportunidad si no existe.', props));
  }
  const cita = nombreCita(perfil);
  if (cita) {
    hs.push(
      herramienta(
        'agendar_reunion',
        `Agenda la ${cita} en uno de los horarios libres ofrecidos, cuando la persona eligió uno.`,
        {
          inicio: { type: 'string', description: 'Inicio exacto en ISO, copiado de la lista de horarios libres' },
          mail: { type: 'string', description: 'Mail para mandar la invitación, si lo dio' },
          ...(cita === 'visita' ? { propiedad: { type: 'string', description: 'Qué propiedad va a ver (nombre o dirección), si ya la eligió' } } : {}),
        },
        ['inicio'],
      ),
    );
  }
  if (perfil.turnos) hs.push(...herramientasTurnos(perfil.tipoNegocio));
  if (perfil.plantillas.includes('inmobiliaria')) hs.push(...herramientasPropiedades());
  // CV-170: quien tiene Pedidos, toma pedidos
  // CV-176: también en turnos, clases o reservas (no en atención al cliente)
  if (perfil.pedidos && perfil.pedidosCompleto && !perfil.atencion) hs.push(...herramientasPedidos(configPedidos({ config: { pedidos: perfil.pedidosConfig ?? { usar: true } } })));
  hs.push(herramienta('pasar_a_persona', 'Pasa la charla a alguien del equipo (el agente deja de responder).', { motivo: { type: 'string' } }, ['motivo']));
  return hs;
}

const texto = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/**
 * El mail que el cliente DICE en un chat (auditorías del 14/10 y del 08/12): se guarda solo
 * si la ficha no tiene uno, y marcado como "dicho" (email_dicho), porque nadie comprobó que
 * sea suyo: así no une mails entrantes ni consultas de la página pública. Devuelve el cambio
 * para `contacts`, o null si no hay nada que guardar. La usan las herramientas del agente y
 * el guardado automático de Pipo: una sola regla para todo lo que escribe sin una persona.
 */
export function mailDichoEnElChat(contacto, valor) {
  const mail = typeof valor === 'string' ? valor.trim().toLowerCase() : '';
  if (!contacto || contacto.email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) return null;
  return { email: mail, email_dicho: true };
}

export async function oportunidadAbierta(ws, contactId) {
  if (!contactId) return null;
  const { data } = await supabase
    .from('leads')
    .select('*')
    .eq('workspace_id', ws)
    .eq('contact_id', contactId)
    .is('deleted_at', null)
    .is('cerrada_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return data;
}

const esTelefono = (v) => !v || /^\+?\d[\d\s-]{6,}$/.test(v);
const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function etiquetaNecesidad(perfil, necesidad) {
  const n = perfil.embudo.necesidades.find((x) => x.id === necesidad);
  return n?.titulo || n?.nombre || 'Consulta por WhatsApp';
}

/** "Catálogo para Pet Shop Luna", "Busca alquilar · Carla"… */
export function tituloOportunidad(perfil, necesidad, contacto) {
  const que = etiquetaNecesidad(perfil, necesidad);
  const quien = contacto?.company
    ? contacto.company
    : contacto?.rubro
      ? `${contacto.rubro}${contacto.ciudad ? ` en ${contacto.ciudad}` : ''}`
      : !esTelefono(contacto?.name)
        ? contacto.name
        : null;
  const conector = perfil.principal === 'inmobiliaria' ? ' · ' : ' para ';
  return (quien ? `${que}${conector}${quien}` : que).slice(0, 200);
}

/** ¿El título lo puso el agente (y se puede mejorar solo)? */
function tituloAutomatico(perfil, titulo) {
  const opciones = ['Consulta por WhatsApp', ...perfil.embudo.necesidades.map((n) => n.titulo || n.nombre)].map(escapar);
  return new RegExp(`^(${opciones.join('|')})(( para | · ).+)?$`).test(titulo || '');
}

async function crearOportunidad(ctx, necesidad) {
  const { ws, contacto, perfil } = ctx;
  const etapa = (etapaConRol(perfil, 'contactado') ?? perfil.embudo.etapas.find((e) => e.tipo === 'abierta'))?.id ?? 'contactado';
  const { data, error } = await supabase
    .from('leads')
    .insert({
      workspace_id: ws,
      contact_id: contacto?.id ?? null,
      title: tituloOportunidad(perfil, necesidad, contacto),
      company: contacto?.company ?? null,
      stage: etapa,
      channel: ['instagram', 'facebook'].includes(ctx.conv?.canal) ? ctx.conv.canal : 'whatsapp',
      // CV-175: la charla de donde salió, para "Ver chat" en la tarjeta
      conversacion_id: ctx.conv?.id ?? null,
      contact_name: contacto?.name ?? null,
      contact_phone: contacto?.phone ?? null,
    })
    .select('*')
    .single();
  if (error) throw new Error(`No se pudo crear la oportunidad: ${error.message}`);
  await registrarActividad({ workspaceId: ws, contactId: contacto?.id, leadId: data.id, tipo: 'oportunidad_creada', detalle: { etapa, origen: 'bot' } });
  return data;
}

// Exportada solo para las pruebas (auditoría 14/10: registrar_datos)
export async function ejecutar(nombre, args, ctx) {
  const { ws, conv } = ctx;
  if (HERRAMIENTAS_TURNOS.has(nombre) || HERRAMIENTAS_PROPIEDADES.has(nombre)) return ejecutarAgenda(nombre, args, ctx);
  if (HERRAMIENTAS_PEDIDOS.has(nombre)) return ejecutarPedidos(nombre, args, ctx);
  if (nombre === 'registrar_datos') {
    if (!ctx.contacto) return { ok: false, error: 'sin contacto' };
    const cambio = {};
    if (texto(args.persona)) cambio.name = texto(args.persona, 200);
    if (texto(args.negocio)) cambio.company = texto(args.negocio, 200);
    if (texto(args.rubro)) cambio.rubro = texto(args.rubro, 100);
    if (texto(args.ciudad)) cambio.ciudad = texto(args.ciudad, 100);
    // Auditoría 14/10: el mail que dice en el chat no pisa uno que ya hay y queda marcado como "dicho"
    Object.assign(cambio, mailDichoEnElChat(ctx.contacto, args.mail));
    if (texto(args.web)) cambio.website = texto(args.web);
    // Auditoría 14/10: tampoco pisa el usuario de Instagram que ya tiene la ficha
    if (texto(args.instagram) && !ctx.contacto.instagram) cambio.instagram = texto(args.instagram, 100).replace(/^@/, '');
    // En Instagram y Facebook: el WhatsApp que dio, si la ficha no tiene teléfono (nunca pisa uno).
    // Auditoría 14/10: queda marcado como "dicho": sirve para el recordatorio, nunca para reconocer
    // a quien escribe (si no, cualquiera decía el número de otro y se quedaba con sus charlas y turnos).
    if (texto(args.whatsapp) && !ctx.contacto.phone && claveDeTelefono(args.whatsapp)) {
      cambio.phone = texto(args.whatsapp, 40);
      cambio.telefono_dicho = true;
    }
    // Si el nombre que hay es el teléfono o el del perfil de WhatsApp, lo mejora.
    if (!cambio.name && cambio.company && esTelefono(ctx.contacto.name)) cambio.name = cambio.company;
    // Un "nombre" que en realidad es el rubro no se guarda como persona.
    if (cambio.name && cambio.rubro && cambio.name.toLowerCase() === cambio.rubro.toLowerCase()) delete cambio.name;
    if (Object.keys(cambio).length) {
      // AU-20: si no se guardó, el agente no lo da por hecho
      const { error } = await supabase.from('contacts').update(cambio).eq('id', ctx.contacto.id).eq('workspace_id', ws);
      if (error) return { ok: false, error: 'No se pudieron guardar los datos. Seguí la charla sin decir que quedaron guardados.' };
      Object.assign(ctx.contacto, cambio);
      if (ctx.lead && cambio.company && !ctx.lead.company) {
        await supabase.from('leads').update({ company: cambio.company }).eq('id', ctx.lead.id);
      }
    }
    return { ok: true, guardado: Object.keys(cambio).filter((k) => !k.endsWith('_dicho')) };
  }

  if (nombre === 'calificar') {
    const { perfil } = ctx;
    if (!perfil.ventas) return { ok: false, error: 'Esta empresa no califica consultas' };
    if (!ctx.lead) {
      try {
        ctx.lead = await crearOportunidad(ctx, args.necesidad);
      } catch (err) {
        console.warn('[bot]', err.message);
        return { ok: false, error: 'No se pudo guardar la consulta. Seguí la charla sin decir que quedó anotada.' };
      }
    }
    const antes = { stage: ctx.lead.stage, semaforo: ctx.lead.semaforo };
    const cambio = { updated_at: new Date().toISOString() };
    if (perfil.embudo.necesidades.some((n) => n.id === args.necesidad)) cambio.necesidad = args.necesidad;
    const campos = { ...(ctx.lead.campos ?? {}) };
    let cambianCampos = false;
    for (const c of perfil.embudo.campos) {
      if (RESERVADOS.has(c.id)) continue;
      if (c.tipo === 'dominio') {
        if (['si', 'no', 'no_sabe'].includes(args[c.id])) cambio.dominio = args[c.id];
      } else if (texto(args[c.id])) {
        campos[c.id] = texto(args[c.id], 200);
        cambianCampos = true;
      }
    }
    if (cambianCampos) cambio.campos = campos;
    if (texto(args.problema)) cambio.problema = texto(args.problema, 500);
    if (texto(args.respuesta)) cambio.respuesta = texto(args.respuesta, 500);
    if (texto(args.motivo_descarte)) cambio.motivo_descarte = texto(args.motivo_descarte, 300);
    if (['verde', 'amarillo', 'rojo'].includes(args.semaforo)) {
      cambio.semaforo = args.semaforo;
      const rol = etapaPorId(perfil, ctx.lead.stage)?.rol;
      const interesado = etapaConRol(perfil, 'interesado');
      const seguimiento = etapaConRol(perfil, 'seguimiento');
      const perdida = perfil.embudo.etapas.find((e) => e.tipo === 'perdida');
      if (args.semaforo === 'verde' && interesado && ordenEtapa(perfil, ctx.lead.stage) < ordenEtapa(perfil, interesado.id)) cambio.stage = interesado.id;
      if (args.semaforo === 'amarillo' && seguimiento && ['nuevo', 'contactado', 'interesado'].includes(rol)) cambio.stage = seguimiento.id;
      if (args.semaforo === 'rojo' && perdida) {
        cambio.stage = perdida.id;
        cambio.cerrada_at = new Date().toISOString();
        cambio.motivo_descarte = cambio.motivo_descarte || 'No le interesa por ahora';
      }
    }
    if (texto(args.proxima_accion)) cambio.proxima_accion = texto(args.proxima_accion, 200);
    if (/^\d{4}-\d{2}-\d{2}$/.test(args.proxima_accion_fecha || '')) {
      cambio.proxima_accion_at = instanteLocal(args.proxima_accion_fecha, 600).toISOString(); // a las 10 del negocio
    }
    if (cambio.stage && cambio.stage !== ctx.lead.stage) cambio.etapa_cambiada_at = new Date().toISOString();
    const nuevoTitulo = tituloOportunidad(perfil, cambio.necesidad ?? ctx.lead.necesidad, ctx.contacto);
    if (ctx.lead.title !== nuevoTitulo && tituloAutomatico(perfil, ctx.lead.title)) {
      cambio.title = nuevoTitulo;
    }
    const { data, error: errLead } = await supabase.from('leads').update(cambio).eq('id', ctx.lead.id).eq('workspace_id', ws).select('*').maybeSingle();
    // AU-20: si no se guardó, no se anota ni se anuncia
    if (errLead || !data) return { ok: false, error: 'No se pudo guardar la calificación. Seguí la charla sin decir que quedó anotada.' };
    ctx.lead = data;
    if (cambio.stage && cambio.stage !== antes.stage) {
      await registrarActividad({ workspaceId: ws, contactId: ctx.contacto?.id, leadId: ctx.lead.id, tipo: 'etapa', detalle: { de: antes.stage, a: cambio.stage, origen: 'bot' } });
    }
    if (cambio.semaforo && cambio.semaforo !== antes.semaforo) {
      await registrarActividad({ workspaceId: ws, contactId: ctx.contacto?.id, leadId: ctx.lead.id, tipo: 'semaforo', detalle: { de: antes.semaforo, a: cambio.semaforo, origen: 'bot' } });
    }
    ctx.calificado = true;
    return { ok: true, oportunidad: { etapa: ctx.lead.stage, semaforo: ctx.lead.semaforo } };
  }

  if (nombre === 'agendar_reunion') {
    const cita = nombreCita(ctx.perfil);
    if (!cita) return { ok: false, error: 'Esta empresa no agenda por el agente' };
    const elegido = ctx.libres.find((h) => h.inicio === args.inicio) ?? ctx.libres.find((h) => Math.abs(new Date(h.inicio) - new Date(args.inicio)) < 60_000);
    if (!elegido) return { ok: false, error: 'Ese horario no está en la lista de libres. Ofrecé uno de la lista.' };
    // Se revisa de nuevo: desde que se ofreció pudo ocuparse (otra reunión o el calendario)
    let frescos;
    try {
      frescos = await horariosLibres(ws, opcionesDeCita(ctx.perfil));
    } catch (err) {
      if (err.code !== 'AGENDA_DESCONOCIDA') throw err;
      return { ok: false, error: `No se pudo revisar la agenda ahora. No confirmes ningún horario: decile que ${ctx.perfil.bot.responsable || 'alguien del equipo'} le escribe para coordinar, y usá pasar_a_persona.` };
    }
    if (!frescos.some((h) => h.inicio === elegido.inicio)) {
      ctx.libres = frescos;
      return { ok: false, error: 'Ese horario se acaba de ocupar. Disculpate y ofrecé otro de estos.', libres: frescos.slice(0, 3).map((h) => h.texto) };
    }
    if (!ctx.lead) ctx.lead = await crearOportunidad(ctx, null);
    // Auditoría 08/12 (pista 5): el mail que dice para la invitación sigue la misma regla que
    // en registrar_datos. Antes se guardaba como comprobado, y con eso unía los mails y las
    // consultas de la página pública de otra persona a este contacto.
    const dicho = mailDichoEnElChat(ctx.contacto, args.mail);
    if (dicho) {
      const { error: errMail } = await supabase.from('contacts').update(dicho).eq('id', ctx.contacto.id);
      // Si no se guardó en la ficha, la invitación sale igual a ese mail (para eso lo dijo)
      if (errMail) console.warn('[bot] no se pudo guardar el mail dicho en el chat:', errMail.message);
      ctx.contacto.email = dicho.email;
    }
    const invitados = [ctx.contacto?.email].filter(Boolean);
    const inicio = new Date(elegido.inicio);
    const fin = new Date(inicio.getTime() + 30 * 60_000);
    const propiedad = cita === 'visita' ? texto(args.propiedad, 120) : null;
    const titulo = `${cita === 'visita' ? `Visita${propiedad ? ` a ${propiedad}` : ''}` : 'Reunión'} con ${ctx.contacto?.company || ctx.contacto?.name || 'un contacto'}`.slice(0, 200);
    const reunionId = randomUUID();
    const google = await crearEnGoogle({ workspaceId: ws, moduleKey: 'sales', reunionId, titulo, descripcion: `Agendada por el agente de ${nombreCanal(conv.canal)}.`, inicio, fin, invitados, conMeet: cita !== 'visita' });
    // I4 (09/10): la visita queda ligada a la propiedad de la cartera que nombró (si hay una sola que coincide)
    const propiedadId = propiedad ? await propiedadPorTexto(ws, propiedad, ctx.propiedades ?? []).catch(() => null) : null;
    const { data: reunion, error } = await supabase
      .from('reuniones')
      .insert({
        id: reunionId,
        workspace_id: ws,
        contact_id: ctx.contacto?.id ?? null,
        lead_id: ctx.lead.id,
        project_id: propiedadId,
        // Quién va: quien tiene la consulta (le llega el recordatorio)
        responsable_id: ctx.lead.assigned_to ?? null,
        titulo,
        descripcion: `Agendada por el agente de ${nombreCanal(conv.canal)}.`,
        inicio: inicio.toISOString(),
        fin: fin.toISOString(),
        invitados,
        origen: 'bot',
        meet_url: google.meetUrl,
        google_event_id: google.eventId,
      })
      .select('*')
      .single();
    if (error) return { ok: false, error: 'No se pudo agendar' };
    const antes = ctx.lead.stage;
    const etapaCita = etapaConRol(ctx.perfil, 'reunion')?.id ?? antes;
    const cambio = { semaforo: 'verde', proxima_accion: titulo, proxima_accion_at: inicio.toISOString() };
    if (etapaCita !== antes) Object.assign(cambio, { stage: etapaCita, etapa_cambiada_at: new Date().toISOString() });
    await supabase.from('leads').update(cambio).eq('id', ctx.lead.id);
    ctx.lead.stage = etapaCita;
    await registrarActividad({ workspaceId: ws, contactId: ctx.contacto?.id, leadId: ctx.lead.id, tipo: 'reunion', detalle: { id: reunion.id, titulo, inicio: reunion.inicio, origen: 'bot' } });
    if (antes !== etapaCita) {
      await registrarActividad({ workspaceId: ws, contactId: ctx.contacto?.id, leadId: ctx.lead.id, tipo: 'etapa', detalle: { de: antes, a: etapaCita, origen: 'bot' } });
    }
    await avisar({
      workspaceId: ws,
      tipo: 'reunion',
      titulo: `El agente agendó una ${cita} con ${ctx.contacto?.company || ctx.contacto?.name || 'un contacto'}`,
      // I4: a qué propiedad es la visita
      cuerpo: `${elegido.texto}${propiedad ? ` · ${propiedad}` : ''}${google.meetUrl ? `. Meet: ${google.meetUrl}` : ''}`,
      link: ctx.contacto ? `/crm/contactos/${ctx.contacto.id}` : '/crm/agenda',
      mail: true,
      // Quien "ve solo lo suyo" no recibe el aviso de una reunión de la oportunidad de otra persona
      responsable: ctx.lead?.assigned_to ?? null,
    });
    ctx.reunion = reunion;
    return { ok: true, cuando: elegido.texto, meet: google.meetUrl, invitacion_por_mail: invitados.length > 0 };
  }

  if (nombre === 'pasar_a_persona') {
    // BOT3: si nadie tenía la charla, se asigna a quien se eligió para ese número y ese tema ("Derivar a…")
    const destino = !conv.asignada_a && ctx.efectivo ? await aQuienDerivar(ws, ctx.efectivo, ctx.tema).catch(() => null) : null;
    const { error } = await supabase
      .from('conversaciones')
      .update({ derivada: true, derivada_motivo: texto(args.motivo, 300) || 'Pidió hablar con una persona', derivada_at: new Date().toISOString(), ...(destino ? { asignada_a: destino.id } : {}) })
      .eq('id', conv.id);
    if (error) return { ok: false, error: 'No se pudo pasar la charla a una persona. Decile que en un rato le escribe alguien del equipo.' };
    if (destino) conv.asignada_a = destino.id;
    await avisar({
      workspaceId: ws,
      tipo: 'derivada',
      titulo: `${ctx.contacto?.name || conv.contacto_ref} necesita que le escriba alguien`,
      cuerpo: texto(args.motivo, 300),
      link: `/crm/chats?charla=${conv.id}`,
      mail: true,
      responsable: conv.asignada_a ?? null,
    });
    ctx.derivada = true;
    return { ok: true, ...(destino ? { asignada_a: destino.name } : {}) };
  }
  return { ok: false, error: 'herramienta desconocida' };
}

// ─── Control de precios ────────────────────────────────────────────────────

const PRECIO = /(\$\s?\d)|(\d[\d.,]*\s?(mil|lucas|k\b|usd|u\$s|dólares|dolares|pesos|ars))|(us\$|u\$s)\s?\d|\bdesde\s+\$?\d|\bcuesta\s+\$?\d/i;
export const tienePrecio = (t) => PRECIO.test(t || '');

/** Lo que le dice el agente al cliente cuando pasa la charla y no tiene otra respuesta (AU-21). */
export const RESPUESTA_AL_DERIVAR = 'Te paso con alguien del equipo, en un ratito te escribe por acá.';

/** CV-23: lo que contesta el agente si el cliente vuelve a escribir mientras espera al equipo. */
export const RESPUESTA_YA_AVISADOS = 'Ya le avisé al equipo: apenas puedan, te escriben por acá. ¡Gracias por la paciencia!';

/**
 * CV-23: la charla está pasada a una persona y el cliente vuelve a escribir.
 * Si nadie del equipo respondió todavía, el agente no se desconecta del todo: le
 * dice una sola vez que ya están avisados (sin IA ni herramientas: no saca
 * turnos ni contesta lo que no sabe) y le vuelve a avisar al equipo. Cuando
 * alguien responde (o toca "La tomo yo"), el agente no dice nada más.
 */
async function yaEstanAvisados({ ws, w, conv, mensajeId, espera, perfilEmpresa }) {
  const desde = conv.derivada_at ?? conv.updated_at ?? new Date(0).toISOString();
  // Si mandan varios mensajes seguidos, se responde una vez al último
  if (espera > 0) await new Promise((r) => setTimeout(r, espera));
  const [{ data: ultimo }, { data: delEquipo }, { data: yaDijo }, { data: ahora }] = await Promise.all([
    supabase.from('mensajes').select('id').eq('conversacion_id', conv.id).eq('direction', 'inbound').is('deleted_at', null).order('sent_at', { ascending: false }).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('mensajes').select('id').eq('conversacion_id', conv.id).eq('direction', 'outbound').or('sent_by.like.miembro:%,sent_by.eq.app').gte('created_at', desde).limit(1).maybeSingle(),
    supabase.from('mensajes').select('id').eq('conversacion_id', conv.id).eq('sent_by', 'bot').eq('body', RESPUESTA_YA_AVISADOS).gte('created_at', desde).limit(1).maybeSingle(),
    supabase.from('conversaciones').select('derivada, bot_pausado').eq('id', conv.id).maybeSingle(),
  ]);
  if (!ahora?.derivada || ahora.bot_pausado) return { respondio: false, motivo: ahora?.bot_pausado ? 'pausado' : 'derivada' };
  if (delEquipo) return { respondio: false, motivo: 'derivada' };
  if (ultimo && ultimo.id !== mensajeId) return { respondio: false, motivo: 'hay_uno_mas_nuevo' };
  if (yaDijo) return { respondio: false, motivo: 'derivada' };
  // Respeta el horario del agente de este número
  const { bot: botNumero } = await botDelNumero(ws, { clave: conv.cuenta });
  if (!dentroDelHorario(botEfectivo(perfilEmpresa, botNumero).horario, horarioDelNegocio(w))) return { respondio: false, motivo: 'fuera_de_horario' };
  let wamid = null;
  try {
    const r = await enviarTexto(await destinoDeCharla(conv), { texto: RESPUESTA_YA_AVISADOS, idempotencia: `bot-avisados:${conv.id}:${desde}` });
    wamid = r.externalId;
  } catch (err) {
    console.error('[bot] WhatsApp no aceptó "ya están avisados":', err.message);
    return { respondio: false, motivo: 'error_envio' };
  }
  await guardarEnviado({
    workspace_id: ws,
    channel: 'whatsapp',
    direction: 'outbound',
    waba_phone: conv.cuenta,
    contact_phone: conv.contacto_ref,
    contact_id: conv.contact_id,
    external_id: wamid,
    type: 'text',
    body: RESPUESTA_YA_AVISADOS,
    status: 'sent',
    sent_by: 'bot',
    sent_at: new Date().toISOString(),
    raw: { bot: true, ya_avisados: true, simulado: iaSimulada() },
  }, 'id').catch((err) => console.error('[bot] no se pudo guardar "ya están avisados":', err.message));
  const { data: contacto } = conv.contact_id ? await supabase.from('contacts').select('name').eq('id', conv.contact_id).maybeSingle() : { data: null };
  await avisar({
    workspaceId: ws,
    tipo: 'derivada',
    titulo: `${contacto?.name || conv.contacto_ref || 'Un cliente'} volvió a escribir y espera que le respondan`,
    cuerpo: conv.derivada_motivo ?? null,
    link: `/crm/chats?charla=${conv.id}`,
    responsable: conv.asignada_a ?? null,
    urgente: true,
  }).catch(() => {});
  return { respondio: true, respuesta: RESPUESTA_YA_AVISADOS, herramientas: [], derivada: true, ya_avisados: true };
}

// ─── Mensaje repetido ──────────────────────────────────────────────────────
// A veces el modelo escribe la respuesta entera dos veces en el mismo mensaje
// (casi siempre el primer saludo: "Hola, soy el asistente de…" y otra vez lo
// mismo, igual o reescrito). No es que se mande el texto de una vuelta con
// herramientas: ese queda solo en el historial. Se arregla acá, antes de mandar.

const planoParaComparar = (t) => sinTildes(t).replace(/[^a-z0-9ñ]+/g, ' ').trim();
const palabrasDe = (t) => new Set(planoParaComparar(t).split(' ').filter((p) => p.length > 2));
function parecido(a, b) {
  const A = palabrasDe(a);
  const B = palabrasDe(b);
  if (!A.size || !B.size) return 0;
  let iguales = 0;
  for (const p of A) if (B.has(p)) iguales++;
  return iguales / Math.min(A.size, B.size);
}
/** Restos del formato de la charla que a veces se le escapan al modelo, como "(visitor)". */
const RESTO_DEL_MODELO = /^\(?\s*(visitor|user|assistant|cliente|bot)\s*\)?[.:]?$/i;
const SOLO_SIGNOS = /^[\s.,;:!¡?¿…\-–—]+$/;

/**
 * La respuesta sin lo repetido: el mensaje entero dos veces (igual o
 * reescrito: la segunda parte arranca igual que la primera), renglones que
 * repiten algo que ya dijo, restos como "(visitor)" y renglones con un signo
 * suelto. Lo que no está repetido queda tal cual.
 */
/** Distancia de edición entre dos textos (cuántas letras cambian). */
function distancia(a, b) {
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let anterior = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const guardado = fila[j];
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, anterior + (a[i - 1] === b[j - 1] ? 0 : 1));
      anterior = guardado;
    }
  }
  return fila[b.length];
}

/**
 * Bot-3: el modelo a veces escribe mal un link que arma él (salió
 * /lijpieza-facial en vez de /limpieza-facial). Los links a la página para
 * sacar turno se comparan con los de verdad: si uno no existe, va el más
 * parecido o, si no se parece a ninguno, la página del negocio.
 */
export function corregirLinksCon(texto, validos, base) {
  if (!texto || !base) return texto;
  const prefijo = base.replace(/\/[^/]*$/, '/');
  return texto.replace(/https?:\/\/[^\s<>"')\]]+/g, (url) => {
    const fin = url.match(/[.,;:!?]+$/)?.[0] ?? '';
    const entero = fin ? url.slice(0, -fin.length) : url;
    // Lo que va después de ? o # (por ejemplo ?fijo=1) se conserva
    const corte = entero.search(/[?#]/);
    const limpio = corte < 0 ? entero : entero.slice(0, corte);
    const resto = corte < 0 ? '' : entero.slice(corte);
    if (!limpio.startsWith(prefijo) || validos.includes(limpio) || limpio === base) return url;
    const cercano = validos.map((v) => [v, distancia(v, limpio)]).sort((a, b) => a[1] - b[1])[0];
    return `${cercano && cercano[1] <= 4 ? cercano[0] : base}${resto}${fin}`;
  });
}

async function corregirLinks(texto, w) {
  if (!texto || !w?.slug || !/https?:\/\//.test(texto)) return texto;
  const base = `${PAGINAS_URL}/reservar/${w.slug}`;
  const validos = (await serviciosConTurno(w).catch(() => [])).map((s) => s.link);
  return corregirLinksCon(texto, validos, base);
}

export function sinRepetir(texto) {
  let t = String(texto ?? '').trim();
  if (!t) return t;
  // El mismo texto dos veces pegado, aunque no haya un salto de renglón en el medio
  const doble = t.match(/^([\s\S]{20,})\s*\1$/);
  if (doble) t = doble[1].trim();
  // El mensaje entero otra vez, después de un salto de renglón
  const inicio = planoParaComparar(t).slice(0, 24);
  if (inicio.length >= 20) {
    for (const m of t.matchAll(/\n+/g)) {
      const primera = t.slice(0, m.index).trim();
      const segunda = t.slice(m.index).trim();
      if (primera.length < 20 || segunda.length < 20) continue;
      if (planoParaComparar(segunda).startsWith(inicio) && parecido(primera, segunda) >= 0.6) {
        t = primera;
        break;
      }
    }
  }
  // Renglón por renglón
  const quedan = [];
  for (const renglon of t.split('\n')) {
    const r = renglon.trim();
    if (r && (SOLO_SIGNOS.test(r) || RESTO_DEL_MODELO.test(r))) continue;
    const plano = planoParaComparar(r);
    if (plano.length >= 30 && planoParaComparar(quedan.join('\n')).includes(plano)) continue;
    quedan.push(renglon);
  }
  return quedan.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Solo pruebas: reemplazar el simulador de la IA (con IA_MODE=simulado). */
export const _pruebasBot = { simulador: null };

/** Solo pruebas: ejecutar una herramienta del agente. */
export const _ejecutarHerramienta = (nombre, args, ctx) => ejecutar(nombre, args, ctx);

// ─── Simulador (IA_MODE=simulado) ──────────────────────────────────────────

const sinTildes = (t) =>
  String(t ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const NUMEROS = { una: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12 };
const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

/** El día que nombró la persona ("mañana", "el viernes"), como AAAA-MM-DD, o null. Solo para el simulador. */
export function diaDicho(texto, ahora = new Date()) {
  const t = sinTildes(texto);
  const hoy = diaLocal(ahora);
  const mas = (n) => diaLocal(new Date(new Date(`${hoy}T15:00:00Z`).getTime() + n * 86_400_000));
  if (/\bpasado manana\b/.test(t)) return mas(2);
  if (/\bmanana\b/.test(t) && !/\b(a|por|de) la manana\b/.test(t)) return mas(1);
  if (/\bhoy\b/.test(t)) return hoy;
  const dow = DIAS_SEMANA.findIndex((d) => new RegExp(`\\b${d}s?\\b`).test(t));
  if (dow === -1) return null;
  const hoyDow = new Date(`${hoy}T15:00:00Z`).getUTCDay();
  return mas((dow - hoyDow + 7) % 7 || 7);
}

/** Para cuántas personas ("para 4", "somos cuatro"), o null. Solo para el simulador. */
export function personasDichas(texto) {
  const t = sinTildes(texto);
  const m = t.match(/\b(?:para|somos|seremos|vamos|mesa de|mesa para)\s+(\d{1,2}|una?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b/) ?? t.match(/^\s*(\d{1,2}|una?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\s*(personas?)?\s*$/) ?? t.match(/\b(\d{1,2}|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\s+personas?\b/);
  if (!m) return null;
  const n = NUMEROS[m[1]] ?? Number(m[1]);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : null;
}

/** El horario que eligió de los ofrecidos: por la hora que dijo ("a las 10", "10:30") o el primero. */
function horarioElegido(horarios, texto) {
  const t = sinTildes(texto);
  const m = t.match(/\b(\d{1,2})[:.](\d{2})\b/) ?? t.match(/\ba las? (\d{1,2})\b/) ?? t.match(/\b(\d{1,2}) ?hs\b/);
  if (m) {
    const hora = `${String(m[1]).padStart(2, '0')}:${m[2] ?? '00'}`;
    const igual = horarios.find((h) => h.texto.includes(hora));
    if (igual) return igual;
  }
  if (/\b(el|la) (segund[oa]|ultim[oa])\b/.test(t) && horarios.length > 1) return /ultim/.test(t) ? horarios[horarios.length - 1] : horarios[1];
  return horarios[0];
}

function simuladorPara(perfil) {
  const cita = nombreCita(perfil);
  const necesidades = perfil.embudo.necesidades;
  // La que se nombra en el mensaje ("alquilar" → alquiler); si no, la primera.
  const elegir = (texto) =>
    necesidades.find((n) => [n.id, n.nombre.toLowerCase()].some((t) => texto.includes(t.slice(0, 5))))?.id ?? (necesidades.some((n) => n.id === 'catalogo') ? 'catalogo' : necesidades[0]?.id);
  return (mensajes) => {
    const ultimoTool = mensajes[mensajes.length - 1]?.role === 'tool';
    const usuario = [...mensajes].reverse().find((m) => m.role === 'user')?.content?.toLowerCase() || '';
    const sistema = mensajes[0].content;
    // Turnos y reservas (T6): lo que fue diciendo la persona y lo último que le dijo el agente
    const dichos = mensajes.filter((m) => m.role === 'user').map((m) => sinTildes(m.content)).reverse();
    const delBot = [...mensajes].reverse().find((m) => m.role === 'assistant' && typeof m.content === 'string' && m.content)?.content ?? '';
    const ofrecio = /tengo (lugar|mesa)|hay lugar|¿cuál te queda/i.test(delBot);
    const pregunto = ofrecio || /¿con quién|¿para qué servicio|¿a qué clase|¿para cuántas personas|¿te sirve otro día/i.test(delBot);
    const elige = /\b(dale|reserv|agend|anota|el primero|la primera|el segundo|la segunda|me sirve|confirm|perfecto|listo)|\ba las? \d|\b\d{1,2}[:.]\d{2}\b|\b\d{1,2} ?hs\b/.test(sinTildes(usuario));
    const daIgual = /me da (igual|lo mismo)|cualquiera|quien este|el que este|no importa|indistinto/.test(sinTildes(usuario));
    const bloqueServicios = sistema.match(/Servicios para turnos[^\n]*\n((?:- [^\n]+\n?)+)/)?.[1] ?? '';
    const listados = [...bloqueServicios.matchAll(/^- ([^(:\n]+?)(?: \(|,|:)/gm)].map((m) => m[1].trim());
    const atienden = (sistema.match(/^Quiénes atienden: ([^\n]+?)\. Si la persona/m)?.[1] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    const nombrado = (lista) => {
      for (const d of dichos) {
        const x = lista.find((n) => d.includes(sinTildes(n))) ?? lista.find((n) => sinTildes(n).split(' ')[0].length > 2 && new RegExp(`\\b${sinTildes(n).split(' ')[0]}\\b`).test(d));
        if (x) return x;
      }
      return null;
    };
    const profesionalDicho = atienden.length > 1 ? nombrado(atienden) : null;
    const diaPedido = dichos.map((d) => diaDicho(d)).find(Boolean) ?? null;
    // Correcciones del dueño (D3): si el cliente dijo algo parecido, responde como se corrigió
    if (!ultimoTool) {
      for (const m of sistema.matchAll(/- Si el cliente dice algo como "([^"]+)"[^\n]*?: respondé como "([^"]+)"/g)) {
        const clave = m[1].toLowerCase().replace(/[¿?¡!.,]/g, '').trim();
        if (clave && usuario.replace(/[¿?¡!.,]/g, '').includes(clave.slice(0, 40))) return { role: 'assistant', content: m[2] };
      }
    }
    const libres = [...sistema.matchAll(/inicio=(\S+)/g)].map((m) => m[1]);
    const llamarUna = (name, args) => ({ role: 'assistant', content: null, tool_calls: [{ id: `sim-${Date.now()}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
    if (ultimoTool) {
      const res = JSON.parse(mensajes[mensajes.length - 1].content);
      // Turnos
      const turnoAnterior = [...mensajes].reverse().filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content)).find((r) => r.turnos?.length)?.turnos?.[0];
      if (res.horarios?.length && turnoAnterior && /cambi|mov|pasa/.test(usuario)) return llamarUna('mover_turno', { turno_id: turnoAnterior.turno_id, inicio: res.horarios[res.horarios.length - 1].inicio });
      // Mesas (gastronomía): cuántos son → día → horario → confirmar
      if (res.horarios && res.personas) {
        if (!res.horarios.length) return { role: 'assistant', content: `Para ${res.personas} no me queda mesa esos días. ¿Te sirve otro día?` };
        if (ofrecio && elige) return llamarUna('reservar_mesa', { inicio: horarioElegido(res.horarios, usuario).inicio, personas: res.personas });
        return { role: 'assistant', content: `Para ${res.personas} tengo mesa el ${res.horarios.slice(0, 3).map((h) => h.texto).join(' o el ')}. ¿Cuál te queda mejor?` };
      }
      if (res.reservada) return { role: 'assistant', content: `¡Listo! Tu mesa para ${res.personas} quedó ${res.estado.startsWith('pendiente') ? 'pedida' : 'reservada'} para el ${res.reservada}. Si no podés venir, cancelala acá: ${res.link_para_cancelar}` };
      if (res.reservas && /cancel/.test(usuario)) return res.reservas.length ? llamarUna('cancelar_reserva', { reserva_id: res.reservas[0].reserva_id }) : { role: 'assistant', content: 'No encontré reservas tuyas por venir.' };
      if (res.reserva_cancelada) return { role: 'assistant', content: `Listo, cancelé tu reserva del ${res.reserva_cancelada}.` };
      // CV-38: preguntó qué turnos hay sin decir servicio → contesta de una con horarios, quién atiende y servicios
      if (res.sin_servicio) {
        if (!res.horarios?.length) return { role: 'assistant', content: 'Esos días no tengo lugar. ¿Te sirve otro día?' };
        const lugares = res.horarios.slice(0, 3).map((h) => `${h.texto}${h.clase ? ` (${h.clase})` : ''}${h.con?.length ? ` con ${h.con.join(' o ')}` : ''}`);
        return { role: 'assistant', content: `Tengo lugar el ${lugares.join(', el ')}.${res.profesionales?.length ? ` Atienden ${res.profesionales.join(' y ')}.` : ''} ¿Qué ${res.es_clase ? 'clase' : 'servicio'} te interesa? Tenemos ${res.servicios.map((x) => x.nombre).join(', ')}.` };
      }
      // Turnos: servicio → con quién (si atiende más de una persona) → día → horario → confirmar
      if (res.ok === false && res.profesionales?.length) return { role: 'assistant', content: `No tengo a esa persona en el equipo. ¿Con quién preferís atenderte? ${res.profesionales.join(' o ')}.` };
      if (res.horarios?.length && res.profesionales?.length > 1 && !daIgual && !(ofrecio && elige)) return { role: 'assistant', content: `¿Con quién preferís atenderte? ${res.profesionales.join(' o ')}. Si te da igual, te paso los primeros horarios.` };
      if (res.horarios?.length && ((ofrecio && elige) || (!pregunto && /dale|reserv|agend|el primero|me sirve/.test(usuario)))) {
        return llamarUna('sacar_turno', { servicio: res.servicio, inicio: horarioElegido(res.horarios, usuario).inicio, ...(res.con ? { profesional: res.con } : {}) });
      }
      if (res.horarios) {
        if (!res.horarios.length) return { role: 'assistant', content: 'Esos días no tengo lugar. ¿Te sirve otro día?' };
        const con = res.con ? `Con ${res.con} tengo` : 'Tengo';
        const ofrecidos = res.horarios.slice(0, res.es_clase ? 3 : 2).map((h) => `${h.texto}${res.es_clase ? ` (${h.lugares === 1 ? 'queda 1 lugar' : `quedan ${h.lugares} lugares`})` : ''}`);
        return { role: 'assistant', content: `${con} lugar el ${ofrecidos.join(' o el ')}. ¿Cuál te queda mejor?` };
      }
      if (res.turnos && /cancel/.test(usuario)) return res.turnos.length ? llamarUna('cancelar_turno', { turno_id: res.turnos[0].turno_id }) : { role: 'assistant', content: 'No encontré turnos tuyos por venir.' };
      if (res.turnos && /cambi|mov|pasa/.test(usuario)) return res.turnos.length ? llamarUna('turnos_libres', { servicio: res.turnos[0].servicio }) : { role: 'assistant', content: 'No encontré turnos tuyos por venir.' };
      if (res.cancelado) return { role: 'assistant', content: `Listo, cancelé tu turno del ${res.cancelado}.` };
      if (res.cuando && res.estado && res.es_clase) return { role: 'assistant', content: `¡Listo! Ya tenés tu lugar en la clase de ${res.servicio} del ${res.cuando}${res.estado.startsWith('pendiente') ? ' (te lo confirman en un rato)' : ''}. Si no podés venir, cancelalo acá: ${res.link_para_cancelar}` };
      if (res.cuando && res.estado) return { role: 'assistant', content: `¡Listo! Tu turno de ${res.servicio}${res.con ? ` con ${res.con}` : ''} quedó ${res.estado.startsWith('pendiente') ? 'pedido' : 'confirmado'} para el ${res.cuando}. Si no podés venir, cancelalo acá: ${res.link_para_cancelar}` };
      if (res.cuando && res.servicio) return { role: 'assistant', content: `Listo, pasé tu turno de ${res.servicio} al ${res.cuando}.` };
      // Propiedades
      if (res.propiedades) return { role: 'assistant', content: res.propiedades.length ? `Tengo estas que te pueden servir: ${res.propiedades.map((x) => x.nombre).join(', ')}. ¿Querés que coordinemos para verlas?` : 'Ahora no tengo nada así, te aviso apenas entre algo parecido.' };
      if (res.cuando) return { role: 'assistant', content: `¡Listo! Quedamos el ${res.cuando}. Te escribe alguien del equipo para confirmar.` };
      if (/persona|humano/.test(usuario)) return { role: 'assistant', content: 'Dale, ya le aviso al equipo y en breve te escribe alguien.' };
      if (!cita) return { role: 'assistant', content: 'Perfecto, lo anoté. ¿Hay algo más que quieras contarme?' };
      return { role: 'assistant', content: `Perfecto, lo anoté. Para verlo bien, ¿te parece una ${cita} corta? Tengo lugar el ${sistema.match(/texto=([^\n]+)/)?.[1] || 'jueves a la mañana'}.` };
    }
    const llamadas = [];
    const llamar = (name, args) => llamadas.push({ id: `sim-${llamadas.length}`, type: 'function', function: { name, arguments: JSON.stringify(args) } });
    if (/persona|humano|alguien del equipo/.test(usuario)) llamar('pasar_a_persona', { motivo: 'Pidió hablar con una persona' });
    const negocio = usuario.match(/tengo (un|una) ([a-záéíóúñ ]+?)(?: en | que |,|\.|$)/);
    if (negocio) llamar('registrar_datos', { rubro: negocio[2].trim(), ciudad: usuario.match(/ en ([a-záéíóúñ]+)/)?.[1] });
    if (perfil.ventas && /mostrar mis productos|catálogo|catalogo|busco|quiero (comprar|alquilar|vender)/.test(usuario)) {
      const necesidad = elegir(usuario);
      llamar('calificar', { ...(necesidad ? { necesidad } : {}), semaforo: 'verde', problema: 'Quiere avanzar con una necesidad concreta' });
    }
    if (cita && /(dale|sí|si),? .*(jueves|lunes|martes|miércoles|viernes|mañana|\d)/.test(usuario) && libres.length) llamar('agendar_reunion', { inicio: libres[0] });
    if (perfil.plantillas.includes('inmobiliaria') && llamadas.some((l) => l.function.name === 'calificar')) llamar('buscar_propiedades', {});
    if (perfil.turnos && perfil.tipoNegocio === 'gastronomia' && !llamadas.length) {
      const sigue = /mesa|reserv|comer|cenar|almorzar/.test(sinTildes(usuario)) || pregunto;
      if (/reserva|mesa/.test(usuario) && /cancel/.test(usuario)) llamar('mis_reservas', {});
      else if (sigue) {
        const personas = dichos.map((d) => personasDichas(d)).find(Boolean) ?? null;
        if (!personas) return { role: 'assistant', content: '¡Dale! ¿Para cuántas personas es la mesa?' };
        llamar('mesas_libres', { personas, ...(diaPedido ? { dia: diaPedido } : {}) });
      }
    } else if (perfil.turnos && !llamadas.length) {
      const servicio = nombrado(listados) ?? listados[0] ?? null;
      const sigue = /turno|dale|reserv|agend|clase|anota/.test(sinTildes(usuario)) || pregunto;
      if (/turno|clase/.test(usuario) && /cancel|cambi|mov|pasa/.test(usuario)) llamar('mis_turnos', {});
      else if (!nombrado(listados) && /que turnos|turnos (de|para) (hoy|manana)|que (horarios|clases) (hay|tienen)|quien atiende/.test(sinTildes(usuario))) llamar('turnos_libres', { ...(diaPedido ? { dia: diaPedido } : {}) });
      else if (servicio && sigue) llamar('turnos_libres', { servicio, ...(profesionalDicho ? { profesional: profesionalDicho } : {}), ...(diaPedido ? { dia: diaPedido } : {}) });
    }
    if (llamadas.length) return { role: 'assistant', content: null, tool_calls: llamadas };
    // Atención (Bloque 16 bis): no saca turnos; pasa el link para sacarlo solo
    if (perfil.atencion?.conTurnos && /turno|reserv|clase|mesa|agend|anota/.test(sinTildes(usuario))) {
      const link = sistema.match(/https?:\/\/\S+\/reservar\/\S+/)?.[0];
      return { role: 'assistant', content: link ? `Por acá no saco turnos, pero lo sacás vos en un minuto desde este link: ${link}` : 'Por acá no saco turnos: en breve te escribe alguien del equipo para coordinarlo.' };
    }
    if (/cuánto|cuanto|precio|sale/.test(usuario)) return { role: 'assistant', content: respuestaSegura(perfil) };
    return { role: 'assistant', content: '¡Hola! Gracias por escribirnos. Contame, ¿qué estás buscando?' };
  };
}

/** Mensaje de sistema completo: cómo vende la empresa, reglas y datos de ahora. */
async function armarSistema({ w, perfil, prompt, contacto = null, lead = null, libres, prueba = false, tema = null, temaAntes = null, temas = null, canal = 'whatsapp' }) {
  const ahora = formateador('es-AR', { dateStyle: 'full', timeStyle: 'short' }).format(new Date());
  const cita = nombreCita(perfil);
  const etapa = lead ? etapaPorId(perfil, lead.stage)?.nombre || lead.stage : null;
  const necesidad = lead?.necesidad ? perfil.embudo.necesidades.find((n) => n.id === lead.necesidad)?.nombre || lead.necesidad : null;
  const campos = lead ? perfil.embudo.campos.filter((c) => c.tipo !== 'dominio' && lead.campos?.[c.id]).map((c) => `${c.nombre.toLowerCase()} ${lead.campos[c.id]}`) : [];
  const mesas = perfil.turnos && perfil.tipoNegocio === 'gastronomia';
  const servicios = (perfil.turnos && !mesas) || (perfil.atencion?.conTurnos && perfil.tipoNegocio !== 'gastronomia') ? await serviciosConTurno(w) : [];
  // Quiénes atienden (T6): solo si hay más de una persona y no son clases
  const atienden = perfil.turnos && perfil.tipoNegocio === 'servicios' && w?.id ? (await equipoActivo(w.id)).map((p) => p.name) : [];
  // Lo que ya se sabe que le gusta al cliente (T5, confirmado por una persona)
  const gustos = perfil.turnos && contacto?.id && !prueba ? await preferenciasParaElBot(w.id, contacto).catch(() => null) : null;
  const datos = [
    `Hoy es ${ahora} (hora del negocio: ${zonaActual()}).`,
    `Nuestra empresa (la que atiende este ${nombreCanal(canal)}): ${nombreEmpresa(w)}. No es el negocio del cliente.`,
    // Instagram y Facebook (05/10): el agente también atiende los mensajes directos
    canal !== 'whatsapp'
      ? `Esta charla es por ${nombreCanal(canal)} (mensaje directo), no por WhatsApp: no digas que es WhatsApp. ${contacto?.phone ? 'Ya tenemos su WhatsApp.' : 'Todavía no tenemos su WhatsApp: si saca un turno o una reserva, pedíselo para mandarle el recordatorio y guardalo con registrar_datos.'}`
      : '',
    prueba
      ? 'Contacto: sin datos todavía (esto es una prueba).'
      : contacto
        ? `Contacto: ${[contacto.name && `nombre ${contacto.name}`, contacto.company && `negocio ${contacto.company}`, contacto.rubro && `rubro ${contacto.rubro}`, contacto.ciudad && `ciudad ${contacto.ciudad}`, contacto.email && `mail ${contacto.email}`, contacto.website && `web ${contacto.website}`].filter(Boolean).join(', ') || 'sin datos todavía'}.`
        : 'Contacto: sin datos todavía.',
    !perfil.ventas || prueba
      ? ''
      : lead
        ? `Oportunidad abierta: etapa ${etapa}, semáforo ${lead.semaforo || 'sin marcar'}, necesidad ${necesidad || 'sin definir'}${campos.length ? `, ${campos.join(', ')}` : ''}${lead.problema ? `, problema: ${lead.problema}` : ''}.`
        : 'Todavía no hay oportunidad: se crea sola cuando califiques.',
    cita
      ? libres.length
        ? `Horarios libres para una ${cita} de 30 minutos (ofrecé dos o tres${cita === 'visita' ? '; si no le sirven o pide otro día, buscá en esta lista: hay para los próximos días hábiles' : ''}):\n${libres.map((h) => `- inicio=${h.inicio} texto=${h.texto}`).join('\n')}`
        : `No hay horarios libres para una ${cita}: no propongas días ni horas. Si quiere una ${cita}, decile que ${perfil.bot.responsable || 'alguien del equipo'} le escribe a la brevedad para coordinarla y usá pasar_a_persona para avisarle al equipo.`
      : '',
    perfil.atencion?.conTurnos
      ? perfil.tipoNegocio === 'gastronomia'
        ? w?.slug ? `Link para reservar mesa (pasalo, no reserves vos): ${PAGINAS_URL}/reservar/${w.slug}` : ''
        : servicios.length
          ? `Links para sacar turno (pasalos, no los saques vos):\n${servicios.map((e) => `- ${e.nombre}: ${e.link}`).join('\n')}`
          : ''
      : mesas
      ? `Reservas de mesa: usá mesas_libres y reservar_mesa (antes preguntá para cuántas personas y qué día).${w?.slug ? ` Link por si prefiere reservar solo: ${PAGINAS_URL}/reservar/${w.slug}` : ''}`
      : servicios.length
        ? `Servicios para turnos (en turnos_libres y sacar_turno usá el nombre tal cual; el link es por si prefiere elegir solo el día y la hora):\n${servicios.map((e) => `- ${e.nombre}${e.minutos ? ` (${e.minutos} min${e.cupo ? `, clase con ${e.cupo} lugares` : ''})` : ''}${e.precio ? `, ${e.precio}` : ''}: ${e.link}`).join('\n')}`
        : perfil.turnos
          ? perfil.tipoNegocio === 'clases' ? 'Todavía no hay clases para anotarse online: tomá qué necesita y pasá la charla a una persona.' : 'Todavía no hay servicios con turno online: tomá qué necesita y pasá la charla a una persona.'
          : '',
    atienden.length > 1 ? `Quiénes atienden: ${atienden.join(', ')}. Si la persona quiere atenderse con alguien en particular, pasalo en "profesional".` : '',
    gustos ? `Lo que ya sabemos de este cliente: ${gustos}. Ofrecele eso primero, sin darlo por hecho.` : '',
    // CV-161: la dirección (si se puede dar), la web y las redes del negocio
    textoDelNegocioParaIA(w, perfil.bot.responsable || undefined),
  ]
    .filter(Boolean)
    .join('\n');
  const linkTurnos = mesas && w?.slug ? `${PAGINAS_URL}/reservar/${w.slug}` : (servicios[0]?.link?.replace(/\/[^/]+$/, '') ?? null);
  const correcciones = textoDeCorrecciones(w?.config?.bot?.correcciones);
  // BOT2: un número con varias tareas trabaja un tema por vez
  const bloqueTema = temas?.length > 1 && tema ? textoDelTema({ perfil, tema, temaAntes, temas, conPromptPropio: !!prompt?.trim() }) : '';
  return [`${prompt?.trim() || promptPorDefecto(perfil, w)}`, bloqueTema, reglasFijas(perfil, w), saludoYCierre(perfil, w, { linkTurnos }), correcciones, `Datos de ahora:\n${datos}`].filter(Boolean).join('\n\n');
}

/**
 * El tema de ahora (BOT2), para un número que atiende varias cosas: hace solo
 * lo de ese tema y, si la persona cambió de tema, no arrastra lo anterior.
 */
function textoDelTema({ perfil, tema, temaAntes, temas, conPromptPropio }) {
  const nombre = (t) => nombreTema(perfil, t);
  const otros = temas.filter((t) => t !== tema).map((t) => nombre(t).toLowerCase());
  const r = [`Tema de ahora: ${nombre(tema)}. Trabajá solo este tema, con sus pasos y sus herramientas.`];
  if (temaAntes && temaAntes !== tema) r.push(`- La persona cambió de tema (antes hablaban de ${nombre(temaAntes).toLowerCase()}). Eso ya quedó atrás: no lo retomes ni lo mezcles con esto, salvo que ella lo pida.`);
  if (otros.length) r.push(`- Este número también atiende ${otros.join(' y ')}: si en el mismo mensaje pregunta por eso, contestá primero lo de ${nombre(tema).toLowerCase()} y decile que después lo ven.`);
  if (conPromptPropio) r.push(...partesDelRubro(perfil).pasos);
  return r.join('\n');
}

// ─── Atender un mensaje ────────────────────────────────────────────────────

const ESPERA_MS = Number(process.env.BOT_ESPERA_MS ?? 2500);
/** Si una persona escribió en la charla hace menos que esto, el agente se hace a un lado. */
export const PERSONA_RECIENTE_MS = 30 * 60_000;

/**
 * La última respuesta del equipo (una persona desde el CRM o desde la app del
 * celular) de los últimos 30 minutos, o null. `sent_by` = miembro:… o app.
 */
function ultimaRespuestaDelEquipo(conversacionId, ahora = Date.now()) {
  return supabase
    .from('mensajes')
    .select('id, created_at')
    .eq('conversacion_id', conversacionId)
    .eq('direction', 'outbound')
    .or('sent_by.like.miembro:%,sent_by.eq.app')
    .gte('created_at', new Date(ahora - PERSONA_RECIENTE_MS).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
}

/**
 * Hasta cuándo el agente queda callado porque respondió alguien del equipo, o
 * null. "Que vuelva a responder ya" (CV-09) deja la marca `bot_reanudado_at`
 * en la charla: lo que el equipo respondió antes de esa marca no cuenta.
 */
export function calladoHasta(persona, reanudadoAt = null) {
  if (!persona) return null;
  if (reanudadoAt && new Date(persona.created_at) <= new Date(reanudadoAt)) return null;
  return new Date(new Date(persona.created_at).getTime() + PERSONA_RECIENTE_MS);
}

/**
 * ¿Hay algún motivo para que el agente no responda ahora? Se mira al empezar y
 * otra vez justo antes de mandar: la IA tarda unos segundos y en el medio
 * alguien pudo tocar "la tomo yo", responder a mano (desde el CRM o desde la
 * app del celular) o el cliente mandar otro mensaje. Devuelve el motivo o null.
 */
export async function motivoParaNoResponder({ conversacionId, mensajeId, derivoElBot = false }) {
  const [{ data: c }, { data: ultimo }, { data: persona }] = await Promise.all([
    // select *: si la columna bot_reanudado_at (0052) todavía no está, el agente sigue andando
    supabase.from('conversaciones').select('*').eq('id', conversacionId).maybeSingle(),
    supabase
      .from('mensajes')
      .select('id')
      .eq('conversacion_id', conversacionId)
      .eq('direction', 'inbound')
      .is('deleted_at', null)
      .order('sent_at', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    ultimaRespuestaDelEquipo(conversacionId),
  ]);
  if (!c) return 'no_aplica';
  if (c.bot_pausado) return 'pausado';
  // derivoElBot: la charla la pasó a una persona el propio agente en esta respuesta
  // (AU-21) y tiene que avisarle al cliente, aunque haya escrito algo más en el
  // medio (el trabajo de ese mensaje ya no va a responder: la charla está derivada).
  if (c.derivada && !derivoElBot) return 'derivada';
  if (ultimo && ultimo.id !== mensajeId && !derivoElBot) return 'hay_uno_mas_nuevo';
  if (calladoHasta(persona, c.bot_reanudado_at)) return 'respondio_una_persona';
  return null;
}

// ─── Estado del agente en una charla (CV-09) ──────────────────────────────────

const horaAr = (d) => formateador('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const diaAr = (d) => formateador('en-CA', {}).format(d);

/** "a las 18:30", "mañana a las 9:00" o "el lunes a las 9:00". */
export function cuandoVuelve(d, ahora = new Date()) {
  const hora = `a las ${horaAr(d)}`;
  if (diaAr(d) === diaAr(ahora)) return hora;
  if (diaAr(d) === diaAr(new Date(ahora.getTime() + 86_400_000))) return `mañana ${hora}`;
  const dia = formateador('es-AR', { weekday: 'long' }).format(d);
  return `el ${dia} ${hora}`;
}

/**
 * Qué pasa con el agente en esta charla, con las mismas reglas que usa
 * atenderConBot (sin gastar IA): el canal, la IA de la empresa, el agente del
 * número, la pausa, la derivación, el horario del número y los 30 minutos
 * después de que respondió alguien del equipo. `puede` dice qué botones ve
 * quien pregunta: prender el agente del número (dueño o administrador) y que
 * vuelva a responder en la charla (quien puede escribir en ella).
 */
export async function estadoDelBot({ ws, conversacionId, puede = {}, ahora = new Date() }) {
  const [{ data: conv }, { w, perfil }, { data: cfg }, { data: persona }] = await Promise.all([
    supabase.from('conversaciones').select('*').eq('id', conversacionId).eq('workspace_id', ws).maybeSingle(),
    empresaConPerfil(ws),
    supabase.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', ws).eq('module_key', 'sales').maybeSingle(),
    ultimaRespuestaDelEquipo(conversacionId, ahora.getTime()),
  ]);
  if (!conv) return null;
  const prendido = cfg?.auto_reply_per_waba?.[conv.cuenta] === true;
  const estado = (clave, texto, extra = {}) => ({ estado: clave, texto, prendido, hasta: null, accion: null, ...extra });
  const reanudar = (texto, id = 'reanudar') => (puede.reanudar ? { id, texto } : null);

  if (!admite(conv.canal, 'bot')) return estado('solo_whatsapp', 'El agente no atiende este canal', { prendido: false });
  const donde = conv.canal === 'whatsapp' ? 'este número' : 'esta cuenta';
  if (!w || w.suspendida_at) return estado('suspendida', 'La empresa está suspendida: el agente no responde');
  if (!w.ai_features_enabled) return estado('ia_apagada', 'La IA de la empresa está apagada: el agente no responde. Se prende en Automatizaciones');
  if (!prendido) return estado('apagado', `El agente está apagado en ${donde}`, { accion: puede.prender ? { id: 'prender', texto: 'Prenderlo' } : null });
  if (conv.bot_pausado) return estado('pausado', `Pausado en esta charla${conv.bot_pausado_por ? ` (lo pausó ${conv.bot_pausado_por})` : ''}`, { accion: reanudar('Que vuelva a responder') });
  if (conv.derivada) return estado('derivada', 'Pasado a una persona', { motivo: conv.derivada_motivo ?? null, accion: reanudar('Que vuelva a responder') });

  const { bot } = await botDelNumero(ws, { clave: conv.cuenta });
  const efectivo = botEfectivo(perfil, bot);
  const negocio = horarioDelNegocio(w);
  if (!dentroDelHorario(efectivo.horario, negocio, ahora)) {
    const vuelve = proximoDentroDelHorario(efectivo.horario, negocio, ahora);
    return estado('fuera_de_horario', vuelve ? `Fuera del horario del agente (vuelve ${cuandoVuelve(vuelve, ahora)})` : 'Fuera del horario del agente', { hasta: vuelve?.toISOString() ?? null });
  }
  const hasta = calladoHasta(persona, conv.bot_reanudado_at);
  if (hasta && hasta > ahora) {
    return estado('callado', `Callado hasta las ${horaAr(hasta)} porque respondió alguien del equipo`, { hasta: hasta.toISOString(), accion: reanudar('Que vuelva a responder ya', 'reanudar_ya') });
  }
  return estado('responde', `El agente responde en ${donde}`);
}

// Herramientas que solo miran (no cambian nada): no hace falta frenarlas.
const SOLO_MIRAN = new Set(['turnos_libres', 'mis_turnos', 'buscar_propiedades', 'mesas_libres', 'mis_reservas', 'mis_clases_fijas', 'lugares_fijos', 'ver_catalogo', 'mis_pedidos']);

/**
 * Antes de cada acción del agente (SA-07): además de la charla (pausa, derivada,
 * mensaje más nuevo o persona que respondió), que la empresa siga activa, con
 * la IA prendida y el agente prendido para ese número.
 */
async function motivoParaNoSeguir({ ws, conv, mensajeId, derivoElBot = false }) {
  const [charla, { data: w }, { data: cfg }] = await Promise.all([
    motivoParaNoResponder({ conversacionId: conv.id, mensajeId, derivoElBot }),
    supabase.from('workspaces').select('ai_features_enabled, suspendida_at').eq('id', ws).maybeSingle(),
    supabase.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', ws).eq('module_key', 'sales').maybeSingle(),
  ]);
  if (charla) return charla;
  if (!w || w.suspendida_at) return 'empresa_suspendida';
  if (!w.ai_features_enabled) return 'ia_apagada';
  if (cfg?.auto_reply_per_waba?.[conv.cuenta] !== true) return 'bot_apagado';
  return null;
}

/** Si el agente llegó a hacer algo antes de frenarse, queda en el historial (sin respuesta al cliente). */
async function anotarLoHecho(ctx, usadas) {
  const hechas = usadas.filter((h) => !SOLO_MIRAN.has(h));
  if (!hechas.length) return;
  await registrarActividad({
    workspaceId: ctx.ws,
    contactId: ctx.contacto?.id ?? null,
    leadId: ctx.lead?.id ?? null,
    tipo: 'bot',
    detalle: { resumen: 'hizo esto antes de que una persona tomara la charla (no respondió)', herramientas: hechas },
  }).catch((err) => console.warn('[bot] no se pudo anotar:', err.message));
}

export function lineaMensaje(m) {
  if (m.transcripcion) return `[nota de voz] ${m.transcripcion}`;
  if (m.type === 'image') return `[foto]${m.body ? ` ${m.body}` : ''}`;
  if (m.type === 'audio') return '[nota de voz sin transcripción]';
  if (m.type === 'video') return `[video]${m.body ? ` ${m.body}` : ''}`;
  if (m.type === 'document') return `[documento]${m.body ? ` ${m.body}` : ''}`;
  if (m.type === 'location') return `[ubicación] ${m.body || ''}`;
  return m.body || `(${m.type})`;
}

/**
 * Se llama por cada mensaje entrante de WhatsApp. Responde si el agente está
 * prendido para ese número y esa charla no está pausada ni derivada.
 *
 * Bloque 16 bis: usa el agente de ese número (tareas, instrucciones, saludo,
 * horario, herramientas y a quién deriva; lo que no tiene lo hereda de la
 * configuración general). Con varias tareas, detecta el tema y trabaja solo
 * ese (BOT2).
 *
 * recuperar (AU-22, lo pasa la bandeja de trabajos): lo que ya se decidió o
 * se hizo en un intento anterior de este mismo mensaje. { decision } = la
 * respuesta ya armada (solo falta mandarla); { acciones } = herramientas que
 * ya se ejecutaron (no se repiten: se devuelve lo que dieron). anotarAccion y
 * anotarDecision las guardan antes de seguir. La respuesta sale con una clave
 * estable (bot:<mensaje>): si se manda dos veces, WhatsApp la manda una.
 */
/** Cuántas veces puede ponerse a pensar el agente en una charla por ventana: el doble de las respuestas (mínimo 6). */
export const maximoDeVueltas = (maximoRespuestas) => Math.max(6, 2 * (Number(maximoRespuestas) || 12));

export async function atenderConBot({ workspaceId: ws, conversacionId, mensajeId, espera = ESPERA_MS, recuperar = null }) {
  const [{ data: conv }, { w, perfil: perfilEmpresa }, { data: cfg }] = await Promise.all([
    supabase.from('conversaciones').select('*').eq('id', conversacionId).maybeSingle(),
    empresaConPerfil(ws),
    supabase.from('ai_settings').select('*').eq('workspace_id', ws).eq('module_key', 'sales').maybeSingle(),
  ]);
  if (!conv || !w || !admite(conv.canal, 'bot')) return { respondio: false, motivo: 'no_aplica' };
  if (!w.ai_features_enabled) return { respondio: false, motivo: 'ia_apagada' };
  if (!cfg || cfg.auto_reply_per_waba?.[conv.cuenta] !== true) return { respondio: false, motivo: 'bot_apagado' };
  if (conv.bot_pausado) return { respondio: false, motivo: 'pausado' };
  // Si en un intento anterior el propio agente ya la pasó a una persona, igual le avisa al cliente (AU-21)
  const derivoAntes = !!recuperar?.decision?.derivada || Object.keys(recuperar?.acciones ?? {}).some((k) => k.startsWith('pasar_a_persona:'));
  // CV-23: derivada y sin respuesta del equipo todavía: el agente solo le dice que ya están avisados (una vez)
  if (conv.derivada && !derivoAntes) return yaEstanAvisados({ ws, w, conv, mensajeId, espera, perfilEmpresa });

  // El agente de este número (BOT1) y si es su horario
  const { bot: botNumero } = await botDelNumero(ws, { clave: conv.cuenta });
  const efectivo = botEfectivo(perfilEmpresa, botNumero);
  const decision = recuperar?.decision ?? null;
  if (!decision && !dentroDelHorario(efectivo.horario, horarioDelNegocio(w))) return { respondio: false, motivo: 'fuera_de_horario' };

  let respuesta = '';
  let usadas = [];
  let ctx;
  let perfil;
  if (decision) {
    // AU-22: ya se había decidido qué contestar (y se hizo lo que había que
    // hacer); solo faltaba mandarlo. No se vuelve a pensar ni a ejecutar nada.
    perfil = perfilDelTema(perfilEmpresa, efectivo, decision.tema ?? conv.tema ?? efectivo.tareas[0]);
    ctx = { ws, w, conv, contacto: null, perfil, efectivo, tema: decision.tema ?? null, lead: null, libres: [], derivada: !!decision.derivada };
    respuesta = decision.respuesta;
    usadas = decision.herramientas ?? [];
  } else {
    // Si mandan varios mensajes seguidos, se responde una vez al último.
    if (espera > 0) await new Promise((r) => setTimeout(r, espera));
    const antes = await motivoParaNoResponder({ conversacionId, mensajeId, derivoElBot: derivoAntes });
    if (antes) return { respondio: false, motivo: antes };

    // Cupo del agente por charla (después pasa a una persona)
    const ventanaMin = cfg.whatsapp_cooldown_window_min ?? 60;
    const maximo = cfg.whatsapp_cooldown_messages ?? 12;
    const { count } = await supabase
      .from('mensajes')
      .select('id', { count: 'exact', head: true })
      .eq('conversacion_id', conversacionId)
      .eq('sent_by', 'bot')
      .gte('sent_at', new Date(Date.now() - ventanaMin * 60_000).toISOString());
    // Auditoría 08/12/2026: el cupo de arriba cuenta respuestas MANDADAS. Si el
    // cliente escribe justo mientras el agente piensa, esa respuesta se descarta
    // (hay_uno_mas_nuevo) pero la IA ya se pagó. Por eso también se cuentan las
    // veces que el agente se pone a pensar en esta charla (con margen para los
    // mensajes seguidos): pasado ese tope, la charla pasa a una persona.
    const pensoDeMas = !dentroDelLimite(`bot-piensa:${conversacionId}`, maximoDeVueltas(maximo), ventanaMin * 60_000);
    if ((count ?? 0) >= maximo || pensoDeMas) {
      // BOT3: se asigna según el número y el tema (si nadie la tenía)
      const destino = !conv.asignada_a ? await aQuienDerivar(ws, efectivo, conv.tema) : null;
      await supabase.from('conversaciones').update({ derivada: true, derivada_motivo: 'El agente llegó a su límite de respuestas', derivada_at: new Date().toISOString(), ...(destino ? { asignada_a: destino.id } : {}) }).eq('id', conversacionId);
      await avisar({ workspaceId: ws, tipo: 'derivada', titulo: 'Una charla necesita que sigas vos', cuerpo: 'El agente llegó a su límite de respuestas en esta charla.', link: `/crm/chats?charla=${conversacionId}`, mail: true, responsable: destino?.id ?? conv.asignada_a ?? null });
      return { respondio: false, motivo: 'cupo' };
    }

    const { data: contacto } = conv.contact_id
      ? await supabase.from('contacts').select('*').eq('id', conv.contact_id).maybeSingle()
      : { data: null };

    const { data: historial } = await supabase
      .from('mensajes')
      .select('direction, type, body, transcripcion, sent_by, sent_at')
      .eq('conversacion_id', conversacionId)
      .is('deleted_at', null)
      .order('sent_at', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(24);
    const enOrden = (historial ?? []).reverse();

    // BOT2: de qué habla ahora (con una sola tarea, esa). Queda en la charla.
    const temaAntes = conv.tema ?? null;
    let tema;
    try {
      tema = await detectarTema({ ws, perfil: perfilEmpresa, tareas: efectivo.tareas, actual: temaAntes, lineas: enOrden.map((m) => ({ rol: m.direction === 'inbound' ? 'cliente' : 'bot', texto: lineaMensaje(m) })) });
    } catch (err) {
      if (err.code === 'IA_SIN_CUPO') return { respondio: false, motivo: 'sin_cupo' };
      if (err.code === 'IA_CUPO_DESCONOCIDO') return { respondio: false, motivo: 'cupo_desconocido' };
      throw err;
    }
    if (tema !== temaAntes) {
      await supabase.from('conversaciones').update({ tema, tema_at: new Date().toISOString() }).eq('id', conversacionId);
      conv.tema = tema;
    }
    perfil = perfilDelTema(perfilEmpresa, efectivo, tema);
    ctx = { ws, w, conv, contacto, perfil, efectivo, tema, lead: perfil.ventas ? await oportunidadAbierta(ws, conv.contact_id) : null, libres: perfil.bot.cita ? await libresOVacio(ws, opcionesDeCita(perfil)) : [], derivada: derivoAntes };

    const sistema = await armarSistema({ w, perfil, prompt: efectivo.prompt ?? cfg.whatsapp_system_prompt, contacto, lead: ctx.lead, libres: ctx.libres, tema, temaAntes, temas: efectivo.tareas, canal: conv.canal });
    const herramientas = herramientasPara(perfil);
    // AU-08: el agente solo ejecuta lo que se le ofreció a este rubro (y a este número y tema), aunque el modelo nombre otra cosa
    const ofrecidas = new Set(herramientas.map((h) => h.function.name));
    const simular = _pruebasBot.simulador ?? simuladorPara(perfil);
    const mensajes = [{ role: 'system', content: sistema }, ...enOrden.map((m) => ({ role: m.direction === 'inbound' ? 'user' : 'assistant', content: lineaMensaje(m) }))];
    const yaHechas = { ...(recuperar?.acciones ?? {}) };

    try {
      for (let vuelta = 0; vuelta < maxVueltasHerramientas(); vuelta++) {
        const msg = await chat({ workspaceId: ws, uso: 'bot_whatsapp', canal: 'whatsapp', mensajes, herramientas, simular });
        if (msg.tool_calls?.length) {
          mensajes.push({ role: 'assistant', content: msg.content ?? null, tool_calls: msg.tool_calls });
          for (const llamada of msg.tool_calls) {
            let args = {};
            try {
              args = JSON.parse(llamada.function.arguments || '{}');
            } catch {
              /* argumentos rotos: se ejecuta vacío */
            }
            const nombre = llamada.function.name;
            if (!ofrecidas.has(nombre)) {
              mensajes.push({ role: 'tool', tool_call_id: llamada.id, content: JSON.stringify({ ok: false, error: 'Esa herramienta no está disponible acá. No la uses.' }) });
              continue;
            }
            // AU-21: si ya pasó la charla a una persona, no hace nada más; solo le avisa al cliente
            if (ctx.derivada && !SOLO_MIRAN.has(nombre)) {
              mensajes.push({ role: 'tool', tool_call_id: llamada.id, content: JSON.stringify({ ok: false, error: 'Ya pasaste la charla a una persona: no hagas nada más. Solo avisale al cliente que enseguida le escribe alguien del equipo.' }) });
              continue;
            }
            // Mientras la IA pensaba pudo cambiar todo: antes de hacer algo, se mira de nuevo
            if (!SOLO_MIRAN.has(nombre)) {
              const frenar = await motivoParaNoSeguir({ ws, conv, mensajeId, derivoElBot: !!ctx.derivada });
              if (frenar) {
                await anotarLoHecho(ctx, usadas);
                return { respondio: false, motivo: frenar, herramientas: usadas, frenada: nombre };
              }
            }
            // AU-22: la misma acción ya se hizo en un intento anterior → no se repite (por ejemplo, otra mesa)
            const claveAccion = SOLO_MIRAN.has(nombre) ? null : `${nombre}:${claveDeArgs(args)}`;
            let resultado;
            if (claveAccion && yaHechas[claveAccion]) {
              resultado = yaHechas[claveAccion];
              if (nombre === 'pasar_a_persona' && resultado.ok) ctx.derivada = true;
            } else {
              try {
                resultado = await ejecutar(nombre, args, ctx);
              } catch (err) {
                resultado = { ok: false, error: err.message };
              }
              if (claveAccion && resultado?.ok !== false && recuperar?.anotarAccion) {
                yaHechas[claveAccion] = resultado;
                await recuperar.anotarAccion(claveAccion, resultado);
              }
            }
            usadas.push(nombre);
            mensajes.push({ role: 'tool', tool_call_id: llamada.id, content: JSON.stringify(resultado) });
          }
          continue;
        }
        respuesta = (msg.content || '').trim();
        break;
      }
      // AU-20: si usó todas sus vueltas en herramientas y no contestó, se le pide
      // una respuesta sin herramientas, contando solo lo que de verdad quedó hecho.
      if (!respuesta && usadas.length) {
        const cierre = await chat({
          workspaceId: ws,
          uso: 'bot_whatsapp',
          canal: 'whatsapp',
          mensajes: [...mensajes, { role: 'system', content: 'Ya no podés usar herramientas. Respondele ahora al cliente en un mensaje corto. Contá solo lo que de verdad quedó hecho según los resultados de las herramientas: si algo dio error, no digas que se hizo.' }],
          simular: (m) => {
            const r = simular(m);
            return r?.tool_calls?.length ? { role: 'assistant', content: '' } : r;
          },
        });
        respuesta = (cierre.content || '').trim();
      }
      if (perfil.bot.sinPrecios && tienePrecio(respuesta)) {
        const segura = respuestaSegura(perfil);
        mensajes.push({ role: 'assistant', content: respuesta });
        mensajes.push({ role: 'system', content: 'Tu respuesta mencionó un precio o monto. Reescribila sin ningún número de dinero ni plazo, siguiendo las reglas.' });
        const otra = await chat({ workspaceId: ws, uso: 'bot_whatsapp', canal: 'whatsapp', mensajes, simular: () => ({ role: 'assistant', content: segura }) });
        respuesta = tienePrecio(otra.content) ? segura : (otra.content || segura).trim();
      }
    } catch (err) {
      if (err.code === 'IA_SIN_CUPO') return { respondio: false, motivo: 'sin_cupo' };
      if (err.code === 'IA_CUPO_DESCONOCIDO') return { respondio: false, motivo: 'cupo_desconocido' };
      console.error('[bot] error de IA:', err.message);
      return { respondio: false, motivo: 'error_ia' };
    }
    // B8: el modelo a veces escribe el mensaje entero dos veces
    respuesta = sinRepetir(respuesta);
    // CV-214: listas y negritas como se ven en el canal
    respuesta = formatoDeMensaje(respuesta, conv.canal);
    // Bot-3: un link a la página que el modelo escribió mal se corrige antes de mandarlo
    respuesta = await corregirLinks(respuesta, w);
    // AU-20/AU-21: nunca termina sin contestar. Si no hay texto, la charla pasa a
    // una persona y al cliente se le dice eso (una respuesta mínima, cierta).
    if (!respuesta) {
      if (!ctx.derivada) {
        const r = await ejecutar('pasar_a_persona', { motivo: 'El agente no pudo armar una respuesta' }, ctx).catch(() => ({ ok: false }));
        if (r?.ok) usadas.push('pasar_a_persona');
      }
      respuesta = ctx.derivada ? RESPUESTA_AL_DERIVAR : 'Perdoná, tuve un problema para responderte. En un rato te escribe alguien del equipo.';
    }
    respuesta = recortarMensaje(respuesta, cfg.whatsapp_max_response_chars ?? 700);
  }

  // Última mirada antes de mandar (mientras la IA pensaba pudo cambiar todo).
  // Si la derivación la hizo el propio agente, igual le avisa al cliente (AU-21).
  const tarde = await motivoParaNoSeguir({ ws, conv, mensajeId, derivoElBot: !!ctx.derivada });
  if (tarde) {
    await anotarLoHecho(ctx, usadas);
    return { respondio: false, motivo: tarde, descartada: respuesta, herramientas: usadas };
  }

  // AU-22: lo decidido queda guardado antes de mandar. Si el envío falla (o se
  // pierde la respuesta), el reintento manda esto mismo, con la misma clave.
  if (!decision && recuperar?.anotarDecision) await recuperar.anotarDecision({ respuesta, herramientas: usadas, derivada: !!ctx.derivada, tema: ctx.tema ?? null });

  // Mandar y guardar
  let wamid = null;
  try {
    const r = await enviarTexto(await destinoDeCharla(conv), { texto: respuesta, idempotencia: `bot:${mensajeId}` });
    wamid = r.externalId;
  } catch (err) {
    console.error('[bot] WhatsApp no aceptó la respuesta:', err.message);
    return { respondio: false, motivo: 'error_envio' };
  }
  await guardarEnviado({
    workspace_id: ws,
    channel: 'whatsapp',
    direction: 'outbound',
    waba_phone: conv.cuenta,
    contact_phone: conv.contacto_ref,
    contact_id: ctx.contacto?.id ?? conv.contact_id,
    external_id: wamid,
    type: 'text',
    body: respuesta,
    status: 'sent',
    sent_by: 'bot',
    sent_at: new Date().toISOString(),
    raw: { bot: true, herramientas: usadas, simulado: iaSimulada(), ...(ctx.tema ? { tema: ctx.tema } : {}) },
  }, 'id').catch((err) => console.error('[bot] no se pudo guardar la respuesta:', err.message));
  if (usadas.length) {
    await registrarActividad({
      workspaceId: ws,
      contactId: ctx.contacto?.id ?? conv.contact_id ?? null,
      leadId: ctx.lead?.id ?? null,
      tipo: 'bot',
      detalle: { resumen: resumenDeLoHecho(usadas, perfil), herramientas: usadas },
    });
  }
  return { respondio: true, respuesta, herramientas: usadas, reunion: ctx.reunion ?? null, lead: ctx.lead ?? null, derivada: !!ctx.derivada, tema: ctx.tema ?? null };
}

/** Los argumentos de una herramienta como texto estable (mismas claves en el mismo orden). */
function claveDeArgs(args) {
  const orden = (v) => (Array.isArray(v) ? v.map(orden) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, orden(v[k])])) : v);
  return JSON.stringify(orden(args ?? {}));
}

/** En una frase, lo más importante que hizo el agente en esa respuesta (para el historial). */
export function resumenDeLoHecho(usadas, perfil) {
  if (usadas.includes('agendar_reunion')) return `agendó una ${nombreCita(perfil)}`;
  if (usadas.includes('sacar_turno')) return perfil.tipoNegocio === 'clases' ? 'anotó a la persona en una clase' : 'sacó un turno';
  if (usadas.includes('reservar_mesa')) return 'reservó una mesa';
  if (usadas.includes('tomar_pedido')) return 'tomó un pedido';
  if (usadas.includes('mover_turno')) return 'movió un turno';
  if (usadas.includes('cancelar_turno')) return 'canceló un turno';
  if (usadas.includes('cancelar_reserva')) return 'canceló una reserva';
  if (usadas.includes('calificar')) return 'calificó la consulta';
  if (usadas.includes('pasar_a_persona')) return 'pasó la charla a una persona';
  if (usadas.some((h) => ['turnos_libres', 'mesas_libres'].includes(h))) return 'buscó horarios libres';
  if (usadas.includes('buscar_propiedades')) return 'buscó propiedades';
  if (usadas.includes('ver_catalogo')) return 'miró el catálogo';
  return 'guardó datos';
}

// ─── Ensayo (Configuración → Bot) ──────────────────────────────────────────

const QUE_HARIA = {
  registrar_datos: 'Guardaría datos del contacto',
  calificar: 'Calificaría la consulta',
  agendar_reunion: 'Agendaría la reunión',
  pasar_a_persona: 'Pasaría la charla a una persona',
  turnos_libres: 'Buscó horarios libres',
  sacar_turno: 'Sacaría el turno',
  mis_turnos: 'Buscaría sus turnos',
  mis_clases_fijas: 'Buscaría sus clases fijas',
  lugares_fijos: 'Buscó los lugares fijos',
  mover_turno: 'Movería el turno',
  cancelar_turno: 'Cancelaría el turno',
  buscar_propiedades: 'Buscaría propiedades que le sirvan',
  mesas_libres: 'Buscó horarios con mesa libre',
  reservar_mesa: 'Reservaría la mesa',
  mis_reservas: 'Buscaría sus reservas',
  cancelar_reserva: 'Cancelaría la reserva',
  ver_catalogo: 'Miró el catálogo',
  tomar_pedido: 'Cargaría el pedido',
  mis_pedidos: 'Buscaría sus pedidos',
};

/**
 * Resultado del ensayo (D1: igual que con un cliente real, sin tocar nada):
 * lo que solo lee (horarios libres, la cartera de propiedades) se hace de
 * verdad; lo que escribe se simula con la misma forma que en vivo, y el
 * contacto y la oportunidad "de prueba" se van armando entre vueltas.
 */
async function resultadoDeEnsayo(nombre, args, { ws, w, perfil, libres, estado }) {
  if (nombre === 'agendar_reunion') {
    estado.reunion = libres.find((h) => h.inicio === args.inicio)?.texto ?? 'el horario elegido';
    return { ok: true, cuando: estado.reunion, ensayo: true };
  }
  if (nombre === 'turnos_libres' || nombre === 'buscar_propiedades' || nombre === 'mesas_libres' || nombre === 'lugares_fijos') return ejecutarAgenda(nombre, args, { ws, w, contacto: estado.contacto, conv: null, lead: estado.lead });
  if (nombre === 'mis_clases_fijas') return { ok: true, clases_fijas: [], ensayo: true };
  // CV-170: el catálogo se lee de verdad; el pedido se simula (no se carga nada)
  if (nombre === 'ver_catalogo') return ejecutarPedidos(nombre, args, { ws, w, contacto: estado.contacto, conv: null });
  if (nombre === 'tomar_pedido') {
    const cfg = configPedidos(w);
    if (cfg.pausados) return { ok: false, error: 'pausados', nota: 'Hoy no estamos tomando pedidos nuevos: decíselo con amabilidad.' };
    estado.pedido = { numero: 1, items: args.items ?? [] };
    return { ok: true, numero: 1, estado: cfg.confirmar_solos ? 'confirmado' : 'recibido, lo confirma alguien del equipo en un rato', link: `${PAGINAS_URL}/pedido/ensayo`, ...(args.pago === 'transferencia' && cfg.pagos.alias ? { alias_para_transferir: cfg.pagos.alias } : {}), ensayo: true };
  }
  if (nombre === 'mis_pedidos') return { ok: true, pedidos: estado.pedido ? [{ numero: 1, estado: 'confirmado', link: `${PAGINAS_URL}/pedido/ensayo` }] : [], ensayo: true };
  if (nombre === 'reservar_mesa') {
    const cuando = args.inicio ? formateador('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(args.inicio)) : 'el horario elegido';
    estado.reserva = { cuando, inicio: args.inicio ?? null, personas: Number(args.personas) || 2 };
    return { ok: true, reservada: cuando, personas: estado.reserva.personas, estado: 'confirmada', link_para_cancelar: `${PAGINAS_URL}/reserva/ensayo`, ensayo: true };
  }
  if (nombre === 'mis_reservas') return { ok: true, reservas: estado.reserva ? [{ reserva_id: 'ensayo', cuando: estado.reserva.cuando, personas: estado.reserva.personas, estado: 'confirmada' }] : [], ensayo: true };
  if (nombre === 'cancelar_reserva') {
    const x = estado.reserva;
    estado.reserva = null;
    return { ok: true, reserva_cancelada: x?.cuando ?? 'tu reserva', ensayo: true };
  }
  if (nombre === 'sacar_turno') {
    const cuando = args.inicio ? formateador('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(args.inicio)) : 'el horario elegido';
    estado.turno = { servicio: args.servicio, cuando, inicio: args.inicio ?? null };
    // Igual que en vivo: si es una clase, se dice que quedó anotada
    const clase = esClase((await servicioPorNombre(ws, args.servicio)) ?? {});
    return { ok: true, cuando, servicio: args.servicio, ...(args.profesional ? { con: args.profesional } : {}), ...(clase ? { es_clase: true } : {}), estado: 'confirmado', link_para_cancelar: `${PAGINAS_URL}/turno/ensayo`, ensayo: true };
  }
  if (nombre === 'mis_turnos') return { ok: true, turnos: estado.turno ? [{ turno_id: 'ensayo', servicio: estado.turno.servicio, cuando: estado.turno.cuando, inicio: estado.turno.inicio }] : [], ensayo: true };
  if (nombre === 'mover_turno') {
    const cuando = args.inicio ? formateador('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(args.inicio)) : 'el horario elegido';
    if (estado.turno) estado.turno = { ...estado.turno, cuando, inicio: args.inicio ?? null };
    return { ok: true, cuando, servicio: estado.turno?.servicio ?? args.servicio ?? 'tu turno', ensayo: true };
  }
  if (nombre === 'cancelar_turno') {
    const t = estado.turno;
    estado.turno = null;
    return { ok: true, cancelado: t?.cuando ?? 'tu turno', ensayo: true };
  }
  if (nombre === 'registrar_datos') {
    estado.contacto = { ...(estado.contacto ?? {}) };
    if (texto(args.persona)) estado.contacto.name = texto(args.persona, 200);
    if (texto(args.negocio)) estado.contacto.company = texto(args.negocio, 200);
    if (texto(args.rubro)) estado.contacto.rubro = texto(args.rubro, 100);
    if (texto(args.ciudad)) estado.contacto.ciudad = texto(args.ciudad, 100);
    if (texto(args.mail)) estado.contacto.email = texto(args.mail, 200);
    return { ok: true, guardado: Object.keys(args), ensayo: true };
  }
  if (nombre === 'calificar' && perfil?.ventas) {
    const lead = { ...(estado.lead ?? { stage: etapaConRol(perfil, 'nuevo')?.id ?? 'nuevo', semaforo: null, necesidad: null, campos: {} }) };
    if (perfil.embudo.necesidades.some((n) => n.id === args.necesidad)) lead.necesidad = args.necesidad;
    if (['verde', 'amarillo', 'rojo'].includes(args.semaforo)) lead.semaforo = args.semaforo;
    if (texto(args.problema)) lead.problema = texto(args.problema);
    for (const c of perfil.embudo.campos) if (texto(args[c.id])) lead.campos[c.id] = texto(args[c.id], 200);
    if (lead.semaforo === 'verde') lead.stage = etapaConRol(perfil, 'interesado')?.id ?? lead.stage;
    estado.lead = lead;
    return { ok: true, semaforo: lead.semaforo, ensayo: true };
  }
  if (nombre === 'pasar_a_persona') {
    estado.derivada = true;
    return { ok: true, ensayo: true };
  }
  return { ok: true, ensayo: true };
}

/**
 * Prueba el agente con un prompt (guardado o sin guardar) sin tocar nada: las
 * herramientas no se ejecutan, solo se cuenta qué haría. Sirve para ajustar el
 * prompt antes de prenderlo.
 */
export async function ensayarBot({ ws, mensajes, prompt = null, opciones = {}, estado = null, cuentaId = null }) {
  const [{ w, perfil: perfilEmpresa }, { data: cfg }, numero] = await Promise.all([
    empresaConPerfil(ws),
    supabase.from('ai_settings').select('whatsapp_system_prompt').eq('workspace_id', ws).eq('module_key', 'sales').maybeSingle(),
    cuentaId ? botDelNumero(ws, { id: cuentaId }) : Promise.resolve({ cuenta: null, bot: {} }),
  ]);
  if (cuentaId && !numero.cuenta) return { ok: false, status: 404, error: 'Esa cuenta no es de la empresa' };
  // Lo que se está eligiendo en el asistente, antes de guardarlo
  if (perfilEmpresa && opciones.sin_precios !== undefined) perfilEmpresa.bot.sinPrecios = opciones.sin_precios;
  if (perfilEmpresa && opciones.responsable !== undefined) perfilEmpresa.bot.responsable = opciones.responsable || null;
  if (perfilEmpresa && opciones.trato) perfilEmpresa.bot.trato = opciones.trato;
  if (!w?.ai_features_enabled) return { ok: false, status: 409, error: 'La IA está apagada para tu empresa. Prendela arriba para probar el agente.' };
  // Bloque 16 bis: se prueba el agente de ese número (o el general, que es el de "todo")
  const efectivo = botEfectivo(perfilEmpresa, numero.bot);
  const temaAntes = typeof estado?.tema === 'string' && efectivo.tareas.includes(estado.tema) ? estado.tema : null;
  const tema = await detectarTema({ ws, perfil: perfilEmpresa, tareas: efectivo.tareas, actual: temaAntes, lineas: mensajes.slice(-6) });
  const perfil = perfilDelTema(perfilEmpresa, efectivo, tema);
  const libres = perfil.bot.cita ? await libresOVacio(ws, opcionesDeCita(perfil)) : [];
  // El contacto y la oportunidad de la prueba (D1): lo que el agente fue registrando en las vueltas anteriores
  const est = { contacto: estado?.contacto ?? null, lead: estado?.lead ?? null, turno: estado?.turno ?? null, reserva: estado?.reserva ?? null, reunion: estado?.reunion ?? null, derivada: !!estado?.derivada, tema };
  const sistema = await armarSistema({ w, perfil, prompt: prompt ?? efectivo.prompt ?? cfg?.whatsapp_system_prompt, contacto: est.contacto, lead: est.lead, libres, prueba: !est.contacto && !est.lead, tema, temaAntes, temas: efectivo.tareas });
  const herramientas = herramientasPara(perfil);
  const simular = _pruebasBot.simulador ?? simuladorPara(perfil);
  const conv = [{ role: 'system', content: sistema }, ...mensajes.slice(-20).map((m) => ({ role: m.rol === 'cliente' ? 'user' : 'assistant', content: m.texto.slice(0, 2000) }))];
  const haria = [];
  let respuesta = '';
  for (let vuelta = 0; vuelta < maxVueltasHerramientas(); vuelta++) {
    const msg = await chat({ workspaceId: ws, uso: 'bot_ensayo', canal: 'whatsapp', mensajes: conv, herramientas, simular });
    if (!msg.tool_calls?.length) {
      respuesta = (msg.content || '').trim();
      break;
    }
    conv.push({ role: 'assistant', content: msg.content ?? null, tool_calls: msg.tool_calls });
    for (const llamada of msg.tool_calls) {
      let args = {};
      try {
        args = JSON.parse(llamada.function.arguments || '{}');
      } catch {
        /* vacío */
      }
      // AU-08: igual que el agente real, lo que no se le ofreció no cuenta
      if (!herramientas.some((h) => h.function.name === llamada.function.name)) {
        conv.push({ role: 'tool', tool_call_id: llamada.id, content: JSON.stringify({ ok: false, error: 'Esa herramienta no está disponible acá. No la uses.' }) });
        continue;
      }
      haria.push({ herramienta: llamada.function.name, que: QUE_HARIA[llamada.function.name] ?? llamada.function.name, datos: args });
      const falso = await resultadoDeEnsayo(llamada.function.name, args, { ws, w, perfil, libres, estado: est }).catch(() => ({ ok: false, ensayo: true }));
      conv.push({ role: 'tool', tool_call_id: llamada.id, content: JSON.stringify(falso) });
    }
  }
  // B8: igual que el agente real, sin el mensaje repetido
  respuesta = formatoDeMensaje(sinRepetir(respuesta), 'whatsapp');
  respuesta = await corregirLinks(respuesta, w);
  let conPrecio = false;
  if (perfil.bot.sinPrecios && tienePrecio(respuesta)) {
    conPrecio = true;
    respuesta = respuestaSegura(perfil);
  }
  respuesta = recortarMensaje(respuesta, 700);
  return { ok: true, respuesta, haria, freno_precio: conPrecio, estado: est, tema: efectivo.varias ? { id: tema, nombre: nombreTema(perfilEmpresa, tema), cambio: !!temaAntes && temaAntes !== tema } : null, herramientas: herramientas.map((h) => h.function.name) };
}
