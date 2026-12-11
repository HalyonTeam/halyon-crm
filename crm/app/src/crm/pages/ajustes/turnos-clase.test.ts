import { describe, expect, it } from 'vitest';
import { clasesPorSemana, resumenDeClase } from './turnos-clase';

describe('días y horas de una clase (T1, Bloque 12)', () => {
  it('resume los días que comparten hora, de lunes a domingo', () => {
    expect(resumenDeClase({ 1: ['18:00'], 3: ['18:00'], 6: ['10:00'] })).toBe('Lun y mié 18:00 · Sáb 10:00');
    expect(resumenDeClase({ 0: ['11:00'], 2: ['19:30', '08:00'] })).toBe('Mar 08:00 y 19:30 · Dom 11:00');
    expect(resumenDeClase({ 1: ['9:00'], 2: ['9:00'], 4: ['9:00'] })).toBe('Lun, mar y jue 9:00');
  });

  it('sin horas cargadas no dice nada', () => {
    expect(resumenDeClase(null)).toBe('');
    expect(resumenDeClase({ 1: [] })).toBe('');
    expect(clasesPorSemana({ 1: ['18:00'], 3: ['18:00', '20:00'] })).toBe(3);
    expect(clasesPorSemana(undefined)).toBe(0);
  });
});
