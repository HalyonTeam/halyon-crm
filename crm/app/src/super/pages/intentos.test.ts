// 08/10 · Super Admin → Sistema → Intentos: cuántas veces y si se rechazó, en simple.
import { describe, expect, it } from 'vitest';
import { textoCuantas } from './intentos';

describe('intentos sospechosos', () => {
  it('dice cuántas veces y si se rechazaron', () => {
    expect(textoCuantas({ veces: 1, rechazados: 1, rechaza: true })).toBe('1 vez, rechazado');
    expect(textoCuantas({ veces: 5, rechazados: 5, rechaza: true })).toBe('5 veces, todas rechazadas');
    expect(textoCuantas({ veces: 5, rechazados: 3, rechaza: true })).toBe('5 veces, 3 rechazadas');
    expect(textoCuantas({ veces: 30, rechazados: 0, rechaza: false })).toBe('30 veces, no se frenó');
  });
});
