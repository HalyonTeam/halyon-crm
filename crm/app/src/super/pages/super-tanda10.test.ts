// Tanda 10 · Super Admin: una sola cuenta para cada número y un solo nombre para cada cosa.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { precioDePlan } from '@/lib/crm-api';
import { ACCION, agruparHistorial, nombreDelPlan, textoPersonas } from './comun';
import { textoAlertas } from './empresas';
import { textoClientes } from './inicio';
import { numeroDePedidos, tituloDeRegistro } from './pedidos';

const API = fileURLToPath(new URL('../../../../api/src', import.meta.url));
const archivos = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? archivos(join(dir, n)) : n.endsWith('.js') ? [join(dir, n)] : []));

describe('S1 · clientes', () => {
  it('"9 clientes (1 en prueba)"', () => {
    expect(textoClientes({ activos: 9, en_prueba: 1 })).toBe('9 clientes (1 en prueba)');
    expect(textoClientes({ activos: 1, en_prueba: 0 })).toBe('1 cliente');
  });
});

describe('S2 y S3 · un solo nombre para cada plan', () => {
  it('sin plan dice "Sin plan" (nunca "Gratis") y el nombre sale del catálogo', () => {
    expect(nombreDelPlan(null)).toBe('Sin plan');
    expect(nombreDelPlan({ id: 'a-medida', nombre: 'A medida' })).toBe('Personalizado');
    expect(nombreDelPlan({ id: 'prueba', nombre: 'Prueba' })).toBe('Gratis');
    expect(nombreDelPlan({ id: 'nuevo-plan', nombre: 'Plan nuevo' })).toBe('Plan nuevo');
  });
});

describe('S8 · una sola moneda', () => {
  it('"US$" (no "USD"), "Gratis" si es 0 y "A medida" sin precio', () => {
    expect(precioDePlan({ precio_usd: 25, precio_ars: null })).toBe('US$ 25/mes');
    expect(precioDePlan({ precio_usd: 0, precio_ars: null })).toBe('Gratis');
    expect(precioDePlan({ precio_usd: null, precio_ars: 0 })).toBe('Gratis');
    expect(precioDePlan({ precio_usd: null, precio_ars: null })).toBe('A medida');
  });
});

describe('S4 · Pedidos', () => {
  it('el menú y "Todo" cuentan lo mismo (los registros sin confirmar no suman)', () => {
    expect(numeroDePedidos(2, 3)).toBe(5);
  });
  it('un registro sin negocio se titula con su mail (sin "·" suelto)', () => {
    expect(tituloDeRegistro({ negocio: '', email: 'ana@test.com' })).toBe('ana@test.com');
    expect(tituloDeRegistro({ negocio: 'Barbería Lola', email: 'ana@test.com' })).toBe('Barbería Lola');
  });
});

describe('S5 · Actividad no muestra códigos', () => {
  it('cada acción que la API guarda en la auditoría tiene su texto', () => {
    const acciones = new Set<string>();
    for (const f of archivos(API)) {
      for (const m of readFileSync(f, 'utf8').matchAll(/auditar\(\{[^)]*?accion: '([a-z_]+)'/g)) acciones.add(m[1]!);
    }
    expect(acciones.size).toBeGreaterThan(20);
    const sinTexto = [...acciones].filter((a) => !ACCION[a]);
    expect(sinTexto).toEqual([]);
  });
});

describe('S6, S7 y S10', () => {
  it('S6: las personas como las cuenta el plan, con las invitaciones', () => {
    expect(textoPersonas(2, 1, 5)).toBe('3 de 5 (1 invitación sin aceptar)');
    expect(textoPersonas(2, 0, null)).toBe('2');
  });
  it('S7: los ámbar también se cuentan', () => {
    expect(textoAlertas(0, 6)).toBe('ninguna con problemas · 6 para mirar');
    expect(textoAlertas(2, 0)).toBe('2 con problemas');
  });
  it('S10: el historial no repite lo mismo seguido', () => {
    const e = (id: string, min: number, accion = 'cambio') => ({ id, accion, actor_email: 'maxi@x', created_at: new Date(2026, 9, 5, 10, min).toISOString() });
    const r = agruparHistorial([e('1', 0), e('2', 5), e('3', 9), e('4', 50), e('5', 51, 'archivo')], (a) => a.accion);
    expect(r.map((x) => [x.a.id, x.veces])).toEqual([['1', 3], ['4', 1], ['5', 1]]);
  });
});

describe('14/10 · una vez como soporte es un solo renglón', () => {
  it('entrar, los cambios y salir de la misma persona van juntos, con lo que más cambió', () => {
    const base = Date.parse('2026-10-08T15:00:00Z');
    const e = (accion: string, min: number, que = 'Cambió el plan') => ({ id: `${accion}-${min}`, accion, actor_email: 'maxi@x.com', created_at: new Date(base - min * 60_000).toISOString(), que });
    const lista = [e('soporte_salida', 0), e('soporte_cambio', 5), e('soporte_cambio', 6), e('soporte_cambio', 7, 'Cambió los cobros'), e('soporte_entrada', 10), e('registro', 60 * 24, '')];
    const r = agruparHistorial(lista, (a) => (a.accion === 'soporte_cambio' ? `${a.que}, como soporte` : a.accion));
    expect(r).toHaveLength(2);
    expect(r[0]!.resumen).toBe('Trabajó como soporte: 3 cambios (cambió el plan, cambió los cobros)');
    expect(r[1]!.a.accion).toBe('registro');
  });
});
