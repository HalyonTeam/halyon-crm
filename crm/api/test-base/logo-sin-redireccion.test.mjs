// Auditoría 14/10: el logo público solo redirige a nuestro almacenamiento.
process.env.SUPABASE_URL = 'https://proyecto.supabase.test';
process.env.SUPABASE_SERVICE_KEY ??= 'dummy';
import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
const { supabase } = await import('../src/db.js');
const { handleLogoPublico, esDeNuestroAlmacenamiento } = await import('../src/routes/vista-previa.js');

function conLogo(logo_url) {
  mock.method(supabase, 'from', () => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { logo_url, suspendida_at: null, archivada_at: null } }) };
    return q;
  });
}
async function pedir() {
  const r = { status: 0, headers: {}, writeHead(s, h) { this.status = s; this.headers = h ?? {}; }, end() {}, req: { url: '/api/public/logo/negocio-x', headers: { 'cf-connecting-ip': '203.0.113.9' }, socket: {} } };
  await handleLogoPublico(r.req, r, { empresa: 'negocio-x' });
  return r;
}

describe('logo público', () => {
  it('un link de otro sitio no se redirige (404)', async () => {
    conLogo('https://otro-sitio.example/phishing');
    const r = await pedir();
    assert.equal(r.status, 404);
    assert.equal(r.headers.Location, undefined);
  });

  it('un link de nuestro almacenamiento sí', async () => {
    conLogo('https://proyecto.supabase.test/storage/v1/object/public/medios/logo.png');
    const r = await pedir();
    assert.equal(r.status, 302);
    assert.equal(r.headers.Location, 'https://proyecto.supabase.test/storage/v1/object/public/medios/logo.png');
  });

  it('reconoce el origen exacto (no un sufijo engañoso)', () => {
    assert.equal(esDeNuestroAlmacenamiento('https://proyecto.supabase.test.malo.example/x'), false);
    assert.equal(esDeNuestroAlmacenamiento('no es un link'), false);
  });
});
