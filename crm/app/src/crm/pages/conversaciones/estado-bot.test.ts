// CV-09 y CV-20: el estado del agente en la charla y el cuadro de las charlas de prueba.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EstadoBot } from '@/lib/crm-api';
import { agenteEnLaCharla, AVISO_RESPONDER_NEGOCIO, avisarAntesDeResponder, cambioDeAgente, conInterruptorDeAgente, tonoEstadoBot } from './estado-bot';
import { modoDeCharlaDePrueba, modoEfectivo, recordarModoDePrueba } from './util';

const estado = (e: EstadoBot['estado'], prendido = true): EstadoBot => ({ estado: e, texto: '', prendido, hasta: null, accion: null });

describe('charla de prueba: el cuadro arranca en "Como el cliente" (CV-20)', () => {
  let guardado: Record<string, string>;
  beforeEach(() => {
    guardado = {};
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => guardado[k] ?? null,
        setItem: (k: string, v: string) => {
          guardado[k] = v;
        },
        removeItem: (k: string) => {
          delete guardado[k];
        },
      },
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  it('por defecto, "Como el cliente"', () => {
    expect(modoDeCharlaDePrueba('charla-1')).toBe('cliente');
  });
  it('se recuerda lo que se eligió a mano, por charla', () => {
    recordarModoDePrueba('charla-1', 'responder');
    recordarModoDePrueba('charla-2', 'nota');
    expect(modoDeCharlaDePrueba('charla-1')).toBe('responder');
    expect(modoDeCharlaDePrueba('charla-2')).toBe('nota');
    expect(modoDeCharlaDePrueba('charla-3')).toBe('cliente');
    recordarModoDePrueba('charla-1', 'cliente');
    expect(modoDeCharlaDePrueba('charla-1')).toBe('cliente');
  });
  it('guarda solo las últimas 50 charlas', () => {
    for (let i = 0; i < 60; i++) recordarModoDePrueba(`c${i}`, 'responder');
    expect(Object.keys(JSON.parse(guardado['halyon:modo-charla-prueba']!))).toHaveLength(50);
    expect(modoDeCharlaDePrueba('c0')).toBe('cliente');
    expect(modoDeCharlaDePrueba('c59')).toBe('responder');
  });
  it('sin localStorage (o con algo roto) arranca igual en "Como el cliente"', () => {
    Reflect.deleteProperty(globalThis, 'localStorage');
    expect(modoDeCharlaDePrueba('x')).toBe('cliente');
    expect(() => recordarModoDePrueba('x', 'nota')).not.toThrow();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => '{roto', setItem: () => {} } });
    expect(modoDeCharlaDePrueba('x')).toBe('cliente');
  });
  it('quien no puede escribir como el cliente (o una cuenta real) sigue en Responder', () => {
    expect(modoEfectivo(modoDeCharlaDePrueba('x'), { comoCliente: false })).toBe('responder');
  });
});

describe('aviso antes de responder como el negocio en una charla de prueba (CV-20)', () => {
  it('se avisa si el agente iba a contestar (o ya estaba callado)', () => {
    expect(avisarAntesDeResponder(estado('responde'))).toBe(true);
    expect(avisarAntesDeResponder(estado('callado'))).toBe(true);
    expect(avisarAntesDeResponder(estado('fuera_de_horario'))).toBe(true);
  });
  it('no se avisa si el agente no está en juego', () => {
    for (const e of ['apagado', 'solo_whatsapp', 'ia_apagada', 'pausado', 'derivada', 'suspendida'] as const) expect(avisarAntesDeResponder(estado(e, e !== 'apagado' && e !== 'solo_whatsapp'))).toBe(false);
    expect(avisarAntesDeResponder(estado('responde', false))).toBe(false);
    expect(avisarAntesDeResponder(null)).toBe(false);
  });
  it('el texto del aviso', () => {
    expect(AVISO_RESPONDER_NEGOCIO).toBe('Esto lo manda el negocio: el agente se va a quedar callado 30 minutos en esta charla. ¿Mandarlo igual?');
  });
});

describe('la línea del estado del agente (CV-09)', () => {
  it('cada estado con su tono', () => {
    expect(tonoEstadoBot('responde')).toBe('bien');
    expect(tonoEstadoBot('callado')).toBe('aviso');
    expect(tonoEstadoBot('fuera_de_horario')).toBe('aviso');
    expect(tonoEstadoBot('derivada')).toBe('aviso');
    expect(tonoEstadoBot('apagado')).toBe('apagado');
    expect(tonoEstadoBot('pausado')).toBe('apagado');
    expect(tonoEstadoBot('solo_whatsapp')).toBe('apagado');
  });
});

describe('A18 · un solo estado del agente en la charla', () => {
  const apagadoEnElNumero = { ...estado('apagado'), prendido: false };
  it('con el agente apagado en el número no hay interruptor prendido (ni en la cabecera ni en el panel)', () => {
    expect(conInterruptorDeAgente('whatsapp', apagadoEnElNumero)).toBe(false);
    expect(conInterruptorDeAgente('whatsapp', null)).toBe(false);
  });
  it('en Instagram y Facebook también (05/10: el agente atiende los mensajes directos); en el mail, no', () => {
    expect(conInterruptorDeAgente('instagram', estado('responde'))).toBe(true);
    expect(conInterruptorDeAgente('facebook', estado('responde'))).toBe(true);
    expect(conInterruptorDeAgente('instagram', apagadoEnElNumero)).toBe(false);
    expect(conInterruptorDeAgente('email', estado('responde'))).toBe(false);
  });
  it('con el agente prendido en el número, sí', () => {
    expect(conInterruptorDeAgente('whatsapp', estado('responde'))).toBe(true);
  });
  it('la cabecera y el panel dicen lo mismo: pausada o pasada al equipo es "no responde"', () => {
    expect(agenteEnLaCharla({ bot_pausado: false, derivada: false })).toBe(true);
    expect(agenteEnLaCharla({ bot_pausado: true, derivada: false })).toBe(false);
    expect(agenteEnLaCharla({ bot_pausado: false, derivada: true })).toBe(false);
  });
  it('prenderlo destraba también la charla pasada al equipo', () => {
    expect(cambioDeAgente(true)).toEqual({ bot_pausado: false, derivada: false });
    expect(cambioDeAgente(false)).toEqual({ bot_pausado: true });
  });
});
