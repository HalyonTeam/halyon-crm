/**
 * Fechas y horas para el calendario y el selector únicos (A9.1). Trabaja con
 * los mismos textos que los campos de fecha del navegador ('2026-09-29',
 * '14:30', '2026-09-29T14:30', en la hora de la compu), así los formularios no
 * cambian lo que guardan. Todo lo de acá se prueba sin navegador.
 */

const dos = (n: number) => String(n).padStart(2, '0');

/** Date → '2026-09-29' (día local). */
export function aTextoFecha(d: Date): string {
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

/** '2026-09-29' → Date a las 00:00 locales (null si no es una fecha). */
export function deTextoFecha(t: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t ?? '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) || d.getDate() !== Number(m[3]) ? null : d;
}

export function sumarDiasTexto(t: string, n: number): string {
  const d = deTextoFecha(t) ?? new Date();
  d.setDate(d.getDate() + n);
  return aTextoFecha(d);
}

export interface DiaGrilla {
  fecha: string;
  numero: number;
  delMes: boolean;
}

/** La grilla de un mes: 6 semanas de lunes a domingo (como un almanaque). mes: 0 a 11. */
export function grillaDelMes(anio: number, mes: number): DiaGrilla[][] {
  const primero = new Date(anio, mes, 1);
  const corrimiento = (primero.getDay() + 6) % 7; // lunes = 0
  const inicio = new Date(anio, mes, 1 - corrimiento);
  const semanas: DiaGrilla[][] = [];
  for (let s = 0; s < 6; s++) {
    const semana: DiaGrilla[] = [];
    for (let d = 0; d < 7; d++) {
      const f = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + s * 7 + d);
      semana.push({ fecha: aTextoFecha(f), numero: f.getDate(), delMes: f.getMonth() === mes });
    }
    semanas.push(semana);
  }
  return semanas;
}

export const DIAS_CORTOS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export const nombreMes = (mes: number, anio?: number) => `${MESES[mes]}${anio ? ` ${anio}` : ''}`;

/** "Hoy", "Mañana", "Ayer" o "martes 29 de septiembre" (con el año si no es este). */
export function etiquetaFecha(t: string | null | undefined, hoy: Date = new Date()): string {
  const d = deTextoFecha(t);
  if (!d) return '';
  const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const dif = Math.round((d.getTime() - base.getTime()) / 86_400_000);
  if (dif === 0) return 'Hoy';
  if (dif === 1) return 'Mañana';
  if (dif === -1) return 'Ayer';
  const texto = `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  return d.getFullYear() === hoy.getFullYear() ? texto : `${texto} de ${d.getFullYear()}`;
}

/** Atajos del selector: hoy, mañana, el lunes que viene y en una semana. */
export function atajosDeFecha(hoy: Date = new Date()): { nombre: string; fecha: string }[] {
  const t = aTextoFecha(hoy);
  const hastaLunes = ((8 - hoy.getDay()) % 7) || 7;
  return [
    { nombre: 'Hoy', fecha: t },
    { nombre: 'Mañana', fecha: sumarDiasTexto(t, 1) },
    { nombre: 'El lunes', fecha: sumarDiasTexto(t, hastaLunes) },
    { nombre: 'En una semana', fecha: sumarDiasTexto(t, 7) },
  ];
}

/** Lo que escribe la persona ("9", "930", "9:30", "21.15", "9 hs") → '09:30'. null si no es una hora. */
export function normalizarHora(texto: string): string | null {
  const limpio = texto.trim().toLowerCase().replace(/\s*(hs|h|horas)\.?$/, '');
  let h: number;
  let m = 0;
  const conSeparador = /^(\d{1,2})[:.,](\d{1,2})$/.exec(limpio);
  if (conSeparador) {
    h = Number(conSeparador[1]);
    m = Number(conSeparador[2].padEnd(2, '0'));
  } else if (/^\d{1,2}$/.test(limpio)) {
    h = Number(limpio);
  } else if (/^\d{3,4}$/.test(limpio)) {
    h = Number(limpio.slice(0, -2));
    m = Number(limpio.slice(-2));
  } else return null;
  if (h > 23 || m > 59) return null;
  return `${dos(h)}:${dos(m)}`;
}

/** Horarios para elegir de una lista (cada `paso` minutos). */
export function horasDelDia(paso = 30, desde = '07:00', hasta = '22:00'): string[] {
  const [hd, md] = desde.split(':').map(Number);
  const [hh, mh] = hasta.split(':').map(Number);
  const out: string[] = [];
  for (let min = hd * 60 + md; min <= hh * 60 + mh; min += paso) out.push(`${dos(Math.floor(min / 60))}:${dos(min % 60)}`);
  return out;
}

/** '2026-09-29T14:30' ↔ { fecha, hora }. */
export function partirFechaHora(v: string | null | undefined): { fecha: string; hora: string } {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(v ?? '');
  return { fecha: m?.[1] ?? '', hora: m?.[2] ?? '' };
}
export const juntarFechaHora = (fecha: string, hora: string) => (fecha ? `${fecha}T${hora || '09:00'}` : '');
