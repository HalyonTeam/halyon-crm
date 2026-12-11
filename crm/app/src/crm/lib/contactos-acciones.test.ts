// CT1: el menú de tres puntos de Contactos respeta los permisos del rol.
import { describe, expect, it } from 'vitest';
import { accionesDeContacto, NOMBRE_ACCION, puedeEditarContactos } from './contactos-acciones';

describe('Menú de un contacto (CT1)', () => {
  it('quien puede cambiar Contactos ve Ver rápido, Editar rápido e Ir a la ficha', () => {
    for (const role of ['owner', 'admin', 'vendedor', 'operador'] as const) {
      expect(accionesDeContacto(role, { contactos: 'editar' }).map((a) => NOMBRE_ACCION[a])).toEqual(['Ver rápido', 'Editar rápido', 'Ir a la ficha completa']);
    }
  });

  it('solo lectura no ve "Editar rápido", aunque la sección diga editar', () => {
    expect(accionesDeContacto('viewer', { contactos: 'editar' })).toEqual(['ver', 'ficha']);
    expect(puedeEditarContactos('viewer', { contactos: 'editar' })).toBe(false);
  });

  it('un rol que en Contactos "Solo mira" tampoco edita', () => {
    expect(accionesDeContacto('vendedor', { contactos: 'ver' })).toEqual(['ver', 'ficha']);
    expect(puedeEditarContactos('operador', { contactos: 'no' })).toBe(false);
  });

  it('sin saber el rol todavía, no ofrece editar', () => {
    expect(puedeEditarContactos(null, { contactos: 'editar' })).toBe(false);
  });
});
