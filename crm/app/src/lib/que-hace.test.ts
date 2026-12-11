// CV-135: "¿Qué hacés exactamente?" se guarda como "A qué se dedica".
import { describe, expect, it } from 'vitest';
import { queHaceDe, SUBRUBROS } from './registro';

describe('queHaceDe', () => {
  it('arma la frase con lo elegido de cada rubro', () => {
    expect(queHaceDe(['Inmobiliaria'], ['Venta', 'Alquiler'])).toBe('Inmobiliaria: venta y alquiler');
    expect(queHaceDe(['Comercio', 'Oficios'], ['Ropa y accesorios', 'Electricidad'])).toBe('Comercio: ropa y accesorios. Oficios: electricidad');
  });
  it('sin nada elegido, nada', () => {
    expect(queHaceDe(['Inmobiliaria'], [])).toBeNull();
    expect(queHaceDe(['Peluquería'], ['Venta'])).toBeNull();
  });
  it('CV-180: Servicios profesionales incluye software y SaaS', () => {
    expect(SUBRUBROS['Servicios profesionales']).toContain('Software y SaaS');
    expect(queHaceDe(['Servicios profesionales'], ['Software y SaaS'])).toBe('Servicios profesionales: software y SaaS');
  });
});
