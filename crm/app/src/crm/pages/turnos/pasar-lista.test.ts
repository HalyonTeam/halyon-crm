import { describe, expect, it } from 'vitest';
import type { ApiTurno, FijoEnClase } from '@/lib/crm-api';
import { filasDeLaLista } from './pasar-lista';

const turno = (id: string, status: string, nombre: string) => ({ id, status, contact: { name: nombre } }) as unknown as ApiTurno;

describe('pasar lista (C3)', () => {
  it('junta fijos y anotados, con lo que ya estaba marcado', () => {
    const fijos = [{ inscripcion_id: 'i1', nombre: 'Ana' }] as unknown as FijoEnClase[];
    const filas = filasDeLaLista([turno('t1', 'completed', 'Beto'), turno('t2', 'no_show', 'Caro'), turno('t3', 'confirmed', 'Dani')], fijos);
    expect(filas.map((f) => [f.clave, f.antes])).toEqual([
      ['fijo-i1', null],
      ['t1', 'vino'],
      ['t2', 'no_vino'],
      ['t3', null],
    ]);
  });
});
