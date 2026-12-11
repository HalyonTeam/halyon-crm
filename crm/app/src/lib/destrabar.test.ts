import { describe, expect, it } from 'vitest';
import { destrabar } from './destrabar';

function cuerpo(pointerEvents = '', bloqueado = false) {
  const attrs = new Set(bloqueado ? ['data-scroll-locked'] : []);
  return {
    style: { pointerEvents, overflow: bloqueado ? 'hidden' : '' },
    hasAttribute: (n: string) => attrs.has(n),
    removeAttribute: (n: string) => void attrs.delete(n),
  };
}

describe('página trabada (P31)', () => {
  it('si no queda nada abierto, saca el bloqueo de clics y de scroll', () => {
    const b = cuerpo('none', true);
    expect(destrabar(b, false)).toBe(true);
    expect(b.style.pointerEvents).toBe('');
    expect(b.hasAttribute('data-scroll-locked')).toBe(false);
    expect(b.style.overflow).toBe('');
  });
  it('con un diálogo o menú abierto no toca nada', () => {
    const b = cuerpo('none', true);
    expect(destrabar(b, true)).toBe(false);
    expect(b.style.pointerEvents).toBe('none');
  });
  it('si no estaba trabada, no hace nada', () => {
    expect(destrabar(cuerpo(), false)).toBe(false);
  });
});
