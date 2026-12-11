// Auditoría 14/10: el permiso firmado para conectar Google no sirve para el
// regreso de Meta (y al revés), y el regreso de Meta no hace nada mientras
// Instagram por Meta esté apagado.
process.env.SUPABASE_URL ??= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ??= 'dummy';
process.env.OAUTH_STATE_SECRET ??= 'secreto-de-prueba-oauth';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
const { signOAuthState, verifyOAuthState } = await import('../src/lib/oauth-state.js');
const { handleMetaCallback } = await import('../src/routes/meta.js');

const WS = '00000000-0000-4000-8000-000000000001';

describe('permiso firmado por proveedor', () => {
  it('cada regreso acepta solo el suyo', () => {
    const google = signOAuthState({ workspaceId: WS, moduleKey: 'sales', origin: '', uid: 'u1', proposito: 'google' });
    const meta = signOAuthState({ workspaceId: WS, moduleKey: 'sales', origin: '', uid: 'u1', proposito: 'meta' });
    assert.equal(verifyOAuthState(google, { proposito: 'google' })?.workspaceId, WS);
    assert.equal(verifyOAuthState(google, { proposito: 'meta' }), null);
    assert.equal(verifyOAuthState(meta, { proposito: 'meta' })?.workspaceId, WS);
    assert.equal(verifyOAuthState(meta, { proposito: 'google' }), null);
    const viejo = signOAuthState({ workspaceId: WS, moduleKey: 'sales', origin: '' });
    assert.equal(verifyOAuthState(viejo, { proposito: 'meta' }), null, 'uno sin proveedor tampoco');
  });

  it('con Instagram por Meta apagado, el regreso no guarda nada', async () => {
    const antes = process.env.INSTAGRAM_ACTIVO;
    process.env.INSTAGRAM_ACTIVO = 'no';
    const meta = signOAuthState({ workspaceId: WS, moduleKey: 'sales', origin: '', uid: 'u1', proposito: 'meta' });
    let destino = null;
    const res = { writeHead: (status, h) => { destino = { status, ...h }; }, end: () => {} };
    await handleMetaCallback({}, res, {}, new URL(`http://x/api/integrations/meta/callback?code=algo&state=${encodeURIComponent(meta)}`));
    if (antes === undefined) delete process.env.INSTAGRAM_ACTIVO;
    else process.env.INSTAGRAM_ACTIVO = antes;
    assert.equal(destino.status, 302);
    assert.match(destino.Location, /meta=error/);
    assert.doesNotMatch(destino.Location, /connected/);
  });
});
