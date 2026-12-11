import { describe, expect, it } from 'vitest';
import { adivinarColumnas, escribirCsv, leerCsv } from './csv';

describe('csv', () => {
  it('lee con punto y coma, comillas y BOM de Excel', () => {
    const t = '﻿Nombre;Teléfono;Notas\r\nCarla;249 400-0101;"Dijo ""mañana""; ojo"\r\n;;\r\nMartín;2494000102;';
    expect(leerCsv(t)).toEqual([
      ['Nombre', 'Teléfono', 'Notas'],
      ['Carla', '249 400-0101', 'Dijo "mañana"; ojo'],
      ['Martín', '2494000102', ''],
    ]);
  });
  it('lee con comas', () => {
    expect(leerCsv('a,b\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('adivina columnas en castellano', () => {
    expect(adivinarColumnas(['Nombre y apellido', 'Celular', 'Correo', 'Empresa', 'Otra'])).toEqual(['name', 'phone', 'email', 'company', null]);
  });
  it('escribe para Excel', () => {
    expect(escribirCsv([['a', 'b;c'], [1, null]])).toBe('﻿a;"b;c"\r\n1;');
  });
});
