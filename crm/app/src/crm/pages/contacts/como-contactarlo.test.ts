import { describe, expect, it } from 'vitest';
import { comoContactarlo } from './page';

// V6: quien escribió por Instagram o Facebook no es "Sin teléfono"
describe('comoContactarlo', () => {
  const vacio = { phone: null, instagram: null, email: null, source: null };
  it('muestra el teléfono si lo hay', () => {
    expect(comoContactarlo({ ...vacio, phone: '+5492494000123' })).toMatch(/249/);
  });
  it('sin teléfono, el usuario de Instagram o el mail', () => {
    expect(comoContactarlo({ ...vacio, instagram: 'cafe.puerto' })).toBe('@cafe.puerto');
    expect(comoContactarlo({ ...vacio, email: 'hola@cafe.test' })).toBe('hola@cafe.test');
  });
  it('sin ningún dato, por dónde escribió', () => {
    expect(comoContactarlo({ ...vacio, source: 'facebook' })).toBe('Por Facebook');
    expect(comoContactarlo({ ...vacio, source: 'instagram' })).toBe('Por Instagram');
    expect(comoContactarlo(vacio)).toBe('');
  });
});
