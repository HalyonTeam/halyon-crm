// CV-75: Pipo con movimiento. Que cada navegador reciba el video que muestra
// transparente, que los archivos no pesen de más y que la pantalla final del
// primer ingreso sea Pipo con el saludo (sin las tarjetas de antes).
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { elegirFormatoPipo, equipoLimitado, esIphoneOIpad } from './pipo-animado';

const todo = () => 'probably';
const nada = () => '';
const soloWebm = (t: string) => (t.startsWith('video/webm') ? 'probably' : '');

describe('elegirFormatoPipo', () => {
  it('Safari y el iPhone: HEVC (.mov), aunque también reproduzcan WebM', () => {
    expect(elegirFormatoPipo('Apple Computer, Inc.', todo)).toBe('mov');
  });
  it('un Safari viejo sin HEVC: imagen quieta (el WebM saldría con fondo negro)', () => {
    expect(elegirFormatoPipo('Apple Computer, Inc.', soloWebm)).toBeNull();
  });
  it('Chrome (también en la Mac, que reproduce HEVC sin transparencia): WebM', () => {
    expect(elegirFormatoPipo('Google Inc.', todo)).toBe('webm');
  });
  it('Firefox (vendor vacío): WebM', () => {
    expect(elegirFormatoPipo('', soloWebm)).toBe('webm');
  });
  it('sin video compatible: imagen quieta', () => {
    expect(elegirFormatoPipo('Google Inc.', nada)).toBeNull();
  });
});

describe('equipoLimitado (CV-151)', () => {
  it('Chrome en una compu vieja (2 GB o 2 núcleos): Pipo quieto', () => {
    expect(equipoLimitado(2, 8)).toBe(true);
    expect(equipoLimitado(8, 2)).toBe(true);
  });
  it('Chrome en una compu normal: con movimiento', () => {
    expect(equipoLimitado(8, 8)).toBe(false);
    expect(equipoLimitado(4, 4)).toBe(false);
  });
  it('Safari y Firefox (no dan la memoria): con movimiento aunque digan pocos núcleos', () => {
    expect(equipoLimitado(undefined, 2)).toBe(false);
  });
});

describe('archivos de Pipo', () => {
  const kb = (f: string) => statSync(fileURLToPath(new URL(`../../../public/pipo/${f}`, import.meta.url))).size / 1024;
  it('el grande (login, primer ingreso) pesa menos de 400 KB por formato', () => {
    for (const f of ['pipo-512.webm', 'pipo-512.mov']) expect(kb(f)).toBeLessThan(400);
    expect(kb('pipo-512.webp')).toBeLessThan(40);
  });
  it('el chico (dentro del CRM) pesa menos de 150 KB por formato', () => {
    for (const f of ['pipo-192.webm', 'pipo-192.mov']) expect(kb(f)).toBeLessThan(150);
    for (const f of ['pipo-192.webp', 'pipo-160.webp', 'pipo-64.webp', 'pipo-sin-ojos.webp']) expect(kb(f)).toBeLessThan(15);
  });
  it('cada gesto pesa menos de 200 KB por formato', () => {
    for (const g of ['saluda', 'senala', 'se-senala', 'da-el-ok']) for (const ext of ['webm', 'mov']) expect(kb(`gesto-${g}.${ext}`)).toBeLessThan(200);
  });
});

describe('pantalla final del primer ingreso', () => {
  const fuente = readFileSync(fileURLToPath(new URL('../../crm/components/primer-ingreso.tsx', import.meta.url)), 'utf8');
  it('Pipo dando el OK (CV-109), el saludo y el botón, sin las tarjetas de antes', () => {
    expect(fuente).toContain('<PipoAnimado variante="grande" gesto="da-el-ok"');
    expect(fuente).toContain('ya está funcionando');
    expect(fuente).toContain('Y si necesitás algo, preguntame.');
    expect(fuente).not.toContain('data-listo-avisos');
    expect(fuente).not.toContain('data-listo-agente');
  });
});

describe('12/10: en el iPhone y el iPad, Pipo queda quieto (el video mostraba un recuadro blanco)', () => {
  it('no elige video en el iPhone', () => {
    expect(elegirFormatoPipo('Apple Computer, Inc.', () => 'probably', { iphone: true })).toBeNull();
    expect(elegirFormatoPipo('Apple Computer, Inc.', () => 'probably')).toBe('mov');
  });
  it('reconoce el iPhone y el iPad (que dice ser una Mac con pantalla táctil)', () => {
    expect(esIphoneOIpad('Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)', 'iPhone', 5)).toBe(true);
    expect(esIphoneOIpad('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5)).toBe(true);
    expect(esIphoneOIpad('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0)).toBe(false);
  });
});
