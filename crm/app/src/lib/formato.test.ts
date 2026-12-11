import { describe, expect, it } from 'vitest';
import { diaRelativo, linkInstagram, linkWhatsapp, monto, telefono } from './formato';

describe('formato', () => {
  it('teléfonos argentinos', () => {
    expect(telefono('+5492494000123')).toBe('+54 9 249 400-0123');
    expect(telefono('+5491145678901')).toBe('+54 9 11 4567-8901');
    expect(telefono('+5492281400104')).toBe('+54 9 2281 40-0104');
    expect(telefono('+12025550123')).toBe('+12025550123');
  });
  it('montos en pesos y dólares', () => {
    expect(monto(850000)).toBe('$\u00a0850.000');
    expect(monto(800, 'USD')).toBe('US$\u00a0800');
    expect(monto(null)).toBe('');
  });
  it('días relativos', () => {
    expect(diaRelativo(new Date())).toBe('hoy');
    expect(diaRelativo(new Date(Date.now() + 86_400_000))).toBe('mañana');
  });
  it('links', () => {
    expect(linkWhatsapp('+54 9 249 400-0123')).toBe('https://wa.me/5492494000123');
    expect(linkInstagram('@petshopluna')).toBe('https://instagram.com/petshopluna');
  });
});

describe('números que escribe la gente (FUN-01)', () => {
  it('un decimal guardado vuelve igual al entrar y salir del campo', async () => {
    const { leerNumero, numeroParaEditar } = await import('./formato');
    for (const v of [48.5, 1250.5, 48, 95000, 1250000, 0.75, 48.125]) {
      expect(leerNumero(numeroParaEditar(v))).toBe(v);
    }
  });
  it('entiende los formatos de siempre', async () => {
    const { leerNumero } = await import('./formato');
    expect(leerNumero('48,5')).toBe(48.5);
    expect(leerNumero('1.250,5')).toBe(1250.5);
    expect(leerNumero('1250.5')).toBe(1250.5);
    expect(leerNumero('1,250.5')).toBe(1250.5);
    expect(leerNumero('95.000')).toBe(95000);
    expect(leerNumero('1.250.000')).toBe(1250000);
    expect(leerNumero('US$ 95.000')).toBe(95000);
    expect(leerNumero('')).toBeNull();
    expect(leerNumero('   ')).toBeNull();
  });
  it('lo ambiguo no se adivina', async () => {
    const { leerNumero } = await import('./formato');
    expect(Number.isNaN(leerNumero('1,2,5,3.4.5'))).toBe(true);
    expect(Number.isNaN(leerNumero('abc'))).toBe(true);
  });
});

// AU-58: con centavos se ven los centavos (48,50 no se puede ver 49).
describe('montos con centavos (AU-58)', () => {
  it('muestra los centavos solo cuando los hay', () => {
    expect(monto(48.5)).toBe(monto(48).replace('48', '48,50'));
    expect(monto(1250000)).toBe('$\u00a01.250.000');
    expect(monto(0.01)).toContain('0,01');
  });
});

describe('montos que no se cortan (Bloque 17)', () => {
  it('el "$" y el número van con un espacio que no corta', () => {
    for (const v of [monto(850000), monto(800, 'USD'), monto(48.5), monto(1250000.25, 'USD')]) {
      expect(v).not.toMatch(/ /);
      expect(v).toMatch(/\u00a0/);
    }
  });
});
