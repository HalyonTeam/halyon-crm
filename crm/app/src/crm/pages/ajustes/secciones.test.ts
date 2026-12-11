// CF1: Roles vive adentro de "Equipo y permisos"; la dirección vieja lleva a la nueva.
import { describe, expect, it } from 'vitest';
import { idDeSeccion, pestanaEquipo, redireccionRoles } from './secciones';

describe('Equipo y permisos (CF1)', () => {
  it('la dirección vieja de Roles (y la de Permisos) lleva a la pestaña de roles', () => {
    expect(redireccionRoles('roles')).toBe('/crm/ajustes?seccion=equipo&pestana=roles');
    expect(redireccionRoles('permisos')).toBe('/crm/ajustes?seccion=equipo&pestana=roles');
    expect(idDeSeccion('roles')).toBe('equipo');
  });

  it('las demás secciones no se redirigen y los nombres viejos siguen andando', () => {
    expect(redireccionRoles('equipo')).toBeNull();
    expect(redireccionRoles(null)).toBeNull();
    expect(idDeSeccion('equipo')).toBe('equipo');
    expect(idDeSeccion('integraciones')).toBe('conexiones');
    expect(idDeSeccion('bot')).toBe('automatizaciones');
    expect(idDeSeccion(null)).toBeNull();
  });

  it('sin pestaña, abre Personas', () => {
    expect(pestanaEquipo(null)).toBe('personas');
    expect(pestanaEquipo('cualquiera')).toBe('personas');
    expect(pestanaEquipo('roles')).toBe('roles');
  });
});

describe('Laboratorio de Pipo (Bloque 16)', () => {
  it('tiene su sección y las direcciones viejas siguen andando', () => {
    expect(idDeSeccion('laboratorio')).toBe('laboratorio');
    expect(idDeSeccion('laboratorio-pipo')).toBe('laboratorio');
    expect(idDeSeccion('practicar')).toBe('laboratorio');
    // Automatizaciones (y sus nombres viejos) siguen abriendo lo de prender y apagar
    expect(idDeSeccion('automatizaciones')).toBe('automatizaciones');
    expect(idDeSeccion('ia')).toBe('automatizaciones');
  });
});
