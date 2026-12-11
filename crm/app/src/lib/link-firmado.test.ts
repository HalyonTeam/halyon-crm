import { describe, expect, it } from 'vitest';
import { linkQueSirve } from './link-firmado';

// Un link firmado de Supabase con su vencimiento (exp, en segundos)
const firmado = (archivo: string, venceEnMin: number, extra = '') => {
  const datos = btoa(JSON.stringify({ url: archivo, exp: Math.floor(Date.now() / 1000) + venceEnMin * 60, extra })).replace(/=+$/, '');
  return `https://x.supabase.co/storage/v1/object/sign/medios/${archivo}?token=aaa.${datos}.bbb`;
};

describe('linkQueSirve (el audio no vuelve a cero cada 4 s)', () => {
  it('el mismo archivo con un link nuevo conserva el de antes', () => {
    const antes = firmado('a/b/audio.ogg', 60, '1');
    const ahora = firmado('a/b/audio.ogg', 60, '2');
    expect(antes).not.toBe(ahora);
    expect(linkQueSirve(antes, ahora)).toBe(antes);
  });

  it('si el de antes está por vencer, usa el nuevo', () => {
    const antes = firmado('a/b/audio.ogg', 3);
    const ahora = firmado('a/b/audio.ogg', 60);
    expect(linkQueSirve(antes, ahora)).toBe(ahora);
  });

  it('otro archivo, o sin link antes, usa el nuevo', () => {
    expect(linkQueSirve(firmado('a/b/uno.ogg', 60), firmado('a/b/dos.ogg', 60))).toContain('dos.ogg');
    expect(linkQueSirve(undefined, 'https://x/y.ogg')).toBe('https://x/y.ogg');
    expect(linkQueSirve('https://x/y.ogg?token=raro', null)).toBeNull();
  });
});
