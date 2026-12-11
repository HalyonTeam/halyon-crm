import { describe, expect, it } from 'vitest';
import { charlasParaMandar, comoMandar, precioDeProducto, vistaSegunPantalla } from './productos';

describe('precio de un producto (V1, Bloque 11)', () => {
  it('en pesos se muestra con $ y separador de miles, aunque price_usd sea 0', () => {
    // La lista mostraba "$0": leía price_usd (el campo viejo) en vez de precio
    expect(precioDeProducto({ precio: 18500, moneda: 'ARS', price_usd: 0 })).toBe('$\u00a018.500');
  });

  it('en dólares se muestra con USD', () => {
    expect(precioDeProducto({ precio: 120, moneda: 'USD', price_usd: 120 })).toBe('USD\u00a0120');
  });

  it('sin precio (o en cero) es "A consultar"', () => {
    expect(precioDeProducto({ precio: null, moneda: 'ARS', price_usd: 0 })).toBe('A consultar');
    expect(precioDeProducto({ precio: 0, moneda: 'ARS', price_usd: 0 })).toBe('A consultar');
  });

  it('un producto del catálogo viejo (solo price_usd) se sigue viendo en dólares', () => {
    expect(precioDeProducto({ precio: null, moneda: 'ARS', price_usd: 45 })).toBe('USD\u00a045');
  });
});

describe('cómo se ve el catálogo según la pantalla', () => {
  it('en el celular siempre son tarjetas (la tabla dejaba el precio fuera de la pantalla)', () => {
    expect(vistaSegunPantalla('list', false)).toBe('grid');
    expect(vistaSegunPantalla('grid', false)).toBe('grid');
  });

  it('en la compu se respeta lo que eligió la persona', () => {
    expect(vistaSegunPantalla('list', true)).toBe('list');
    expect(vistaSegunPantalla('grid', true)).toBe('grid');
  });
});

describe('mandar un producto desde Productos (PR1)', () => {
  const charlas = [
    { id: 'mail', canal: 'email', ventana_abierta: true, ultimo_mensaje_at: '2026-09-29T12:00:00Z' },
    { id: 'vieja', canal: 'whatsapp', ventana_abierta: false, ultimo_mensaje_at: '2026-09-20T12:00:00Z' },
    { id: 'nueva', canal: 'whatsapp', ventana_abierta: true, ultimo_mensaje_at: '2026-09-29T10:00:00Z' },
    { id: 'ig', canal: 'instagram', ventana_abierta: false, ultimo_mensaje_at: '2026-09-28T10:00:00Z' },
  ];
  it('ofrece las charlas de mensajes (no el correo), las más recientes primero', () => {
    expect(charlasParaMandar(charlas).map((c) => c.id)).toEqual(['nueva', 'ig', 'vieja']);
  });
  it('en WhatsApp, pasadas 24 h, hay que abrir la charla para mandar una plantilla', () => {
    expect(comoMandar(charlas[1]!)).toBe('plantilla');
    expect(comoMandar(charlas[2]!)).toBe('directo');
    expect(comoMandar(charlas[3]!)).toBe('directo');
  });
});
