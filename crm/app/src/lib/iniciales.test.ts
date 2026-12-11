import { describe, expect, it } from 'vitest';
import { iniciales } from './iniciales';

describe('iniciales (A6)', () => {
  it('solo cuentan las palabras que empiezan con letra', () => {
    expect(iniciales('Rubén Gatti (ejemplo)')).toBe('RG');
    expect(iniciales('Laura (Óptica Visión)')).toBe('LV');
    expect(iniciales('Sofía')).toBe('S');
    expect(iniciales('maría paz')).toBe('MP');
  });
  it('un teléfono o un código no dan números ni signos', () => {
    expect(iniciales('+54 9 249 400-0105')).toBe('');
    expect(iniciales('')).toBe('');
    expect(iniciales(null)).toBe('');
  });
});
