import { describe, expect, it } from 'vitest';
import { notaDeAsistencia, numerosDeHoy, tarjetaDeTareas } from './numeros';

describe('A3 · la tarjeta de tareas de Hoy', () => {
  it('con atrasadas no dice "para hoy": dice pendientes y el número es atrasadas + de hoy', () => {
    const c = tarjetaDeTareas({ vencidas: 2, hoy: 0 });
    expect(c.titulo).toBe('Tareas pendientes');
    expect(c.valor).toBe(2);
    expect(c.atrasadas + c.paraHoy).toBe(c.valor);
  });
  it('sin atrasadas, "Tareas para hoy" con las de hoy', () => {
    expect(tarjetaDeTareas({ vencidas: 0, hoy: 3 })).toEqual({ titulo: 'Tareas para hoy', valor: 3, atrasadas: 0, paraHoy: 3 });
  });
  it('el número grande siempre es la suma de la leyenda', () => {
    for (const [vencidas, hoy] of [[0, 0], [1, 4], [5, 0], [0, 7]]) {
      const c = tarjetaDeTareas({ vencidas, hoy });
      expect(c.valor).toBe(c.atrasadas + c.paraHoy);
    }
  });
});

describe('T2 · "Vinieron todos" solo si no queda nada sin marcar', () => {
  it('con 65 sin marcar no dice "Vinieron todos"', () => {
    expect(notaDeAsistencia({ turnos_semana: 80, no_vinieron_semana: 0, sin_marcar_semana: 65 })).toEqual({ texto: '65 sin marcar', tono: 'ambar' });
  });
  it('con faltas y sin marcar, las dos cosas (en rojo)', () => {
    expect(notaDeAsistencia({ turnos_semana: 82, no_vinieron_semana: 1, sin_marcar_semana: 81 })).toEqual({ texto: '1 no vino · 81 sin marcar', tono: 'rojo' });
  });
  it('todos marcados y nadie faltó: "Vinieron todos"', () => {
    expect(notaDeAsistencia({ turnos_semana: 10, no_vinieron_semana: 0, sin_marcar_semana: 0 })).toEqual({ texto: 'Vinieron todos', tono: 'verde' });
    expect(notaDeAsistencia({ turnos_semana: 0 }).texto).toBeUndefined();
  });
});

describe('CV-144 · los cuatro números de arriba de Hoy', () => {
  const base = { esperan: [{ id: 'a' }, { id: 'b' }], tareas: { vencidas: [1], hoy: [] }, oportunidades: { sin_paso: [{ id: '1' }, { id: '2' }], quietas: [{ id: '3' }], atrasadas: [{ id: '2' }, { id: '4' }] }, turnos: { hoy: [{ status: 'confirmed' }, { status: 'cancelled' }], por_confirmar: 0 } };
  it('ventas: esperan, vencidas, para hoy y sin seguimiento, siempre cuatro', () => {
    const r = numerosDeHoy(base, { rubro: 'ventas', linkEsperan: '/crm/chats' });
    expect(r.map((x) => [x.id, x.valor, x.tono])).toEqual([
      ['esperan', 2, 'rojo'],
      ['vencidas', 1, 'rojo'],
      ['para-hoy', 0, 'gris'],
      ['seguimiento', 3, 'ambar'],
    ]);
  });
  it('inmobiliaria suma las quietas al seguimiento (sin repetir)', () => {
    expect(numerosDeHoy(base, { rubro: 'inmobiliaria', linkEsperan: '' })[3]!.valor).toBe(4);
  });
  it('turnos: los de hoy sin contar los cancelados, y con 0 queda gris', () => {
    const r = numerosDeHoy(base, { rubro: 'turnos', linkEsperan: '', varios: 'clases' });
    expect(r[0]).toMatchObject({ titulo: 'Clases de hoy', valor: 1 });
    expect(r[1]).toMatchObject({ id: 'confirmar', valor: 0, tono: 'gris', nota: 'todo confirmado' });
  });
});

describe('Hoy con Pedidos (12/10): los pedidos siempre a la vista', () => {
  const base = { esperan: [{ id: 'a' }], tareas: { vencidas: [1], hoy: [] }, oportunidades: { sin_paso: [], quietas: [], atrasadas: [] }, turnos: { hoy: [{ status: 'confirmed' }], por_confirmar: 2 } };
  it('un comercio: pedidos en curso, por confirmar, esperan y vencidas', () => {
    const r = numerosDeHoy({ ...base, pedidos: { en_curso: 4, cuantos_para_confirmar: 1, atrasados: 1 } }, { rubro: 'ventas', linkEsperan: '' });
    expect(r.map((x) => x.id)).toEqual(['pedidos', 'confirmar', 'esperan', 'vencidas']);
    expect(r[0]).toMatchObject({ valor: 4, nota: '1 atrasado', tono: 'rojo', link: '/crm/pedidos' });
    expect(r[1]).toMatchObject({ valor: 1, nota: 'un pedido espera tu OK', tono: 'ambar' });
  });
  it('un restaurante de reservas con Pedidos: "Por confirmar" junta reservas y pedidos', () => {
    const r = numerosDeHoy({ ...base, pedidos: { en_curso: 0, cuantos_para_confirmar: 3, atrasados: 0 } }, { rubro: 'turnos', linkEsperan: '', uno: 'reserva', varios: 'reservas' });
    expect(r.map((x) => x.id)).toEqual(['hoy', 'pedidos', 'confirmar', 'esperan']);
    expect(r[1]).toMatchObject({ valor: 0, nota: 'nada pendiente', tono: 'gris' });
    expect(r[2]).toMatchObject({ valor: 5, nota: '2 reservas · 3 pedidos', tono: 'ambar' });
  });
  it('sin Pedidos, todo sigue igual', () => {
    expect(numerosDeHoy(base, { rubro: 'turnos', linkEsperan: '', varios: 'reservas' }).map((x) => x.id)).toEqual(['hoy', 'confirmar', 'esperan', 'vencidas']);
  });
});
