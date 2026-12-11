import { describe, expect, it } from 'vitest';
import { atrasado, columnas, estadosPara, nombreEstadoDe, resumenItems, siguiente, totalesDe } from './pedidos';

describe('CV-170 · reglas de los pedidos en la pantalla', () => {
  it('el paso que sigue depende de cómo se entrega', () => {
    expect(siguiente({ estado: 'nuevo', entrega: 'retiro' })?.accion).toBe('Confirmar');
    expect(siguiente({ estado: 'listo', entrega: 'envio' })?.estado).toBe('en_camino');
    expect(siguiente({ estado: 'listo', entrega: 'retiro' })?.estado).toBe('entregado');
    expect(siguiente({ estado: 'entregado', entrega: 'retiro' })).toBeNull();
    expect(siguiente({ estado: 'cancelado', entrega: 'envio' })).toBeNull();
  });

  it('"Listo" dice para qué está listo', () => {
    expect(nombreEstadoDe({ estado: 'listo', entrega: 'retiro' })).toBe('Listo para retirar');
    expect(nombreEstadoDe({ estado: 'listo', entrega: 'envio' })).toBe('Listo para salir');
    expect(nombreEstadoDe({ estado: 'preparando', entrega: 'envio' })).toBe('En preparación');
  });

  it('"En camino" solo con envíos', () => {
    expect(columnas(false)).not.toContain('en_camino');
    expect(columnas(true)).toContain('en_camino');
    expect(estadosPara('retiro')).not.toContain('en_camino');
    expect(estadosPara('envio')).toContain('en_camino');
  });

  it('el total suma el envío solo si es envío y resta el descuento', () => {
    const items = [{ cantidad: 2, precio: 1500 }, { cantidad: 1, precio: 3000 }];
    expect(totalesDe(items, { entrega: 'retiro', costoEnvio: 2000 }).total).toBe(6000);
    expect(totalesDe(items, { entrega: 'envio', costoEnvio: 2000 }).total).toBe(8000);
    expect(totalesDe(items, { entrega: 'envio', costoEnvio: 2000, descuento: 10000 }).total).toBe(0);
  });

  it('resume lo que lleva y avisa si está atrasado', () => {
    expect(resumenItems([{ cantidad: 2, nombre: 'Empanada' }, { cantidad: 1, nombre: 'Pizza' }])).toBe('2 × Empanada, 1 × Pizza');
    expect(resumenItems([1, 2, 3, 4].map((n) => ({ cantidad: 1, nombre: `P${n}` })), 2)).toBe('1 × P1, 1 × P2 y 2 más');
    const ayer = new Date(Date.now() - 86_400_000).toISOString();
    expect(atrasado({ para_cuando: ayer, estado: 'preparando' })).toBe(true);
    expect(atrasado({ para_cuando: ayer, estado: 'entregado' })).toBe(false);
    expect(atrasado({ para_cuando: null, estado: 'nuevo' })).toBe(false);
  });
});
