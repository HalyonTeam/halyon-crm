// Alto 7 (auditoría del 05/10): una cuenta con el mail de una persona demo
// que no creó Halyon no se adopta tal cual. Si alguien se adelantó a
// registrarla con su contraseña, al armar el demo queda afuera.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import './helpers.mjs';

process.env.DEMO_CLAVE = 'clave-de-los-demos';
const { _usuarioDeLogin } = await import('../src/demo/index.js');

const EMU = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const entrar = (email, password) =>
  fetch(`${EMU}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=clave-de-prueba`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  }).then((r) => r.ok);
const mail = () => `persona-${randomBytes(4).toString('hex')}@prueba.demo.example.com`;
const creados = [];
after(async () => {
  for (const uid of creados) await getAuth().deleteUser(uid).catch(() => {});
});

describe('cuentas de los demos (Alto 7)', () => {
  it('una cuenta nueva sale con la marca de Halyon', async () => {
    const email = mail();
    const uid = await _usuarioDeLogin(email, 'Persona demo');
    creados.push(uid);
    assert.equal((await getAuth().getUser(uid)).customClaims?.halyon_demo, true);
    assert.ok(await entrar(email, 'clave-de-los-demos'));
  });

  it('si alguien se adelantó a registrarla, queda afuera', async () => {
    const email = mail();
    const ajena = await getAuth().createUser({ email, password: 'la-del-que-se-adelanto' });
    creados.push(ajena.uid);
    assert.ok(await entrar(email, 'la-del-que-se-adelanto'));
    await _usuarioDeLogin(email, 'Persona demo');
    assert.equal(await entrar(email, 'la-del-que-se-adelanto'), false, 'su contraseña ya no sirve');
    assert.ok(await entrar(email, 'clave-de-los-demos'));
    const u = await getAuth().getUser(ajena.uid);
    assert.equal(u.customClaims?.halyon_demo, true);
    assert.ok(u.tokensValidAfterTime, 'sus sesiones se cerraron');
  });

  it('con la marca, volver a armar el demo no le cambia la contraseña', async () => {
    const email = mail();
    const uid = await _usuarioDeLogin(email, 'Persona demo');
    creados.push(uid);
    await getAuth().updateUser(uid, { password: 'la-que-puso-maxi' });
    await _usuarioDeLogin(email, 'Persona demo');
    assert.ok(await entrar(email, 'la-que-puso-maxi'), 'no se tocó');
  });
});
