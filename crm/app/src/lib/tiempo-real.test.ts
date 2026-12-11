import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/crm-api', () => ({ abrirCanalDeEventos: vi.fn() }));
import { alCambiar, leerBloque, repartir, respaldo } from './tiempo-real';

describe('CV-30 · tiempo real en la app', () => {
  it('lee los bloques del canal', () => {
    expect(leerBloque('event: cambio\ndata: {"que":"charlas"}')).toEqual({ evento: 'cambio', datos: { que: 'charlas' } });
    expect(leerBloque(': sigo')).toBeNull();
    expect(leerBloque('event: x\ndata: no-es-json')).toBeNull();
  });

  it('cada parte se entera solo de lo suyo (y de "todo")', () => {
    const charlas = vi.fn();
    const turnos = vi.fn();
    const fuera1 = alCambiar(['charlas'], charlas);
    const fuera2 = alCambiar(['turnos', 'avisos'], turnos);
    repartir('charlas');
    expect(charlas).toHaveBeenCalledTimes(1);
    expect(turnos).not.toHaveBeenCalled();
    repartir('avisos');
    expect(turnos).toHaveBeenCalledTimes(1);
    repartir('todo');
    expect(charlas).toHaveBeenCalledTimes(2);
    expect(turnos).toHaveBeenCalledTimes(2);
    fuera1();
    fuera2();
    repartir('todo');
    expect(charlas).toHaveBeenCalledTimes(2);
  });

  it('sin canal, las consultas de respaldo van siempre', () => {
    const toca = respaldo(4);
    expect([toca(), toca(), toca()]).toEqual([true, true, true]);
  });
});
