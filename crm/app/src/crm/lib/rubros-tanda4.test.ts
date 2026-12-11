// Tanda 4 (05/10): cada rubro, lo suyo. Textos y secciones de ventas que le
// aparecían a una peluquería, a un restaurante o a una inmobiliaria.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { featuresDe } from '@/crm/hooks/use-workspace-features';
import type { ApiWorkspace } from '@/lib/crm-api';
import { ayudaGoogleCalendar, preguntaDesconectarGoogle } from './google-mensajes';
import { ejemploDatosDetectados, ejemploProximoPaso, ejemploTarea, ejemplosPrimerIngreso } from './pipo-rubro';
import { vacioDeReuniones } from './rubro';

const SRC = fileURLToPath(new URL('../..', import.meta.url));
const archivos = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? archivos(p) : /\.tsx?$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });
const dondeDice = (re: RegExp) =>
  archivos(SRC).flatMap((p) =>
    readFileSync(p, 'utf8')
      .split('\n')
      .map((l, i) => (re.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l) ? `${relative(SRC, p)}:${i + 1}` : null))
      .filter((x): x is string => !!x),
  );

const peluqueria = { plantillas: ['turnos'], tipo: 'servicios' as const };
const yoga = { plantillas: ['turnos'], tipo: 'clases' as const };
const resto = { plantillas: ['turnos'], tipo: 'gastronomia' as const };
const inmo = { plantillas: ['inmobiliaria'] };
const ventas = { plantillas: ['ventas'] };

describe('A7 · el ejemplo de las tareas es del rubro', () => {
  it('nadie lee "ejemplos de webs" (ni ventas)', () => {
    expect(dondeDice(/ejemplos de webs/)).toEqual([]);
  });
  it('cada rubro tiene su ejemplo', () => {
    expect(ejemploTarea(peluqueria)).toMatch(/turno/);
    expect(ejemploTarea(yoga)).toMatch(/horario/);
    expect(ejemploTarea(resto)).toMatch(/reserva/);
    expect(ejemploTarea(inmo)).toMatch(/visita/);
    expect(ejemploProximoPaso(inmo)).toMatch(/visita/);
    expect(ejemploProximoPaso(ventas)).not.toMatch(/web/);
  });
});

describe('A22 · Configuración y el login sin textos de ventas', () => {
  it('no dice "citas" ni "tienes"', () => {
    expect(dondeDice(/\bcitas\b|\btienes\b/)).toEqual([]);
  });
  it('Google Calendar no le habla de Meet a un negocio de turnos', () => {
    const turnos = { vende: false, turnos: true, uno: 'turno' };
    expect(ayudaGoogleCalendar(turnos)).not.toMatch(/Meet|reunion/i);
    expect(ayudaGoogleCalendar(turnos)).toMatch(/no se ofrece como turno libre/);
    expect(preguntaDesconectarGoogle(turnos)).not.toMatch(/Meet/);
    expect(ayudaGoogleCalendar({ vende: true, turnos: false, uno: 'turno' })).toMatch(/Meet/);
  });
  it('el login es neutro', () => {
    const login = readFileSync(join(SRC, 'auth/auth-layout.tsx'), 'utf8');
    expect(login).not.toMatch(/tus ventas/);
  });
});

describe('A24 · Automatizaciones según el rubro', () => {
  it('el ejemplo de lo que encuentra Pipo no habla de presupuesto en una peluquería', () => {
    expect(ejemploDatosDetectados(peluqueria)).not.toMatch(/presupuesto|rubro/);
    expect(ejemploDatosDetectados(ventas)).toMatch(/presupuesto/);
  });
});

describe('I1 · la inmobiliaria no tiene Productos', () => {
  it('sin catálogo de tienda; ventas sí', () => {
    expect(featuresDe({ plantillas: ['inmobiliaria'], sales_enabled: true } as unknown as ApiWorkspace).hasProducts).toBe(false);
    expect(featuresDe({ plantillas: ['ventas'] } as unknown as ApiWorkspace).hasProducts).toBe(true);
  });
});

describe('I3 · la ficha de la inmobiliaria dice "Visitas"', () => {
  it('el vacío usa la palabra del rubro', () => {
    expect(vacioDeReuniones({ reunion: 'visita', reuniones: 'Visitas' })).toBe('Sin visitas. Agendá una desde acá.');
    expect(vacioDeReuniones({ reunion: 'reunión', reuniones: 'Reuniones' })).toMatch(/^Sin reuniones\. Agendá una y se invita/);
  });
});

describe('L3 · los ejemplos del primer ingreso son del rubro del alta', () => {
  it('un consultorio de nutrición no lee "Corte de pelo"', () => {
    expect(ejemplosPrimerIngreso({ rubro: 'salud', tipo: 'servicios' }).servicio).toBe('Ej: Primera consulta');
    expect(ejemplosPrimerIngreso({ rubro: 'estetica', tipo: 'servicios' }).servicio).toBe('Ej: Corte de pelo');
    expect(ejemplosPrimerIngreso({ rubro: 'gimnasio', tipo: 'clases' }).servicio).toBe('Ej: Clase de funcional');
  });
  it('sin rubro, uno neutro; y ventas no lee el de la inmobiliaria', () => {
    expect(ejemplosPrimerIngreso({ rubro: null, tipo: 'servicios' }).servicio).not.toMatch(/pelo/);
    expect(ejemplosPrimerIngreso({ rubro: null, tipo: 'ventas' }).descripcion).not.toMatch(/propiedades/);
    expect(ejemplosPrimerIngreso({ rubro: null, tipo: 'ventas', inmobiliaria: true }).descripcion).toMatch(/propiedades/);
  });
});
