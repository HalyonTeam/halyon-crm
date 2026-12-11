// Feriados y cierres del negocio (T10, Bloque 15; CV-66 sumó los países).
//
// CV-66 (03/10): cada negocio elige de qué país son sus feriados (por defecto,
// Argentina) o ninguno. Argentina va con la lista de abajo (trae los puentes
// del decreto, que la librería no conoce); los demás países salen de
// date-holidays, solo los feriados oficiales ("public"). Lo que no esté, el
// negocio lo carga como cierre.
//
// Los feriados nacionales vienen cargados: cada negocio decide si abre (por
// defecto no se dan turnos ni reservas online ese día). Además, cada negocio
// carga sus cierres puntuales y sus vacaciones (un día o varios seguidos).
// Lo respetan la página pública, el agente y la carga manual (que puede forzar
// un sobreturno a propósito).
//
// 2026: calendario oficial (con los días no laborables con fines turísticos y
// el 9 de noviembre, decreto 1103/2026). 2027: los inamovibles y los
// trasladables según la ley 27.399; los puentes se suman cuando salga el
// decreto (van marcados como provisorios).

import Holidays from 'date-holidays';

export const FERIADOS_AR = [
  ['2026-01-01', 'Año Nuevo'],
  ['2026-02-16', 'Carnaval'],
  ['2026-02-17', 'Carnaval'],
  ['2026-03-23', 'Día no laborable (puente)'],
  ['2026-03-24', 'Día de la Memoria'],
  ['2026-04-02', 'Malvinas y Jueves Santo'],
  ['2026-04-03', 'Viernes Santo'],
  ['2026-05-01', 'Día del Trabajador'],
  ['2026-05-25', 'Revolución de Mayo'],
  ['2026-06-15', 'Paso a la Inmortalidad de Güemes'],
  ['2026-06-20', 'Día de la Bandera'],
  ['2026-07-09', 'Día de la Independencia'],
  ['2026-07-10', 'Día no laborable (puente)'],
  ['2026-08-17', 'Paso a la Inmortalidad de San Martín'],
  ['2026-10-12', 'Día de la Diversidad Cultural'],
  ['2026-11-09', 'Feriado nacional (visita del Papa)'],
  ['2026-11-23', 'Día de la Soberanía Nacional'],
  ['2026-12-07', 'Día no laborable (puente)'],
  ['2026-12-08', 'Inmaculada Concepción'],
  ['2026-12-25', 'Navidad'],
  ['2027-01-01', 'Año Nuevo'],
  ['2027-02-08', 'Carnaval'],
  ['2027-02-09', 'Carnaval'],
  ['2027-03-24', 'Día de la Memoria'],
  ['2027-03-25', 'Jueves Santo'],
  ['2027-03-26', 'Viernes Santo'],
  ['2027-04-02', 'Día de Malvinas'],
  ['2027-05-01', 'Día del Trabajador'],
  ['2027-05-25', 'Revolución de Mayo'],
  ['2027-06-20', 'Día de la Bandera'],
  ['2027-06-21', 'Paso a la Inmortalidad de Güemes', true],
  ['2027-07-09', 'Día de la Independencia'],
  ['2027-08-16', 'Paso a la Inmortalidad de San Martín', true],
  ['2027-10-11', 'Día de la Diversidad Cultural', true],
  ['2027-11-22', 'Día de la Soberanía Nacional', true],
  ['2027-12-08', 'Inmaculada Concepción'],
  ['2027-12-25', 'Navidad'],
].map(([fecha, nombre, provisorio]) => ({ fecha, nombre, ...(provisorio ? { provisorio: true } : {}) }));

/** Los países que se pueden elegir (Argentina primero; "ninguno" apaga los feriados automáticos). */
export const PAISES_FERIADOS = [
  ['AR', 'Argentina'],
  ['UY', 'Uruguay'],
  ['CL', 'Chile'],
  ['PY', 'Paraguay'],
  ['BO', 'Bolivia'],
  ['PE', 'Perú'],
  ['EC', 'Ecuador'],
  ['CO', 'Colombia'],
  ['VE', 'Venezuela'],
  ['MX', 'México'],
  ['CR', 'Costa Rica'],
  ['PA', 'Panamá'],
  ['DO', 'República Dominicana'],
  ['GT', 'Guatemala'],
  ['HN', 'Honduras'],
  ['SV', 'El Salvador'],
  ['NI', 'Nicaragua'],
  ['ES', 'España'],
  ['ninguno', 'Sin feriados automáticos'],
].map(([id, nombre]) => ({ id, nombre }));
const IDS_PAISES = new Set(PAISES_FERIADOS.map((p) => p.id));
export const paisValido = (p) => (IDS_PAISES.has(p) ? p : 'AR');

const DIA = /^\d{4}-\d{2}-\d{2}$/;

// Los de cada país, por año, calculados una vez
const CALCULADOS = new Map();
function delAnio(pais, anio) {
  const clave = `${pais}:${anio}`;
  if (!CALCULADOS.has(clave)) {
    let lista = [];
    try {
      lista = new Holidays(pais, { languages: ['es'] })
        .getHolidays(anio)
        .filter((h) => h.type === 'public')
        .map((h) => ({ fecha: h.date.slice(0, 10), nombre: h.name }));
    } catch {
      lista = [];
    }
    // Un mismo día con dos nombres (pasa en algunos países): uno solo
    CALCULADOS.set(clave, [...new Map(lista.map((f) => [f.fecha, f])).values()]);
  }
  return CALCULADOS.get(clave);
}

/** Los feriados de un país, del año pasado al que viene (Argentina, con su lista). */
export function feriadosDelPais(pais = 'AR', hoy = new Date()) {
  const p = paisValido(pais);
  if (p === 'ninguno') return [];
  if (p === 'AR') return FERIADOS_AR;
  const anio = hoy.getUTCFullYear();
  return [anio - 1, anio, anio + 1].flatMap((a) => delAnio(p, a)).sort((x, y) => x.fecha.localeCompare(y.fecha));
}

/** El feriado de ese día ("2026-10-12") en ese país, o null. */
export const feriadoDe = (dia, pais = 'AR') => feriadosDelPais(pais).find((f) => f.fecha === dia) ?? null;

/** Los feriados desde ese día en adelante (los próximos n). */
export function proximosFeriados(desde, n = 20, pais = 'AR') {
  return feriadosDelPais(pais).filter((f) => f.fecha >= desde).slice(0, n);
}

/**
 * Cierres del negocio, prolijos: [{ desde, hasta, motivo }] con desde <= hasta,
 * ordenados, sin los viejos de más de un año y hasta 60.
 */
export function normalizarCierres(lista, hoy = new Date().toISOString().slice(0, 10)) {
  if (!Array.isArray(lista)) return [];
  const haceUnAno = `${Number(hoy.slice(0, 4)) - 1}${hoy.slice(4)}`;
  return lista
    .filter((c) => c && DIA.test(c.desde ?? '') && DIA.test(c.hasta ?? c.desde ?? ''))
    .map((c) => {
      const hasta = c.hasta ?? c.desde;
      const [a, b] = c.desde <= hasta ? [c.desde, hasta] : [hasta, c.desde];
      const motivo = typeof c.motivo === 'string' && c.motivo.trim() ? c.motivo.trim().slice(0, 80) : 'Cerrado';
      return { desde: a, hasta: b, motivo };
    })
    .filter((c) => c.hasta >= haceUnAno)
    .sort((x, y) => x.desde.localeCompare(y.desde))
    .slice(0, 60);
}

/** Los feriados en que el negocio abre igual (fechas "AAAA-MM-DD" de la lista de su país). */
export function normalizarFeriadosAbiertos(lista, pais = 'AR') {
  if (!Array.isArray(lista)) return [];
  const del = new Set(feriadosDelPais(pais).map((f) => f.fecha));
  return [...new Set(lista.filter((d) => typeof d === 'string' && del.has(d)))].sort();
}

/**
 * ¿El negocio está cerrado ese día? cfg: el de configTurnos (con `cierres` y
 * `feriadosAbiertos`). Devuelve null o { tipo: 'feriado' | 'cierre', motivo }.
 * Los días de la semana sin horario no cuentan acá (eso ya lo dicen los horarios).
 */
export function cerradoEl(cfg, dia) {
  if (!DIA.test(dia ?? '')) return null;
  const cierre = (cfg?.cierres ?? []).find((c) => c.desde <= dia && dia <= c.hasta);
  if (cierre) return { tipo: 'cierre', motivo: cierre.motivo };
  const f = feriadoDe(dia, cfg?.pais ?? 'AR');
  if (f && !(cfg?.feriadosAbiertos ?? []).includes(dia)) return { tipo: 'feriado', motivo: `Feriado: ${f.nombre}` };
  return null;
}
