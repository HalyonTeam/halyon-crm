// P2 (Bloque 17): el inicio de Pipo según la pantalla.
import { describe, expect, it } from 'vitest';
import type { Accesos } from '@/lib/crm-api';
import { inicioDePantalla, QUE_PODES } from './pipo-inicio-pantalla';

const TODO: Accesos = { charlas: 'editar', contactos: 'editar', embudo: 'editar', proyectos: 'editar', agenda: 'editar', tareas: 'editar', turnos: 'editar' };
const ventas = { empresa: { plantillas: ['ventas'] }, accesos: TODO, gestion: false };

describe('Pipo según la pantalla (inicio)', () => {
  it('en Hoy va el inicio de siempre', () => {
    expect(inicioDePantalla('hoy', ventas)).toBeNull();
    expect(inicioDePantalla('general', ventas)).toBeNull();
  });

  it('Chats con una charla abierta: contestar, lo que falta, resumen y ponerse al día', () => {
    const i = inicioDePantalla('chats', { ...ventas, charla: { nombre: 'Carla', canal: 'whatsapp' } })!;
    expect(i.texto).toMatch(/charla con Carla/);
    expect(i.rapidas.map((r) => r.id)).toEqual(['contestar', 'falta', 'resumen']);
    expect(i.sugerencias[i.sugerencias.length - 1]).toBe(QUE_PODES);
    expect(i.sugerencias).toContain('Poné el próximo paso');
  });

  it('con Chats solo para mirar no ofrece contestar', () => {
    const i = inicioDePantalla('chats', { ...ventas, accesos: { ...TODO, charlas: 'ver' }, charla: { nombre: 'Carla', canal: 'whatsapp' } })!;
    expect(i.rapidas.map((r) => r.id)).not.toContain('contestar');
  });

  it('Correo: resumir el hilo y proponer la respuesta del mail', () => {
    const i = inicioDePantalla('correo', { ...ventas, charla: { nombre: 'Carla', canal: 'email' } })!;
    expect(i.rapidas.map((r) => r.texto)).toEqual(['Resumime el hilo', 'Proponé la respuesta del mail']);
  });

  it('Embudo: cómo viene y qué está trabado; sin Embudo, el de siempre', () => {
    const i = inicioDePantalla('embudo', ventas)!;
    expect(i.sugerencias[0]).toBe('¿Cómo viene el embudo?');
    expect(inicioDePantalla('embudo', { ...ventas, accesos: { ...TODO, embudo: 'no' } })).toBeNull();
  });

  it('Turnos según el tipo; Reportes solo para dueños', () => {
    const clases = inicioDePantalla('turnos', { empresa: { plantillas: ['turnos'], tipo: 'clases' as const }, accesos: TODO, gestion: true })!;
    expect(clases.texto).toMatch(/clases/);
    expect(clases.sugerencias).toContain('¿En qué clases queda lugar esta semana?');
    expect(inicioDePantalla('reportes', ventas)).toBeNull();
    expect(inicioDePantalla('reportes', { ...ventas, gestion: true })!.sugerencias[0]).toMatch(/Explicame los números/);
  });

  it('Productos y Propiedades hablan de "✨ Escribir con Pipo"', () => {
    expect(inicioDePantalla('productos', ventas)!.texto).toMatch(/Escribir con Pipo/);
    expect(inicioDePantalla('propiedades', { empresa: { plantillas: ['inmobiliaria'] }, accesos: TODO, gestion: true })!.texto).toMatch(/Escribir con Pipo/);
    expect(inicioDePantalla('propiedades', ventas)).toBeNull();
  });
});
