import { describe, expect, it } from 'vitest';
import type { ApiPedido, EventoPedido } from '@/lib/crm-api';
import { enMinutos, horaElegida, pasosDelPedido } from './ficha-extras';

describe('Ficha del pedido (12/10) · el horario', () => {
  const ahora = new Date(2026, 9, 12, 21, 7);
  it('"En 30 min" redondea a los 5 minutos de arriba', () => {
    const f = enMinutos(30, ahora);
    expect([f.getHours(), f.getMinutes()]).toEqual([21, 40]);
  });
  it('otra hora: hoy si todavía no pasó; si ya pasó, mañana', () => {
    expect(horaElegida('22:15', ahora)!.getDate()).toBe(12);
    expect(horaElegida('13:00', ahora)!.getDate()).toBe(13);
    expect(horaElegida('nada', ahora)).toBeNull();
  });
});

describe('Ficha del pedido (12/10) · el historial', () => {
  const p = {
    created_at: '2026-10-12T20:00:00Z',
    tomado_por: 'agente',
    avisos: { confirmado: { at: '2026-10-12T20:02:00Z', enviado: 'texto' }, horario: { at: '2026-10-12T20:03:00Z', enviado: false, para: '2026-10-12T21:00:00Z' } },
  } as unknown as ApiPedido;
  const eventos: EventoPedido[] = [
    { tipo: 'pedido_estado', detalle: { id: 'x', numero: 1, de: 'nuevo', a: 'confirmado' }, autor_nombre: 'Fede', created_at: '2026-10-12T20:01:00Z' },
    { tipo: 'pedido_horario', detalle: { id: 'x', numero: 1, de: null, a: '2026-10-12T21:00:00Z' }, autor_nombre: 'Fede', created_at: '2026-10-12T20:03:00Z' },
  ];
  it('ordena cómo entró, los cambios y los avisos, con quién lo hizo', () => {
    const r = pasosDelPedido(p, eventos);
    expect(r.map((x) => x.texto.split(':')[0])).toEqual(['Entró el pedido · lo tomó el agente', 'Confirmado', 'Aviso de “Confirmado”', 'Horario', 'Aviso del horario']);
    expect(r[1]!.quien).toBe('Fede');
    expect(r[r.length - 1]!.tono).toBe('mal');
  });
});
