import { describe, expect, it } from 'vitest';
import { deTarea, eventosDeTurnos, juntarLibres, repartirTareas, sumarDias, type TareaAgenda } from './eventos';

const tarea = (id: string, due: Date, status = 'pendiente') => ({ id, title: id, status, due_date: due.toISOString(), contact_id: null, lead_id: null }) as TareaAgenda;

describe('V5 · las tareas en la Agenda', () => {
  const ahora = new Date(2026, 9, 5, 15, 0); // lunes 5/10, 15:00

  it('una tarea con hora va a su hora, no arriba en "todo el día"', () => {
    const r = repartirTareas([tarea('llamar', new Date(2026, 9, 7, 10, 0))], ahora);
    expect(r.conHora.map((t) => t.id)).toEqual(['llamar']);
    expect(r.delDia).toEqual([]);
    const e = deTarea(r.conHora[0]);
    expect(e.fuente).toBe('tarea');
    expect(e.inicio.getHours()).toBe(10);
    expect(e.fin.getTime() - e.inicio.getTime()).toBe(30 * 60_000);
  });

  it('una sin hora va arriba, en el día', () => {
    const r = repartirTareas([tarea('ordenar', new Date(2026, 9, 6, 0, 0))], ahora);
    expect(r.delDia.map((t) => t.id)).toEqual(['ordenar']);
  });

  it('las abiertas de días anteriores van juntas en "atrasadas" (no tres veces en rojo en la semana)', () => {
    const viejas = [1, 1, 1].map((_, i) => tarea(`sofia${i}`, new Date(2026, 9, 1, 10, 0)));
    const r = repartirTareas([...viejas, tarea('hecha', new Date(2026, 9, 1, 10, 0), 'hecho')], ahora);
    expect(r.atrasadas).toHaveLength(3);
    expect(r.conHora.map((t) => t.id)).toEqual(['hecha']);
  });

  it('una de hoy que ya pasó su hora sigue en su hora (se pinta en rojo), no en atrasadas', () => {
    const r = repartirTareas([tarea('hoy10', new Date(2026, 9, 5, 10, 0))], ahora);
    expect(r.conHora).toHaveLength(1);
    expect(r.atrasadas).toHaveLength(0);
  });

  it('en la lista, los días libres seguidos van en un renglón', () => {
    const lunes = new Date(2026, 9, 5);
    const dias = [false, true, true, true, false, true].map((vacio, i) => ({ d: sumarDias(lunes, i), vacio }));
    const r = juntarLibres(dias);
    expect(r.map((x) => (x.libre ? `libre ${x.desde.getDate()}-${x.hasta.getDate()}` : `dia ${x.grupo.d.getDate()}`))).toEqual(['dia 5', 'libre 6-8', 'dia 9', 'libre 10-10']);
  });

  it('T3: un día cerrado no se junta con los libres (dice cerrado, no "Libre")', () => {
    const lunes = new Date(2026, 9, 5);
    const dias = [null, null, 'Los miércoles no abre', null].map((cerrado, i) => ({ d: sumarDias(lunes, i), vacio: true, cerrado }));
    const r = juntarLibres(dias);
    expect(r.map((x) => (x.libre ? `${x.cerrado ?? 'libre'} ${x.desde.getDate()}-${x.hasta.getDate()}` : 'dia'))).toEqual(['libre 5-6', 'Los miércoles no abre 7-7', 'libre 8-8']);
  });
});

describe('C1 · la semana de Clases muestra clases con su cupo', () => {
  const turno = (id: string, cupo: number | null, status = 'confirmed') =>
    ({ id, status, start_at: '2026-10-06T22:00:00.000Z', end_at: '2026-10-06T23:00:00.000Z', a_nombre_de: null, contact: { name: `Alumno ${id}` }, contact_name_snapshot: null, service: { id: 's', name: 'Yoga', cupo }, staff: null }) as unknown as Parameters<typeof eventosDeTurnos>[0][number];
  const clase = { servicio_id: 's', nombre: 'Yoga', color: null, inicio: '2026-10-06T22:00:00.000Z', fin: '2026-10-06T23:00:00.000Z', hora: '19:00', cupo: 12, lugares: 3, turnos: ['a', 'b'], fijos: [{ inscripcion_id: 'f', contact_id: 'c', nombre: 'Fija', plan: null, estado: 'activa' }] } as unknown as NonNullable<Parameters<typeof eventosDeTurnos>[1]>[number];

  it('los anotados se agrupan en su clase ("Yoga · 3 de 12"), no van sueltos', () => {
    const ev = eventosDeTurnos([turno('a', 12), turno('b', 12)], [clase]);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ titulo: 'Yoga', detalle: '3 de 12' });
  });
  it('un turno de a uno (sin cupo) sigue suelto; sin las clases, como antes', () => {
    expect(eventosDeTurnos([turno('a', 12), turno('p', 1)], [clase]).map((e) => e.titulo)).toEqual(['Alumno p', 'Yoga']);
    expect(eventosDeTurnos([turno('a', 12), turno('x', 12, 'cancelled')], null).map((e) => e.titulo)).toEqual(['Alumno a']);
  });
});

describe('M1 · la semana de Reservas dice cada servicio', () => {
  it('"Noche · 2 reservas, 7 personas"', async () => {
    const { textoDelServicio } = await import('./semana-mesas');
    expect(textoDelServicio({ nombre: 'Noche', reservas: 2, personas: 7 })).toBe('Noche · 2 reservas, 7 personas');
    expect(textoDelServicio({ nombre: 'Mediodía', reservas: 1, personas: 1 })).toBe('Mediodía · 1 reserva, 1 persona');
  });
});
