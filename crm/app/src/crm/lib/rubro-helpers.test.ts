import { describe, expect, it } from 'vitest';
import { digitalSummary, inmobiliariaSummary, isInmobiliaria, normalizeRubro } from './rubro-helpers';

describe('rubros', () => {
  it('normaliza el tipo de negocio', () => {
    expect(normalizeRubro(null)).toBe('otro');
    expect(isInmobiliaria('Inmobiliaria')).toBe(true);
  });

  it('arma el resumen de una propiedad', () => {
    const s = inmobiliariaSummary({ tipo: 'departamento', operacion: 'venta', ambientes: 3 });
    expect(s).toBeTruthy();
  });

  it('sin datos no hay resumen', () => {
    expect(digitalSummary(undefined)).toBeNull();
  });
});
