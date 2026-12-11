// /health dice la verdad sobre la base (auditoría OPE-04). Este archivo corre
// en su propio proceso con una base inexistente.
process.env.SUPABASE_URL = 'http://127.0.0.1:9';
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { startApi, stopApi } from './helpers.mjs';

after(stopApi);

describe('salud', () => {
  it('con la base caída responde 503', async () => {
    const r = await fetch(`${await startApi()}/health`);
    assert.equal(r.status, 503);
    assert.equal((await r.json()).database, false);
  });
});
