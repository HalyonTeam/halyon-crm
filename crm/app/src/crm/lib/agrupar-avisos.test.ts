import { describe, expect, it } from 'vitest';
import type { Aviso } from '@/lib/crm-api';
import { agruparAvisos } from './agrupar-avisos';

let n = 0;
const aviso = (tipo: string, titulo: string, extra: Partial<Aviso> = {}): Aviso => ({
  id: `a${++n}`,
  tipo,
  titulo,
  cuerpo: null,
  link: null,
  leida_at: '2030-01-01T12:00:00Z',
  created_at: `2030-01-0${Math.min(9, n)}T12:00:00Z`,
  ...extra,
});

describe('A8 · la campana agrupa los avisos repetidos', () => {
  it('mismo tipo y título van en uno, el más nuevo, con cuántas veces llegó', () => {
    const nuevo = aviso('sistema', 'Se terminó la IA del mes');
    const lista = [nuevo, aviso('reunion', 'Reunión con Carla'), aviso('sistema', 'Se terminó la IA del mes'), aviso('sistema', 'Se terminó la IA del mes')];
    const g = agruparAvisos(lista);
    expect(g).toHaveLength(2);
    expect(g[0]).toMatchObject({ id: nuevo.id, veces: 3 });
    expect(g[1]).toMatchObject({ tipo: 'reunion', veces: 1 });
  });

  it('el mismo título con otro tipo no se junta', () => {
    expect(agruparAvisos([aviso('whatsapp', 'Recepción'), aviso('sistema', 'Recepción')])).toHaveLength(2);
  });

  it('si alguno de los repetidos no se leyó, el grupo queda sin leer', () => {
    const g = agruparAvisos([aviso('plan', 'Tu prueba vence mañana'), aviso('plan', 'Tu prueba vence mañana', { leida_at: null })]);
    expect(g[0]!.leida_at).toBeNull();
  });

  it('sin avisos, nada', () => {
    expect(agruparAvisos([])).toEqual([]);
  });
});
