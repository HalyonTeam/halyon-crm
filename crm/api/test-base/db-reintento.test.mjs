// 14/10 (prueba de carga): las lecturas a la base se reintentan una vez si la
// conexión se corta (GOAWAY de HTTP/2); las escrituras nunca.
process.env.SUPABASE_URL ??= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ??= 'dummy';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
const { fetchConReintento } = await import('../src/db.js');

const cortaUnaVez = () => {
  let veces = 0;
  const pedir = async () => {
    veces++;
    if (veces === 1) throw new TypeError('fetch failed');
    return { ok: true, status: 200 };
  };
  return { pedir, veces: () => veces };
};

describe('lecturas a la base con un reintento', () => {
  it('una lectura (GET) que se corta se reintenta y contesta', async () => {
    const f = cortaUnaVez();
    const r = await fetchConReintento('http://x/rest/v1/contacts', { method: 'GET' }, f.pedir);
    assert.equal(r.status, 200);
    assert.equal(f.veces(), 2);
  });

  it('sin método, se toma como lectura', async () => {
    const f = cortaUnaVez();
    await fetchConReintento('http://x/rest/v1/contacts', {}, f.pedir);
    assert.equal(f.veces(), 2);
  });

  it('una escritura (POST, PATCH, DELETE) no se reintenta: podría haberse hecho', async () => {
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      const f = cortaUnaVez();
      await assert.rejects(fetchConReintento('http://x/rest/v1/contacts', { method }, f.pedir), /fetch failed/);
      assert.equal(f.veces(), 1, method);
    }
  });

  it('si el pedido se canceló a propósito, no se reintenta', async () => {
    const f = cortaUnaVez();
    const c = new AbortController();
    c.abort();
    await assert.rejects(fetchConReintento('http://x/rest/v1/contacts', { method: 'GET', signal: c.signal }, f.pedir));
    assert.equal(f.veces(), 1);
  });
});
