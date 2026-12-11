import { describe, expect, it } from 'vitest';
import { faltaElegir, tocarOpcion } from './elegir-opciones';

const tamano = { nombre: 'Tamaño', tipo: 'una' as const, obligatoria: true, opciones: [{ nombre: 'Chica', precio: 0 }, { nombre: 'Grande', precio: 3000 }] };
const agregados = { nombre: 'Agregados', tipo: 'varias' as const, obligatoria: false, max: 2, opciones: [{ nombre: 'Huevo', precio: 500 }, { nombre: 'Jamón', precio: 900 }, { nombre: 'Aceitunas', precio: 0 }] };

describe('CV-170 · elegir opciones', () => {
  it('"una" reemplaza; la obligatoria no se puede dejar vacía', () => {
    let e = tocarOpcion(tamano, [], tamano.opciones[0]!);
    e = tocarOpcion(tamano, e, tamano.opciones[1]!);
    expect(e).toEqual([{ grupo: 'Tamaño', opcion: 'Grande', precio: 3000 }]);
    expect(tocarOpcion(tamano, e, tamano.opciones[1]!)).toEqual(e);
  });
  it('"varias" respeta el máximo y se puede sacar', () => {
    let e = tocarOpcion(agregados, [], agregados.opciones[0]!);
    e = tocarOpcion(agregados, e, agregados.opciones[1]!);
    expect(tocarOpcion(agregados, e, agregados.opciones[2]!)).toHaveLength(2);
    expect(tocarOpcion(agregados, e, agregados.opciones[0]!)).toHaveLength(1);
  });
  it('dice qué falta', () => {
    expect(faltaElegir([tamano, agregados], [])).toBe('Elegí tamaño');
    expect(faltaElegir([tamano, agregados], [{ grupo: 'Tamaño', opcion: 'Chica', precio: 0 }])).toBeNull();
  });
});
