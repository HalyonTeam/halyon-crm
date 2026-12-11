import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { estadoDiaPublico, etiquetaDiaPublico, pasoListo } from './pasos';

describe('P1 · la página no tilda pasos que la clienta no tocó', () => {
  it('lo preelegido no se tilda; lo elegido, sí', () => {
    expect(pasoListo('2026-10-06', false)).toBe(false); // el primer día libre, elegido solo
    expect(pasoListo('2026-10-06', true)).toBe(true);
    expect(pasoListo(2, false)).toBe(false); // "2 personas" de entrada
    expect(pasoListo(null, true)).toBe(false);
  });
  it('ningún paso tiene el tilde fijo ("listo" a secas)', () => {
    for (const f of ['./pages/booking-page.tsx', './pages/mesa-page.tsx']) {
      const src = readFileSync(new URL(f, import.meta.url), 'utf8');
      expect(src).not.toMatch(/<Paso [^>]*\blisto>/);
    }
  });
});

describe('P2 · cinco estados para un día de la página', () => {
  const base = { hoy: '2026-10-05', tope: '2026-11-04', cargando: false };
  it('pasado, fuera de rango, cerrado, completo y libre se distinguen', () => {
    expect(estadoDiaPublico('2026-10-04', { ...base, info: null })).toBe('pasado');
    expect(estadoDiaPublico('2026-11-10', { ...base, info: null })).toBe('fuera');
    expect(estadoDiaPublico('2026-10-11', { ...base, info: { libres: 0, cerrado: 'Los domingos no abre' } })).toBe('cerrado');
    expect(estadoDiaPublico('2026-10-06', { ...base, info: { libres: 0 } })).toBe('completo');
    expect(estadoDiaPublico('2026-10-07', { ...base, info: { libres: 3 } })).toBe('libre');
  });
  it('cada uno con su palabra cuando ayuda', () => {
    expect(etiquetaDiaPublico('cerrado', 'Feriado: Día de la Diversidad Cultural')).toBe('feriado');
    expect(etiquetaDiaPublico('cerrado', 'No hay clase ese día')).toBe('sin clase');
    expect(etiquetaDiaPublico('cerrado', 'Los lunes no abre')).toBe('cerrado');
    expect(etiquetaDiaPublico('completo')).toBe('completo');
    expect(etiquetaDiaPublico('libre')).toBe(null);
  });
});
