import { describe, expect, it } from 'vitest';
import { textoDeAvance, unidad } from './tarjeta-fidelidad';

describe('tarjeta de fidelidad (T4, Bloque 12)', () => {
  const base = { tipo: 'sellos' as const, meta: 10, premio: 'Un corte gratis' };

  it('dice cuánto falta, en singular y plural', () => {
    expect(textoDeAvance({ ...base, saldo: 7 })).toBe('Le faltan 3 sellos para: Un corte gratis');
    expect(textoDeAvance({ ...base, saldo: 9 })).toBe('Le falta 1 sello para: Un corte gratis');
    expect(textoDeAvance({ ...base, saldo: 9 }, 'vos')).toBe('Te falta 1 sello para: Un corte gratis');
  });

  it('con el premio listo lo dice claro, y nunca muestra un faltante negativo', () => {
    expect(textoDeAvance({ ...base, saldo: 10 })).toBe('Tiene el premio listo: Un corte gratis');
    expect(textoDeAvance({ ...base, saldo: 14 }, 'vos')).toBe('¡Ya tenés tu premio! Un corte gratis');
  });

  it('con puntos habla de puntos', () => {
    expect(textoDeAvance({ tipo: 'puntos', saldo: 75, meta: 100, premio: 'Un tratamiento' })).toBe('Le faltan 25 puntos para: Un tratamiento');
    expect(unidad('puntos', 1)).toBe('punto');
    expect(unidad('sellos', 2)).toBe('sellos');
  });
});
