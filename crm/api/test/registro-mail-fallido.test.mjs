// Proveedor HTTP local: verifica el alta sin enviar mails reales.
import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { call, db, stopApi } from './helpers.mjs';
import { _reiniciarCupo } from '../src/lib/email.js';
process.env.REGISTRO_PROPIO = 'abierto'; delete process.env.TURNSTILE_SECRET_KEY; delete process.env.EMAIL_MODE;
process.env.EMAIL_PROVEEDOR = 'http'; process.env.EMAIL_API_FORMATO = 'plunk'; process.env.EMAIL_API_KEY = 'solo-prueba'; process.env.EMAIL_REMITENTE = 'avisos@ejemplo.test';
let status = 503, pedidos = 0;
const email = `prueba-${randomUUID()}@test.halyon`;
const proveedor = createServer((req, res) => { req.resume(); pedidos++; res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(status === 200 ? { success: true, data: { emails: [{ email: 'aceptado' }] } } : { error: { message: 'caído' } })); });
before(async () => { _reiniciarCupo(); await new Promise((r) => proveedor.listen(0, '127.0.0.1', r)); process.env.EMAIL_API_URL = `http://127.0.0.1:${proveedor.address().port}`; });
after(async () => { await db.from('registros').delete().eq('email', email); await stopApi(); await new Promise((r) => proveedor.close(r)); });
it('si el proveedor falla el alta avisa; al recuperarse acepta un nuevo intento', async () => {
  const datos = { email, acepta_terminos: true };
  let r = await call('POST', '/api/public/registro', { body: datos });
  assert.equal(r.status, 503, JSON.stringify(r.body)); assert.equal(r.body.code, 'mail_no_enviado'); assert.equal(pedidos, 1);
  status = 200; r = await call('POST', '/api/public/registro', { body: datos });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(pedidos, 2, 'el éxito se devuelve recién cuando el proveedor respondió');
});
