import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebase', () => ({ auth: { currentUser: null }, googleProvider: {}, usingAuthEmulator: false }));

describe('reintentos durante un deploy (P11)', () => {
  it('reintenta lecturas si la API se está reiniciando; escrituras nunca', async () => {
    const { debeReintentar } = await import('./crm-api');
    expect(debeReintentar('GET', 503, 0)).toBe(true);
    expect(debeReintentar(undefined, 'sin_red', 1)).toBe(true);
    expect(debeReintentar('GET', 502, 3)).toBe(false);
    expect(debeReintentar('GET', 404, 0)).toBe(false);
    expect(debeReintentar('POST', 503, 0)).toBe(false);
    expect(debeReintentar('PATCH', 'sin_red', 0)).toBe(false);
  });
});
