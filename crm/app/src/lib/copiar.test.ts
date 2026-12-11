// T7: todo "Copiar link" muestra también el link escrito (seleccionable), y
// si el navegador no deja copiar, lo dice en vez de fallar callado.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: avisos }));
const { copiarTexto } = await import('./copiar');

afterEach(() => {
  vi.unstubAllGlobals();
  avisos.success.mockReset();
  avisos.error.mockReset();
});

describe('copiar un link (T7)', () => {
  it('copia y avisa', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    expect(await copiarTexto('https://x.test/reservar/a', 'Link copiado')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('https://x.test/reservar/a');
    expect(avisos.success).toHaveBeenCalledWith('Link copiado');
  });

  it('si no se puede copiar, avisa que el link está escrito para seleccionarlo', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('no')) } });
    expect(await copiarTexto('https://x.test')).toBe(false);
    expect(avisos.error.mock.calls[0]![0]).toMatch(/tocá el link/);
  });

  // 04/10 (Maxi): en las listas con muchos links el link va escondido, con "Copiar link" a mano (botón o ⋮)
  it('cada pantalla del CRM que copia un link lo muestra escrito o tiene "Copiar link" a la vista', () => {
    const raiz = fileURLToPath(new URL('../crm/', import.meta.url));
    const archivos: string[] = [];
    const recorrer = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) recorrer(join(d, e.name));
        else if (e.name.endsWith('.tsx')) archivos.push(join(d, e.name));
      }
    };
    recorrer(raiz);
    const copianLink = archivos.filter((a) => /writeText\(\s*[\w.!]*(link|Link|url|URL)[\w.!]*\s*\)/.test(readFileSync(a, 'utf8')));
    expect(copianLink.length).toBeGreaterThan(3);
    const sinMostrar = copianLink.filter((a) => !/LinkVisible|data-link-visible|CopiarLink|MenuDelLink/.test(readFileSync(a, 'utf8')));
    expect(sinMostrar).toEqual([]);
  });
});
