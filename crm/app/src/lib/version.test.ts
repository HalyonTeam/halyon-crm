import { describe, expect, it } from 'vitest';
import { esOtraVersion, puedeRecargar } from './version';

describe('actualizaciones sin que se note (P11)', () => {
  it('detecta una versión publicada distinta', () => {
    expect(esOtraVersion('abc123', 'def456')).toBe(true);
    expect(esOtraVersion('abc123', 'abc123')).toBe(false);
    expect(esOtraVersion('dev', 'def456')).toBe(false);
    expect(esOtraVersion('abc123', undefined)).toBe(false);
    expect(esOtraVersion('abc123', '')).toBe(false);
  });
  it('recarga como mucho una vez cada 30 segundos (nunca un bucle)', () => {
    const ahora = 1_000_000;
    expect(puedeRecargar(ahora, null)).toBe(true);
    expect(puedeRecargar(ahora, String(ahora - 5_000))).toBe(false);
    expect(puedeRecargar(ahora, String(ahora - 31_000))).toBe(true);
  });
});
