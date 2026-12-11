import { describe, expect, it } from 'vitest';
import type { CuentaCanal } from '@/lib/crm-api';
import { filtrosActivos, temaVisible } from './filtros';
import { textoPorDonde } from './por-donde';

const cuenta = (id: string, nombre: string, extra: Partial<CuentaCanal> = {}): CuentaCanal => ({ id, canal: 'whatsapp', nombre, clave: `cuenta:${id}`, estado: 'conectada', detalle: null, ultimo_error: null, conectada_at: null, bot: true, bot_tareas: ['Turnos'], ...extra });
const temas = [
  { id: 'turnos' as const, nombre: 'Turnos' },
  { id: 'atencion' as const, nombre: 'Consulta' },
];
const conv = { canal: 'whatsapp' as const, cuenta: 'cuenta:b', tema: 'atencion' as const, bot_pausado: false, derivada: false };

describe('Chats con varios números (BOT3, Bloque 16 bis)', () => {
  it('con un solo número no se muestra nada de más', () => {
    expect(textoPorDonde(conv, [cuenta('b', 'WhatsApp')], temas)).toBeNull();
    expect(temaVisible('turnos', [temas[0]])).toBeNull();
  });

  it('con dos, dice por cuál entró y el tema, sin hablar del agente (A18: su estado va una sola vez)', () => {
    const cuentas = [cuenta('a', 'Turnos Centro'), cuenta('b', 'Recepción', { bot_tareas: ['Atención al cliente'] })];
    expect(textoPorDonde(conv, cuentas, temas)).toEqual({ numero: 'Recepción', detalle: null, tema: 'Consulta' });
    expect(textoPorDonde({ ...conv, cuenta: 'cuenta:a' }, [cuenta('a', 'Turnos Centro', { bot: false }), cuentas[1]], temas)).not.toHaveProperty('bot');
  });

  it('el tema elegido en "Filtros" se ve como chip', () => {
    const chips = filtrosActivos({ filtro: 'abiertas', canal: null, cuenta: 'cuenta:b', tema: 'turnos' }, { canal: () => undefined, cuenta: () => 'Recepción', tema: (t) => temas.find((x) => x.id === t)?.nombre });
    expect(chips).toEqual([
      { clave: 'cuenta', texto: 'Recepción' },
      { clave: 'tema', texto: 'Turnos' },
    ]);
  });
});
