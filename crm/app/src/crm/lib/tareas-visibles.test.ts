import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { esMiaODeNadie, ofrecerTodoElEquipo, puedeTildar, tareasVisibles } from './tareas-visibles';

const yo = 'lucia';
const tareas = [
  { id: 'de-maxi', assigned_to: 'maxi' },
  { id: 'mia', assigned_to: 'lucia' },
  { id: 'de-nadie', assigned_to: null },
];

describe('A1 · una sola regla de qué tareas se ven', () => {
  it('por defecto, las mías y las de nadie (nunca "Llamar a Sofía" de Maxi)', () => {
    expect(tareasVisibles(tareas, { yo, equipoEntero: false }).map((t) => t.id)).toEqual(['mia', 'de-nadie']);
  });
  it('con "Todo el equipo", todas', () => {
    expect(tareasVisibles(tareas, { yo, equipoEntero: true })).toHaveLength(3);
  });
  it('"Todo el equipo" solo si le llega lo del equipo y hay más de una persona', () => {
    expect(ofrecerTodoElEquipo({ veEquipo: true, personas: 2 })).toBe(true);
    expect(ofrecerTodoElEquipo({ veEquipo: true, personas: 1 })).toBe(false);
    expect(ofrecerTodoElEquipo({ veEquipo: false, personas: 5 })).toBe(false);
  });
  it('Tareas, la Agenda y la campana usan la misma función (no cada una su filtro)', () => {
    const leer = (r: string) => readFileSync(new URL(r, import.meta.url), 'utf8');
    expect(leer('../pages/tareas/page.tsx')).toContain('tareasVisibles(');
    expect(leer('../pages/agenda/page.tsx')).toContain('tareasVisibles(');
    expect(leer('./alertas-store.ts')).toContain('esMiaODeNadie(');
  });
});

describe('A2 · nadie tilda lo ajeno sin querer', () => {
  it('una vendedora tilda las suyas y las de nadie, no las del dueño', () => {
    expect(puedeTildar({ assigned_to: 'maxi' }, { yo, gestion: false })).toBe(false);
    expect(puedeTildar({ assigned_to: 'lucia' }, { yo, gestion: false })).toBe(true);
    expect(puedeTildar({ assigned_to: null }, { yo, gestion: false })).toBe(true);
  });
  it('el dueño y administración, cualquiera', () => {
    expect(puedeTildar({ assigned_to: 'lucia' }, { yo: 'maxi', gestion: true })).toBe(true);
  });
  it('sin saber quién soy, cuenta como mía (la API decide)', () => {
    expect(esMiaODeNadie({ assigned_to: 'maxi' }, null)).toBe(true);
  });
  it('la Agenda ya no cierra una tarea con un toque: la abre, y la casilla tilda con Deshacer', () => {
    const agenda = readFileSync(new URL('../pages/agenda/page.tsx', import.meta.url), 'utf8');
    expect(agenda).not.toContain('alternarTarea');
    expect(agenda).toContain('onTarea={abrirTarea}');
    expect(readFileSync(new URL('./tildar-tarea.ts', import.meta.url), 'utf8')).toContain("label: 'Deshacer'");
  });
});
