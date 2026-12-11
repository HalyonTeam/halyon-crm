// Tanda 12 (V7, A25): la tarjeta del embudo no repite debajo lo que ya dice el
// título, el responsable vacío dice "Sin asignar" y "Tu página" lleva a Horarios.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { esContactoNuevo, quienDeLaTarjeta } from './tarjeta';

describe('V7 · quién es, debajo del título', () => {
  it('no repite el nombre que ya está en el título', () => {
    expect(quienDeLaTarjeta({ title: 'Consulta de Sofía Pérez', contact: { name: 'Sofía Pérez' } })).toBe('');
    expect(quienDeLaTarjeta({ title: 'consulta de sofía pérez', contact: { name: 'Sofía Pérez', company: 'Pelu Sol' } })).toBe('Pelu Sol');
  });

  it('con un título distinto muestra el contacto y su negocio', () => {
    expect(quienDeLaTarjeta({ title: 'Página web', company: 'Pelu Sol', contact: { name: 'Sofía Pérez', company: 'Otra' } })).toBe('Sofía Pérez · Pelu Sol');
    expect(quienDeLaTarjeta({ title: 'Página web', contact: { name: 'Pelu Sol', company: 'Pelu Sol' } })).toBe('Pelu Sol');
  });
});

// Tanda 12 (V7 y A25): textos que se leen en el código de la pantalla.
const fuente = (ruta: string) => readFileSync(fileURLToPath(new URL(ruta, import.meta.url)), 'utf8');

describe('V7 · el responsable vacío dice "Sin asignar"', () => {
  it('la ficha de la oportunidad no dice "Nadie"', () => {
    expect(fuente('./ficha.tsx')).not.toMatch(/vacio="Nadie"/);
    expect(fuente('./ficha.tsx')).toMatch(/etiqueta="Responsable"\s+vacio="Sin asignar"/);
  });
});

describe('A25 · "Tu página" lleva directo a los horarios', () => {
  it('ya no manda a buscarlos "más abajo"', () => {
    const t = fuente('../ajustes/turnos-pagina.tsx');
    expect(t).not.toMatch(/Horarios de atención \(más abajo\)/);
    expect(t).toMatch(/to="\/crm\/ajustes\?seccion=empresa&pestana=horarios"/);
  });
});

describe('consulta nueva de Instagram o WhatsApp (14/10)', () => {
  it('muestra el usuario de Instagram o el teléfono, sin repetir lo del título', () => {
    expect(quienDeLaTarjeta({ title: 'Consulta por Instagram · Branko Marascio', channel: 'instagram', contact: { name: 'Branko Marascio', instagram: 'bmarascio_omint' } })).toBe('@bmarascio_omint');
    expect(quienDeLaTarjeta({ title: 'Consulta por WhatsApp · +12066409886', channel: 'whatsapp', contact: { name: '+12066409886', phone: '+12066409886' } })).toBe('');
    expect(quienDeLaTarjeta({ title: 'Consulta por WhatsApp · Ana', channel: 'whatsapp', contact: { name: 'Ana', phone: '+5492494000000' } })).toBe('+5492494000000');
  });
  it('contacto nuevo: el contacto se creó con la oportunidad', () => {
    expect(esContactoNuevo({ created_at: '2026-10-14T20:21:26Z', contact: { created_at: '2026-10-14T20:21:20Z' } })).toBe(true);
    expect(esContactoNuevo({ created_at: '2026-10-14T20:21:26Z', contact: { created_at: '2026-09-01T10:00:00Z' } })).toBe(false);
    expect(esContactoNuevo({ created_at: '2026-10-14T20:21:26Z', contact: null })).toBe(false);
  });
});
