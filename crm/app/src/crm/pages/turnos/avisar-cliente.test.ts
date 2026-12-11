import { describe, expect, it } from 'vitest';
import { avisosPosibles, momentoDelTurno } from './avisar-cliente';
import { accionesDeLlegada } from './reserva-sheet';

describe('T4 · los avisos al cliente según el momento del turno', () => {
  const ahora = new Date(2026, 9, 5, 12).getTime();
  const despues = new Date(2026, 9, 5, 15).toISOString();
  const antes = new Date(2026, 9, 5, 10).toISOString();
  it('un turno confirmado no ofrece "Confirmarle": ofrece mandarle la confirmación (si no se mandó)', () => {
    expect(momentoDelTurno('confirmed', despues, ahora)).toBe('confirmado');
    expect(avisosPosibles('confirmado', false)).toEqual(['confirmacion', 'cambio']);
    expect(avisosPosibles('confirmado', true)).toEqual(['cambio']);
  });
  it('uno por confirmar no ofrece mandar la confirmación (ya está "Confirmar")', () => {
    expect(momentoDelTurno('pending_confirmation', despues, ahora)).toBe('por_confirmar');
    expect(avisosPosibles('por_confirmar', false)).not.toContain('confirmacion');
  });
  it('uno que ya pasó no ofrece avisos; uno cancelado, avisar la cancelación', () => {
    expect(momentoDelTurno('confirmed', antes, ahora)).toBe('pasado');
    expect(momentoDelTurno('completed', despues, ahora)).toBe('pasado');
    expect(avisosPosibles('pasado', false)).toEqual([]);
    expect(momentoDelTurno('cancelled', despues, ahora)).toBe('cancelado');
    expect(avisosPosibles('cancelado', false)).toEqual(['cancelacion']);
  });
});

describe('M4 · una sola acción de llegada por momento', () => {
  it('antes de la hora, "Llegaron"; pasada, "Llegaron" y "No vinieron"; en la mesa, "Se fueron"', () => {
    expect(accionesDeLlegada('confirmed', false)).toEqual(['llegaron']);
    expect(accionesDeLlegada('confirmed', true)).toEqual(['llegaron', 'no_vinieron']);
    expect(accionesDeLlegada('in_progress', true)).toEqual(['se_fueron']);
    expect(accionesDeLlegada('completed', true)).toEqual([]);
  });
});
