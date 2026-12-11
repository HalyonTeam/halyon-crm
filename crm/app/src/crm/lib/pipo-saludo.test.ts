// UI1 (Bloque 17): el saludo de Pipo en el celular, solo las primeras veces.
import { describe, expect, it } from 'vitest';
import { conocerSaludoDePipo, MAXIMO_SALUDOS, saludoDePipo } from './pipo-saludo';

const almacen = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('saludo de Pipo en el celular', () => {
  it('saluda las primeras veces (una por pestaña) y después no', () => {
    const l = almacen();
    for (let i = 0; i < MAXIMO_SALUDOS; i++) {
      const s = almacen();
      expect(saludoDePipo(l, s)).toBe(true);
      expect(saludoDePipo(l, s)).toBe(true); // la misma pestaña no suma otra vez
    }
    expect(saludoDePipo(l, almacen())).toBe(false);
  });
  it('una vez que lo abrió, no saluda más', () => {
    const l = almacen();
    conocerSaludoDePipo(l);
    expect(saludoDePipo(l, almacen())).toBe(false);
  });
  it('sin almacenamiento, no saluda', () => {
    expect(saludoDePipo(null, null)).toBe(false);
  });
});
