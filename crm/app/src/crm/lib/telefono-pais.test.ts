import { describe, expect, it } from 'vitest';
import { conCodigo, paisDelNegocio } from './telefono-pais';

describe('CV-197 · el teléfono con el código del país', () => {
  it('Argentina: suma el +54 9 y saca el 0 y el 15', () => {
    expect(conCodigo('249 400-0123', 'AR')).toBe('+5492494000123');
    expect(conCodigo('0249 15 400-0123', 'AR')).toBe('+5492494000123');
    expect(conCodigo('54 249 4000123', 'AR')).toBe('+5492494000123');
  });
  it('si ya viene con +, se respeta', () => {
    expect(conCodigo('+598 94 123 456', 'AR')).toBe('+59894123456');
  });
  it('otros países usan su código', () => {
    expect(conCodigo('94 123 456', 'UY')).toBe('+59894123456');
    expect(conCodigo('55 1234 5678', 'MX')).toBe('+525512345678');
  });
  it('vacío queda vacío', () => {
    expect(conCodigo('  ', 'AR')).toBe('');
  });
  it('el país sale de la moneda del negocio', () => {
    expect(paisDelNegocio({ moneda: 'UYU' })).toBe('UY');
    expect(paisDelNegocio({ moneda: 'ARS' })).toBe('AR');
  });
});
