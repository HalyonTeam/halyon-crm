import { describe, expect, it } from 'vitest';
import type { Mesa, ReservaMesa } from '@/lib/crm-api';
import { centrarEnTira, estadoDeMesa, horaInicial, horasDelSalon } from './salon-page';

const mesa = (id: string, extra: Partial<Mesa> = {}): Mesa => ({ id, nombre: `Mesa ${id}`, capacidad: 4, zona: 'Salón', nota: null, activa: true, orden: 0, ...extra });
const el = (dia: string, hhmm: string) => new Date(`${dia}T${hhmm}:00`);
const reserva = (id: string, mesaId: string, desde: string, hasta: string, estado: ReservaMesa['estado'] = 'confirmed'): ReservaMesa => ({
  id,
  mesa_id: mesaId,
  mesa: null,
  contacto_id: null,
  nombre: `Cliente ${id}`,
  telefono: null,
  personas: 2,
  inicio: el('2030-05-10', desde).toISOString(),
  fin: el('2030-05-10', hasta).toISOString(),
  estado,
  origen: 'manual',
  notas: null,
  token: null,
});

describe('el salón a una hora (T2, Bloque 12)', () => {
  const reservas = [reserva('a', '1', '20:00', '22:00'), reserva('b', '1', '22:00', '23:30'), reserva('c', '2', '21:00', '23:00', 'cancelled'), reserva('d', '3', '21:00', '23:00', 'in_progress')];

  it('una mesa está ocupada mientras dura su reserva, y libre apenas termina', () => {
    expect(estadoDeMesa(mesa('1'), reservas, el('2030-05-10', '20:00')).ocupa?.id).toBe('a');
    expect(estadoDeMesa(mesa('1'), reservas, el('2030-05-10', '21:59')).ocupa?.id).toBe('a');
    expect(estadoDeMesa(mesa('1'), reservas, el('2030-05-10', '22:00')).ocupa?.id).toBe('b');
    expect(estadoDeMesa(mesa('1'), reservas, el('2030-05-10', '19:30')).ocupa).toBeNull();
  });

  it('una mesa libre avisa cuándo es su próxima reserva', () => {
    expect(estadoDeMesa(mesa('1'), reservas, el('2030-05-10', '19:30')).proxima?.id).toBe('a');
    expect(estadoDeMesa(mesa('1'), reservas, el('2030-05-10', '23:45'))).toEqual({ ocupa: null, proxima: null });
  });

  it('una reserva cancelada no ocupa la mesa; una que ya llegó, sí', () => {
    expect(estadoDeMesa(mesa('2'), reservas, el('2030-05-10', '21:30')).ocupa).toBeNull();
    expect(estadoDeMesa(mesa('3'), reservas, el('2030-05-10', '21:30')).ocupa?.id).toBe('d');
  });
});

describe('las horas del salón', () => {
  const horarios = { '5': [['12:00', '15:00'], ['20:00', '23:00']] as [string, string][], '1': [] as [string, string][] };

  it('salen del horario de atención de ese día, de a un intervalo', () => {
    expect(horasDelSalon(horarios, 5, 60)).toEqual(['12:00', '13:00', '14:00', '20:00', '21:00', '22:00']);
    expect(horasDelSalon(horarios, 5, 30)).toHaveLength(12);
    expect(horasDelSalon(horarios, 1, 60)).toEqual([]);
    expect(horasDelSalon(horarios, 3, 60)).toEqual([]);
  });

  it('al entrar se mira la hora de ahora (si es hoy y está abierto) o la primera con reservas', () => {
    const horas = ['12:00', '13:00', '14:00', '20:00', '21:00', '22:00'];
    expect(horaInicial(horas, [], true, el('2030-05-10', '13:40'))).toBe('13:00');
    expect(horaInicial(horas, [], true, el('2030-05-10', '09:00'))).toBe('12:00');
    expect(horaInicial(horas, [reserva('a', '1', '21:00', '23:00')], false)).toBe('21:00');
    expect(horaInicial(horas, [reserva('a', '1', '21:00', '23:00', 'cancelled')], false)).toBe('12:00');
    expect(horaInicial([], [], true)).toBeNull();
  });
});

describe('M5 · la hora elegida del salón queda a la vista', () => {
  it('corre la tira hasta dejar el botón en el medio', () => {
    // Botón de 60 px en la posición 600 (su medio en 630), tira de 300 px: se corre 480
    expect(centrarEnTira(600, 60, 300)).toBe(480);
    expect(centrarEnTira(20, 60, 300)).toBe(0);
  });
});
