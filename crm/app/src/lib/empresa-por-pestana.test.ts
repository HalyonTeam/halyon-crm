// AU-07: dos pestañas con empresas distintas no se mezclan.
import { describe, expect, it } from 'vitest';
import { elegirEmpresa, empresaElegida } from './crm-api';

const almacen = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe('empresa elegida por pestaña (AU-07)', () => {
  it('cambiar de empresa en una pestaña no cambia la de la otra', () => {
    const navegador = almacen();
    const pestanaA = { pestana: almacen(), navegador };
    const pestanaB = { pestana: almacen(), navegador };
    elegirEmpresa('empresa-1', pestanaA);
    expect(empresaElegida(pestanaB)).toBe('empresa-1'); // la nueva arranca con la última
    elegirEmpresa('empresa-2', pestanaB);
    expect(empresaElegida(pestanaA)).toBe('empresa-1');
    expect(empresaElegida(pestanaB)).toBe('empresa-2');
  });

  it('una pestaña que ya había leído su empresa queda fija aunque otra elija después', () => {
    const navegador = almacen();
    navegador.setItem('halyon:empresa', 'empresa-1');
    const a = { pestana: almacen(), navegador };
    expect(empresaElegida(a)).toBe('empresa-1');
    elegirEmpresa('empresa-3', { pestana: almacen(), navegador });
    expect(empresaElegida(a)).toBe('empresa-1');
  });

  it('olvidarla la saca de la pestaña y del navegador', () => {
    const navegador = almacen();
    const a = { pestana: almacen(), navegador };
    elegirEmpresa('empresa-1', a);
    elegirEmpresa(null, a);
    expect(empresaElegida(a)).toBe(null);
  });
});
