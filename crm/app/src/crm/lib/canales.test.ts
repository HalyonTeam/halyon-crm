// FB-G8: la app saca los canales del catálogo. Un canal de mentira sumado al
// catálogo aparece en las listas y en cómo se nombra una charla sin contacto.
import { describe, expect, it } from 'vitest';
import { nombreCharla } from '@/crm/pages/conversaciones/util';
import { _sumarCanal, admite, canalDeRef, canalesConComentarios, canalesConectables, canalesDeChat, nombreCanal } from './canales';

describe('catálogo de canales de la app (FB-G8)', () => {
  it('trae WhatsApp, Instagram y Facebook para Chats y Canales; el mail aparte', () => {
    expect(canalesDeChat().map((c) => c.id)).toEqual(['whatsapp', 'instagram', 'facebook']);
    expect(canalesConectables().map((c) => c.id)).toEqual(['whatsapp', 'instagram', 'facebook']);
    expect(canalesConComentarios().map((c) => c.id)).toEqual(['instagram', 'facebook']);
    expect(admite('whatsapp', 'plantillas')).toBe(true);
    expect(nombreCanal('email')).toBe('Mail');
  });

  it('una charla de Facebook sin nombre dice "Alguien en Facebook"', () => {
    expect(nombreCharla({ contact: null, contacto_ref: 'fb:123', canal: 'facebook', nombre_sugerido: null })).toBe('Alguien en Facebook');
  });

  it('un canal nuevo (de mentira) aparece con solo sumarlo al catálogo', () => {
    const sacar = _sumarCanal({ id: 'tiktok', nombre: 'TikTok', prefijo: 'tt:', comentarios: true });
    try {
      expect(canalesDeChat().map((c) => c.id)).toContain('tiktok');
      expect(canalesConComentarios().map((c) => c.id)).toContain('tiktok');
      expect(canalDeRef('tt:9')?.nombre).toBe('TikTok');
      expect(nombreCharla({ contact: null, contacto_ref: 'tt:9', canal: 'tiktok' as never, nombre_sugerido: null })).toBe('Alguien en TikTok');
    } finally {
      sacar();
    }
    expect(canalesDeChat().map((c) => c.id)).not.toContain('tiktok');
  });
});

describe('A5 · Hoy nombra igual que Chats', () => {
  it('una charla de Hoy (contacto sin teléfono) usa el nombre sugerido o "Alguien en…", nunca el código', () => {
    const deHoy = { contact: null, contacto_ref: 'ig:seed-2001', canal: 'instagram' as const, nombre_sugerido: 'moda.luna' };
    expect(nombreCharla(deHoy)).toBe('moda.luna');
    expect(nombreCharla({ ...deHoy, nombre_sugerido: undefined })).toBe('Alguien en Instagram');
    expect(nombreCharla({ contact: { name: 'Sofía' }, contacto_ref: 'fb:seed-3001', canal: 'facebook', nombre_sugerido: null })).toBe('Sofía');
  });
  it('las pantallas de Hoy usan nombreCharla (no su propio armado)', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['../pages/hoy/hoy-ventas.tsx', '../pages/hoy/page.tsx']) {
      const src = readFileSync(new URL(f, import.meta.url), 'utf8');
      expect(src).toContain('nombreCharla(');
      expect(src).not.toMatch(/telefono\(c\.contacto_ref\)/);
    }
  });
});
