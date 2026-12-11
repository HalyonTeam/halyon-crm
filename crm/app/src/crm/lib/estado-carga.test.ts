// AU-56: un error de conexión no se muestra como "está todo al día".
import { describe, expect, it } from 'vitest';
import { estadoDeCarga } from './estado-carga';

describe('estado de carga (AU-56)', () => {
  it('si falló y no hay nada, es un fallo (no "vacío")', () => {
    expect(estadoDeCarga({ cargando: false, fallo: true, cantidad: 0 })).toBe('fallo');
    expect(estadoDeCarga({ cargando: false, fallo: false, cantidad: 0 })).toBe('vacio');
  });
  it('si ya había algo, se sigue mostrando aunque falle una vuelta', () => {
    expect(estadoDeCarga({ cargando: false, fallo: true, cantidad: 3 })).toBe('lista');
  });
  it('mientras carga por primera vez', () => {
    expect(estadoDeCarga({ cargando: true, fallo: false, cantidad: 0 })).toBe('cargando');
  });
});
