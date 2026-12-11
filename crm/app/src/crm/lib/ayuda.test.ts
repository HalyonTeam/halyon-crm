import { afterEach, describe, expect, it, vi } from 'vitest';
import { linkAyudaPorMail, guiaDePantalla } from './ayuda';

describe('pedir ayuda por mail (P28)', () => {
  it('va al mail de soporte con la empresa y la pantalla', () => {
    const l = linkAyudaPorMail({ empresa: 'Estudio Sol', persona: 'Ana', pantalla: '/crm/turnos' });
    expect(l.startsWith('mailto:soporte@example.com?')).toBe(true);
    const q = new URLSearchParams(l.split('?')[1]);
    expect(q.get('subject')).toBe('Ayuda con Halyon · Estudio Sol');
    expect(q.get('body')).toContain('Pantalla: /crm/turnos');
    expect(q.get('body')).toContain('Quién escribe: Ana');
  });
});

describe('CV-58 · la guía de cada pantalla', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  /** La función con el sitio de ayuda que tenga la instalación (se lee al cargar la marca). */
  async function conSitioDeAyuda(sitio: string) {
    vi.stubEnv('VITE_MARCA_AYUDA', sitio);
    vi.resetModules();
    return (await import('./ayuda')).guiaDePantalla;
  }

  it('sin sitio de ayuda configurado no hay link (el menú no lo muestra)', () => {
    expect(guiaDePantalla('/crm/hoy')).toBe('');
    expect(guiaDePantalla('/crm/reportes')).toBe('');
  });
  it('lleva a la guía que corresponde, según el rubro', async () => {
    const guia = await conSitioDeAyuda('https://ayuda.example.com/');
    expect(guia('/crm/hoy')).toBe('https://ayuda.example.com/general/uso-diario/hoy');
    expect(guia('/crm/chats')).toBe('https://ayuda.example.com/general/uso-diario/chats');
    expect(guia('/crm/turnos', '', 'clases')).toBe('https://ayuda.example.com/rubros/clases');
    expect(guia('/crm/turnos/semana')).toBe('https://ayuda.example.com/rubros/turnos/dia-a-dia');
    expect(guia('/crm/ajustes', '?seccion=equipo')).toBe('https://ayuda.example.com/general/equipo-y-permisos/equipo-y-roles');
    expect(guia('/crm/embudo', '', 'servicios', true)).toBe('https://ayuda.example.com/rubros/inmobiliarias');
  });
  it('si la pantalla no tiene guía, el inicio de la ayuda', async () => {
    const guia = await conSitioDeAyuda('https://ayuda.example.com');
    expect(guia('/crm/reportes')).toBe('https://ayuda.example.com');
  });
});
