import { describe, expect, it } from 'vitest';
import { apagarAvisosDeEsteNavegador, claveABytes, comoDesbloquear, estadoAvisos, nombreDispositivo, pasosInstalar, plataformaDe } from './web-app';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

describe('web app y avisos (A5.1, A5.4)', () => {
  it('nombra cada dispositivo como lo reconoce la persona', () => {
    expect(nombreDispositivo(IPHONE)).toBe('Safari en iPhone');
    expect(nombreDispositivo(ANDROID)).toBe('Chrome en Android');
    expect(nombreDispositivo(MAC)).toBe('Chrome en Mac');
  });

  it('en iPhone pide instalar la app antes que el permiso', () => {
    expect(estadoAvisos({ soportado: false, plataforma: 'iphone', instalada: false, permiso: 'no', anotado: false })).toBe('iphone-instalar');
    expect(estadoAvisos({ soportado: true, plataforma: 'iphone', instalada: true, permiso: 'default', anotado: false })).toBe('sin-pedir');
  });

  it('distingue bloqueado, sin pedir, sin anotar y activo', () => {
    const base = { soportado: true, plataforma: plataformaDe(ANDROID), instalada: false, anotado: false } as const;
    expect(estadoAvisos({ ...base, permiso: 'denied' })).toBe('bloqueado');
    expect(estadoAvisos({ ...base, permiso: 'default' })).toBe('sin-pedir');
    expect(estadoAvisos({ ...base, permiso: 'granted' })).toBe('sin-anotar');
    expect(estadoAvisos({ ...base, permiso: 'granted', anotado: true })).toBe('activo');
    expect(estadoAvisos({ ...base, soportado: false, permiso: 'no' })).toBe('no-soportado');
  });

  it('explica cómo instalar y desbloquear en cada lugar', () => {
    expect(pasosInstalar('safari', 'iphone').join(' ')).toMatch(/Agregar a inicio/);
    expect(pasosInstalar('chrome', 'iphone')[0]).toMatch(/Safari/);
    expect(pasosInstalar('chrome', 'android').join(' ')).toMatch(/Instalar app/);
    expect(comoDesbloquear('chrome', 'android').join(' ')).toMatch(/Permitir/);
    expect(comoDesbloquear('safari', 'iphone')[0]).toMatch(/Ajustes/);
  });

  it('convierte la clave pública al formato del navegador', () => {
    const bytes = claveABytes('AQID_-8');
    expect(Array.from(bytes)).toEqual([1, 2, 3, 255, 239]);
  });
});

describe('al cerrar sesión se apagan los avisos de este navegador', () => {
  it('le avisa a la API con la dirección y da de baja el navegador', async () => {
    const pasos: string[] = [];
    const sus = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', unsubscribe: async () => (pasos.push('baja'), true) };
    const r = await apagarAvisosDeEsteNavegador(async (e) => void pasos.push(`api:${e}`), async () => sus);
    expect(r).toBe(true);
    expect(pasos).toEqual(['api:https://fcm.googleapis.com/fcm/send/abc', 'baja']);
  });

  it('si la API falla o tarda, igual se da de baja y la salida sigue', async () => {
    let baja = 0;
    const sus = { endpoint: 'https://x.test/1', unsubscribe: async () => (baja++, true) };
    expect(await apagarAvisosDeEsteNavegador(async () => Promise.reject(new Error('sin internet')), async () => sus)).toBe(true);
    expect(await apagarAvisosDeEsteNavegador(() => new Promise(() => {}), async () => sus, 20)).toBe(true);
    expect(baja).toBe(2);
  });

  it('sin avisos prendidos no hace nada, y un error no corta la salida', async () => {
    let llamadas = 0;
    expect(await apagarAvisosDeEsteNavegador(async () => void llamadas++, async () => null)).toBe(false);
    expect(await apagarAvisosDeEsteNavegador(async () => void llamadas++, async () => Promise.reject(new Error('roto')))).toBe(false);
    expect(llamadas).toBe(0);
  });
});

describe('avisos en el iPhone (ON4, Bloque 18 A)', () => {
  const SAFARI_17 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
  const CHROME_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/129.0 Mobile/15E148 Safari/604.1';
  const SAFARI_16_2 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.2 Mobile/15E148 Safari/604.1';
  const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36';

  it('lee la versión de iOS y sabe desde cuál hay avisos (16.4)', async () => {
    const { versionIOS, iosConAvisos } = await import('./web-app');
    expect(versionIOS(SAFARI_17)).toEqual([17, 5]);
    expect(versionIOS(ANDROID)).toBeNull();
    expect(iosConAvisos(SAFARI_17)).toBe(true);
    expect(iosConAvisos(SAFARI_16_2)).toBe(false);
    expect(iosConAvisos('Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X)')).toBe(true);
    expect(iosConAvisos(ANDROID)).toBe(true);
  });

  it('iPhone sin instalar pide agregarla; con iOS viejo, actualizar; instalada, activar', async () => {
    const { estadoAvisos } = await import('./web-app');
    const base = { soportado: true, plataforma: 'iphone' as const, permiso: 'default' as const, anotado: false };
    expect(estadoAvisos({ ...base, instalada: false })).toBe('iphone-instalar');
    expect(estadoAvisos({ ...base, instalada: false, iosViejo: true })).toBe('iphone-viejo');
    expect(estadoAvisos({ ...base, instalada: true })).toBe('sin-pedir');
  });

  it('la guía: desde Safari son 4 pasos; desde otro navegador, primero pasar a Safari', async () => {
    const { pasosGuiaIphone } = await import('@/crm/components/guia-avisos-iphone');
    const safari = pasosGuiaIphone(SAFARI_17, 'Halyon');
    expect(safari.map((p) => p.titulo)).toEqual(['Tocá Compartir', 'Elegí "Agregar a inicio"', 'Abrí Halyon desde el ícono nuevo', 'Tocá "Activar avisos" y después "Permitir"']);
    const chrome = pasosGuiaIphone(CHROME_IOS, 'Halyon');
    expect(chrome).toHaveLength(5);
    expect(chrome[0].titulo).toBe('Abrí esta página en Safari');
  });
});
