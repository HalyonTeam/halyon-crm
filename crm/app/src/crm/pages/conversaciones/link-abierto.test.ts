// CV-165: el código del link que salió desde la charla, para mostrar debajo si lo abrió.
import { describe, expect, it } from 'vitest';
import { codigoDeLink } from './burbuja';

describe('codigoDeLink (CV-165)', () => {
  it('saca el código del link del producto', () => {
    expect(codigoDeLink('Mate de autor · $ 8.000\nhttps://app.example.com/producto/abc123?e=k3f9x2pq')).toBe('k3f9x2pq');
    expect(codigoDeLink('https://x.com/p?a=1&e=abcdef12 gracias')).toBe('abcdef12');
  });
  it('sin código, nada', () => {
    expect(codigoDeLink('Hola, ¿cómo estás?')).toBeNull();
    expect(codigoDeLink(null)).toBeNull();
  });
});
