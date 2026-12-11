// A1: botón derecho (o tocar y mantener) en la Agenda: el día y la hora que
// se arman, lo que hay ahí y qué se puede agregar según el rol.
import { describe, expect, it } from 'vitest';
import type { Evento, TareaAgenda } from './eventos';
import { horaSugerida, horaTexto, inicioDesdeY, loQueHay, nombreTurno, queSePuedeAgregar, yaPaso } from './lugar';

const dia = new Date(2026, 8, 30); // martes 30/09/2026, 00:00 local

describe('día y hora desde el lugar tocado (A1)', () => {
  it('cada hora mide 56 px y se redondea a la media hora de abajo', () => {
    expect(horaTexto(inicioDesdeY(dia, 0))).toBe('00:00');
    expect(horaTexto(inicioDesdeY(dia, 10 * 56))).toBe('10:00');
    expect(horaTexto(inicioDesdeY(dia, 10 * 56 + 27))).toBe('10:00');
    expect(horaTexto(inicioDesdeY(dia, 10 * 56 + 28))).toBe('10:30');
    expect(horaTexto(inicioDesdeY(dia, 10 * 56 + 55))).toBe('10:30');
  });

  it('queda en el mismo día aunque se toque en el borde', () => {
    const arriba = inicioDesdeY(dia, -5);
    const abajo = inicioDesdeY(dia, 24 * 56 + 30);
    expect([arriba.getDate(), horaTexto(arriba)]).toEqual([30, '00:00']);
    expect([abajo.getDate(), horaTexto(abajo)]).toEqual([30, '23:30']);
  });

  it('sin hora (lista del celular): hoy la próxima media hora, otro día las 9 y un día pasado nada', () => {
    const ahora = new Date(2026, 8, 30, 10, 12);
    expect(horaTexto(horaSugerida(dia, ahora)!)).toBe('10:30');
    expect(horaTexto(horaSugerida(dia, new Date(2026, 8, 30, 10, 40))!)).toBe('11:00');
    const manana = horaSugerida(new Date(2026, 9, 1), ahora)!;
    expect([manana.getDate(), horaTexto(manana)]).toEqual([1, '09:00']);
    expect(horaSugerida(new Date(2026, 8, 29), ahora)).toBeNull();
    // Hoy muy tarde: ya no queda media hora
    expect(horaSugerida(dia, new Date(2026, 8, 30, 23, 45))).toBeNull();
  });

  it('no se agrega en el pasado (con media hora de gracia)', () => {
    const ahora = new Date(2026, 8, 30, 10, 12);
    expect(yaPaso(new Date(2026, 8, 30, 10, 0), ahora)).toBe(false);
    expect(yaPaso(new Date(2026, 8, 30, 9, 30), ahora)).toBe(true);
  });
});

describe('lo que hay en ese lugar (A1)', () => {
  const ev = (id: string, h1: number, h2: number, d = 30): Evento => ({ id, fuente: 'turno', titulo: id, inicio: new Date(2026, 8, d, h1), fin: new Date(2026, 8, d, h2) });
  const eventos = [ev('a', 9, 10), ev('b', 10, 11), ev('c', 10, 12), ev('otro-dia', 10, 11, 1)];
  eventos[2]!.inicio = new Date(2026, 8, 30, 10, 30);
  const tareas: TareaAgenda[] = [
    { id: 't1', title: 'Llamar', due_date: new Date(2026, 8, 30, 18).toISOString(), status: 'pendiente', contact_id: null, lead_id: null },
    { id: 't2', title: 'Otra', due_date: new Date(2026, 9, 1, 18).toISOString(), status: 'pendiente', contact_id: null, lead_id: null },
  ];

  it('con hora: lo que se pisa con esa hora, y el total del día', () => {
    const r = loQueHay(eventos, tareas, new Date(2026, 8, 30, 10, 0), true);
    expect(r.eventos.map((e) => e.id)).toEqual(['b', 'c']);
    expect(r.tareas.map((t) => t.id)).toEqual(['t1']);
    expect(r.totalDelDia).toBe(4);
  });

  it('sin hora: todo el día, en orden', () => {
    expect(loQueHay(eventos, tareas, new Date(2026, 8, 30, 9), false).eventos.map((e) => e.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('qué se puede agregar (A1)', () => {
  const todo = { agenda: 'editar', tareas: 'editar', turnos: 'editar' } as const;
  it('reunión, tarea y turno si la empresa da turnos y el rol puede', () => {
    expect(queSePuedeAgregar({ role: 'owner', accesos: todo, daTurnos: true })).toEqual(['reunion', 'tarea', 'turno']);
    expect(queSePuedeAgregar({ role: 'vendedor', accesos: todo, daTurnos: false })).toEqual(['reunion', 'tarea']);
  });
  it('respeta cada sección del rol y solo lectura no agrega nada', () => {
    expect(queSePuedeAgregar({ role: 'operador', accesos: { agenda: 'ver', tareas: 'editar', turnos: 'ver' }, daTurnos: true })).toEqual(['tarea']);
    expect(queSePuedeAgregar({ role: 'viewer', accesos: todo, daTurnos: true })).toEqual([]);
  });
  it('el turno se llama según el tipo de negocio', () => {
    expect(nombreTurno('servicios')).toBe('Turno');
    expect(nombreTurno('clases')).toBe('Anotar a una clase');
    expect(nombreTurno('gastronomia')).toBe('Reserva');
  });
});
