// Link para entrar por mail: lo manda la API con la marca de Halyon, solo a
// quien está invitado (a un mail desconocido no le llega nada y la respuesta
// es la misma), directo a la app y con límite de pedidos. El link sirve para
// entrar de verdad (se prueba contra el emulador de login).
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { _mailsSimulados } = await import('../src/lib/email.js');
const { esperarLinksDeEntrada } = await import('../src/routes/entrar.js');
const EMU = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
let empresa;
const invitado = `invitado-${randomBytes(4).toString('hex')}@test.halyon`;

async function pedir(email, ip = `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`) {
  const r = await call('POST', '/api/public/entrar/link', { body: { email }, headers: { 'x-forwarded-for': ip } });
  await esperarLinksDeEntrada();
  return r;
}
const mailsA = (email) => _mailsSimulados.filter((m) => m.to === email);

before(async () => {
  empresa = await createWorkspace({ name: 'Link', members: [{ role: 'owner' }] });
  await db.from('team_members').insert({ workspace_id: empresa.id, email: invitado, name: 'Invitada', role: 'vendedor', status: 'pendiente' });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Link para entrar por mail', () => {
  it('a un mail invitado le llega el link de Halyon, directo a la app, y sirve para entrar', async () => {
    const r = await pedir(invitado);
    assert.equal(r.status, 200);
    const [mail] = mailsA(invitado);
    assert.ok(mail, 'le llegó el mail');
    assert.equal(mail.subject, 'Tu link para entrar a Halyon');
    assert.doesNotMatch(`${mail.text}${mail.html}`, /firebaseapp|project-\d|nexo/i, 'sin nada de Firebase ni de Nexo');
    const link = new URL(mail.text.match(/https?:\/\/\S+/)[0]);
    assert.equal(link.pathname, '/login');
    assert.equal(link.searchParams.get('mode'), 'signIn');
    const oobCode = link.searchParams.get('oobCode');
    assert.ok(oobCode);
    // Con el link se entra (como hace la app con signInWithEmailLink)
    const entra = await fetch(`${EMU}/identitytoolkit.googleapis.com/v1/accounts:signInWithEmailLink?key=clave-de-prueba`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: invitado, oobCode }),
    }).then((x) => x.json());
    assert.ok(entra.idToken, JSON.stringify(entra));
    const ws = await call('GET', '/api/workspace', { as: entra.idToken });
    assert.equal(ws.status, 200, 'la invitación queda aceptada y entra a su empresa');
    const { data: m } = await db.from('team_members').select('status, firebase_uid').eq('workspace_id', empresa.id).eq('email', invitado).single();
    assert.equal(m.status, 'activo');
  });

  it('a un mail que no está en ningún equipo no le llega nada (y la respuesta es la misma)', async () => {
    const desconocido = `nadie-${randomBytes(4).toString('hex')}@gmail.com`;
    const r = await pedir(desconocido);
    const r2 = await pedir(invitado);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, r2.body, 'no se puede averiguar quién está');
    assert.equal(mailsA(desconocido).length, 0);
  });

  it('valida el mail y limita los pedidos', async () => {
    assert.equal((await pedir('no-es-un-mail')).status, 400);
    const otro = `limite-${randomBytes(4).toString('hex')}@test.halyon`;
    const estados = [];
    for (let i = 0; i < 5; i++) estados.push((await pedir(otro)).status);
    assert.deepEqual(estados, [200, 200, 200, 200, 429]);
  });
});
