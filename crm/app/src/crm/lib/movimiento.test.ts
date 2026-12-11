import { describe, expect, it } from 'vitest';
import { debeLatir, sellosNuevosDesde } from './movimiento';

describe('B8 · el contador del menú late solo cuando entra algo nuevo', () => {
  it('late cuando sube (de 0 a 1 también)', () => {
    expect(debeLatir(0, 1)).toBe(true);
    expect(debeLatir(3, 4)).toBe(true);
  });
  it('no late la primera vez que se ve, ni al bajar, ni si queda igual', () => {
    expect(debeLatir(undefined, 5)).toBe(false);
    expect(debeLatir(4, 2)).toBe(false);
    expect(debeLatir(2, 2)).toBe(false);
  });
  it('no late mientras la app arranca (llegan los números de la primera carga)', () => {
    expect(debeLatir(0, 7, true)).toBe(false);
  });
});

describe('B8 · qué sellos entran con un pop', () => {
  it('al abrir la tarjeta, ninguno (desde = saldo)', () => {
    expect(sellosNuevosDesde(3, 3, 3)).toBe(3);
  });
  it('al sumar, los nuevos desde el saldo anterior', () => {
    expect(sellosNuevosDesde(3, 3, 4)).toBe(3);
    expect(sellosNuevosDesde(3, 3, 5)).toBe(3);
  });
  it('al corregir (baja), ninguno queda como nuevo', () => {
    expect(sellosNuevosDesde(4, 3, 3)).toBe(3);
  });
  it('si no cambia, se mantiene lo que ya estaba animando', () => {
    expect(sellosNuevosDesde(4, 3, 4)).toBe(3);
  });
});
