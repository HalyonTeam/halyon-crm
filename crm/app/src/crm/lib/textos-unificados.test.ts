// Bloque 17 · textos unificados (crm/ayuda/PENDIENTES.md): los mismos botones
// dicen lo mismo en todas las pantallas, "Vino" es la palabra de toda la app,
// los roles se llaman igual, el plan lleno dice lo mismo que la API y el
// soporte es por mail (el WhatsApp de Halyon no se ofrece como soporte).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { textoPlanLleno } from './ayuda';
import { NOMBRE_ROL, rolDe } from './roles';
import { TEXTOS } from './textos';
import { ESTADO as ESTADO_TURNO } from '@/crm/pages/turnos/util';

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
      .map((l, i) => (re.test(l) ? `${relative(SRC, p)}:${i + 1}` : null))
      .filter((x): x is string => !!x),
  );

describe('textos unificados', () => {
  it('pausar y reactivar el agente, e ir a la ficha, dicen lo mismo en todos lados', () => {
    expect(TEXTOS).toEqual({ pausarBot: 'Pausar el agente', reactivarBot: 'Reactivar el agente', fichaCompleta: 'Ir a la ficha completa' });
    expect(dondeDice(/Pausar el agente acá|La tomo yo \(pausar|Que el agente vuelva a responder|'Ir a la ficha'/)).toEqual([]);
  });

  it('"Vino" en toda la app (no "Atendido")', () => {
    expect(ESTADO_TURNO.completed.nombre).toBe('Vino');
    expect(dondeDice(/['">]Atendid[oa]s?['"<]|Turno atendido|Reserva atendida|visita atendida/)).toEqual([]);
    // Pasada final de la etapa 5: las páginas públicas tampoco dicen "No asistió" (dicen "No viniste" / "No vinieron")
    expect(dondeDice(/No asisti(ó|eron)/)).toEqual([]);
  });

  it('el nombre del producto sale de la marca también en los textos sueltos (ON6)', () => {
    // "Halyon" suelto en un texto que ve el cliente (no en comentarios): va por MARCA.nombreCorto
    expect(dondeDice(/app de Halyon|a Halyon por mail|cuando Halyon los|>\s*Halyon <span|no garantiza que.*Halyon Team|Halyon Team no garantiza/).filter((l) => !l.startsWith('lib/crm-api.ts'))).toEqual([]);
  });

  it('los roles se llaman igual en todas las pantallas', () => {
    expect(NOMBRE_ROL).toEqual({ owner: 'Dueño', admin: 'Administración', vendedor: 'Ventas', operador: 'Operación', viewer: 'Solo lectura' });
    expect(rolDe('vendedor', ['turnos']).nombre).toBe('Recepción');
    expect(rolDe('operador', ['inmobiliaria']).nombre).toBe('Gestión de propiedades');
    expect(rolDe('vendedor', ['turnos', 'ventas']).nombre).toBe('Ventas');
    expect(dondeDice(/'Administrador'|'Operador'/)).toEqual([]);
  });

  it('el plan lleno dice lo mismo que la API', () => {
    expect(textoPlanLleno({ maximo: 1, canal: 'WhatsApp' })).toBe('Tu plan incluye 1 cuenta de WhatsApp y ya está conectada. Para sumar otra, escribinos a soporte@example.com.');
    expect(textoPlanLleno({ maximo: 2, canal: 'Instagram' })).toBe('Tu plan incluye 2 cuentas de Instagram y ya están todas. Para sumar otra, escribinos a soporte@example.com.');
    expect(textoPlanLleno({ maximo: 3, que: 'persona' })).toBe('Tu plan incluye 3 personas y ya están todas. Para sumar más, escribinos a soporte@example.com.');
  });

  it('el WhatsApp de ventas se usa para ventas y para el feedback autorizado de la beta', () => {
    // CV-102: feedback de la beta autorizado por Maxi; el soporte habitual sigue por mail.
    // Copia libre: el número sale de VITE_MARCA_WHATSAPP; ningún link de WhatsApp lleva un número escrito a mano.
    expect(dondeDice(/wa\.me\/\d{8,}/)).toEqual([]);
    expect(dondeDice(/whatsappVentas/).filter((l) => !l.startsWith('auth/registro-cerrado.tsx') && !l.startsWith('lib/marca.ts') && !l.startsWith('components/halyon/feedback-beta.tsx'))).toEqual([]);
  });

  it('sin textos viejos de Configuración', () => {
    expect(dondeDice(/Se cargan en Configuración|Lo habilita el dueño en Equipo\.|dueño en Equipo'/)).toEqual([]);
  });
});
