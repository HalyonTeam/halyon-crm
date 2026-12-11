import { describe, expect, it } from 'vitest';
import { carritoVigente } from './carrito-tienda';

const picada = { id: 'p1', sin_stock: false, opciones: [{ nombre: 'Tamaño', opciones: [{ nombre: 'Para 4', precio: 0 }, { nombre: 'Para 8', precio: 15000 }] }], variantes: [] };
const remera = { id: 'p2', sin_stock: false, opciones: [], variantes: [{ id: 'v1', nombre: 'M', precio: 9000, sin_stock: false }, { id: 'v2', nombre: 'L', precio: 9500, sin_stock: true }] };

describe('carrito guardado de la tienda (13/10)', () => {
  it('saca un renglón con una opción que el negocio borró y actualiza el precio de las que siguen', () => {
    const c = carritoVigente(
      {
        a: { product_id: 'p1', cantidad: 1, nota: '', opciones: [{ grupo: 'Tamaño', opcion: 'Para 6', precio: 8000 }] },
        b: { product_id: 'p1', cantidad: 2, nota: '', opciones: [{ grupo: 'Tamaño', opcion: 'Para 8', precio: 12000 }] },
      },
      [picada],
    );
    expect(Object.keys(c)).toEqual(['b']);
    expect(c.b!.opciones[0]!.precio).toBe(15000);
  });

  it('saca lo que ya no está, lo que se quedó sin stock y el talle que ya no hay', () => {
    const c = carritoVigente(
      {
        a: { product_id: 'borrado', cantidad: 1, opciones: [] },
        b: { product_id: 'p2', cantidad: 1, opciones: [], variante: { id: 'v2', nombre: 'L', precio: 9500 } },
        c: { product_id: 'p2', cantidad: 1, opciones: [], variante: { id: 'v1', nombre: 'M', precio: 8000 } },
      },
      [picada, remera],
    );
    expect(Object.keys(c)).toEqual(['c']);
    expect(c.c!.variante!.precio).toBe(9000);
  });
});
