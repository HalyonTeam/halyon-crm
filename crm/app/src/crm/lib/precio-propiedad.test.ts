import { describe, expect, it } from 'vitest';
import { periodoDelPrecio, sufijoDelPeriodo } from './precio-propiedad';

describe('09/10 · "/ mes" en los alquileres', () => {
  it('un alquiler común va por mes y una venta sin nada', () => {
    expect(sufijoDelPeriodo(periodoDelPrecio('alquiler'))).toBe('/ mes');
    expect(sufijoDelPeriodo(periodoDelPrecio('venta'))).toBeNull();
    expect(sufijoDelPeriodo(periodoDelPrecio(null))).toBeNull();
  });

  it('el temporario va por mes si no se eligió otra cosa, o por noche o semana', () => {
    expect(periodoDelPrecio('alquiler_temporario')).toBe('mes');
    expect(periodoDelPrecio('alquiler_temporario', 'noche')).toBe('noche');
    expect(periodoDelPrecio('alquiler_temporario', 'semana')).toBe('semana');
    expect(periodoDelPrecio('alquiler_temporario', 'año')).toBe('mes');
  });

  it('en un alquiler común el período no se puede cambiar (siempre por mes)', () => {
    expect(periodoDelPrecio('alquiler', 'noche')).toBe('mes');
  });
});
