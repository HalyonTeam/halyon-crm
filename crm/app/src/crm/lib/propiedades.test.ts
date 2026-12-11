import { describe, expect, it } from 'vitest';
import { detallesPropiedad, preparacion } from './propiedades';

describe('cartera de propiedades (EXP-08/09)', () => {
  it('resume ambientes, dormitorios y metros', () => {
    expect(
      detallesPropiedad({
        ambientes: 4,
        dormitorios: 3,
        m2_cubiertos: 140,
        m2_totales: 600,
      }),
    ).toBe('4 amb. · 3 dorm. · 140 m²');
    expect(detallesPropiedad({ m2_totales: 600 })).toBe('600 m² de terreno');
    expect(detallesPropiedad({})).toBeNull();
  });

  it('el % es preparación y se ve solo mientras falta algo', () => {
    expect(preparacion(40, 'activa')).toEqual({
      pct: 40,
      texto: 'Preparación 40%',
    });
    expect(preparacion(100, 'activa')).toBeNull();
    expect(preparacion(60, 'terminada')).toBeNull();
    expect(preparacion(null, 'activa')).toBeNull();
  });
});
