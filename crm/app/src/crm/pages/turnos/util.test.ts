import { describe, expect, it } from 'vitest';
import type { ConfigTurnos, Horarios } from '@/lib/crm-api';
import { estadoDelDia, rangoDeAtencion } from './util';

// Estudio Sol: de lunes a sábado, 9 a 19 (domingo cerrado)
const sol: Horarios = { '1': [['09:00', '19:00']], '2': [['09:00', '19:00']], '3': [['09:00', '19:00']], '4': [['09:00', '19:00']], '5': [['09:00', '19:00']], '6': [['09:00', '13:00']] };
// La Esquina: martes a domingo, 12 a 15:30 y 20 a 24 (lunes cerrado)
const esquina: Horarios = Object.fromEntries(['2', '3', '4', '5', '6', '0'].map((d) => [d, [['12:00', '15:30'], ['20:00', '00:00']]])) as Horarios;
const cfg = (horarios: Horarios, extra: Partial<ConfigTurnos> = {}) => ({ config: { horarios, cierres: [], feriados_abiertos: [], ...extra } as unknown as ConfigTurnos, feriados: [{ fecha: '2026-10-12', nombre: 'Día de la Diversidad Cultural' }] });

describe('T3 · una sola cuenta de "este día está cerrado"', () => {
  it('el domingo de Estudio Sol está cerrado (no "Libre" ni "sin turnos")', () => {
    const e = estadoDelDia(cfg(sol), new Date(2026, 9, 4)); // domingo
    expect(e).toEqual({ abierto: false, motivo: 'sin_horario', texto: 'Los domingos no abre' });
  });
  it('el lunes de La Esquina está cerrado', () => {
    expect(estadoDelDia(cfg(esquina), new Date(2026, 9, 5))).toMatchObject({ abierto: false, texto: 'Los lunes no abre' });
  });
  it('un feriado está cerrado (salvo que abra igual)', () => {
    expect(estadoDelDia(cfg(sol), new Date(2026, 9, 12))).toMatchObject({ abierto: false, motivo: 'feriado', texto: 'Feriado: Día de la Diversidad Cultural' });
    expect(estadoDelDia(cfg(sol, { feriados_abiertos: ['2026-10-12'] }), new Date(2026, 9, 12))).toEqual({ abierto: true });
  });
  it('unas vacaciones cierran con su motivo', () => {
    const c = cfg(sol, { cierres: [{ desde: '2026-10-06', hasta: '2026-10-08', motivo: 'Vacaciones' }] } as Partial<ConfigTurnos>);
    expect(estadoDelDia(c, new Date(2026, 9, 7))).toMatchObject({ abierto: false, motivo: 'cierre', texto: 'Cerrado: Vacaciones' });
  });
  it('un día con horario está abierto; sin configuración, también', () => {
    expect(estadoDelDia(cfg(sol), new Date(2026, 9, 6))).toEqual({ abierto: true });
    expect(estadoDelDia(null, new Date(2026, 9, 4))).toEqual({ abierto: true });
  });
});

describe('T3 · la Semana muestra el rango de atención', () => {
  it('La Esquina va de 12 a 24', () => {
    expect(rangoDeAtencion(esquina)).toEqual({ desde: 12, hasta: 24 });
  });
  it('se estira si hay un turno fuera del horario', () => {
    expect(rangoDeAtencion(esquina, [{ inicio: new Date(2026, 9, 6, 10, 30), fin: new Date(2026, 9, 6, 11, 0) }])).toEqual({ desde: 10, hasta: 24 });
    expect(rangoDeAtencion(sol, [{ inicio: new Date(2026, 9, 6, 19, 0), fin: new Date(2026, 9, 6, 20, 15) }])).toEqual({ desde: 9, hasta: 21 });
  });
  it('sin horarios, el día entero', () => {
    expect(rangoDeAtencion({})).toEqual({ desde: 0, hasta: 24 });
  });
});

describe('M2 · reservar una mesa abre en el próximo día abierto', () => {
  it('desde un lunes cerrado de La Esquina, el martes', async () => {
    const { proximoDiaAbierto, diaISO } = await import('./util');
    expect(diaISO(proximoDiaAbierto(cfg(esquina), new Date(2026, 9, 5)))).toBe('2026-10-06');
    expect(diaISO(proximoDiaAbierto(cfg(esquina), new Date(2026, 9, 7)))).toBe('2026-10-07');
  });
  it('el día cerrado dice por qué, no "no queda mesa"', async () => {
    const { textoSinHorarios } = await import('./reserva-dialog');
    expect(textoSinHorarios({ cerrado: 'Los lunes no abre', personas: 2 })).toBe('Los lunes no abre. Elegí otro día.');
    expect(textoSinHorarios({ cerrado: null, personas: 2 })).toMatch(/no queda mesa para 2 personas/);
  });
});
