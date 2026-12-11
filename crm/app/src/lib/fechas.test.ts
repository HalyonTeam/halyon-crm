import { describe, expect, it } from 'vitest';
import { atajosDeFecha, deTextoFecha, etiquetaFecha, grillaDelMes, horasDelDia, juntarFechaHora, normalizarHora, partirFechaHora } from './fechas';

describe('calendario y selector únicos (A9.1)', () => {
  it('arma el mes de lunes a domingo, en 6 semanas', () => {
    const g = grillaDelMes(2026, 8); // septiembre 2026: el 1 es martes
    expect(g).toHaveLength(6);
    expect(g[0][0]).toEqual({ fecha: '2026-08-31', numero: 31, delMes: false });
    expect(g[0][1]).toEqual({ fecha: '2026-09-01', numero: 1, delMes: true });
    expect(g.flat().filter((d) => d.delMes)).toHaveLength(30);
  });

  it('dice las fechas como una persona', () => {
    const hoy = new Date(2026, 8, 28, 15, 0);
    expect(etiquetaFecha('2026-09-28', hoy)).toBe('Hoy');
    expect(etiquetaFecha('2026-09-29', hoy)).toBe('Mañana');
    expect(etiquetaFecha('2026-09-27', hoy)).toBe('Ayer');
    expect(etiquetaFecha('2026-10-02', hoy)).toBe('viernes 2 de octubre');
    expect(etiquetaFecha('2027-01-04', hoy)).toBe('lunes 4 de enero de 2027');
    expect(etiquetaFecha('', hoy)).toBe('');
  });

  it('ofrece atajos: hoy, mañana, el lunes y en una semana', () => {
    const lunes = new Date(2026, 8, 28);
    expect(atajosDeFecha(lunes).map((a) => a.fecha)).toEqual(['2026-09-28', '2026-09-29', '2026-10-05', '2026-10-05']);
    const miercoles = new Date(2026, 8, 30);
    expect(atajosDeFecha(miercoles)[2].fecha).toBe('2026-10-05');
  });

  it('entiende la hora escrita de muchas formas', () => {
    expect(normalizarHora('9')).toBe('09:00');
    expect(normalizarHora('930')).toBe('09:30');
    expect(normalizarHora('9:30')).toBe('09:30');
    expect(normalizarHora('21.15')).toBe('21:15');
    expect(normalizarHora('14 hs')).toBe('14:00');
    expect(normalizarHora('25')).toBeNull();
    expect(normalizarHora('hola')).toBeNull();
  });

  it('lista horarios y parte o junta fecha y hora', () => {
    expect(horasDelDia(60, '08:00', '11:00')).toEqual(['08:00', '09:00', '10:00', '11:00']);
    expect(partirFechaHora('2026-09-29T14:30')).toEqual({ fecha: '2026-09-29', hora: '14:30' });
    expect(juntarFechaHora('2026-09-29', '')).toBe('2026-09-29T09:00');
    expect(juntarFechaHora('', '10:00')).toBe('');
    expect(deTextoFecha('2026-02-30')).toBeNull();
  });
});
