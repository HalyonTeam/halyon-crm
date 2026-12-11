import { describe, expect, it } from 'vitest';
import { cambioPorcentual, comparar, duracionCorta, horaDeMinutos, porcentaje } from './tu-dia-util';

describe('Tu día (CV-72): cuentas de la franja', () => {
  it('ubica cada hora en la franja y no se sale', () => {
    const r = { desde: 9 * 60, hasta: 21 * 60 };
    expect(porcentaje(9 * 60, r)).toBe(0);
    expect(porcentaje(15 * 60, r)).toBe(50);
    expect(porcentaje(21 * 60, r)).toBe(100);
    expect(porcentaje(7 * 60, r)).toBe(0);
    expect(porcentaje(23 * 60, r)).toBe(100);
  });

  it('dice las horas y las duraciones como se leen', () => {
    expect(horaDeMinutos(9 * 60 + 5)).toBe('09:05');
    expect(horaDeMinutos(24 * 60)).toBe('00:00');
    expect(duracionCorta(45)).toBe('45 min');
    expect(duracionCorta(120)).toBe('2 h');
    expect(duracionCorta(90)).toBe('1 h 30');
  });

  it('compara con la semana pasada en palabras, no solo con una flecha', () => {
    expect(comparar(16, 12)).toEqual({ diferencia: 4, tendencia: 'sube', texto: '4 más que la semana pasada' });
    expect(comparar(3, 5)?.texto).toBe('2 menos que la semana pasada');
    expect(comparar(5, 5)?.tendencia).toBe('igual');
    expect(comparar(5, undefined)).toBeNull();
    expect(cambioPorcentual(120, 100)).toBe(20);
    expect(cambioPorcentual(50, 0)).toBeNull();
  });
});
