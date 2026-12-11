// PP4 (parche): una inmobiliaria nunca ve las etapas de agencia web en la
// propiedad; tiene sus estados propios, que son internos.
import { describe, expect, it } from 'vitest';
import type { ApiWorkspace } from '@/lib/crm-api';
import { ETAPAS_PROYECTO, etapasProyectoDe } from './proyectos';

const ws = (x: Record<string, unknown>) => x as unknown as ApiWorkspace;
const nombres = (w: ApiWorkspace | null) => etapasProyectoDe(w).map((e) => e.nombre);

describe('estados de la propiedad (PP4)', () => {
  it('una inmobiliaria sin etapas propias ve los estados de la propiedad, no los de agencia', () => {
    const n = nombres(ws({ plantilla_principal: 'inmobiliaria' }));
    expect(n).toEqual(['En captación', 'Tasación', 'Publicada', 'Reservada', 'Vendida o alquilada', 'Pausada']);
    expect(n).not.toContain('Juntando material');
  });

  it('si lo guardado son las etapas de agencia, igual ve los de la propiedad', () => {
    const n = nombres(ws({ plantilla_principal: 'inmobiliaria', proyectos: { etapas: ETAPAS_PROYECTO } }));
    expect(n).not.toContain('Diseño');
    expect(n[0]).toBe('En captación');
  });

  it('si la inmobiliaria armó sus propios estados, se respetan', () => {
    const propias = [
      { id: 'captacion', nombre: 'Captando', tipo: 'activa' as const },
      { id: 'vendida', nombre: 'Vendida', tipo: 'terminada' as const },
    ];
    expect(nombres(ws({ plantilla_principal: 'inmobiliaria', proyectos: { etapas: propias } }))).toEqual(['Captando', 'Vendida']);
  });

  it('una agencia (ventas) sigue con las suyas', () => {
    expect(nombres(ws({ plantilla_principal: 'ventas' }))[0]).toBe('Juntando material');
  });
});
