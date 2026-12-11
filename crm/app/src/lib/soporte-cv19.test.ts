// CV-19 (Soporte de Halyon) y CV-10 (Chats en el celular).
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cambiarSoporte, soporteActivo, soporteApi } from './crm-api';

const almacen = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const g = globalThis as unknown as { sessionStorage?: ReturnType<typeof almacen>; localStorage?: ReturnType<typeof almacen> };

afterEach(() => {
  delete g.sessionStorage;
  delete g.localStorage;
  vi.unstubAllGlobals();
});

/** fetch de mentira que guarda los encabezados de cada pedido. */
function fetchQueAnota(respuesta: unknown) {
  const pedidos: Array<{ url: string; headers: Record<string, string> }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      pedidos.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      return new Response(JSON.stringify(respuesta), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
  return pedidos;
}

describe('Soporte de Halyon en la app (CV-19)', () => {
  it('recuerda a dónde volver al salir (el panel de soporte o la ficha en Super Admin)', () => {
    g.sessionStorage = almacen();
    cambiarSoporte({ id: 'e1', nombre: 'Luz de Luna', volver: '/soporte' });
    expect(soporteActivo()).toEqual({ id: 'e1', nombre: 'Luz de Luna', volver: '/soporte' });
  });

  it('el panel de soporte habla con la API sin el encabezado de soporte (la API decide quién es)', async () => {
    g.sessionStorage = almacen();
    g.localStorage = almacen();
    cambiarSoporte({ id: 'e1', nombre: 'Luz de Luna', volver: '/soporte' });
    const pedidos = fetchQueAnota({ ok: true, rol: 'soporte', solo_demos: true, empresas: [] });
    await soporteApi.empresas();
    await soporteApi.entrar('e2');
    expect(pedidos.every((p) => !('X-Halyon-Soporte' in p.headers))).toBe(true);
  });
});

describe('Chats en el celular: se mueve solo la lista (CV-10)', () => {
  const css = readFileSync(new URL('../styles/globals.css', import.meta.url), 'utf8');
  const lista = readFileSync(new URL('../crm/pages/conversaciones/lista.tsx', import.meta.url), 'utf8');
  it('la página queda quieta: el armazón mide 100dvh y el documento no scrollea', () => {
    const regla = css.slice(css.indexOf('html.chats-fijo'), css.indexOf('Charla abierta a pantalla completa'));
    // Solo en el celular: en la compu Chats sigue como estaba (6093b4a)
    const media = css.lastIndexOf('@media (max-width: 1023px)', css.indexOf('html.chats-fijo'));
    expect(css.indexOf('html.chats-fijo') - media).toBeLessThan(40);
    expect(regla).toMatch(/overflow: hidden/);
    expect(regla).toMatch(/height: 100dvh/);
    expect(regla).toMatch(/overscroll-behavior: none/);
    expect(regla).toMatch(/safe-area-inset-bottom/);
  });
  it('la lista es lo único que scrollea, con overscroll contain y sin esconder nada al bajar', () => {
    expect(lista).toMatch(/overflow-y-auto overscroll-contain[^"]*" data-charlas/);
    expect(lista).not.toMatch(/sticky top-\[calc\(3\.5rem/);
  });
});
