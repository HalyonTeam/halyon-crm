import type { ApiTurno, ConfigTurnos, EstadoTurno, Feriado, Horarios, SumoTarjeta } from '@/lib/crm-api';

/** Cómo se muestra cada estado. */
export const ESTADO: Record<
  EstadoTurno,
  { nombre: string; tono: 'neutro' | 'verde' | 'ambar' | 'rojo' | 'violeta' | 'azul'; barra: string }
> = {
  requested: { nombre: 'Para confirmar', tono: 'ambar', barra: 'bg-amarillo' },
  pending_confirmation: { nombre: 'Para confirmar', tono: 'ambar', barra: 'bg-amarillo' },
  reschedule_requested: { nombre: 'Pidió cambiar', tono: 'ambar', barra: 'bg-amarillo' },
  human_required: { nombre: 'Para revisar', tono: 'ambar', barra: 'bg-amarillo' },
  confirmed: { nombre: 'Confirmado', tono: 'verde', barra: 'bg-verde' },
  // Una sola palabra en toda la app (Bloque 17): "Vino", como el botón y la configuración
  completed: { nombre: 'Vino', tono: 'neutro', barra: 'bg-ink/40' },
  no_show: { nombre: 'No vino', tono: 'rojo', barra: 'bg-rojo-punto' },
  cancelled: { nombre: 'Cancelado', tono: 'neutro', barra: 'bg-line-strong' },
};

export const PENDIENTE: EstadoTurno[] = ['requested', 'pending_confirmation', 'reschedule_requested', 'human_required'];
export const ACTIVO: EstadoTurno[] = [...PENDIENTE, 'confirmed'];

export const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
/** Lunes primero, como se piensa la semana. */
export const ORDEN_DIAS = [1, 2, 3, 4, 5, 6, 0];

export const nombreCliente = (t: ApiTurno) => t.contact?.name ?? t.contact_name_snapshot ?? 'Sin nombre';
/** CV-22: el nombre que va en la agenda: para quién es el turno (si lo pidió otro) o el cliente. */
export const nombreEnAgenda = (t: ApiTurno) => t.a_nombre_de || nombreCliente(t);
export const telefonoCliente = (t: ApiTurno) => t.contact?.phone ?? t.contact_phone_snapshot ?? null;

// Las fechas de la app van en la hora del navegador (Argentina para la
// usuaria); el servidor calcula los horarios en hora de Argentina.

/** "2026-09-28" del día local. */
export function diaISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "2026-09-28" → Date a las 00:00 locales. */
export function deDiaISO(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function sumarDias(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export const esDiaISO = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export const minutos = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Primera y última hora con atención ese día (para armar la grilla). */
export function rangoDelDia(horarios: Horarios, dow: number): [number, number] {
  const franjas = horarios[String(dow)] ?? [];
  if (!franjas.length) return [9 * 60, 18 * 60];
  return [Math.min(...franjas.map((f) => minutos(f[0]))), Math.max(...franjas.map((f) => minutos(f[1])))];
}

export function duracionTexto(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m}` : `${h} h`;
}

/**
 * Lo que se dice al marcar "vino" y sumar en la tarjeta (T5, Bloque 15): cuánto
 * tiene y si se le avisó por WhatsApp (o por qué no).
 */
export function textoDelSello(nombre: string, t: SumoTarjeta): string {
  const quien = nombre.split(' ')[0] || 'El cliente';
  // AU-61: no se pudo sumar ahora; se reintenta solo
  if (t.pendiente) return `No pudimos sumar en la tarjeta de ${quien} ahora: se reintenta solo en unos minutos.`;
  const base = t.premio_listo ? `¡${quien} llegó al premio! Canjealo desde su ficha.` : `Sumó en su tarjeta: ya tiene ${t.saldo}.`;
  if (!t.aviso) return base;
  if (t.aviso.enviado) return `${base} Se lo avisamos por WhatsApp.`;
  if (t.aviso.motivo === 'fuera_24h') return `${base} No le avisamos: pasaron más de 24 h de su último mensaje y no hay plantilla aprobada.`;
  if (t.aviso.motivo === 'sin_whatsapp') return `${base} No le avisamos: tu WhatsApp no está conectado.`;
  return base;
}

/**
 * ¿El negocio cierra ese día por un feriado, un cierre o vacaciones (T10)?
 * Devuelve "feriado", el motivo del cierre o null. Los días sin horario ya se
 * ven como cerrados aparte.
 */
export function cierreDelDia(d: { config: Pick<ConfigTurnos, 'cierres' | 'feriados_abiertos'>; feriados?: Feriado[] } | null, iso: string): string | null {
  if (!d) return null;
  const c = (d.config.cierres ?? []).find((x) => x.desde <= iso && iso <= x.hasta);
  if (c) return c.motivo;
  const f = (d.feriados ?? []).find((x) => x.fecha === iso);
  if (f && !(d.config.feriados_abiertos ?? []).includes(iso)) return 'feriado';
  return null;
}

/** T3: cómo está un día para el negocio: abierto, o cerrado y por qué. */
export type EstadoDelDia = { abierto: true } | { abierto: false; motivo: 'feriado' | 'cierre' | 'sin_horario'; texto: string };

type ConfigDia = { config: Pick<ConfigTurnos, 'cierres' | 'feriados_abiertos' | 'horarios'>; feriados?: Feriado[] };

/**
 * T3: una sola cuenta de "este día está cerrado" (feriado, cierre o
 * vacaciones, o un día sin horario) para el encabezado, la tira, la Lista y la
 * Semana. Sin la configuración todavía, se toma como abierto.
 */
export function estadoDelDia(cfg: ConfigDia | null | undefined, d: Date): EstadoDelDia {
  if (!cfg) return { abierto: true };
  const cierre = cierreDelDia(cfg, diaISO(d));
  if (cierre === 'feriado') {
    const f = (cfg.feriados ?? []).find((x) => x.fecha === diaISO(d));
    return { abierto: false, motivo: 'feriado', texto: f ? `Feriado: ${f.nombre}` : 'Feriado' };
  }
  if (cierre) return { abierto: false, motivo: 'cierre', texto: `Cerrado: ${cierre}` };
  if (!(cfg.config.horarios[String(d.getDay())] ?? []).length) return { abierto: false, motivo: 'sin_horario', texto: `Los ${DIAS_SEMANA[d.getDay()]!.toLowerCase()}${d.getDay() === 6 || d.getDay() === 0 ? 's' : ''} no abre` };
  return { abierto: true };
}

/**
 * T3: lo que dice el encabezado del día: lo que hay ("3 turnos"); si no hay
 * nada y el día está cerrado, "cerrado · Los domingos no abre" (nunca "sin
 * turnos" ni "Libre" en un día cerrado).
 */
export function resumenDelDia(hay: string | null, estado: EstadoDelDia, vacio: string): string {
  if (hay) return hay;
  return estado.abierto ? vacio : `cerrado · ${estado.texto}`;
}

/** T3: la configuración del salón en la forma que usa estadoDelDia (con sus cierres y feriados). */
export function configDelSalon(salon: { config: { horarios: Horarios; cierres?: ConfigTurnos['cierres']; feriados_abiertos?: string[] }; feriados?: Feriado[] } | null | undefined): ConfigDia | null {
  if (!salon) return null;
  return { config: { horarios: salon.config.horarios, cierres: salon.config.cierres ?? [], feriados_abiertos: salon.config.feriados_abiertos ?? [] }, feriados: salon.feriados ?? [] };
}

/** M2: el primer día abierto desde `desde` (hasta dos meses); si no hay ninguno, el mismo `desde`. */
export function proximoDiaAbierto(cfg: ConfigDia | null | undefined, desde: Date, maximo = 60): Date {
  for (let i = 0; i <= maximo; i++) {
    const d = sumarDias(desde, i);
    if (estadoDelDia(cfg, d).abierto) return d;
  }
  return desde;
}

const aHoras = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) + (m ?? 0) / 60;
};

/**
 * T3: el rango de horas que muestra la Semana: del primer horario de atención
 * al último de la semana (en horas enteras), estirado si hay algo agendado
 * afuera. Sin horarios, el día entero.
 */
export function rangoDeAtencion(horarios: Horarios | null | undefined, fuera: { inicio: Date; fin: Date }[] = []): { desde: number; hasta: number } {
  const tramos = Object.values(horarios ?? {}).flat();
  if (!tramos.length && !fuera.length) return { desde: 0, hasta: 24 };
  let desde = 24;
  let hasta = 0;
  for (const [a, b] of tramos) {
    desde = Math.min(desde, aHoras(a));
    // "00:00" como fin es medianoche (el restaurante que cierra a las 24)
    hasta = Math.max(hasta, b === '00:00' ? 24 : aHoras(b));
  }
  for (const e of fuera) {
    desde = Math.min(desde, e.inicio.getHours() + e.inicio.getMinutes() / 60);
    const fin = e.fin.getHours() + e.fin.getMinutes() / 60;
    hasta = Math.max(hasta, fin === 0 && e.fin.getTime() > e.inicio.getTime() ? 24 : fin);
  }
  return { desde: Math.max(0, Math.floor(desde)), hasta: Math.min(24, Math.ceil(hasta)) };
}

/**
 * AU-62: qué pasó con la tarjeta al corregir un "vino" (o borrar el turno):
 * se descontó lo que había sumado, o no, porque el premio ya se había usado.
 */
export function textoDeLaCorreccion(nombre: string, c: { descontado: number; premio_usado: boolean; unidad: string; error?: string }): string | null {
  const quien = nombre.split(' ')[0] || 'el cliente';
  if (c.error) return `No se pudo corregir la tarjeta de ${quien}: ${c.error}`;
  if (c.premio_usado) return `La tarjeta de ${quien} no se tocó: ya había usado el premio (queda anotada la corrección).`;
  if (c.descontado > 0) return `Se le descontó ${c.descontado} ${c.unidad} de la tarjeta a ${quien}.`;
  return null;
}
