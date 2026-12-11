import { describe, expect, it } from 'vitest';
import { tareaConHora, tareaVencida } from './eventos';

const t = (due: Date, status = 'pendiente') => ({ id: '1', title: 'x', status, due_date: due.toISOString() }) as Parameters<typeof tareaVencida>[0];

describe('tareas en la agenda', () => {
  const ahora = new Date(2026, 9, 4, 15, 0);
  it('una tarea de hoy sin hora no está vencida', () => {
    expect(tareaVencida(t(new Date(2026, 9, 4, 0, 0)), ahora)).toBe(false);
  });
  it('una de ayer sin hora sí', () => {
    expect(tareaVencida(t(new Date(2026, 9, 3, 0, 0)), ahora)).toBe(true);
  });
  it('con hora, vence cuando pasa la hora', () => {
    expect(tareaVencida(t(new Date(2026, 9, 4, 12, 0)), ahora)).toBe(true);
    expect(tareaVencida(t(new Date(2026, 9, 4, 18, 0)), ahora)).toBe(false);
  });
  it('una hecha nunca está vencida', () => {
    expect(tareaVencida(t(new Date(2026, 9, 1, 12, 0), 'hecho'), ahora)).toBe(false);
  });
  it('00:00 es sin hora', () => {
    expect(tareaConHora(new Date(2026, 9, 4, 0, 0).toISOString())).toBe(false);
    expect(tareaConHora(new Date(2026, 9, 4, 9, 30).toISOString())).toBe(true);
  });
});
