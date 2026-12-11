// B2: como soporte, lo que le llega a los clientes se confirma una vez y se
// reintenta con el encabezado; sin soporte, nada cambia.
import { afterEach, describe, expect, it } from 'vitest';
import { cambiarSoporte, CONFIRMADO_SOPORTE, pideConfirmarSoporte, soporteActivo } from './crm-api';
import { textosUsoIA, type UsoIA } from '@/crm/lib/uso-ia';

const almacen = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const g = globalThis as unknown as { sessionStorage?: ReturnType<typeof almacen> };

afterEach(() => {
  delete g.sessionStorage;
});

describe('modo soporte en la app (B2)', () => {
  it('sin soporte activo, un 409 de soporte no pide nada (la persona común no ve el diálogo)', () => {
    g.sessionStorage = almacen();
    expect(soporteActivo()).toBeNull();
    expect(pideConfirmarSoporte(409, 'soporte_confirmar', {})).toBe(false);
  });

  it('como soporte, pide confirmar una sola vez: con el encabezado ya puesto no vuelve a preguntar', () => {
    g.sessionStorage = almacen();
    cambiarSoporte({ id: 'e1', nombre: 'Estudio Sol' });
    expect(soporteActivo()).toEqual({ id: 'e1', nombre: 'Estudio Sol' });
    expect(pideConfirmarSoporte(409, 'soporte_confirmar', { 'Content-Type': 'application/json' })).toBe(true);
    expect(pideConfirmarSoporte(409, 'soporte_confirmar', { [CONFIRMADO_SOPORTE]: '1' })).toBe(false);
    expect(pideConfirmarSoporte(409, 'ventana_cerrada', {})).toBe(false);
    expect(pideConfirmarSoporte(403, 'soporte_confirmar', {})).toBe(false);
    cambiarSoporte(null);
    expect(soporteActivo()).toBeNull();
  });
});

describe('IA sin tope del plan Dueño (B3)', () => {
  const u: UsoIA = { prendida: true, porcentaje: null, estado: 'sin_tope', sin_tope: true, vuelve_el: '2026-10-01', creditos: { prendidos: false, saldo: null }, usd: { gastado: 12.5, tope: null, extra: 0 } };
  it('dice "sin tope" y lo usado solo a quien administra', () => {
    expect(textosUsoIA(u, true).titulo).toBe('IA sin tope en tu plan');
    expect(textosUsoIA(u, true).dolares).toMatch(/US\$\s12,50 usados este mes/);
    expect(textosUsoIA(u, false).dolares).toBeNull();
  });
});
