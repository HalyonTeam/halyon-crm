// CV-187 · el ticket para la impresora térmica: ñ y acentos, columnas de 58
// y 80 mm y los comandos ESC/POS (corte y cajón).
import { describe, expect, it } from 'vitest';
import type { ApiPedido } from '@/lib/crm-api';
import { bytesDelTicket, codificar, columnasDe, cortar, fila, renglonesDelTicket, sinAcentos } from './impresora';

const pedido = {
  numero: 12,
  entrega: 'retiro',
  created_at: '2026-10-12T15:00:00.000Z',
  contact: { id: 'c', name: 'Ñandú Pérez', phone: null },
  cliente_nombre: null,
  cliente_telefono: null,
  direccion: null,
  para_cuando: null,
  items: [
    { id: '1', product_id: null, nombre: 'Picada para 4 con jamón crudo, quesos y aceitunas', cantidad: 2, precio: 32000, nota: 'sin aceitunas', opciones: [], orden: 0 },
    { id: '2', product_id: null, nombre: 'Miel', cantidad: 1, precio: 6900, nota: null, opciones: [{ grupo: 'Tamaño', opcion: '500 g', precio: 0 }], orden: 1 },
  ],
  subtotal: 70900,
  costo_envio: 0,
  descuento: 7090,
  cupon_codigo: 'BIENVENIDA10',
  cupon_descuento: 7090,
  total: 63810,
  moneda: 'ARS',
  pago_forma: 'efectivo',
  pagado: true,
  notas: null,
} as unknown as ApiPedido;

describe('codificar (página 850)', () => {
  it('la ñ, los acentos y los signos de pregunta salen con sus códigos', () => {
    expect(codificar('ñÑáéíóú¿¡')).toEqual([0xa4, 0xa5, 0xa0, 0x82, 0xa1, 0xa2, 0xa3, 0xa8, 0xad]);
    expect(codificar('Hola $ 1.000')).toEqual([...'Hola $ 1.000'].map((c) => c.charCodeAt(0)));
  });
  it('"Sin acentos" deja todo en ASCII', () => {
    expect(sinAcentos('¿Ñandú acción?')).toBe('Nandu accion?');
    expect(codificar('ñ', { acentos: false })).toEqual([0x6e]);
  });
  it('lo raro (emojis, comillas tipográficas) no rompe', () => {
    expect(codificar('“a”—b🙂')).toEqual([0x22, 0x61, 0x22, 0x2d, 0x62, 0x3f]);
  });
});

describe('renglones', () => {
  it('fila pone el precio pegado a la derecha y corta lo largo', () => {
    expect(fila('Miel', '$ 6.900', 20)).toEqual(['Miel         $ 6.900']);
    const larga = fila('2 x Picada para 4 con jamón crudo', '$ 64.000', 20);
    expect(larga.every((l) => l.length <= 20)).toBe(true);
    expect(larga[larga.length - 1]).toMatch(/\$ 64\.000$/);
  });
  it('cortar no parte palabras (salvo que no entren)', () => {
    expect(cortar('uno dos tres cuatro', 9)).toEqual(['uno dos', 'tres', 'cuatro']);
    expect(cortar('abcdefghijkl', 5)).toEqual(['abcde', 'fghij', 'kl']);
  });
  it('el ticket entra en 58 y en 80 mm, con el cupón y el total', () => {
    for (const ancho of [58, 80] as const) {
      const r = renglonesDelTicket(pedido, 'Lomada Almacén', { ancho });
      expect(r.every((x) => x.texto.length <= columnasDe(ancho))).toBe(true);
      const texto = r.map((x) => x.texto).join('\n');
      expect(texto).toMatch(/Cupón BIENVENIDA10/);
      expect(texto).toMatch(/TOTAL\s+\$ 63\.810/);
      expect(texto).toMatch(/> sin aceitunas/);
    }
  });
  it('la comanda va sin precios', () => {
    const texto = renglonesDelTicket(pedido, 'Lomada', { conPrecios: false, ancho: 58 }).map((x) => x.texto).join('\n');
    expect(texto).not.toMatch(/\$/);
    expect(texto).toMatch(/2 x Picada/);
  });
});

describe('ESC/POS', () => {
  const config = { ancho: 58 as const, cortar: true, cajon: true, sinAcentos: false };
  it('arranca con reinicio y página 850, y termina con el cajón y el corte', () => {
    const b = [...bytesDelTicket(pedido, 'Lomada', { config })];
    expect(b.slice(0, 5)).toEqual([0x1b, 0x40, 0x1b, 0x74, 0x02]);
    expect(b.slice(-9)).toEqual([0x1b, 0x70, 0, 25, 250, 0x1d, 0x56, 0x42, 0]);
  });
  it('la comanda no abre el cajón; sin corte no corta', () => {
    const b = [...bytesDelTicket(pedido, 'Lomada', { conPrecios: false, config: { ...config, cortar: false } })];
    expect(b.join(',')).not.toContain([0x1b, 0x70, 0].join(','));
    expect(b.slice(-3)).toEqual([0x0a, 0x0a, 0x0a]);
  });
});
