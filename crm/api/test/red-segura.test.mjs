// Defensa SSRF: la vista previa de links no puede llegar a la red interna.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { ipNoPublica, traerSeguro } from '../src/lib/red-segura.js';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';

after(async () => {
  await cleanup();
  await stopApi();
});

describe('red segura', () => {
  it('reconoce las IPs que no son públicas', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::a9fe:a9fe'])
      assert.equal(ipNoPublica(ip), true, ip);
    for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2800:3f0:4002:80e::200e', '181.30.10.1']) assert.equal(ipNoPublica(ip), false, ip);
  });

  it('no deja pedir a la red interna, ni por nombre ni por número', async () => {
    const servidor = http.createServer((_req, res) => res.end('<title>interno</title>'));
    await new Promise((r) => servidor.listen(80 + 8000, '127.0.0.1', r));
    try {
      for (const u of ['http://127.0.0.1/', 'http://localhost/', 'http://2130706433/', 'http://0x7f.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data', 'http://metadata.google.internal/', 'file:///etc/passwd', 'http://usuario:clave@example.com/', 'http://example.com:8080/']) {
        await assert.rejects(traerSeguro(u), (e) => e.code === 'DIRECCION_NO_PERMITIDA', u);
      }
    } finally {
      servidor.close();
    }
  });

  it('la ruta de vista previa responde 400 con direcciones internas', async () => {
    const { users: [yo] } = await createWorkspace({ name: 'Unfurl' });
    const r = await call('GET', `/api/unfurl?url=${encodeURIComponent('http://169.254.169.254/latest/meta-data/')}`, { as: yo });
    assert.equal(r.status, 400);
    const r2 = await call('GET', `/api/unfurl?url=${encodeURIComponent('http://127.1/')}`, { as: yo });
    assert.equal(r2.status, 400);
  });

  it('el mail de la empresa no puede apuntar a la red interna ni a otros puertos', async () => {
    const { users: [yo] } = await createWorkspace({ name: 'Mail interno' });
    const base = { user: 'a@b.com', password: 'x', imap_port: 993, smtp_port: 465 };
    for (const cuerpo of [
      { ...base, imap_host: '127.0.0.1', smtp_host: 'smtp.gmail.com' },
      { ...base, imap_host: 'localhost', smtp_host: 'smtp.gmail.com' },
      { ...base, imap_host: '10.0.0.5', smtp_host: '10.0.0.5' },
      { ...base, imap_host: 'imap.gmail.com', smtp_host: 'smtp.gmail.com', imap_port: 22 },
    ]) {
      const r = await call('POST', '/api/integrations/email-imap/test', { as: yo, body: cuerpo });
      assert.equal(r.status, 400, JSON.stringify(cuerpo));
      const g = await call('PUT', '/api/integrations/email-imap', { as: yo, body: cuerpo });
      assert.equal(g.status, 400, JSON.stringify(cuerpo));
    }
    // Con un servidor público se guarda de verdad (usuario incluido)
    const ok = await call('PUT', '/api/integrations/email-imap', { as: yo, body: { ...base, user: 'ventas@empresa.test', imap_host: '8.8.8.8', smtp_host: '8.8.4.4' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const ver = await call('GET', '/api/integrations/email-imap', { as: yo });
    assert.match(JSON.stringify(ver.body), /ventas@empresa\.test/);
    assert.doesNotMatch(JSON.stringify(ver.body), /"password"\s*:\s*"x"/, 'la contraseña no vuelve');
  });
});
