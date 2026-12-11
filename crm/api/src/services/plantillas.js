// Plantillas por rubro: Ventas, Inmobiliaria y Turnos. Cada una define las
// etapas del embudo (con su "rol", que usa el agente), qué puede necesitar cada
// consulta, campos extra, las etapas de proyectos, los textos de la app y cómo
// atiende el agente. La empresa puede cambiar todo en workspaces.config.
//
// Roles de etapa: nuevo · contactado · interesado · reunion · seguimiento ·
// propuesta (tipo 'abierta'), y las de cierre: tipo 'ganada' / 'perdida'.

export const PLANTILLAS = {
  ventas: {
    nombre: 'Ventas',
    descripcion: 'Embudo de oportunidades, reuniones y proyectos de entrega.',
    ventas: true,
    turnos: false,
    embudo: [
      { id: 'nuevo', nombre: 'Nuevo', tipo: 'abierta', rol: 'nuevo', diasFrio: 1, terminadoCuando: 'Le escribiste o lo llamaste por primera vez.' },
      { id: 'contactado', nombre: 'Contactado', tipo: 'abierta', rol: 'contactado', diasFrio: 3, terminadoCuando: 'Te respondió y sabés qué necesita.' },
      { id: 'interesado', nombre: 'Interesado', tipo: 'abierta', rol: 'interesado', diasFrio: 2, terminadoCuando: 'Hay una necesidad clara y quiere avanzar.' },
      { id: 'reunion', nombre: 'Reunión', tipo: 'abierta', rol: 'reunion', diasFrio: 3, terminadoCuando: 'La reunión se hizo.' },
      { id: 'seguimiento', nombre: 'Seguimiento', tipo: 'abierta', rol: 'seguimiento', diasFrio: 7, terminadoCuando: 'Tiene fecha para volver a hablar.' },
      { id: 'propuesta', nombre: 'Propuesta', tipo: 'abierta', rol: 'propuesta', diasFrio: 5, terminadoCuando: 'Respondió la propuesta: sí o no.' },
      { id: 'ganado', nombre: 'Cerrado', tipo: 'ganada' },
      { id: 'descartado', nombre: 'Descartado', tipo: 'perdida' },
    ],
    necesidades: [],
    campos: [],
    proyectos: {
      etapas: [
        { id: 'material', nombre: 'Preparación', tipo: 'activa', ayuda: 'Juntar lo que hace falta para arrancar.' },
        { id: 'desarrollo', nombre: 'En curso', tipo: 'activa', ayuda: 'Se está haciendo.' },
        { id: 'revision', nombre: 'Revisión del cliente', tipo: 'activa', ayuda: 'El cliente lo mira y pide cambios.' },
        { id: 'publicado', nombre: 'Entregado', tipo: 'terminada', ayuda: 'Terminado y entregado.' },
      ],
    },
    textos: { contacto: 'contacto', contactos: 'Contactos', oportunidad: 'oportunidad', oportunidades: 'Oportunidades', embudo: 'Embudo', proyecto: 'proyecto', proyectos: 'Proyectos', reunion: 'reunión', reuniones: 'Reuniones', venta: 'venta', ventas: 'Ventas' },
    bot: {
      cita: 'reunion',
      sinPrecios: true,
      respuestaSegura: 'El precio depende de lo que necesites. Contame un poco más qué buscás así te paso algo que tenga sentido. Si querés, lo vemos en una reunión corta.',
    },
  },

  inmobiliaria: {
    nombre: 'Inmobiliaria',
    descripcion: 'Consultas por propiedades, visitas y cartera de propiedades.',
    ventas: true,
    turnos: false,
    embudo: [
      { id: 'nuevo', nombre: 'Consulta nueva', tipo: 'abierta', rol: 'nuevo', diasFrio: 1, terminadoCuando: 'Le respondiste la consulta.' },
      { id: 'contactado', nombre: 'Contactado', tipo: 'abierta', rol: 'contactado', diasFrio: 2, terminadoCuando: 'Sabés qué busca, en qué zona y con qué presupuesto.' },
      { id: 'interesado', nombre: 'Interesado', tipo: 'abierta', rol: 'interesado', diasFrio: 2, terminadoCuando: 'Quiere ver una propiedad.' },
      { id: 'visita', nombre: 'Visita agendada', tipo: 'abierta', rol: 'reunion', diasFrio: 3, terminadoCuando: 'La visita se hizo.' },
      { id: 'seguimiento', nombre: 'Seguimiento', tipo: 'abierta', rol: 'seguimiento', diasFrio: 7, terminadoCuando: 'Tiene fecha para volver a hablar o ver otra propiedad.' },
      { id: 'oferta', nombre: 'Oferta o reserva', tipo: 'abierta', rol: 'propuesta', diasFrio: 4, terminadoCuando: 'La oferta se aceptó o se cayó.' },
      { id: 'cerrada', nombre: 'Operación cerrada', tipo: 'ganada' },
      { id: 'descartada', nombre: 'Descartada', tipo: 'perdida' },
    ],
    necesidades: [
      { id: 'compra', nombre: 'Comprar', titulo: 'Busca comprar' },
      { id: 'alquiler', nombre: 'Alquilar', titulo: 'Busca alquilar' },
      { id: 'venta', nombre: 'Vender su propiedad', titulo: 'Quiere vender' },
      { id: 'tasacion', nombre: 'Tasación', titulo: 'Pide tasación' },
    ],
    campos: [
      { id: 'zona', nombre: 'Zona o barrio', tipo: 'texto' },
      { id: 'presupuesto', nombre: 'Presupuesto', tipo: 'texto' },
      { id: 'ambientes', nombre: 'Ambientes', tipo: 'texto' },
    ],
    proyectos: {
      // Estados de la propiedad (PP4, parche hasta la Fase 0): son internos,
      // nunca se muestran en lo publicado.
      etapas: [
        { id: 'captacion', nombre: 'En captación', tipo: 'activa', ayuda: 'Fotos, datos y documentación.' },
        { id: 'tasacion', nombre: 'Tasación', tipo: 'activa', ayuda: 'Definiendo el valor con el propietario.' },
        { id: 'publicada', nombre: 'Publicada', tipo: 'activa', ayuda: 'En los portales y en la web.' },
        { id: 'reservada', nombre: 'Reservada', tipo: 'activa', ayuda: 'Con seña o reserva.' },
        { id: 'cerrada', nombre: 'Vendida o alquilada', tipo: 'terminada', ayuda: 'Operación terminada.' },
        { id: 'pausada', nombre: 'Pausada', tipo: 'terminada', ayuda: 'Retirada por ahora: no se ofrece.' },
      ],
      // Con qué arranca cada propiedad (clave = servicio; _todos = siempre)
      entregables: { _todos: ['Tasación', 'Fotos', 'Documentación (título y planos)', 'Publicada en portales', 'Cartel'] },
    },
    textos: { contacto: 'cliente', contactos: 'Clientes', oportunidad: 'consulta', oportunidades: 'Consultas', embudo: 'Consultas', proyecto: 'propiedad', proyectos: 'Propiedades', reunion: 'visita', reuniones: 'Visitas', venta: 'operación', ventas: 'Operaciones' },
    bot: { cita: 'visita', sinPrecios: false, respuestaSegura: 'Los valores te los confirma alguien del equipo. Contame qué buscás y en qué zona así te paso opciones.' },
  },

  turnos: {
    nombre: 'Turnos',
    descripcion: 'Servicios, equipo, disponibilidad y página para sacar turno.',
    ventas: false,
    turnos: true,
    embudo: [],
    necesidades: [],
    campos: [],
    proyectos: { etapas: [] },
    textos: { contacto: 'cliente', contactos: 'Clientes', oportunidad: 'oportunidad', oportunidades: 'Oportunidades', embudo: 'Embudo', proyecto: 'proyecto', proyectos: 'Proyectos', reunion: 'reunión', reuniones: 'Reuniones', venta: 'venta', ventas: 'Ventas' },
    bot: { cita: null, sinPrecios: false, respuestaSegura: 'Los precios te los confirma alguien del equipo en un ratito.' },
  },
};

export const IDS_PLANTILLAS = Object.keys(PLANTILLAS);

/** Ids de las etapas de proyecto de una agencia web (las de Halyon y las de la app vieja). */
const ETAPAS_DE_AGENCIA = new Set(['material', 'diseno', 'desarrollo', 'revision', 'publicado']);

/**
 * true si las etapas guardadas son las de una agencia web (PP4): a una
 * inmobiliaria no le sirven, y entonces se usan los estados de la propiedad.
 */
export function sonEtapasDeAgencia(etapas) {
  return Array.isArray(etapas) && etapas.length > 0 && etapas.every((e) => ETAPAS_DE_AGENCIA.has(e?.id));
}

/**
 * Etapas de los proyectos: las que la empresa cambió o las de su plantilla.
 * Una inmobiliaria nunca hereda las de agencia web (PP4): si lo guardado es
 * de agencia, van los estados de la propiedad.
 */
function etapasDeProyecto(guardadas, principal, base) {
  const inmobiliaria = principal === 'inmobiliaria';
  const propias = inmobiliaria ? PLANTILLAS.inmobiliaria.proyectos.etapas : base.proyectos.etapas;
  if (!Array.isArray(guardadas) || !guardadas.length) return propias;
  if (inmobiliaria && sonEtapasDeAgencia(guardadas)) return propias;
  return guardadas;
}

/**
 * Maxi (11/10): cómo se llama "Proyectos" en una empresa que vende. Quien
 * vende productos (un comercio) tiene pedidos o encargos, no proyectos; una
 * agencia o un SaaS, proyectos o trabajos. Se elige en Configuración → Empresa
 * y el alta arranca con "Pedidos" si eligió "Comercio".
 */
export const NOMBRES_PROYECTOS = {
  proyectos: { proyecto: 'proyecto', proyectos: 'Proyectos' },
  trabajos: { proyecto: 'trabajo', proyectos: 'Trabajos' },
  pedidos: { proyecto: 'pedido', proyectos: 'Pedidos' },
  encargos: { proyecto: 'encargo', proyectos: 'Encargos' },
};

/** Las etapas de un pedido o encargo (en lugar de las de un proyecto a medida). */
export const ETAPAS_PEDIDOS = [
  { id: 'recibido', nombre: 'Recibido', tipo: 'activa', ayuda: 'El pedido entró y hay que prepararlo.' },
  { id: 'preparando', nombre: 'Preparando', tipo: 'activa', ayuda: 'Se está armando.' },
  { id: 'listo', nombre: 'Listo para entregar', tipo: 'activa', ayuda: 'Espera que lo retiren o que salga el envío.' },
  { id: 'entregado', nombre: 'Entregado', tipo: 'terminada', ayuda: 'Ya lo tiene el cliente.' },
];

/** Plantillas de la empresa (la primera manda en embudo y textos). */
export function plantillasDe(workspace) {
  const ps = (workspace?.plantillas ?? []).filter((p) => PLANTILLAS[p]);
  return ps.length ? ps : ['ventas'];
}

/**
 * Perfil completo de la empresa: la plantilla principal con lo que la
 * empresa cambió encima (config.embudo, config.proyectos, config.textos,
 * config.bot).
 */
export function perfilDe(workspace) {
  const ids = plantillasDe(workspace);
  const conVentas = ids.find((id) => PLANTILLAS[id].ventas);
  const base = PLANTILLAS[conVentas ?? ids[0]];
  const cfg = workspace?.config ?? {};
  const embudo = cfg.embudo ?? {};
  return {
    plantillas: ids,
    principal: conVentas ?? ids[0],
    ventas: ids.some((id) => PLANTILLAS[id].ventas),
    turnos: ids.some((id) => PLANTILLAS[id].turnos),
    // Tipo de negocio de turnos (T1, Bloque 12): turnos de a uno, clases con cupo o mesas
    tipoNegocio: ['servicios', 'clases', 'gastronomia'].includes(cfg.turnos?.tipo) ? cfg.turnos.tipo : 'servicios',
    embudo: {
      etapas: Array.isArray(embudo.etapas) && embudo.etapas.length ? embudo.etapas : base.embudo,
      necesidades: Array.isArray(embudo.necesidades) ? embudo.necesidades : base.necesidades,
      campos: Array.isArray(embudo.campos) ? embudo.campos : base.campos,
    },
    proyectos: {
      etapas: etapasDeProyecto(cfg.proyectos?.etapas, conVentas ?? ids[0], base),
      entregables: cfg.proyectos?.entregables ?? base.proyectos.entregables ?? {},
      // 09/10: quien vende productos (un almacén) no usa proyectos de entrega y
      // los puede sacar del menú. La inmobiliaria siempre (son sus propiedades).
      usar: (conVentas ?? ids[0]) === 'inmobiliaria' ? true : cfg.proyectos?.usar !== false,
    },
    textos: { ...base.textos, ...(cfg.textos ?? {}) },
    // CV-170: tiene Pedidos prendido (el agente toma pedidos)
    pedidos: cfg.pedidos?.usar === true,
    // CV-193: con Pedidos básico (plan Gratis) el agente no toma pedidos ni salen avisos automáticos
    pedidosCompleto: cfg.plan?.id === 'dueno' || cfg.plan?.funciones?.pedidos_completo !== false,
    pedidosConfig: cfg.pedidos ?? null,
    bot: {
      cita: base.bot.cita,
      sinPrecios: cfg.bot?.sin_precios ?? base.bot.sinPrecios,
      responsable: cfg.bot?.responsable ?? null,
      // CV-121 (10/10): cómo le habla a los clientes; si no lo eligió, según el país (vos en Argentina y Uruguay)
      trato: tratoDe(cfg.bot?.trato, cfg.negocio?.pais ?? cfg.turnos?.pais),
      promptBase: cfg.bot?.prompt_base ?? null,
      respuestaSegura: cfg.bot?.respuesta_segura ?? base.bot.respuestaSegura,
      linkReservas: cfg.bot?.link_reservas ?? null,
      // Saludo y cierre propios (D2, Bloque 9); si no hay, el agente usa los cálidos por defecto
      saludo: cfg.bot?.saludo ?? null,
      cierre: cfg.bot?.cierre ?? null,
      // Bloque 17: cuándo responde y a quién deriva, para toda la empresa (los números lo heredan)
      general: { horario: cfg.bot?.horario ?? null, derivar_a: cfg.bot?.derivar_a ?? null },
    },
    negocio: cfg.negocio ?? {},
  };
}

/**
 * CV-52: el embudo con el que arranca una empresa nueva, con las etapas más
 * comunes (4 abiertas más ganada y perdida). Las demás se suman en Configurar
 * embudo. Las empresas que ya existían siguen con las de `PLANTILLAS` (que
 * usan si nunca cambiaron las suyas): por eso esto se guarda al crearla.
 */
const ETAPAS_CORTAS = {
  ventas: ['nuevo', 'contactado', 'interesado', 'propuesta', 'ganado', 'descartado'],
  inmobiliaria: ['nuevo', 'contactado', 'visita', 'oferta', 'cerrada', 'descartada'],
};
const NOMBRES_CORTOS = { ventas: { propuesta: 'Propuesta enviada', ganado: 'Ganado', descartado: 'Perdido' } };

export function embudoInicial(plantillas) {
  const id = (Array.isArray(plantillas) ? plantillas : []).find((x) => PLANTILLAS[x]?.ventas);
  if (!id || !ETAPAS_CORTAS[id]) return null;
  const todas = new Map(PLANTILLAS[id].embudo.map((e) => [e.id, e]));
  return ETAPAS_CORTAS[id].map((k) => ({ ...todas.get(k), ...(NOMBRES_CORTOS[id]?.[k] ? { nombre: NOMBRES_CORTOS[id][k] } : {}) }));
}

/** Etapa del embudo por id (o null). */
export function etapaPorId(perfil, id) {
  return perfil.embudo.etapas.find((e) => e.id === id) ?? null;
}

/** Etapa del embudo con ese rol (o null si la empresa no la tiene). */
export function etapaConRol(perfil, rol) {
  return perfil.embudo.etapas.find((e) => e.rol === rol) ?? null;
}

/** Posición de una etapa abierta (para no "retroceder" oportunidades). */
export function ordenEtapa(perfil, id) {
  return perfil.embudo.etapas.filter((e) => e.tipo === 'abierta').findIndex((e) => e.id === id);
}

/** Qué columnas prender en la empresa según sus plantillas. */
export function banderasDe(ids) {
  return {
    sales_enabled: ids.some((id) => PLANTILLAS[id]?.ventas),
    appointments_enabled: ids.some((id) => PLANTILLAS[id]?.turnos),
    reservations_enabled: false,
    products_enabled: false,
    primary_module: ids.some((id) => PLANTILLAS[id]?.ventas) ? 'sales' : 'appointments',
    business_type: ids.includes('inmobiliaria') ? 'inmobiliaria' : ids.includes('turnos') && !ids.some((id) => PLANTILLAS[id]?.ventas) ? 'turnos' : 'ventas',
  };
}

/**
 * Lo que cambia en la fila de la empresa al elegir sus rubros: las
 * plantillas y sus banderas. Una sola fuente para Super Admin (PATCH de la
 * empresa) y los scripts de la base (limpiar-produccion.mjs).
 */
export function cambioDeRubro(ids) {
  return { plantillas: ids, ...banderasDe(ids) };
}

/** CV-121: "vos", "tu" o "usted". Sin elegir: vos en Argentina, Uruguay o sin país (el mercado de Halyon); tú en el resto. */
export const TRATOS = ['vos', 'tu', 'usted'];
export function tratoDe(elegido, pais) {
  if (TRATOS.includes(elegido)) return elegido;
  return !pais || pais === 'AR' || pais === 'UY' ? 'vos' : 'tu';
}
