// P2 (Bloque 17): qué pantalla le dice la app a Pipo, y dónde va el botón flotante.
import { describe, expect, it } from 'vitest';
import { pantallaDe } from './pipo-pantallas';

describe('Pipo según la pantalla', () => {
  it('reconoce cada pantalla por la dirección', () => {
    expect(pantallaDe('/crm/hoy')).toBe('hoy');
    expect(pantallaDe('/crm/embudo')).toBe('embudo');
    expect(pantallaDe('/crm/chats')).toBe('chats');
    expect(pantallaDe('/crm/correo')).toBe('correo');
    expect(pantallaDe('/crm/contactos/0b5d7e5e-1234-4abc-8def-0123456789ab')).toBe('contacto');
    expect(pantallaDe('/crm/contactos')).toBe('general');
    expect(pantallaDe('/crm/productos')).toBe('productos');
    expect(pantallaDe('/crm/proyectos')).toBe('propiedades');
    expect(pantallaDe('/crm/turnos')).toBe('turnos');
    expect(pantallaDe('/crm/turnos/fidelidad')).toBe('turnos');
    expect(pantallaDe('/crm/reportes')).toBe('reportes');
    expect(pantallaDe('/crm/ajustes')).toBe('general');
    expect(pantallaDe('/crm/hoyx')).toBe('general');
  });

});
