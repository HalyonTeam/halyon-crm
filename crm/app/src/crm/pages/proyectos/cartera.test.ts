import { describe, expect, it } from 'vitest';
import { resumenCartera } from './cartera';

describe('I2 · "en cartera" y "Todas" no se contradicen', () => {
  it('con una cerrada, el encabezado la dice aparte y suma lo mismo que "Todas"', () => {
    expect(resumenCartera(7, 6)).toBe('6 en cartera · 1 cerrada');
    expect(resumenCartera(9, 6)).toBe('6 en cartera · 3 cerradas');
  });
  it('sin cerradas, solo las de la cartera', () => {
    expect(resumenCartera(6, 6)).toBe('6 en cartera');
  });
});
