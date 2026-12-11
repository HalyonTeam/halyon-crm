// La hora de la empresa (14/10). Antes todo se calculaba con "Argentina = UTC-3 todo el año"
// (OFFSET_H = 3). Ahora cada cuenta usa la zona de la empresa del pedido (lib/pais.js), con
// horario de verano donde lo hay (Chile, Paraguay, México en algunas zonas, España). Sin
// zona pedida, la del pedido actual; sin pedido, Argentina: lo de antes da igual.
import { empresaActual, zonaActual } from './pais.js';

const PARTES = new Map();
function partes(zona, fecha) {
  let f = PARTES.get(zona);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zona, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    PARTES.set(zona, f);
  }
  const p = Object.fromEntries(f.formatToParts(fecha).map((x) => [x.type, x.value]));
  return { y: Number(p.year), mo: Number(p.month), d: Number(p.day), h: Number(p.hour), mi: Number(p.minute), s: Number(p.second) };
}

/** Minutos que la zona está adelantada respecto de UTC en ese instante (Argentina: -180). */
export function desfaseMin(fecha = new Date(), zona = zonaActual()) {
  const d = new Date(fecha);
  const p = partes(zona, d);
  const comoUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return Math.round((comoUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000);
}

const dos = (n) => String(n).padStart(2, '0');

/** El día ("2026-10-14") de un instante en la zona. */
export function diaLocal(fecha = new Date(), zona = zonaActual()) {
  const p = partes(zona, new Date(fecha));
  return `${p.y}-${dos(p.mo)}-${dos(p.d)}`;
}

/** La hora ("09:30") de un instante en la zona. */
export function horaLocal(fecha = new Date(), zona = zonaActual()) {
  const p = partes(zona, new Date(fecha));
  return `${dos(p.h)}:${dos(p.mi)}`;
}

/** Minutos desde la medianoche local de un instante (09:30 → 570). */
export function minutosLocales(fecha = new Date(), zona = zonaActual()) {
  const p = partes(zona, new Date(fecha));
  return p.h * 60 + p.mi;
}

/**
 * El instante de un día y una hora de la zona ("2026-10-14" a los 570 minutos = 09:30).
 * Los minutos pueden pasar de 1440 o ser negativos (se corre el día).
 */
export function instanteLocal(dia, minutos = 0, zona = zonaActual()) {
  const [y, m, d] = String(dia).slice(0, 10).split('-').map(Number);
  const base = Date.UTC(y, m - 1, d, 0, minutos);
  const primero = desfaseMin(new Date(base), zona);
  let t = base - primero * 60_000;
  // Si ese instante cae del otro lado de un cambio de horario, se corrige con el desfase de ahí
  const segundo = desfaseMin(new Date(t), zona);
  if (segundo !== primero) t = base - segundo * 60_000;
  return new Date(t);
}

/** La medianoche local del día de un instante, y la del día siguiente. */
export function limitesDelDia(fecha = new Date(), zona = zonaActual()) {
  const dia = diaLocal(fecha, zona);
  return { dia, inicio: instanteLocal(dia, 0, zona), fin: instanteLocal(sumarDias(dia, 1), 0, zona) };
}

/** El primer instante del mes local (atras = 1: el mes anterior). */
export function inicioDelMesLocal(fecha = new Date(), atras = 0, zona = zonaActual()) {
  const p = partes(zona, new Date(fecha));
  const u = new Date(Date.UTC(p.y, p.mo - 1 - atras, 1));
  return instanteLocal(`${u.getUTCFullYear()}-${dos(u.getUTCMonth() + 1)}-01`, 0, zona);
}

/** El primer instante del año local. */
export function inicioDelAnioLocal(fecha = new Date(), zona = zonaActual()) {
  return instanteLocal(`${partes(zona, new Date(fecha)).y}-01-01`, 0, zona);
}

/** "2026-10-14" + n días (sin zona: es aritmética de calendario). */
export function sumarDias(dia, n) {
  const [y, m, d] = String(dia).slice(0, 10).split('-').map(Number);
  const u = new Date(Date.UTC(y, m - 1, d + n));
  return `${u.getUTCFullYear()}-${dos(u.getUTCMonth() + 1)}-${dos(u.getUTCDate())}`;
}

/** Día de la semana de un día de calendario (0 = domingo). */
export const diaDeLaSemana = (dia) => {
  const [y, m, d] = String(dia).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

const FORMATOS = new Map();
/**
 * Un formateador de fechas en la zona y el idioma de la empresa del pedido (cada uno se
 * arma una vez). Reemplaza a los `new Intl.DateTimeFormat('es-AR', { timeZone: 'America/…' })`.
 */
export function formatoFecha(opciones, zona = zonaActual(), locale = empresaActual().locale) {
  const clave = `${locale}|${zona}|${JSON.stringify(opciones)}`;
  let f = FORMATOS.get(clave);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { timeZone: zona, ...opciones });
    if (FORMATOS.size > 500) FORMATOS.clear();
    FORMATOS.set(clave, f);
  }
  return f;
}

/** "martes 14 de octubre, 09:30" en la zona de la empresa (lo que más se usa en mensajes y avisos). */
export const fechaYHoraLarga = (fecha) => formatoFecha({ weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(fecha));

/** El desfase como texto ISO ("-03:00"): para pedirle a la IA horas con su zona. */
export function desfaseTexto(fecha = new Date(), zona = zonaActual()) {
  const m = desfaseMin(fecha, zona);
  const s = m < 0 ? '-' : '+';
  return `${s}${dos(Math.floor(Math.abs(m) / 60))}:${dos(Math.abs(m) % 60)}`;
}

/**
 * Un formateador que usa la zona de la empresa en el momento de usarlo (no cuando se crea):
 * sirve para los que estaban armados al cargar el archivo con la zona de Argentina fija.
 * Mismo uso que Intl.DateTimeFormat: `.format(fecha)` y `.formatToParts(fecha)`.
 */
export function formateador(locale, opciones) {
  const f = () => formatoFecha(opciones, zonaActual(), locale);
  return { format: (d) => f().format(d), formatToParts: (d) => f().formatToParts(d) };
}
