/**
 * Registro propio (Bloque 8): lo que se valida en la pantalla antes de mandar
 * a la API, y el borrador que se guarda en este navegador para no perder lo
 * escrito si la persona sigue con Google.
 */
import type { CanalAlta, PlanDelSitio, PlantillaId, RubroAlta, TipoNegocio } from './crm-api';

export interface BorradorRegistro {
  nombre: string;
  email: string;
  telefono: string;
  negocio: string;
  plantilla: PlantillaId | null;
  /** T1 (Bloque 15): si es de turnos, de a uno, clases o mesas (turnos de a uno si no elige). */
  tipo_negocio?: TipoNegocio | null;
  /** CV-49: el plan que eligió en el sitio de venta y de dónde vino. */
  plan?: PlanDelSitio | null;
  utm?: Record<string, string> | null;
  acepta: boolean;
  /** CV-68: el alta en pasos. */
  rubro?: RubroAlta | null;
  equipo?: 'solo' | 'chico' | 'grande' | null;
  canales?: CanalAlta[];
  objetivo?: 'turnos' | 'whatsapp' | 'clientes' | 'vender' | null;
  pais?: string | null;
  ciudad?: string;
  /** La dirección de su página, si la cambió (si no, sale del nombre). */
  direccion?: string | null;
  /** CV-108: en qué paso de la ventana de primeros pasos quedó (si recarga, sigue ahí). */
  paso?: number;
  /** CV-109: si trabaja con turnos, con clases o ninguna de las dos. */
  modo?: ModoAlta | null;
  /** CV-109: lo que tocó en "¿A qué te dedicás?" (puede ser más de uno). */
  elegidos?: string[];
  /** CV-135: lo que tocó en "¿Qué hacés exactamente?" (por cada rubro general). */
  subrubros?: string[];
  /** CV-194 (13/10): el rubro de la pantalla única ("Comercio", "Turnos"…). */
  rubro_inicio?: RubroInicio | null;
  /** CV-194: "¿A qué te dedicás?" con sus palabras (opcional). */
  descripcion?: string;
}

/** CV-68: los rubros del alta, en tarjetas. Cada uno define la plantilla y, en turnos, cómo los da. */
export const RUBROS_ALTA: Array<{ id: RubroAlta; nombre: string; ejemplos: string; plantilla: PlantillaId; tipo?: TipoNegocio }> = [
  { id: 'estetica', nombre: 'Peluquería y estética', ejemplos: 'Peluquerías, barberías, uñas, cejas, spa', plantilla: 'turnos', tipo: 'servicios' },
  { id: 'salud', nombre: 'Salud y consultorios', ejemplos: 'Kinesiología, nutrición, odontología, psicología', plantilla: 'turnos', tipo: 'servicios' },
  { id: 'gimnasio', nombre: 'Gimnasio y clases', ejemplos: 'Yoga, pilates, funcional, danza, idiomas', plantilla: 'turnos', tipo: 'clases' },
  { id: 'restaurante', nombre: 'Restaurante o bar', ejemplos: 'Reservas de mesa', plantilla: 'turnos', tipo: 'gastronomia' },
  { id: 'inmobiliaria', nombre: 'Inmobiliaria', ejemplos: 'Consultas, visitas y propiedades', plantilla: 'inmobiliaria' },
  { id: 'ventas', nombre: 'Ventas y servicios', ejemplos: 'Agencias, estudios, comercios, oficios', plantilla: 'ventas' },
  { id: 'otro', nombre: 'Otro', ejemplos: 'Contanos y lo armamos con vos', plantilla: 'ventas' },
];

/** CV-68 / CV-66: los países (los mismos que los feriados de la API). */
export const PAISES: Array<{ id: string; nombre: string }> = [
  ['AR', 'Argentina'], ['UY', 'Uruguay'], ['CL', 'Chile'], ['PY', 'Paraguay'], ['BO', 'Bolivia'], ['PE', 'Perú'], ['EC', 'Ecuador'],
  ['CO', 'Colombia'], ['VE', 'Venezuela'], ['MX', 'México'], ['CR', 'Costa Rica'], ['PA', 'Panamá'], ['DO', 'República Dominicana'],
  ['GT', 'Guatemala'], ['HN', 'Honduras'], ['SV', 'El Salvador'], ['NI', 'Nicaragua'], ['ES', 'España'],
].map(([id, nombre]) => ({ id: id!, nombre: nombre! }));

const PAIS_POR_ZONA: Record<string, string> = {
  'America/Montevideo': 'UY', 'America/Santiago': 'CL', 'America/Asuncion': 'PY', 'America/La_Paz': 'BO', 'America/Lima': 'PE',
  'America/Guayaquil': 'EC', 'America/Bogota': 'CO', 'America/Caracas': 'VE', 'America/Mexico_City': 'MX', 'America/Costa_Rica': 'CR',
  'America/Panama': 'PA', 'America/Santo_Domingo': 'DO', 'America/Guatemala': 'GT', 'America/Tegucigalpa': 'HN',
  'America/El_Salvador': 'SV', 'America/Managua': 'NI', 'Europe/Madrid': 'ES',
};
/** El país que sugiere el navegador (por su zona horaria); Argentina si no se sabe. */
export function paisSugerido(zona = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  if (zona?.startsWith('America/Argentina') || zona === 'America/Buenos_Aires') return 'AR';
  return PAIS_POR_ZONA[zona] ?? 'AR';
}

/**
 * CV-194 (Maxi, 13/10, con las capturas de HeyBrisa): el alta es una sola
 * pantalla, "Contanos de tu negocio": el nombre, el rubro en botones, "¿Qué
 * hacés exactamente?" y cuántos atienden, con lo que se arma a la vista. Antes
 * (CV-109) arrancaba con "¿Trabajás con turnos o clases?" (sí, sí, no) y
 * seguía de a una pregunta: a Maxi no le gustaba cómo arrancaba.
 * El primer canal ya va adentro, con la empresa creada (primer-ingreso).
 * Sin restaurante de reservas por ahora: la comida va por Pedidos.
 */
export type PasoAlta = 'negocio';
export const PASOS_ALTA: PasoAlta[] = ['negocio'];
export const PASOS_OBLIGATORIOS: PasoAlta[] = ['negocio'];

export type RubroInicio = 'comercio' | 'comida' | 'turnos' | 'clases' | 'inmobiliaria' | 'servicios' | 'agencia' | 'oficios' | 'otro';
/**
 * CV-194: los rubros de la pantalla única. Cada uno dice cómo trabaja (modo) y
 * qué se ofrece en "¿Qué hacés exactamente?": en turnos y clases, lo específico
 * (Peluquería, Yoga…); en el resto, los subrubros del botón general.
 */
export const RUBROS_INICIO: Array<{ id: RubroInicio; nombre: string; ejemplos: string; modo: ModoAlta; elegido?: string; porDefecto?: string }> = [
  { id: 'comercio', nombre: 'Comercio', ejemplos: 'Ropa, almacén, tecnología', modo: 'no', elegido: 'Comercio' },
  { id: 'comida', nombre: 'Restaurante o comida', ejemplos: 'Bar, delivery, rotisería', modo: 'no', elegido: 'Restauración y comida' },
  { id: 'turnos', nombre: 'Belleza y salud', ejemplos: 'Peluquería, estética, consultorio', modo: 'turnos', porDefecto: 'Estética' },
  { id: 'clases', nombre: 'Clases y gimnasio', ejemplos: 'Yoga, pilates, danza', modo: 'clases', porDefecto: 'Gimnasio' },
  { id: 'inmobiliaria', nombre: 'Inmobiliaria', ejemplos: 'Venta, alquiler, tasaciones', modo: 'no', elegido: 'Inmobiliaria' },
  { id: 'servicios', nombre: 'Servicios profesionales', ejemplos: 'Contable, legal, consultoría', modo: 'no', elegido: 'Servicios profesionales' },
  { id: 'agencia', nombre: 'Agencia o estudio', ejemplos: 'Marketing, diseño, software', modo: 'no', elegido: 'Agencia o estudio' },
  { id: 'oficios', nombre: 'Oficios', ejemplos: 'Reformas, electricidad, plomería', modo: 'no', elegido: 'Oficios' },
  { id: 'otro', nombre: 'Otra cosa', ejemplos: 'Contanos y lo armamos', modo: 'no', elegido: 'Otra cosa' },
];

/** CV-194: lo que se ofrece en "¿Qué hacés exactamente?" para cada rubro. */
export function opcionesDe(id: RubroInicio | null | undefined): string[] {
  const r = RUBROS_INICIO.find((x) => x.id === id);
  if (!r) return [];
  if (r.modo !== 'no') return ELEGIBLES[r.modo].filter((e) => e.rubro !== 'otro').map((e) => e.nombre);
  return SUBRUBROS[r.elegido ?? ''] ?? [];
}

/**
 * CV-194: modo, elegidos y subrubros (lo que usa el resto del alta) a partir
 * del rubro y de lo que tocó en "¿Qué hacés exactamente?". En turnos y
 * clases, lo que toca son los elegidos (sin nada, el de siempre: Estética o
 * Gimnasio); en el resto, el botón general es el elegido y lo tocado, sus subrubros.
 */
export function delRubroInicio(id: RubroInicio, tocados: string[]): Pick<BorradorRegistro, 'rubro_inicio' | 'modo' | 'elegidos' | 'subrubros'> {
  const r = RUBROS_INICIO.find((x) => x.id === id)!;
  const validos = tocados.filter((t) => opcionesDe(id).includes(t));
  // Lo tocado queda en subrubros (para marcar los botones); en turnos y clases, además, son los elegidos
  if (r.modo !== 'no') return { rubro_inicio: id, modo: r.modo, elegidos: validos.length ? validos : [r.porDefecto!], subrubros: validos };
  return { rubro_inicio: id, modo: 'no', elegidos: [r.elegido!], subrubros: validos };
}

/** CV-194: lo que tocó en "¿Qué hacés exactamente?" (para marcar los botones). */
export function tocadosDe(b: BorradorRegistro): string[] {
  return b.rubro_inicio ? (b.subrubros ?? []).filter((x) => opcionesDe(b.rubro_inicio).includes(x)) : [];
}

/** CV-194: el rubro de la pantalla única que corresponde a un borrador viejo o a lo que trae el sitio. */
export function rubroInicioDelBorrador(b: BorradorRegistro): RubroInicio | null {
  if (b.rubro_inicio) return b.rubro_inicio;
  const modo = modoDelBorrador(b);
  if (modo === 'turnos') return 'turnos';
  if (modo === 'clases') return 'clases';
  if (b.plantilla === 'inmobiliaria') return 'inmobiliaria';
  const e = b.elegidos?.[0];
  return (e && RUBROS_INICIO.find((x) => x.elegido === e)?.id) || null;
}

/** CV-194: "¿A qué te dedicás?" de la empresa: lo que escribió o, si no, lo que tocó. */
export function queHaceDelAlta(b: BorradorRegistro): string | null {
  const propio = (b.descripcion ?? '').trim();
  if (propio.length >= 3) return propio.slice(0, 300);
  // En turnos y clases, lo que tocó ("Peluquería, uñas"); en el resto, el rubro con sus subrubros
  const r = RUBROS_INICIO.find((x) => x.id === b.rubro_inicio);
  if (r && r.modo !== 'no') {
    const t = tocadosDe(b);
    return t.length ? t.map((x, i) => (i ? x.toLowerCase() : x)).join(', ').slice(0, 300) : null;
  }
  return queHaceDe(b.elegidos, b.subrubros);
}

export type ModoAlta = 'turnos' | 'clases' | 'no';
export const MODOS_ALTA: Array<{ id: ModoAlta; titulo: string; texto: string }> = [
  { id: 'turnos', titulo: 'Sí, doy turnos', texto: 'Peluquería, estética, consultorio…' },
  { id: 'clases', titulo: 'Sí, doy clases', texto: 'Gimnasio, yoga, pilates, danza…' },
  { id: 'no', titulo: 'No, vendo o atiendo consultas', texto: 'Inmobiliaria, comercio, servicios…' },
];

/** CV-109: los botones de "¿A qué te dedicás?" según cómo trabaja, y a qué rubro lleva cada uno. */
export const ELEGIBLES: Record<ModoAlta, Array<{ nombre: string; rubro: RubroAlta }>> = {
  turnos: [
    ['Peluquería', 'estetica'], ['Barbería', 'estetica'], ['Uñas', 'estetica'], ['Cejas y pestañas', 'estetica'], ['Estética', 'estetica'], ['Spa y masajes', 'estetica'],
    ['Consultorio', 'salud'], ['Kinesiología', 'salud'], ['Nutrición', 'salud'], ['Psicología', 'salud'], ['Odontología', 'salud'], ['Otra cosa', 'otro'],
  ].map(([nombre, rubro]) => ({ nombre: nombre!, rubro: rubro as RubroAlta })),
  clases: [
    ['Gimnasio', 'gimnasio'], ['Funcional', 'gimnasio'], ['Yoga', 'gimnasio'], ['Pilates', 'gimnasio'], ['Danza', 'gimnasio'],
    ['Artes marciales', 'gimnasio'], ['Idiomas', 'gimnasio'], ['Música', 'gimnasio'], ['Otra cosa', 'otro'],
  ].map(([nombre, rubro]) => ({ nombre: nombre!, rubro: rubro as RubroAlta })),
  no: [
    // CV-170 (12/10): Restauración y comida, con Pedidos (y mesas y caja o envíos, según lo que elija abajo)
    ['Inmobiliaria', 'inmobiliaria'], ['Comercio', 'ventas'], ['Restauración y comida', 'ventas'], ['Servicios profesionales', 'ventas'], ['Agencia o estudio', 'ventas'], ['Oficios', 'ventas'], ['Otra cosa', 'otro'],
  ].map(([nombre, rubro]) => ({ nombre: nombre!, rubro: rubro as RubroAlta })),
};

/**
 * CV-135 (captura de HeyBrisa): "¿Qué hacés exactamente?" para los botones
 * generales. Lo que elige queda como "A qué se dedica" de la empresa (lo usan
 * Pipo y el agente para presentarse y contestar). En turnos y clases no hace
 * falta: los botones ya son específicos.
 */
export const SUBRUBROS: Record<string, string[]> = {
  Inmobiliaria: ['Venta', 'Alquiler', 'Alquiler temporario', 'Desarrollos y pozo', 'Tasaciones'],
  Comercio: ['Ropa y accesorios', 'Comida y bebidas', 'Tecnología', 'Hogar y deco', 'Belleza y cuidado', 'Mascotas'],
  'Restauración y comida': ['Restaurante o bar', 'Cafetería', 'Delivery y para llevar', 'Rotisería o viandas', 'Pastelería o panadería'],
  // CV-180 (12/10): faltaban SaaS / software y otras opciones
  'Servicios profesionales': [
    'Contable e impuestos', 'Legal', 'Escribanía', 'Arquitectura', 'Ingeniería', 'Consultoría', 'Seguros',
    'Software y SaaS', 'Sistemas e informática', 'Recursos humanos', 'Capacitación y cursos', 'Coaching', 'Traducciones',
  ],
  'Agencia o estudio': ['Marketing y redes', 'Diseño', 'Desarrollo web', 'Software a medida', 'Automatizaciones e IA', 'Fotografía y video', 'Eventos'],
  Oficios: ['Construcción y reformas', 'Electricidad', 'Plomería y gas', 'Mantenimiento', 'Limpieza'],
};

/** "Inmobiliaria: venta y alquiler" (lo que se guarda como "A qué se dedica"). */
export function queHaceDe(elegidos: string[] | undefined, subrubros: string[] | undefined): string | null {
  const partes = (elegidos ?? [])
    .map((e) => {
      const subs = (SUBRUBROS[e] ?? []).filter((x) => subrubros?.includes(x));
      if (!subs.length) return null;
      const lista = subs.map((x, i) => (i ? x.toLowerCase() : x.charAt(0).toLowerCase() + x.slice(1)));
      return `${e}: ${lista.length > 1 ? `${lista.slice(0, -1).join(', ')} y ${lista[lista.length - 1]}` : lista[0]}`;
    })
    .filter(Boolean);
  return partes.length ? partes.join('. ').slice(0, 300) : null;
}

/** Para el "Te lo armo para…" debajo de los botones. */
export const PARA_QUE_SE_ARMA: Record<RubroAlta, string> = {
  estetica: 'belleza y estética, con turnos',
  salud: 'salud, con turnos',
  gimnasio: 'clases, con cupos',
  restaurante: 'reservas de mesa',
  inmobiliaria: 'inmobiliaria, con propiedades y visitas',
  ventas: 'ventas y servicios',
  otro: 'tu negocio (después lo afinamos con vos)',
};

/**
 * CV-109: qué CRM se arma con lo que tocó. Si junta cosas de varios rubros,
 * gana el que más se repite (empate: el primero que tocó). La plantilla sale de
 * cómo trabaja: con turnos o clases es Turnos (de a uno o con cupos); si no,
 * Inmobiliaria si ganó inmobiliaria, y si no Ventas.
 */
export function armadoDe(modo: ModoAlta | null | undefined, elegidos: string[] | undefined): { rubro: RubroAlta; plantilla: PlantillaId; tipo_negocio: TipoNegocio | null; vende?: 'productos' | 'servicios' } | null {
  if (!modo || !elegidos?.length) return null;
  const cuenta = new Map<RubroAlta, number>();
  for (const e of elegidos) {
    const r = ELEGIBLES[modo].find((x) => x.nombre === e)?.rubro;
    if (r) cuenta.set(r, (cuenta.get(r) ?? 0) + 1);
  }
  let rubro: RubroAlta | null = null;
  for (const [r, n] of cuenta) if (!rubro || n > cuenta.get(rubro)!) rubro = r;
  if (!rubro) return null;
  if (modo === 'turnos') return { rubro, plantilla: 'turnos', tipo_negocio: 'servicios' };
  if (modo === 'clases') return { rubro, plantilla: 'turnos', tipo_negocio: 'clases' };
  // Maxi (11/10): un comercio vende productos (su sección es "Pedidos"); el resto, servicios ("Proyectos")
  const plantilla = rubro === 'inmobiliaria' ? 'inmobiliaria' : 'ventas';
  const vende = plantilla === 'ventas' ? ((elegidos ?? []).some((e) => e === 'Comercio' || e === 'Restauración y comida') ? 'productos' : 'servicios') : undefined;
  return { rubro, plantilla, tipo_negocio: null, ...(vende ? { vende } : {}) };
}

/**
 * CV-170: con qué arranca Pedidos en "Restauración y comida": con salón
 * (mesas y caja) si atiende en el local, con envíos si manda o es para
 * llevar. Sin elegir nada de abajo, las dos cosas. null si no es de comida.
 */
export function pedidosDelAlta(elegidos: string[] | undefined, subrubros: string[] | undefined): { mesas: boolean; envio: boolean } | null {
  if (!(elegidos ?? []).includes('Restauración y comida')) return null;
  const subs = (subrubros ?? []).filter((s) => SUBRUBROS['Restauración y comida']!.includes(s));
  if (!subs.length) return { mesas: true, envio: true };
  return {
    mesas: subs.some((s) => s === 'Restaurante o bar' || s === 'Cafetería'),
    envio: subs.some((s) => s === 'Delivery y para llevar' || s === 'Rotisería o viandas' || s === 'Pastelería o panadería'),
  };
}

/** CV-109: si viene del sitio con un rubro elegido (?rubro=clases), arranca con cómo trabaja ya marcado. */
export function modoDelBorrador(b: BorradorRegistro): ModoAlta | null {
  if (b.modo) return b.modo;
  if (b.plantilla === 'turnos') return b.tipo_negocio === 'clases' ? 'clases' : b.tipo_negocio === 'gastronomia' ? null : 'turnos';
  if (b.plantilla === 'ventas' || b.plantilla === 'inmobiliaria') return 'no';
  return null;
}

/**
 * Qué falta en cada paso del alta (vacío = puede seguir). CV-109: cómo
 * trabaja y a qué se dedica no se saltean; el nombre del negocio puede
 * esperar, pero si lo escribe, completo (y los términos, si no los aceptó al
 * registrarse).
 */
export function faltaEnPaso(_paso: PasoAlta, b: BorradorRegistro): string[] {
  const f: string[] = [];
  if (!armadoDe(b.modo, b.elegidos)) f.push('a qué te dedicás');
  if (!b.equipo) f.push('cuántos atienden');
  if (b.nombre.trim().length === 1) f.push('tu nombre completo');
  if (b.negocio.trim().length === 1) f.push('el nombre completo de tu negocio');
  if (!b.acepta) f.push('aceptar los términos');
  return f;
}

export const BORRADOR_VACIO: BorradorRegistro = { nombre: '', email: '', telefono: '', negocio: '', plantilla: null, acepta: false };

export const RUBROS: Array<{ id: PlantillaId; nombre: string; texto: string; ejemplos: string }> = [
  { id: 'ventas', nombre: 'Ventas y servicios', texto: 'Consultas por WhatsApp, embudo de oportunidades y reuniones.', ejemplos: 'Agencias, estudios, comercios, servicios profesionales' },
  { id: 'turnos', nombre: 'Turnos', texto: 'Tu página para sacar turno, anotarse a clases o reservar mesa, con recordatorios y agenda.', ejemplos: 'Peluquerías, estética, consultorios, gimnasios, restaurantes' },
  { id: 'inmobiliaria', nombre: 'Propiedades', texto: 'Consultas, visitas y cartera de propiedades, con el agente que califica.', ejemplos: 'Inmobiliarias y corredores' },
];

const PLANES_DEL_SITIO: PlanDelSitio[] = ['gratis', 'inicial', 'negocio', 'pro', 'personalizado'];
export const NOMBRE_PLAN: Record<PlanDelSitio, string> = { gratis: 'Gratis', inicial: 'Inicial', negocio: 'Negocio', pro: 'Pro', personalizado: 'Personalizado' };
const RUBRO_DEL_SITIO: Record<string, { plantilla: PlantillaId; tipo_negocio?: TipoNegocio }> = {
  turnos: { plantilla: 'turnos', tipo_negocio: 'servicios' },
  estetica: { plantilla: 'turnos', tipo_negocio: 'servicios' },
  clases: { plantilla: 'turnos', tipo_negocio: 'clases' },
  gimnasios: { plantilla: 'turnos', tipo_negocio: 'clases' },
  mesas: { plantilla: 'turnos', tipo_negocio: 'gastronomia' },
  restaurantes: { plantilla: 'turnos', tipo_negocio: 'gastronomia' },
  gastronomia: { plantilla: 'turnos', tipo_negocio: 'gastronomia' },
  ventas: { plantilla: 'ventas' },
  inmobiliaria: { plantilla: 'inmobiliaria' },
  inmobiliarias: { plantilla: 'inmobiliaria' },
  propiedades: { plantilla: 'inmobiliaria' },
};

/**
 * CV-49: lo que trae el link del sitio de venta ("Probar gratis"):
 * ?rubro=clases&plan=negocio&utm_source=… Preelige el rubro y guarda el plan
 * y de dónde vino. Lo que no se entiende se ignora.
 */
export function delSitio(search: string): Partial<BorradorRegistro> {
  const q = new URLSearchParams(search);
  const rubro = RUBRO_DEL_SITIO[(q.get('rubro') ?? '').toLowerCase()];
  const plan = (q.get('plan') ?? '').toLowerCase() as PlanDelSitio;
  const utm = Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].map((k) => [k, (q.get(k) ?? '').trim().slice(0, 100)]).filter(([, v]) => v));
  return {
    ...(rubro ? { plantilla: rubro.plantilla, tipo_negocio: rubro.tipo_negocio ?? null } : {}),
    ...(PLANES_DEL_SITIO.includes(plan) ? { plan } : {}),
    ...(Object.keys(utm).length ? { utm } : {}),
  };
}

export const mailValido = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

/** Un teléfono con al menos 8 dígitos (o vacío: es opcional). */
export const telefonoValido = (v: string) => !v.trim() || v.replace(/\D/g, '').length >= 8;

/** Qué le falta al borrador para poder registrarse (vacío = está completo). `conMail`: la página pública lo pide; con Google ya viene. */
export function faltantes(b: BorradorRegistro, { conMail = true } = {}): string[] {
  const f: string[] = [];
  if (b.nombre.trim().length < 2) f.push('tu nombre');
  if (conMail && !mailValido(b.email)) f.push('un mail válido');
  if (!telefonoValido(b.telefono)) f.push('un teléfono válido');
  if (b.negocio.trim().length < 2) f.push('el nombre de tu negocio');
  if (!b.plantilla) f.push('el rubro');
  if (!b.acepta) f.push('aceptar los términos');
  return f;
}

const CLAVE = 'halyon:registro-borrador';

// CV-68: en el navegador (no solo la pestaña), así sirve si abre el link del mail en otra pestaña
export function guardarBorrador(b: BorradorRegistro) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(b));
  } catch {
    /* sin almacenamiento: se vuelve a escribir */
  }
}

export function leerBorrador(): BorradorRegistro | null {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE) ?? sessionStorage.getItem(CLAVE) ?? 'null') as Partial<BorradorRegistro> | null;
    return v && typeof v === 'object' ? { ...BORRADOR_VACIO, ...v } : null;
  } catch {
    return null;
  }
}

export function borrarBorrador() {
  try {
    localStorage.removeItem(CLAVE);
    sessionStorage.removeItem(CLAVE);
  } catch {
    /* nada */
  }
}

/** ON2: el código del mail, solo números y a lo sumo 6 (pegado con espacios o guiones también sirve). */
export const limpiarCodigo = (v: string) => v.replace(/\D/g, '').slice(0, 6);

/** "0:45" para la espera antes de pedir otro código. */
export function textoEspera(segundos: number) {
  const s = Math.max(0, Math.ceil(segundos));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
