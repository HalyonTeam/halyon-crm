// Tanda 12 (A12): con el dispositivo sin activar, los interruptores de Avisos
// no se ven como si ya llegaran.
import { describe, expect, it } from 'vitest';
import { notaDeTipos } from './notificaciones';

describe('A12 · avisos prendidos que no llegan', () => {
  it('sin activar en este dispositivo, avisa que es lo que va a llegar', () => {
    for (const estado of ['sin-pedir', 'sin-anotar', 'bloqueado', 'iphone-instalar']) {
      expect(notaDeTipos(estado)).toBe('Esto es lo que te va a llegar cuando los actives.');
    }
  });

  it('con los avisos activos no hay nota', () => {
    expect(notaDeTipos('activo')).toBeNull();
  });
});
