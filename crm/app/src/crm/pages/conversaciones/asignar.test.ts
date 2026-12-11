// C3: arriba de la charla, "Asignar a…" con "A mí" primero, igual que el menú
// del botón derecho de la lista (las dos usan esta misma lista).
import { describe, expect, it } from 'vitest';
import type { MiembroCorto } from '@/lib/crm-api';
import { asignadaA, opcionesAsignar } from './util';

const equipo: MiembroCorto[] = [
  { id: 'm-zoe', name: 'Zoe', email: 'zoe@x.test', role: 'vendedor' },
  { id: 'm-yo', name: 'Maxi', email: 'maxi@x.test', role: 'owner' },
  { id: 'm-ana', name: null, email: 'ana@x.test', role: 'vendedor' },
];

describe('Asignar a… (C3)', () => {
  it('"A mí" va primero, después el resto por nombre y al final "Sin asignar"', () => {
    const o = opcionesAsignar(equipo, 'm-yo', null);
    expect(o.map((x) => x.nombre)).toEqual(['A mí', 'ana@x.test', 'Zoe', 'Sin asignar']);
    expect(o[0]!.id).toBe('m-yo');
    expect(o[o.length - 1]).toEqual({ id: null, nombre: 'Sin asignar', actual: true });
  });

  it('marca a quién la tiene', () => {
    const o = opcionesAsignar(equipo, 'm-yo', 'm-zoe');
    expect(o.filter((x) => x.actual).map((x) => x.nombre)).toEqual(['Zoe']);
    expect(asignadaA(equipo, 'm-yo', 'm-zoe')).toBe('Zoe');
    expect(asignadaA(equipo, 'm-yo', 'm-yo')).toBe('vos');
    expect(asignadaA(equipo, 'm-yo', null)).toBeNull();
  });

  it('sin saber quién soy, no ofrece "A mí"', () => {
    expect(opcionesAsignar(equipo, null, null)[0]!.nombre).toBe('ana@x.test');
  });
});
