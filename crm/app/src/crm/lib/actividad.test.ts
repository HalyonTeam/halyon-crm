import { describe, expect, it } from 'vitest';
import type { ApiActividad } from '@/lib/crm-api';
import { textoActividad } from './actividad';

const act = (tipo: string, detalle: Record<string, unknown>) => ({ id: 'x', tipo, detalle, lead_id: null, contact_id: 'c', created_at: '2030-01-01T12:00:00Z', autor_nombre: null }) as unknown as ApiActividad;

describe('el historial cuenta lo de turnos, reservas y fidelidad (Bloque 12)', () => {
  it('un turno ya no se ve como la palabra suelta "turno"', () => {
    expect(textoActividad(act('turno', { servicio: 'Corte', origen: 'whatsapp' }))).toBe('Sacó por WhatsApp un turno de Corte');
    expect(textoActividad(act('turno', { servicio: 'Corte' }))).toBe('Se agendó un turno de Corte');
    expect(textoActividad(act('turno_estado', { estado: 'cancelado', origen: 'cliente' }))).toBe('Turno cancelado, lo hizo el cliente');
    expect(textoActividad(act('turno_movido', {}))).toBe('Turno movido');
  });

  it('las reservas de mesa', () => {
    expect(textoActividad(act('reserva', { mesa: 'Mesa 4', personas: 4, origen: 'web' }))).toBe('Reservó desde la página la Mesa 4 para 4');
    expect(textoActividad(act('reserva', { personas: 2 }))).toBe('Se reservó una mesa para 2');
    expect(textoActividad(act('reserva_estado', { estado: 'atendida' }))).toBe('Vinieron a la reserva');
    // Bloque 17: "Vino" en toda la app, también en lo que ya estaba anotado
    expect(textoActividad(act('reserva_estado', { estado: 'vinieron' }))).toBe('Vinieron a la reserva');
    expect(textoActividad(act('turno_estado', { estado: 'atendido' }))).toBe('Vino al turno');
    expect(textoActividad(act('turno_estado', { estado: 'vino' }))).toBe('Vino al turno');
  });

  it('la tarjeta y las gift cards', () => {
    expect(textoActividad(act('fidelidad', { accion: 'sumo', cantidad: 1, unidad: 'sello' }))).toBe('Sumó 1 sello en su tarjeta');
    expect(textoActividad(act('fidelidad', { accion: 'canje', premio: 'Un corte gratis' }))).toBe('Canjeó su premio: Un corte gratis');
    expect(textoActividad(act('fidelidad', { accion: 'gift_card', codigo: 'GC-AAAA-BBBB' }))).toBe('Recibió una gift card (GC-AAAA-BBBB)');
    expect(textoActividad(act('preferencias', {}))).toBe('Se actualizó qué le gusta');
  });

  it('lo que hizo Pipo, unir contactos y borrar un mensaje se cuentan con palabras', () => {
    const a = (tipo: string, detalle: Record<string, unknown> = {}) => ({ id: '1', tipo, detalle, lead_id: null, autor_nombre: null, created_at: new Date().toISOString() }) as never;
    expect(textoActividad(a('pipo', { resumen: 'guardó datos de la charla (confirmados)' }))).toBe('Pipo guardó datos de la charla (confirmados)');
    expect(textoActividad(a('pipo', { resumen: 'guardó datos confiables de la charla', campos: ['ciudad', 'tipo_de_negocio'] }))).toBe('Pipo guardó datos confiables de la charla: ciudad, tipo de negocio');
    expect(textoActividad(a('fusion', { con: 'Sofía Díaz' }))).toBe('Se unió con otro contacto: Sofía Díaz');
    expect(textoActividad(a('mensaje_borrado', { conversacion: 'x' }))).toBe('Se borró un mensaje de la charla');
    expect(textoActividad(a('algo_que_no_existe'))).toBe('Hubo un movimiento');
  });
});
