import {
  BarChart3,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  FolderKanban,
  type LucideIcon,
  Mail,
  MessagesSquare,
  Package,
  Stamp,
  Sun,
  Funnel,
  Users,
  ShoppingBag,
  Banknote,
  ChefHat,
} from '@/components/iconos';
import type { Accesos, PermisoClave, Permisos, SeccionAcceso } from '@/lib/crm-api';

export type Rol = 'owner' | 'admin' | 'vendedor' | 'operador' | 'viewer';

export interface NavFeatures {
  hasSales: boolean;
  hasAppointments: boolean;
  hasReservations?: boolean;
  hasProducts?: boolean;
  /** La tarjeta de fidelidad está prendida (T2, Bloque 15). */
  fidelidad?: boolean;
  /** Hay una casilla de correo conectada (A10). Sin el dato, se muestra. */
  correo?: boolean;
  /** 05/10: el plan tiene chats (o quedaron charlas de antes para leer). Sin el dato, se muestra. */
  chats?: boolean;
  /** 09/10: usa Proyectos (un almacén que vende productos lo saca del menú). Sin el dato, se muestra. */
  proyectos?: boolean;
  /** 10/10: es una inmobiliaria (Proyectos = Propiedades, las ve también quien vende). */
  propiedades?: boolean;
  /** CV-191: usa el Embudo (con Pedidos viene apagado). Sin el dato, se muestra. */
  embudo?: boolean;
  /** CV-170: tiene Pedidos prendido (un comercio). */
  pedidos?: boolean;
  /** CV-192: el POS (caja de mostrador y mesas) prendido. */
  pos?: boolean;
  /** CV-198: la pantalla de la cocina prendida. */
  cocina?: boolean;
  /** CV-219: las secciones que el dueño sacó del menú (Configuración → Tu menú). */
  ocultos?: string[];
  /** CV-219: el dueño ya eligió su menú (entonces no se saca nada solo por el tope del menú simple). */
  menuElegido?: boolean;
  /** CV-219: lo que incluye el plan (lo que no, no va en el menú). Sin el dato, todo. */
  planIncluye?: Partial<Record<string, boolean>>;
}

export interface NavItem {
  id: string;
  label: string;
  /** Nombre corto para la barra inferior del celular. */
  short?: string;
  icon: LucideIcon;
  path: string;
  /** Solo si la empresa tiene esto activo. */
  when?: (f: NavFeatures) => boolean;
  /** Solo para dueños y administradores (fuera del modo simple). */
  gestion?: boolean;
  /** …o para quien tenga este permiso, si el dueño se lo dio (P49). */
  permiso?: PermisoClave;
  /** La sección de roles de la que depende: si el rol la tiene en "no", no se muestra (FB-G4). */
  seccion?: SeccionAcceso;
  /** CV-219: la función del plan que la habilita (si el plan no la tiene, no va en el menú). */
  plan?: string;
}

/**
 * Menú de la app. El núcleo (Hoy, Chats, Correo, Contactos, Agenda, Tareas)
 * lo ve todo el mundo; el resto depende de la plantilla de la empresa y del rol.
 * Modo simple (vendedores): como mucho MAX_SIMPLE ítems (A17, aplicado el 10/10).
 */
export const NAV: NavItem[] = [
  { id: 'hoy', label: 'Hoy', icon: Sun, path: '/crm/hoy' },
  // Chats: WhatsApp, Instagram, Facebook (id 'conversaciones' por compatibilidad). El mail va aparte.
  { id: 'conversaciones', label: 'Chats', icon: MessagesSquare, path: '/crm/chats', when: (f) => f.chats !== false, seccion: 'charlas' },
  // A10: sin casilla conectada, Correo no va en el menú (se conecta desde Configuración → Conexiones)
  { id: 'correo', label: 'Correo', icon: Mail, path: '/crm/correo', when: (f) => f.correo !== false, seccion: 'charlas' },
  { id: 'embudo', label: 'Embudo', icon: Funnel, path: '/crm/embudo', when: (f) => f.hasSales && f.embudo !== false, seccion: 'embudo' },
  { id: 'turnos', label: 'Turnos', icon: CalendarClock, path: '/crm/turnos', when: (f) => f.hasAppointments, seccion: 'turnos' },
  // Fidelización con acceso propio (T2, Bloque 15): debajo de Turnos, Clases o Reservas, si la tarjeta está prendida
  // CV-186 (12/10): también en un comercio con Pedidos (se suma en el POS)
  // CV-219 (12/10 noche): ya no depende de que la tarjeta esté prendida (ahí también están las gift cards y los
  // cupones): va si el plan la incluye, y el dueño la puede sacar del menú
  { id: 'fidelidad', label: 'Fidelización', icon: Stamp, path: '/crm/turnos/fidelidad', when: (f) => f.hasAppointments || !!f.pedidos, seccion: 'turnos', plan: 'fidelizacion' },
  { id: 'contactos', label: 'Contactos', icon: Users, path: '/crm/contactos', seccion: 'contactos' },
  // CV-06: en un negocio que solo da turnos (o clases, o mesas), Agenda no va en el menú: su semana está en Turnos
  { id: 'agenda', label: 'Agenda', icon: CalendarDays, path: '/crm/agenda', when: (f) => f.hasSales || !f.hasAppointments, seccion: 'agenda' },
  { id: 'tareas', label: 'Tareas', icon: CheckSquare, path: '/crm/tareas', seccion: 'tareas' },
  // CV-170: Pedidos, la cola de trabajo del local (la ve todo el equipo; va con los accesos de Proyectos)
  { id: 'pedidos', label: 'Pedidos', icon: ShoppingBag, path: '/crm/pedidos', when: (f) => !!f.pedidos, seccion: 'proyectos' },
  // CV-192 (Maxi, 12/10): el POS va en el menú, porque en un local está abierto todo el día
  { id: 'pos', label: 'POS', icon: Banknote, path: '/crm/pos', when: (f) => !!f.pos, seccion: 'proyectos' },
  // CV-198: la cocina, también con su entrada (los pedidos para preparar, en grande)
  { id: 'cocina', label: 'Cocina', icon: ChefHat, path: '/crm/cocina', when: (f) => !!f.cocina, seccion: 'proyectos' },
  { id: 'proyectos', label: 'Proyectos', icon: FolderKanban, path: '/crm/proyectos', when: (f) => f.hasSales && f.proyectos !== false, gestion: true, seccion: 'proyectos' },
  // Productos (V1, Bloque 11): el catálogo de lo que se vende; se mandan desde el chat
  { id: 'productos', label: 'Productos', icon: Package, path: '/crm/productos', when: (f) => !!f.hasProducts, gestion: true, seccion: 'embudo' },
  { id: 'reportes', label: 'Reportes', icon: BarChart3, path: '/crm/reportes', gestion: true, permiso: 'reportes' },
];

/** A17: el tope del menú simple y qué sale primero si se pasa. */
export const MAX_SIMPLE = 7;
const SALEN_PRIMERO = ['fidelidad', 'productos', 'proyectos', 'agenda', 'correo'];

export function esGestion(rol: Rol | null | undefined) {
  return rol === 'owner' || rol === 'admin';
}

/** Nombres que cambian según el rubro (Clientes, Consultas, Propiedades…). */
export interface NavTextos {
  contactos: string;
  embudo: string;
  proyectos: string;
}

/**
 * Ítems visibles para esta empresa y este rol, con los nombres de su rubro.
 * turnos: cómo se llama la sección de turnos según el tipo de negocio
 * (Turnos, Clases o Reservas; T1, Bloque 12).
 */
export function navPara(f: NavFeatures, rol: Rol | null | undefined, textos?: NavTextos, permisos?: Partial<Permisos>, accesos?: Partial<Accesos>, turnos?: { label: string; icon?: LucideIcon }): NavItem[] {
  const gestion = esGestion(rol);
  // 10/10 (Maxi): en la inmobiliaria, el asesor comercial ve Propiedades (tiene que vender)
  const habilitado = (i: NavItem) => !i.gestion || gestion || (!!i.permiso && !!permisos?.[i.permiso]) || (i.id === 'proyectos' && !!f.propiedades);
  // La sección que el rol tiene en "no" no aparece (la API también la bloquea)
  const conAcceso = (i: NavItem) => gestion || !i.seccion || accesos?.[i.seccion] !== 'no';
  // CV-219: lo que el dueño sacó del menú y lo que el plan no incluye
  const enMenu = (i: NavItem) => !f.ocultos?.includes(i.id) && (!i.plan || f.planIncluye?.[i.plan] !== false);
  const visibles = NAV.filter((i) => (!i.when || i.when(f)) && habilitado(i) && conAcceso(i) && enMenu(i));
  // A17 (Maxi, 10/10): quien no es dueño ni administrador ve un menú simple, de 7 como mucho;
  // si se pasa (ventas y turnos juntos), salen primero los que menos usa en el día
  // (lo que el dueño le habilitó a propósito, como Reportes, no cuenta ni sale)
  if (!gestion && !f.menuElegido) {
    const cuenta = () => visibles.filter((i) => !(i.permiso && permisos?.[i.permiso])).length;
    for (const id of SALEN_PRIMERO.filter((x) => !(x === 'proyectos' && f.propiedades))) {
      if (cuenta() <= MAX_SIMPLE) break;
      const k = visibles.findIndex((i) => i.id === id);
      if (k >= 0) visibles.splice(k, 1);
    }
  }
  return visibles.map((i) => {
    if (i.id === 'turnos' && turnos) return { ...i, label: turnos.label, icon: turnos.icon ?? i.icon, short: undefined };
    return textos && (i.id === 'contactos' || i.id === 'embudo' || i.id === 'proyectos') ? { ...i, label: textos[i.id], short: undefined } : i;
  });
}

/**
 * La barra de abajo del celular (04/10): siempre la misma en todas las
 * pantallas, con los lugares según el rubro y "Más".
 *
 * CV-153 (11/10, Maxi): Hoy · el centro del negocio (Embudo, Turnos, Clases,
 * Reservas o Consultas) · Contactos o Clientes · Pipo · Más (Pipo, que primero
 * iba en el medio, pasó después de Contactos). Chats pasa a "Más". Sin Pipo
 * (sin IA o sin permiso), Chats vuelve a la barra.
 */
export function navCelular(items: NavItem[], conPipo = true, barra?: string[] | null) {
  const buscar = (id: string) => items.find((i) => i.id === id);
  // CV-219: la barra que eligió el dueño (Hoy, sus dos, y Pipo y Más)
  const elegidos = (barra ?? []).map(buscar).filter((i): i is NavItem => !!i);
  if (elegidos.length) {
    const principales = [buscar('hoy'), ...elegidos].filter((i): i is NavItem => !!i);
    return { principales, resto: items.filter((i) => !principales.includes(i)) };
  }
  // CV-170: en un comercio con Pedidos, el centro son los pedidos (el embudo queda en Más).
  // CV-176: en turnos, clases o reservas, el centro sigue siendo su sección y Pedidos va en Más.
  const centro = ['turnos', 'pedidos', 'embudo', 'contactos', 'agenda'].map(buscar).find((i): i is NavItem => !!i);
  // 12/10 (Maxi, en producción): Chats va después de Hoy; Contactos pasa a "Más". Sin
  // Chats (plan Gratis) va Clientes (o, si Clientes ya es el centro, la Agenda o las Tareas).
  const chats = buscar('conversaciones');
  const otro = ['contactos', 'agenda', 'tareas'].map(buscar).find((i): i is NavItem => !!i && i !== centro);
  // Sin Pipo queda un lugar más: Chats y además Clientes
  const principales = [buscar('hoy'), chats ?? otro, centro, conPipo ? undefined : chats ? otro : undefined].filter((i): i is NavItem => !!i);
  const resto = items.filter((i) => !principales.includes(i));
  return { principales, resto };
}

export interface GrupoMenu {
  id: 'dia' | 'seguimiento' | 'negocio';
  titulo: string;
  items: NavItem[];
}

/**
 * El menú por secciones (04/10, maqueta del menú agrupado): "Tu día", el
 * grupo del trabajo de todos los días según el rubro ("Seguimiento" en
 * ventas e inmobiliaria; "Turnos y clientes", "Clases y alumnos" o "Reservas
 * y clientes" en los de turnos) y "Tu negocio". Los grupos vacíos no van.
 */
export function gruposDelMenu(items: NavItem[], f: Pick<NavFeatures, 'hasSales'>, nombres?: { seccionTurnos?: string; contactos?: string }): GrupoMenu[] {
  const dia = ['hoy', 'conversaciones', 'correo'];
  // En los rubros de turnos, las tareas son parte del día (no hay embudo que seguir)
  if (!f.hasSales) dia.push('tareas');
  // CV-176: Pedidos también en turnos, clases o reservas, al lado de su sección
  const seguimiento = f.hasSales ? ['pedidos', 'pos', 'cocina', 'embudo', 'turnos', 'fidelidad', 'contactos', 'agenda', 'tareas'] : ['turnos', 'pedidos', 'pos', 'cocina', 'contactos', 'fidelidad', 'agenda'];
  const tomar = (ids: string[]) => ids.map((id) => items.find((i) => i.id === id)).filter((i): i is NavItem => !!i);
  const usados = new Set([...dia, ...seguimiento]);
  const tituloSeguimiento = f.hasSales
    ? 'Seguimiento'
    : `${nombres?.seccionTurnos ?? 'Turnos'} y ${(nombres?.contactos ?? 'Clientes').toLowerCase()}`;
  const grupos: GrupoMenu[] = [
    { id: 'dia', titulo: 'Tu día', items: tomar(dia) },
    { id: 'seguimiento', titulo: tituloSeguimiento, items: tomar(seguimiento) },
    { id: 'negocio', titulo: 'Tu negocio', items: items.filter((i) => !usados.has(i.id)) },
  ];
  return grupos.filter((g) => g.items.length > 0);
}

/**
 * ¿Este ítem está activo? Como un link común (la ruta o algo adentro), pero
 * si otro ítem del menú es más específico (Fidelización adentro de Turnos),
 * gana ese: así no quedan los dos marcados.
 */
export function esActivo(pathname: string, item: Pick<NavItem, 'path'>, items: Pick<NavItem, 'path'>[]): boolean {
  const adentro = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  if (!adentro(item.path)) return false;
  return !items.some((o) => o.path !== item.path && o.path.startsWith(`${item.path}/`) && adentro(o.path));
}
