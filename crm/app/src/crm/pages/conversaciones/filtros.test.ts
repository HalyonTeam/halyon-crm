// C1: en Chats queda a la vista solo lo principal; lo elegido en "Filtros" se
// ve como chips para sacarlo con la ×.
import { describe, expect, it } from 'vitest';
import { filtrosActivos, filtrosDeLaEmpresa, invitarAConectarWhatsapp, PRINCIPALES } from './filtros';

const nombres = { canal: (c: string) => ({ whatsapp: 'WhatsApp', instagram: 'Instagram' })[c], cuenta: (k: string) => (k === 'wa:1' ? 'WhatsApp Soporte' : undefined) };

describe('Filtros de Chats (C1)', () => {
  it('a la vista quedan tres: Todas, Sin leer y Mías', () => {
    expect(PRINCIPALES).toEqual(['abiertas', 'sin-leer', 'mias']);
  });

  it('sin nada elegido en "Filtros", no hay chips (los principales ya se ven marcados)', () => {
    expect(filtrosActivos({ filtro: 'sin-leer', canal: null, cuenta: null }, nombres)).toEqual([]);
  });

  it('canal, cuenta y filtro secundario se ven como chips, en ese orden', () => {
    expect(filtrosActivos({ filtro: 'archivadas', canal: 'whatsapp', cuenta: 'wa:1' }, nombres)).toEqual([
      { clave: 'canal', texto: 'WhatsApp' },
      { clave: 'cuenta', texto: 'WhatsApp Soporte' },
      { clave: 'filtro', texto: 'Archivadas' },
    ]);
    expect(filtrosActivos({ filtro: 'abiertas', canal: null, cuenta: 'wa:borrada' }, nombres)).toEqual([{ clave: 'cuenta', texto: 'Una cuenta' }]);
  });

  it('"Con oportunidad" solo si la empresa vende y "Con turno" solo si da turnos', () => {
    const ids = (v: boolean, t: boolean) => filtrosDeLaEmpresa({ ventas: v, turnos: t }).map((f) => f.id);
    expect(ids(true, false)).toContain('con-oportunidad');
    expect(ids(true, false)).not.toContain('con-turno');
    expect(ids(false, true)).toContain('con-turno');
    expect(ids(false, true)).not.toContain('con-oportunidad');
  });
});

describe('Chats sin WhatsApp (A20)', () => {
  const base = { cantidad: 0, canal: null as string | null, sinWhatsapp: true, busqueda: '' };
  it('con "Todos los canales" también invita a conectarlo', () => {
    expect(invitarAConectarWhatsapp(base)).toBe(true);
    expect(invitarAConectarWhatsapp({ ...base, canal: 'whatsapp' })).toBe(true);
  });
  it('no invita si hay charlas, si hay WhatsApp, si se busca algo o con otro canal', () => {
    expect(invitarAConectarWhatsapp({ ...base, cantidad: 2 })).toBe(false);
    expect(invitarAConectarWhatsapp({ ...base, sinWhatsapp: false })).toBe(false);
    expect(invitarAConectarWhatsapp({ ...base, busqueda: 'ana' })).toBe(false);
    expect(invitarAConectarWhatsapp({ ...base, canal: 'instagram' })).toBe(false);
  });
});
