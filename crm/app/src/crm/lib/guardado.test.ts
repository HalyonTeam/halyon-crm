import { describe, expect, it } from 'vitest';
import { crearGuardado, type EstadoGuardado } from './guardado';

function armar() {
  const estados: EstadoGuardado['tipo'][] = [];
  let ultimo: EstadoGuardado = { tipo: 'quieto' };
  const guardar = crearGuardado((e) => {
    estados.push(e.tipo);
    ultimo = e;
  });
  return { guardar, estados, ultimo: () => ultimo };
}

describe('guardado de las fichas (EXP-04)', () => {
  it('muestra guardando y después guardado', async () => {
    const { guardar, estados } = armar();
    const r = await guardar('monto', async () => 42);
    expect(r).toBe(42);
    expect(estados).toEqual(['guardando', 'guardado']);
  });

  it('con dos a la vez, dice guardado recién cuando terminan los dos', async () => {
    const { guardar, estados } = armar();
    let soltar!: () => void;
    const lento = guardar(
      'titulo',
      () => new Promise<void>((r) => (soltar = r)),
    );
    await guardar('monto', async () => 1);
    expect(estados[estados.length - 1]).toBe('guardando');
    soltar();
    await lento;
    expect(estados[estados.length - 1]).toBe('guardado');
  });

  it('si falla queda el error con el motivo, y reintentar lo arregla', async () => {
    const { guardar, ultimo } = armar();
    let falla = true;
    await guardar('monto', async () => {
      if (falla) throw new Error('Sin conexión');
    });
    const e = ultimo();
    expect(e.tipo).toBe('error');
    if (e.tipo !== 'error') return;
    expect(e.mensaje).toBe('Sin conexión');
    // Guardar otro campo no tapa el error del primero
    await guardar('titulo', async () => undefined);
    expect(ultimo().tipo).toBe('error');
    falla = false;
    e.reintentar();
    await new Promise((r) => setTimeout(r, 0));
    expect(ultimo().tipo).toBe('guardado');
  });
});
