// Menos consultas (0070): la charla abierta pide solo lo que cambió y lo une
// con lo que ya se ve, sin duplicar ni desordenar.
import { describe, expect, it } from 'vitest';
import type { Mensaje } from '@/lib/crm-api';
import { unirNovedades } from './util';

const m = (id: string, minuto: number, extra: Partial<Mensaje> = {}): Mensaje => ({
  id,
  conversacion_id: 'c1',
  channel: 'whatsapp',
  direction: 'inbound',
  type: 'text',
  body: id,
  status: 'received',
  error_message: null,
  sent_by: null,
  autor: null,
  sent_at: `2026-10-09T12:${String(minuto).padStart(2, '0')}:00.000Z`,
  created_at: `2026-10-09T12:${String(minuto).padStart(2, '0')}:00.000Z`,
  external_id: null,
  responde_a: null,
  media_url: null,
  media_mime_type: null,
  media_nombre: null,
  media_tamano: null,
  transcripcion: null,
  reacciones: [],
  asunto: null,
  ubicacion: null,
  cita: null,
  ...extra,
});
const ids = (l: Mensaje[]) => l.map((x) => x.id);

describe('unirNovedades', () => {
  const previos = [m('a', 10), m('b', 11), m('c', 12)];

  it('suma lo nuevo al final, en orden, aunque llegue desordenado', () => {
    expect(ids(unirNovedades(previos, [m('e', 14), m('d', 13)]))).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('no duplica lo que ya estaba: lo reemplaza (estado, reacciones)', () => {
    const r = unirNovedades(previos, [m('b', 11, { status: 'read' }), m('b', 11, { status: 'read' })]);
    expect(ids(r)).toEqual(['a', 'b', 'c']);
    expect(r[1]!.status).toBe('read');
  });

  it('saca lo borrado', () => {
    expect(ids(unirNovedades(previos, [], ['b']))).toEqual(['a', 'c']);
  });

  it('un cambio de un mensaje más viejo que los cargados no se suma (está en "Ver anteriores")', () => {
    expect(ids(unirNovedades(previos, [m('viejo', 1, { status: 'read' })]))).toEqual(['a', 'b', 'c']);
  });

  it('el envío en curso se va cuando el servidor ya lo tiene; el que falló queda', () => {
    const enviando = m('tmp-1', 13, { direction: 'outbound', body: 'hola', status: 'pending' });
    const fallido = m('tmp-2', 13, { direction: 'outbound', body: 'otro', status: 'failed' });
    const r = unirNovedades([...previos, enviando, fallido], [m('real', 13, { direction: 'outbound', body: 'hola', status: 'sent' })]);
    expect(ids(r)).toEqual(['a', 'b', 'c', 'real', 'tmp-2']);
  });

  it('conserva el link del archivo si sigue sirviendo (el audio que suena no vuelve a cero)', () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = `x.${btoa(JSON.stringify({ exp }))}.y`;
    const antes = m('audio', 12, { media_url: `https://s.test/a.ogg?token=${token}` });
    const r = unirNovedades([antes], [m('audio', 12, { media_url: 'https://s.test/a.ogg?token=otro', transcripcion: 'hola' })]);
    expect(r[0]!.media_url).toBe(antes.media_url);
    expect(r[0]!.transcripcion).toBe('hola');
  });

  it('con la charla vacía, entra todo', () => {
    expect(ids(unirNovedades([], [m('x', 1)]))).toEqual(['x']);
  });
});
