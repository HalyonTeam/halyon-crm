// Bloque 17: Google Calendar con un mensaje distinto para cada problema, cada uno con qué hacer.
import { describe, expect, it } from 'vitest';
import { mensajeGoogle } from './google-mensajes';

describe('mensajes de Google Calendar', () => {
  it('app no verificada o cuenta no autorizada: escribirnos con el mail de Google', () => {
    const m = mensajeGoogle('no_autorizada')!;
    expect(m.tono).toBe('error');
    expect(m.titulo).toMatch(/no dejó conectar/);
    expect(m.queHacer).toMatch(/soporte@example\.com/);
  });
  it('se desconectó (a los 7 días): volver a conectar', () => {
    const m = mensajeGoogle('vencida')!;
    expect(m.titulo).toBe('Google Calendar se desconectó');
    expect(m.queHacer).toMatch(/7 días/);
    expect(m.queHacer).toMatch(/Volver a conectar/);
  });
  it('otros errores: probar de nuevo y, si sigue, escribirnos', () => {
    expect(mensajeGoogle('error')!.queHacer).toMatch(/Probá de nuevo.*soporte@example\.com/);
    expect(mensajeGoogle('lo-que-sea')!.titulo).toBe('No se pudo conectar Google Calendar');
    expect(mensajeGoogle('invalid_state')!.titulo).toMatch(/a medias/);
  });
  it('los tres son distintos entre sí, y sin código no hay mensaje', () => {
    const t = ['no_autorizada', 'vencida', 'error'].map((c) => mensajeGoogle(c)!.titulo);
    expect(new Set(t).size).toBe(3);
    expect(mensajeGoogle(null)).toBeNull();
  });
});
