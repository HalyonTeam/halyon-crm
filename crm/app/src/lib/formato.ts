/**
 * Formatos en castellano rioplatense: fechas, montos, teléfonos.
 * Todo con la zona horaria del navegador (Argentina para Halyon).
 */

const dfHora = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
const dfDiaCorto = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'short' });
const dfDia = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
const dfFecha = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
const dfFechaSinAnio = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short' });

function aFecha(v: string | number | Date): Date {
  return v instanceof Date ? v : new Date(v);
}

function inicioDelDia(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/** Diferencia en días calendario (hoy = 0, mañana = 1, ayer = -1). */
export function diasDesdeHoy(v: string | Date): number {
  const d = inicioDelDia(aFecha(v));
  const h = inicioDelDia(new Date());
  return Math.round((d.getTime() - h.getTime()) / 86_400_000);
}

export function hora(v: string | Date) {
  return dfHora.format(aFecha(v));
}

/** "hoy", "mañana", "ayer", "jue 25 sept" o "25 sept 2025". */
export function diaRelativo(v: string | Date): string {
  const d = aFecha(v);
  const n = diasDesdeHoy(d);
  if (n === 0) return 'hoy';
  if (n === 1) return 'mañana';
  if (n === -1) return 'ayer';
  if (n > 1 && n < 7) return dfDiaCorto.format(d).replace(/[.,]/g, '');
  if (d.getFullYear() === new Date().getFullYear()) return dfFechaSinAnio.format(d).replace(/[.,]/g, '');
  return dfFecha.format(d).replace(/[.,]/g, '');
}

/** "hoy 10:30", "mañana 9:00", "jue 25 sept 18:00". */
export function cuando(v: string | Date): string {
  return `${diaRelativo(v)} ${hora(v)}`;
}

/** "jueves 25 de septiembre". */
export function diaLargo(v: string | Date = new Date()): string {
  return dfDia.format(aFecha(v));
}

/** "hace 5 min", "hace 3 h", "ayer", "hace 4 días", o la fecha. */
export function hace(v: string | Date): string {
  const d = aFecha(v);
  const seg = Math.round((Date.now() - d.getTime()) / 1000);
  if (seg < 45) return 'recién';
  const min = Math.round(seg / 60);
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24 && diasDesdeHoy(d) === 0) return `hace ${h} h`;
  const n = -diasDesdeHoy(d);
  if (n === 1) return 'ayer';
  if (n < 7) return `hace ${n} días`;
  return diaRelativo(d);
}

/** ¿Ya pasó? (con la hora exacta) */
export function vencido(v: string | Date | null | undefined): boolean {
  return !!v && aFecha(v).getTime() < Date.now();
}

const pesos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const dolares = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const pesosConCentavos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dolaresConCentavos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
// CV-162: las demás monedas ("€ 80", "UYU 1.500"), guardadas para no armarlas cada vez
const otras = new Map<string, Intl.NumberFormat>();
function otraMoneda(moneda: string, conCentavos: boolean) {
  const clave = `${moneda}:${conCentavos}`;
  let f = otras.get(clave);
  if (!f) {
    try {
      f = new Intl.NumberFormat('es-AR', { style: 'currency', currency: moneda, currencyDisplay: 'symbol', ...(conCentavos ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 }) });
    } catch {
      f = conCentavos ? pesosConCentavos : pesos;
    }
    otras.set(clave, f);
  }
  return f;
}

/** "$ 1.250.000" o "US$ 800" (con un espacio que no corta). Con centavos, se ven (AU-58: 48,50 no puede verse 49). */
export function monto(valor: number | null | undefined, moneda: string = 'ARS'): string {
  if (valor == null || Number.isNaN(Number(valor))) return '';
  const n = Number(valor);
  const conCentavos = Math.abs(n - Math.round(n)) >= 0.005;
  const f =
    moneda === 'USD' ? (conCentavos ? dolaresConCentavos : dolares) : moneda === 'ARS' || !moneda ? (conCentavos ? pesosConCentavos : pesos) : otraMoneda(moneda, conCentavos);
  // Un espacio que no corta (Bloque 17): el "$" nunca queda solo al final de la línea
  return f.format(n).replace(/[\s\u202f]/g, '\u00a0');
}

// Características de 3 dígitos en Argentina (el resto de 2 = 11, o de 4).
const AREAS_3 = new Set([
  '220', '221', '223', '230', '236', '237', '249', '260', '261', '263', '264', '266', '280', '291', '294', '297',
  '298', '299', '336', '341', '342', '343', '345', '348', '351', '353', '358', '362', '364', '370', '376', '379',
  '380', '381', '383', '385', '387', '388',
]);

/** Teléfono para mostrar: +54 9 249 400-0123, +54 9 11 4567-8901, +54 9 2281 40-0104. */
export function telefono(v: string | null | undefined): string {
  if (!v) return '';
  const d = v.replace(/[^\d+]/g, '');
  const m = /^\+?549(\d{10})$/.exec(d);
  if (!m) return v;
  const n = m[1]!;
  const largoArea = n.startsWith('11') ? 2 : AREAS_3.has(n.slice(0, 3)) ? 3 : 4;
  const area = n.slice(0, largoArea);
  const resto = n.slice(largoArea);
  return `+54 9 ${area} ${resto.slice(0, resto.length - 4)}-${resto.slice(-4)}`;
}

/** Link para abrir WhatsApp con ese número (fuera del CRM). */
export function linkWhatsapp(v: string | null | undefined, texto?: string): string | null {
  if (!v) return null;
  const d = v.replace(/\D/g, '');
  if (d.length < 8) return null;
  return `https://wa.me/${d}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}

/** Normaliza un link (agrega https:// si falta). */
export function linkWeb(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = v.trim();
  if (!t) return null;
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

export function linkInstagram(v: string | null | undefined): string | null {
  if (!v) return null;
  const u = v.trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/$/, '');
  return u ? `https://instagram.com/${u}` : null;
}

export function plural(n: number, uno: string, varios: string) {
  return `${n} ${n === 1 ? uno : varios}`;
}

/** Costos chicos en dólares con centavos: "US$ 0,42". */
export function usd(valor: number): string {
  return `US$\u00a0${valor.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ─── Números que escribe la gente ──────────────────────────────────────────

const nfEditar = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 6, useGrouping: true });

/** Un número guardado, como se muestra para editar: 1250.5 → "1.250,5". */
export function numeroParaEditar(v: number | null | undefined): string {
  return v == null || !Number.isFinite(v) ? '' : nfEditar.format(v);
}

/**
 * Lee un número escrito a mano (FUN-01). Acepta "48,5", "1.250,5", "1250.5",
 * "1,250.5", "95.000" o "US$ 95.000". Vacío → null. Lo que no se puede leer
 * sin adivinar → NaN (el campo lo rechaza y avisa).
 * Con un solo punto: si le siguen exactamente 3 dígitos es de miles
 * ("95.000"); si no, es decimal ("48.5").
 */
export function leerNumero(texto: string): number | null {
  const t = texto.replace(/[^\d.,-]/g, '');
  if (!t.replace(/[-.,]/g, '')) return texto.trim() ? NaN : null;
  const puntos = (t.match(/\./g) ?? []).length;
  const comas = (t.match(/,/g) ?? []).length;
  let normal: string;
  if (puntos && comas) {
    // El último separador es el decimal y tiene que aparecer una sola vez
    const decimal = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.';
    const miles = decimal === ',' ? '.' : ',';
    if ((decimal === ',' ? comas : puntos) > 1) return NaN;
    normal = t.split(miles).join('').replace(decimal, '.');
  } else if (comas) {
    normal = comas === 1 ? t.replace(',', '.') : t.split(',').join('');
  } else if (puntos > 1) {
    normal = t.split('.').join('');
  } else if (puntos === 1) {
    normal = /\.\d{3}$/.test(t) ? t.replace('.', '') : t;
  } else {
    normal = t;
  }
  if (!/^-?\d+(\.\d+)?$/.test(normal)) return NaN;
  return Number(normal);
}
