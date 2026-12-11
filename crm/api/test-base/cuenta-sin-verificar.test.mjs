// Auditoría 14/10: pedir un link de entrada (sin demostrar que el mail es
// propio) ya no le cambia la contraseña a nadie. La cuenta queda marcada y la
// contraseña vieja se anula recién cuando alguien entra con el mail confirmado.
import { describe, it, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

if (!getApps().length) initializeApp({ projectId: 'demo-cuenta-sin-verificar' });
const { marcarCuentaSinVerificar, neutralizarCuentaSinVerificar, olvidarMarca, neutralizarAlEntrar, MARCA_NEUTRALIZAR } = await import('../src/lib/cuenta-sin-verificar.js');

let cuenta;
let llamadas;
beforeEach(() => {
  mock.restoreAll();
  cuenta = { uid: 'u1', email: 'nueva@example.test', emailVerified: false, providerData: [{ providerId: 'password' }], customClaims: { halyon_demo: false } };
  llamadas = [];
  const auth = getAuth();
  mock.method(auth, 'getUserByEmail', async () => structuredClone(cuenta));
  mock.method(auth, 'getUser', async () => structuredClone(cuenta));
  mock.method(auth, 'updateUser', async (uid, campos) => {
    llamadas.push(['updateUser', uid, Object.keys(campos)]);
    if (campos.emailVerified !== undefined) cuenta.emailVerified = campos.emailVerified;
  });
  mock.method(auth, 'setCustomUserClaims', async (uid, claims) => {
    llamadas.push(['setCustomUserClaims', uid, claims]);
    cuenta.customClaims = claims;
  });
  mock.method(auth, 'revokeRefreshTokens', async (uid) => llamadas.push(['revokeRefreshTokens', uid]));
});

describe('cuenta con contraseña y el mail sin confirmar', () => {
  it('un pedido sin comprobar solo la marca: la contraseña no cambia', async () => {
    assert.equal(await marcarCuentaSinVerificar(cuenta.email), true);
    assert.ok(!llamadas.some(([q]) => q === 'updateUser'), 'no cambió la contraseña');
    assert.equal(cuenta.customClaims[MARCA_NEUTRALIZAR], true);
    assert.equal(cuenta.customClaims.halyon_demo, false, 'conserva los otros permisos');
  });

  it('pedirlo muchas veces no hace nada más', async () => {
    await marcarCuentaSinVerificar(cuenta.email);
    await marcarCuentaSinVerificar(cuenta.email);
    assert.equal(llamadas.filter(([q]) => q === 'setCustomUserClaims').length, 1);
  });

  it('quien confirma el mail con el código adentro se saca la marca y no pierde su contraseña', async () => {
    await marcarCuentaSinVerificar(cuenta.email);
    await olvidarMarca(cuenta.uid);
    cuenta.emailVerified = true;
    assert.equal(cuenta.customClaims[MARCA_NEUTRALIZAR], undefined);
    assert.equal(await neutralizarAlEntrar({ uid: 'u1', email_verified: true }), false);
    assert.ok(!llamadas.some(([q, , c]) => q === 'updateUser' && c.includes('password')));
  });

  it('si entra alguien con la marca y el mail confirmado (la cuenta adelantada): contraseña anulada y sesiones cerradas', async () => {
    await marcarCuentaSinVerificar(cuenta.email);
    cuenta.emailVerified = true; // el dueño real entró con el link
    const cerro = await neutralizarAlEntrar({ uid: 'u1', email_verified: true, [MARCA_NEUTRALIZAR]: true });
    assert.equal(cerro, true);
    assert.ok(llamadas.some(([q, , c]) => q === 'updateUser' && c.includes('password')));
    assert.ok(llamadas.some(([q]) => q === 'revokeRefreshTokens'));
    assert.equal(cuenta.customClaims[MARCA_NEUTRALIZAR], undefined);
    // El pase siguiente (ya sin la marca) entra normal
    assert.equal(await neutralizarAlEntrar({ uid: 'u1', email_verified: true }), false);
  });

  it('con la marca pero el mail sin confirmar, entra normal (es el dueño con su contraseña)', async () => {
    await marcarCuentaSinVerificar(cuenta.email);
    assert.equal(await neutralizarAlEntrar({ uid: 'u1', email_verified: false, [MARCA_NEUTRALIZAR]: true }), false);
    assert.ok(!llamadas.some(([q]) => q === 'revokeRefreshTokens'));
  });

  it('con el código de 6 números (demostró el mail) se anula en el momento, como antes', async () => {
    await marcarCuentaSinVerificar(cuenta.email);
    assert.equal(await neutralizarCuentaSinVerificar(cuenta.email), true);
    assert.ok(llamadas.some(([q, , c]) => q === 'updateUser' && c.includes('password')));
    assert.equal(cuenta.customClaims[MARCA_NEUTRALIZAR], undefined, 'y saca la marca para no cerrarle la sesión después');
  });

  it('una cuenta de Google o ya confirmada no se toca', async () => {
    cuenta.providerData = [{ providerId: 'google.com' }];
    assert.equal(await marcarCuentaSinVerificar(cuenta.email), false);
    cuenta.providerData = [{ providerId: 'password' }];
    cuenta.emailVerified = true;
    assert.equal(await marcarCuentaSinVerificar(cuenta.email), false);
    assert.equal(llamadas.length, 0);
  });
});
