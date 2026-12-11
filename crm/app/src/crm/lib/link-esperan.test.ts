import { describe, expect, it } from 'vitest';
import { linkEsperan } from './link-esperan';

describe('CV-47 · a dónde lleva "esperan respuesta"', () => {
  it('con un solo cliente abre su charla', () => {
    expect(linkEsperan([{ id: 'abc' }])).toBe('/crm/chats?charla=abc');
  });
  it('con varios abre Chats en "Sin responder" (no en "Sin leer")', () => {
    expect(linkEsperan([{ id: 'a' }, { id: 'b' }])).toBe('/crm/chats?filtro=sin-responder');
  });
});
