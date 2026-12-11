import { describe, expect, it } from 'vitest';
import { destinosDesde, ETAPAS_VENTAS, SEMAFORO } from './embudo';

const ids = (xs: { id: string }[]) => xs.map((e) => e.id);

describe('mover desde la tarjeta (P29)', () => {
  it('ofrece primero la etapa que sigue y después las demás', () => {
    const d = destinosDesde('contactado', ETAPAS_VENTAS);
    expect(d.siguiente?.id).toBe('interesado');
    expect(ids(d.abiertas)).toEqual([
      'nuevo',
      'reunion',
      'seguimiento',
      'propuesta',
    ]);
    expect(ids(d.cierres)).toEqual(['ganado', 'descartado']);
  });

  it('en la última etapa abierta lo que sigue es cerrar', () => {
    const d = destinosDesde('propuesta', ETAPAS_VENTAS);
    expect(d.siguiente).toBeNull();
    expect(ids(d.cierres)).toEqual(['ganado', 'descartado']);
  });

  it('una cerrada se puede reabrir en cualquier etapa abierta', () => {
    const d = destinosDesde('descartado', ETAPAS_VENTAS);
    expect(d.siguiente).toBeNull();
    expect(d.abiertas).toHaveLength(6);
    expect(ids(d.cierres)).toEqual(['ganado']);
  });
});

describe('semáforo con significado (EXP-13)', () => {
  it('cada color dice qué quiere decir', () => {
    expect(SEMAFORO.verde.corto).toBe('Con interés');
    expect(SEMAFORO.amarillo.corto).toBe('Más adelante');
    expect(SEMAFORO.rojo.corto).toBe('No encaja');
  });
});
