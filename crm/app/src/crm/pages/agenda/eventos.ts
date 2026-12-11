import type {
  ApiTurno,
  ApiCalendarEvent,
  ApiReunion,
  ApiTask,
  ClaseDelDia,
} from '@/lib/crm-api';

export type Fuente = 'reunion' | 'turno' | 'google' | 'tarea';

/** Algo con hora en la agenda. */
export interface Evento {
  id: string;
  fuente: Fuente;
  titulo: string;
  detalle?: string | null;
  inicio: Date;
  fin: Date;
  estado?: string;
  meet?: string | null;
  bot?: boolean;
  reunion?: ApiReunion;
  link?: string | null;
  /** CV-62: quién atiende el turno (para filtrar y pintar la Semana de Turnos). */
  persona?: { id: string; name: string; color: string | null } | null;
  /** V5: una tarea con hora, dibujada en su hora en la Semana. */
  tarea?: TareaAgenda;
}

export const HORA_PX = 56;

export function lunesDe(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const dia = (x.getDay() + 6) % 7; // lunes = 0
  x.setDate(x.getDate() - dia);
  return x;
}

export function sumarDias(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export const mismoDia = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

export function deReunion(r: ApiReunion): Evento {
  return {
    id: `r:${r.id}`,
    fuente: 'reunion',
    titulo: r.titulo,
    // I4: la propiedad de la visita (si el título no la dice ya) y con quién
    detalle:
      [
        r.propiedad && !r.titulo.toLowerCase().includes(r.propiedad.nombre.toLowerCase()) ? r.propiedad.nombre : null,
        r.contact?.name,
        r.contact?.company,
      ]
        .filter(Boolean)
        .join(' · ') || null,
    inicio: new Date(r.inicio),
    fin: new Date(r.fin),
    estado: r.estado,
    meet: r.meet_url,
    bot: r.origen === 'bot',
    reunion: r,
  };
}

/** "2026-09-28" del día local. */
export function diaISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function deTurno(a: ApiTurno): Evento {
  return {
    id: `t:${a.id}`,
    fuente: 'turno',
    titulo: a.a_nombre_de || a.contact?.name || a.contact_name_snapshot || 'Turno',
    detalle:
      [a.service?.name, a.staff?.name].filter(Boolean).join(' · ') || null,
    inicio: new Date(a.start_at),
    fin: new Date(a.end_at),
    estado: a.status,
    link: `/crm/turnos?dia=${diaISO(new Date(a.start_at))}&turno=${a.id}`,
    persona: a.staff ?? null,
  };
}

export function deGoogle(e: ApiCalendarEvent): Evento | null {
  if (e.allDay) return null;
  return {
    id: `g:${e.id}`,
    fuente: 'google',
    titulo: e.title || 'Ocupado',
    detalle: e.location ?? null,
    inicio: new Date(e.start),
    fin: new Date(e.end),
    link: e.htmlLink ?? null,
  };
}

/** Columnas para eventos que se pisan (cada uno sabe su columna y cuántas hay). */
export function acomodar(
  eventos: Evento[],
): Array<Evento & { col: number; cols: number }> {
  const orden = [...eventos].sort(
    (a, b) =>
      a.inicio.getTime() - b.inicio.getTime() ||
      b.fin.getTime() - a.fin.getTime(),
  );
  const salida: Array<Evento & { col: number; cols: number }> = [];
  let grupo: Array<Evento & { col: number; cols: number }> = [];
  let finGrupo = 0;
  const cerrar = () => {
    const cols = Math.max(1, ...grupo.map((g) => g.col + 1));
    for (const g of grupo) g.cols = cols;
    salida.push(...grupo);
    grupo = [];
  };
  for (const e of orden) {
    if (grupo.length && e.inicio.getTime() >= finGrupo) cerrar();
    const ocupadas = new Set(
      grupo
        .filter((g) => g.fin.getTime() > e.inicio.getTime())
        .map((g) => g.col),
    );
    let col = 0;
    while (ocupadas.has(col)) col++;
    grupo.push({ ...e, col, cols: 1 });
    finGrupo = Math.max(finGrupo, e.fin.getTime());
  }
  if (grupo.length) cerrar();
  return salida;
}

/** Lugar de una tarjeta en la columna del día (píxeles y columna). */
export interface Lugar {
  top: number;
  alto: number;
  col: number;
  cols: number;
  /** Cuántas columnas ocupa (se estira a la derecha si al lado no hay nada). */
  span: number;
  /** No entra (hay demasiadas a la vez): va dentro de un "+N". */
  oculto?: boolean;
  /** Su grupo tiene un "+N": las columnas se reparten el ancho menos la franja del "+N". */
  conMas?: boolean;
}

/** Ancho de cada tarjeta lado a lado (como mínimo) y de la franja del "+N", en píxeles. */
export const ANCHO_TARJETA = 72;
export const ANCHO_MAS = 30;

/** "+N" de las tarjetas que no entraron, en su hora y en la última columna. */
export interface Mas {
  id: string;
  top: number;
  ids: string[];
}

/**
 * CV-169 (captura de Maxi): cómo se acomodan las tarjetas que se pisan. Si en
 * el grupo ninguna empieza a la misma hora que otra, van en cascada a todo el
 * ancho: cada una corta a la anterior (que muestra al menos su título y su
 * horario). Si dos empiezan juntas (por ejemplo, dos turnos con distinta
 * persona), van lado a lado como antes.
 *
 * Lado a lado entran las que caben en el ancho del día (`anchoDia`, en
 * píxeles): las que no entran se marcan `oculto` y van en un "+N" en una franja
 * finita a la derecha (ver `masDelDia`). Cada tarjeta se estira a la derecha
 * mientras al lado no haya otra a esa hora.
 */
export function lugaresDelDia(
  delDia: Array<Evento & { col: number; cols: number }>,
  yDe: (minutosDelDia: number) => number,
  horaPx = HORA_PX,
  minimo = 44,
  anchoDia = Infinity,
): Map<string, Lugar> {
  const salida = new Map<string, Lugar>();
  const base = (e: Evento & { col: number; cols: number }): Lugar => ({
    top: yDe(e.inicio.getHours() * 60 + e.inicio.getMinutes()),
    alto: Math.max(22, ((e.fin.getTime() - e.inicio.getTime()) / 3_600_000) * horaPx - 2),
    col: e.col,
    cols: e.cols,
    span: 1,
  });
  const pisa = (a: Evento, b: Evento) => a.inicio.getTime() < b.fin.getTime() && b.inicio.getTime() < a.fin.getTime();
  const orden = [...delDia].sort((a, b) => a.inicio.getTime() - b.inicio.getTime());
  let grupo: typeof orden = [];
  let fin = 0;
  const cerrar = () => {
    const inicios = new Set(grupo.map((g) => g.inicio.getTime()));
    const cascada = grupo.length > 1 && inicios.size === grupo.length && grupo.length <= 4;
    if (!cascada) {
      const cols = grupo[0]?.cols ?? 1;
      // Demasiadas a la vez: entran las que caben al lado de la franja del "+N"
      const conMas = cols > Math.max(1, Math.floor(anchoDia / ANCHO_TARJETA));
      const visibles = conMas ? Math.max(1, Math.floor((anchoDia - ANCHO_MAS) / ANCHO_TARJETA)) : cols;
      for (const g of grupo) {
        const l = base(g);
        l.cols = visibles;
        if (conMas) l.conMas = true;
        if (g.col >= visibles) {
          l.oculto = true;
        } else {
          // Se estira mientras en la columna de al lado no haya nada a esa hora
          let span = 1;
          while (g.col + span < visibles && !grupo.some((o) => o !== g && pisa(o, g) && o.col === g.col + span)) span++;
          l.span = span;
        }
        salida.set(g.id, l);
      }
    } else {
      const lugares = grupo.map((g) => ({ ...base(g), col: 0, cols: 1 }));
      for (let i = 1; i < lugares.length; i++) {
        const antes = lugares[i - 1]!;
        const ahora = lugares[i]!;
        const piso = antes.top + minimo + 2;
        if (ahora.top < antes.top + antes.alto) {
          const nuevoTop = Math.max(ahora.top, piso);
          ahora.alto = Math.max(minimo, ahora.alto - (nuevoTop - ahora.top));
          ahora.top = nuevoTop;
          antes.alto = Math.max(minimo, ahora.top - antes.top - 2);
        }
      }
      grupo.forEach((g, i) => salida.set(g.id, lugares[i]!));
    }
    grupo = [];
  };
  for (const e of orden) {
    if (grupo.length && e.inicio.getTime() >= fin) cerrar();
    grupo.push(e);
    fin = Math.max(fin, e.fin.getTime());
  }
  if (grupo.length) cerrar();
  return salida;
}

/** Junta las tarjetas ocultas que se pisan entre sí en un "+N", a la hora de la primera. */
export function masDelDia(delDia: Evento[], lugares: Map<string, Lugar>): Mas[] {
  const ocultas = delDia
    .filter((e) => lugares.get(e.id)?.oculto)
    .sort((a, b) => a.inicio.getTime() - b.inicio.getTime());
  const salida: Mas[] = [];
  let fin = 0;
  for (const e of ocultas) {
    const l = lugares.get(e.id)!;
    const ultimo = salida[salida.length - 1];
    if (ultimo && e.inicio.getTime() < fin) {
      ultimo.ids.push(e.id);
      fin = Math.max(fin, e.fin.getTime());
    } else {
      salida.push({ id: `mas:${e.id}`, top: l.top, ids: [e.id] });
      fin = e.fin.getTime();
    }
  }
  return salida;
}

export type TareaAgenda = Pick<
  ApiTask,
  'id' | 'title' | 'due_date' | 'status' | 'contact_id' | 'lead_id'
>;

/** Una tarea guardada a las 00:00 es "sin hora": es para el día, no para la medianoche. */
export function tareaConHora(iso: string): boolean {
  const d = new Date(iso);
  return d.getHours() !== 0 || d.getMinutes() !== 0;
}

/** Vencida: con hora, si ya pasó la hora; sin hora, recién cuando terminó el día. */
export function tareaVencida(t: TareaAgenda, ahora: Date): boolean {
  if (!t.due_date || t.status === 'hecho') return false;
  const vence = new Date(t.due_date);
  if (tareaConHora(t.due_date)) return vence < ahora;
  const hoy = new Date(ahora);
  hoy.setHours(0, 0, 0, 0);
  return vence < hoy;
}

/** V5: una tarea con hora, como un evento corto en su hora (en la Semana). */
export function deTarea(t: TareaAgenda): Evento {
  const inicio = new Date(t.due_date!);
  return {
    id: `k:${t.id}`,
    fuente: 'tarea',
    titulo: t.title,
    inicio,
    fin: new Date(inicio.getTime() + 30 * 60_000),
    estado: t.status,
    tarea: t,
  };
}

/**
 * V5 (CV-87): dónde va cada tarea en la Agenda.
 * - atrasadas: las abiertas de días anteriores a hoy (van juntas en un renglón
 *   "N atrasadas ›", no repartidas en la semana en rojo);
 * - conHora: las que tienen hora van en su hora (también las de hoy que ya
 *   vencieron: se pintan en rojo);
 * - delDia: las de todo el día, arriba, debajo de la fecha.
 */
export function repartirTareas<T extends TareaAgenda>(tareas: T[], ahora: Date): { delDia: T[]; conHora: T[]; atrasadas: T[] } {
  const hoy = new Date(ahora);
  hoy.setHours(0, 0, 0, 0);
  const out = { delDia: [] as T[], conHora: [] as T[], atrasadas: [] as T[] };
  for (const t of tareas) {
    if (!t.due_date) continue;
    if (t.status !== 'hecho' && new Date(t.due_date) < hoy) out.atrasadas.push(t);
    else if (tareaConHora(t.due_date)) out.conHora.push(t);
    else out.delDia.push(t);
  }
  return out;
}

/**
 * V5: en la lista (celular), los días libres seguidos van en un solo renglón.
 * Devuelve los días con algo tal cual y junta los vacíos consecutivos.
 */
export function juntarLibres<G extends { d: Date; vacio: boolean; cerrado?: string | null }>(dias: G[]): Array<{ libre: false; grupo: G } | { libre: true; desde: Date; hasta: Date; cerrado: string | null }> {
  const out: Array<{ libre: false; grupo: G } | { libre: true; desde: Date; hasta: Date; cerrado: string | null }> = [];
  for (const g of dias) {
    const ultimo = out[out.length - 1];
    const cerrado = g.cerrado ?? null;
    if (!g.vacio) out.push({ libre: false, grupo: g });
    // T3: los cerrados no se juntan con los libres (ni con otros cerrados por otro motivo)
    else if (ultimo?.libre && ultimo.cerrado === cerrado) ultimo.hasta = g.d;
    else out.push({ libre: true, desde: g.d, hasta: g.d, cerrado });
  }
  return out;
}

/** C1: una clase como un evento de la Semana: "Yoga · 19:00 · 9 de 12". */
export function deClase(c: ClaseDelDia): Evento {
  const anotados = c.turnos.length + (c.fijos?.length ?? 0);
  return {
    id: `c:${c.servicio_id}:${c.inicio}`,
    fuente: 'turno',
    titulo: c.nombre,
    detalle: c.sesion?.estado === 'cancelada' ? 'Cancelada' : `${anotados} de ${c.cupo}`,
    inicio: new Date(c.inicio),
    fin: new Date(c.fin),
    estado: c.sesion?.estado === 'cancelada' ? 'cancelada' : undefined,
    link: `/crm/turnos?dia=${diaISO(new Date(c.inicio))}`,
    persona: c.color ? { id: c.servicio_id, name: c.nombre, color: c.color } : null,
  };
}

/**
 * C1: en un negocio de clases, la Semana dibuja una caja por clase (con su
 * cupo) y no a cada alumno; los turnos de a uno (una clase particular) siguen
 * sueltos.
 */
export function eventosDeTurnos(turnos: ApiTurno[], clases: ClaseDelDia[] | null): Evento[] {
  const vivos = turnos.filter((t) => !['cancelled', 'no_show'].includes(t.status));
  if (!clases) return vivos.map(deTurno);
  return [...vivos.filter((t) => (t.service?.cupo ?? 0) <= 1).map(deTurno), ...clases.map(deClase)];
}
