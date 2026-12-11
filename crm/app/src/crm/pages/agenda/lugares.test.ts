// CV-169: las tarjetas que se pisan van en cascada (o lado a lado si empiezan juntas).
import { describe, expect, it } from 'vitest';
import { acomodar, HORA_PX, lugaresDelDia, masDelDia, type Evento } from './eventos';

const ev = (id: string, desde: string, hasta: string): Evento => ({ id, fuente: 'reunion', titulo: id, inicio: new Date(`2026-10-10T${desde}:00`), fin: new Date(`2026-10-10T${hasta}:00`) });
const yDe = (m: number) => (m / 60) * HORA_PX;

describe('lugaresDelDia', () => {
  it('dos que se pisan y empiezan distinto: a todo el ancho, una debajo de la otra', () => {
    const l = lugaresDelDia(acomodar([ev('a', '10:00', '10:45'), ev('b', '10:30', '12:00')]), yDe);
    const a = l.get('a')!;
    const b = l.get('b')!;
    expect(a.cols).toBe(1);
    expect(b.cols).toBe(1);
    expect(b.top).toBeGreaterThanOrEqual(a.top + a.alto);
    expect(a.alto).toBeGreaterThanOrEqual(44);
  });
  it('dos que empiezan a la misma hora: lado a lado', () => {
    const l = lugaresDelDia(acomodar([ev('a', '10:00', '11:00'), ev('b', '10:00', '10:30')]), yDe);
    expect(l.get('a')!.cols).toBe(2);
    expect(l.get('b')!.cols).toBe(2);
  });
  it('una sola: su hora y su largo', () => {
    const l = lugaresDelDia(acomodar([ev('a', '15:00', '16:30')]), yDe);
    expect(l.get('a')!.top).toBe(15 * HORA_PX);
    expect(l.get('a')!.alto).toBe(1.5 * HORA_PX - 2);
  });
  it('muchas a la vez en un día angosto: entran las que caben y las demás van en un "+N"', () => {
    const dia = acomodar(['a', 'b', 'c', 'd'].map((id) => ev(id, '10:00', '11:00')));
    const l = lugaresDelDia(dia, yDe, HORA_PX, 44, 150);
    const visibles = ['a', 'b', 'c', 'd'].filter((id) => !l.get(id)!.oculto);
    expect(visibles).toHaveLength(1);
    expect(l.get(visibles[0]!)!.conMas).toBe(true);
    const mas = masDelDia(dia, l);
    expect(mas).toHaveLength(1);
    expect(mas[0]!.ids).toHaveLength(3);
  });
  it('si caben, van todas lado a lado y sin "+N"', () => {
    const dia = acomodar(['a', 'b', 'c'].map((id) => ev(id, '10:00', '11:00')));
    const l = lugaresDelDia(dia, yDe, HORA_PX, 44, 320);
    expect(['a', 'b', 'c'].every((id) => !l.get(id)!.oculto)).toBe(true);
    expect(masDelDia(dia, l)).toHaveLength(0);
  });
  it('la que tiene lugar al lado se estira', () => {
    // a y b empiezan juntas; c empieza cuando b termina y queda sola en su columna
    const dia = acomodar([ev('a', '10:00', '12:00'), ev('b', '10:00', '10:30'), ev('c', '11:00', '11:30'), ev('x', '10:00', '10:30')]);
    const l = lugaresDelDia(dia, yDe, HORA_PX, 44, 600);
    const c = l.get('c')!;
    expect(c.col + c.span).toBe(c.cols);
  });
});
