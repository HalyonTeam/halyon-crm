// CV-108 · El alta adentro del CRM.
//  - Registro con mail y contraseña: la API crea la cuenta (mail sin
//    verificar), la une al registro y manda solo el código (sin link).
//  - Adentro arma su empresa antes de confirmar el mail, y puede dejar su
//    nombre y el del negocio para después (el tipo de negocio no).
//  - Una cuenta sin verificar hecha por fuera de nuestro registro no arma
//    empresas, y una sin verificar no toma invitaciones ajenas.
//  - Sin el mail confirmado: no conecta canales, no invita, no crea otra
//    empresa ni paga. Con el código bueno queda verificada y le llega la
//    bienvenida por mail.
//  - La bienvenida a la beta: una vez por persona, solo al dueño, con la
//    beta abierta.
// Todo con los mails simulados.
import { randomBytes, randomUUID } from 'node:crypto';
process.env.EMAIL_MODE = 'simulado';
delete process.env.TURNSTILE_SECRET_KEY;
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getAuth } from 'firebase-admin/auth';
import { call, cleanup, createWorkspace, db, ensureEmulatorUser, stopApi, tokenFor } from './helpers.mjs';

const { _mailsSimulados } = await import('../src/lib/email.js');
const { esperarRegistros } = await import('../src/routes/registro.js');
const { _cubetas } = await import('../src/lib/limite.js');
const { feedbackBetaActivo } = await import('../src/services/feedback-beta.js');
const EMU = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;

const sufijo = randomBytes(3).toString('hex');
const ipAlAzar = () => `10.108.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const empresas = [];
const mails = [];
const CLAVE = 'Una frase larga 2026';
// Fuera de @test.halyon a propósito: la limpieza de pruebas de otras corridas (misma base de
// desarrollo) borra esos registros, y este alta los necesita vivos de punta a punta. Se borran en after().
const DOMINIO = 'alta-cv108.test';
const registrar = (body, ip = ipAlAzar()) => call('POST', '/api/public/registro', { body: { acepta_terminos: true, ...body }, headers: { 'x-forwarded-for': ip } });
const mailsA = (email) => _mailsSimulados.filter((m) => m.to === email);
const codigoDe = (m) => m.text.match(/Tu código: (\d{6})/)?.[1];
/** Entra como la app: con el mail y la contraseña (token real del emulador). */
async function entrar(email, clave = CLAVE) {
  const r = await fetch(`${EMU}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=clave-de-prueba`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: clave, returnSecureToken: true }) }).then((x) => x.json());
  assert.ok(r.idToken, JSON.stringify(r));
  return r.idToken;
}
const pasarLaEspera = async (email, uid) => {
  for (const k of [..._cubetas.keys()]) if (k.includes(email) || (uid && k.includes(uid))) _cubetas.delete(k);
  await db.from('registros').update({ codigo_enviado_at: new Date(Date.now() - 5 * 60_000).toISOString() }).ilike('email', email);
};

after(async () => {
  for (const m of mails) {
    await db.from('registros').delete().ilike('email', m);
    await db.from('carteles_vistos').delete().eq('email', m);
  }
  for (const id of empresas) {
    for (const t of ['notificaciones', 'avisos_enviados', 'auditoria', 'contacts', 'tenant_modules', 'bot_configs', 'team_members', 'ai_settings']) await db.from(t).delete().eq('workspace_id', id);
    await db.from('workspaces').delete().eq('id', id);
  }
  await cleanup();
  await stopApi();
});

describe('registro con mail y contraseña (CV-108)', () => {
  const email = `ana-${sufijo}@${DOMINIO}`;
  mails.push(email);
  let token;
  let uid;
  let empresa;

  it('crea la cuenta sin el mail verificado, la une al registro y manda solo el código', async () => {
    const r = await registrar({ email, contrasena: CLAVE });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.cuenta, true);
    assert.equal(r.body.codigo_enviado, true);
    const u = await getAuth().getUserByEmail(email);
    assert.equal(u.emailVerified, false);
    uid = u.uid;
    const { data: reg } = await db.from('registros').select('estado, firebase_uid, codigo_hash').ilike('email', email).single();
    assert.equal(reg.estado, 'pendiente');
    assert.equal(reg.firebase_uid, uid);
    assert.ok(reg.codigo_hash);
    const [m] = mailsA(email);
    assert.equal(m.plantilla, 'codigo');
    assert.match(m.subject, /confirmar tu mail/);
    assert.match(m.text, /Confirmá tu mail/);
    assert.doesNotMatch(m.text, /oobCode|registro=1/, 'sin link para entrar: ya está adentro');
  });

  it('una contraseña corta no pasa; el mismo mail otra vez dice que ya tiene cuenta', async () => {
    let r = await registrar({ email: `corta-${sufijo}@${DOMINIO}`, contrasena: '1234' });
    assert.equal(r.status, 400);
    r = await registrar({ email, contrasena: CLAVE });
    assert.equal(r.status, 200);
    assert.equal(r.body.ya_tiene_cuenta, true);
  });

  it('entra sin confirmar el mail y arma su empresa salteando su nombre y el del negocio', async () => {
    token = await entrar(email);
    const p = await call('GET', '/api/registro/pendiente', { as: token });
    assert.equal(p.status, 200);
    assert.equal(p.body.verificado, false);
    assert.equal(p.body.puede_crear, true);
    // Sin el tipo de negocio no se arma
    let c = await call('POST', '/api/registro/completar', { as: token, body: { acepta_terminos: true }, headers: { 'x-forwarded-for': ipAlAzar() } });
    assert.equal(c.status, 400);
    c = await call('POST', '/api/registro/completar', { as: token, body: { plantilla: 'turnos', tipo_negocio: 'servicios', rubro: 'estetica', acepta_terminos: true }, headers: { 'x-forwarded-for': ipAlAzar() } });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    empresa = c.body.empresa;
    empresas.push(empresa.id);
    assert.equal(empresa.verificado, false);
    assert.equal(empresa.nombre, 'Negocio de Ana');
    const { data: yo } = await db.from('team_members').select('name, role').eq('workspace_id', empresa.id).single();
    assert.match(yo.name, /^Ana/, 'el nombre sale del mail');
    assert.equal(yo.role, 'owner');
    await esperarRegistros();
    assert.ok(!mailsA(email).some((m) => m.plantilla === 'bienvenida'), 'la bienvenida espera a que confirme el mail');
    const w = await call('GET', '/api/workspace', { as: token });
    assert.equal(w.status, 200);
    assert.equal(w.body.workspace.mail_sin_confirmar, true);
  });

  it('sin el mail confirmado no conecta canales, no invita, ni crea otra empresa', async () => {
    for (const [metodo, ruta, body] of [
      ['POST', '/api/canales/conectar', { canal: 'whatsapp' }],
      ['POST', '/api/team/invite', { email: `otro-${sufijo}@test.halyon`, role: 'vendedor' }],
      ['POST', '/api/me/empresas', { nombre: 'Otra', plantilla: 'ventas' }],
      ['GET', '/api/integrations/google/auth-url'],
      ['PUT', '/api/integrations/email-imap', {}],
    ]) {
      const r = await call(metodo, ruta, { as: token, body });
      assert.equal(r.status, 403, `${metodo} ${ruta}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.code, 'mail_sin_verificar', ruta);
    }
    // Lo de todos los días sí anda
    assert.equal((await call('GET', '/api/workspace', { as: token })).status, 200);
  });

  it('un código equivocado no sirve; reenviar tiene espera', async () => {
    const bueno = codigoDe(mailsA(email).at(-1));
    let r = await call('POST', '/api/registro/verificar', { as: token, body: { codigo: bueno === '000000' ? '111111' : '000000' } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'codigo_invalido');
    r = await call('POST', '/api/registro/verificar/reenviar', { as: token });
    assert.equal(r.status, 429);
    assert.equal(r.body.code, 'codigo_espera');
    await pasarLaEspera(email, uid);
    const antes = mailsA(email).length;
    r = await call('POST', '/api/registro/verificar/reenviar', { as: token });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(mailsA(email).length, antes + 1);
  });

  it('con el código bueno queda verificada, le llega la bienvenida y ya puede conectar', async () => {
    const codigo = codigoDe(mailsA(email).at(-1));
    const r = await call('POST', '/api/registro/verificar', { as: token, body: { codigo } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await getAuth().getUser(uid)).emailVerified, true);
    await esperarRegistros();
    const bienvenida = mailsA(email).find((m) => m.plantilla === 'bienvenida');
    assert.ok(bienvenida, 'le llegó la bienvenida');
    // La app pide un token nuevo (con el mail verificado)
    token = await entrar(email);
    const w = await call('GET', '/api/workspace', { as: token });
    assert.equal(w.body.workspace.mail_sin_confirmar, false);
    const c = await call('POST', '/api/team/invite', { as: token, body: { email: `otro-${sufijo}@test.halyon`, role: 'vendedor' } });
    assert.notEqual(c.body?.code, 'mail_sin_verificar');
    // El código se usa una sola vez
    const otra = await call('POST', '/api/registro/verificar/reenviar', { as: token });
    assert.equal(otra.body.verificado, true);
    const { data: cfg } = await db.from('workspaces').select('config').eq('id', empresa.id).single();
    assert.equal(cfg.config.registro.bienvenida, 'mandada');
    await db.from('team_members').delete().eq('workspace_id', empresa.id).neq('role', 'owner');
  });
});

describe('cuentas sin verificar hechas por fuera (CV-108)', () => {
  it('no arman empresas ni ven el registro de otro', async () => {
    const uid = `test-fuera-${sufijo}`;
    const email = `fuera-${sufijo}@test.halyon`;
    mails.push(email);
    await ensureEmulatorUser(uid, email, { emailVerified: false });
    const token = tokenFor(uid, email, { email_verified: false });
    const p = await call('GET', '/api/registro/pendiente', { as: token });
    assert.equal(p.body.puede_crear, false);
    const c = await call('POST', '/api/registro/completar', { as: token, body: { plantilla: 'ventas', acepta_terminos: true }, headers: { 'x-forwarded-for': ipAlAzar() } });
    assert.equal(c.status, 403);
    assert.equal(c.body.code, 'mail_sin_verificar');
  });

  it('una cuenta sin verificar no toma la invitación pendiente a ese mail', async () => {
    const email = `invitada-${sufijo}@test.halyon`;
    mails.push(email);
    const ws = await createWorkspace({ name: 'Invita CV108' });
    const { data: inv } = await db.from('team_members').insert({ workspace_id: ws.id, email, name: 'Invitada', role: 'vendedor', status: 'pendiente', invited_at: new Date().toISOString() }).select('id').single();
    // Se registra con ese mail y contraseña (sin confirmar): el registro la manda a entrar
    const r = await registrar({ email, contrasena: CLAVE });
    assert.equal(r.body.ya_tiene_cuenta, true, 'un mail invitado ya tiene lugar');
    // Y una cuenta hecha por fuera con ese mail tampoco la toma
    const uid = `test-toma-${sufijo}`;
    await ensureEmulatorUser(uid, email, { emailVerified: false });
    const w = await call('GET', '/api/workspace', { as: tokenFor(uid, email, { email_verified: false }) });
    assert.equal(w.status, 403);
    const { data: fila } = await db.from('team_members').select('firebase_uid').eq('id', inv.id).single();
    assert.equal(fila.firebase_uid, null, 'la invitación sigue esperando a la dueña del mail');
  });
});

describe('bienvenida a la beta (CV-108)', () => {
  it('una sola vez por persona, solo el dueño, con la beta abierta y fuera de las demos', async () => {
    process.env.HALYON_BETA = 'abierta';
    try {
      const feedback = await feedbackBetaActivo();
      const ws = await createWorkspace({ name: 'Beta CV108', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { config: { plan: { id: 'beta', nombre: 'Beta' } } } });
      const [duena, vendedora] = ws.users;
      mails.push(duena.email, vendedora.email);
      let w = await call('GET', '/api/workspace', { as: duena });
      assert.equal(w.body.workspace.bienvenida_beta, feedback, 'la ve el dueño (si el feedback de la beta está prendido)');
      w = await call('GET', '/api/workspace', { as: vendedora });
      assert.equal(w.body.workspace.bienvenida_beta, false, 'quien no es dueño no la ve');
      const v = await call('POST', '/api/bienvenida-beta/vista', { as: duena });
      assert.equal(v.status, 200);
      assert.equal(v.body.vista, true);
      w = await call('GET', '/api/workspace', { as: duena });
      assert.equal(w.body.workspace.bienvenida_beta, false, 'ya la vio: no vuelve');
      const { data } = await db.from('carteles_vistos').select('cartel').eq('email', duena.email);
      assert.deepEqual(data, [{ cartel: 'bienvenida_beta' }]);
      // Marcarla dos veces no rompe
      assert.equal((await call('POST', '/api/bienvenida-beta/vista', { as: duena })).status, 200);

      // Con la beta cerrada o en una demo, no
      const otra = await createWorkspace({ name: 'Demo CV108', extra: { config: { plan: { id: 'beta' }, demo: true } } });
      mails.push(otra.users[0].email);
      w = await call('GET', '/api/workspace', { as: otra.users[0] });
      assert.equal(w.body.workspace.bienvenida_beta, false, 'en una demo no');
      process.env.HALYON_BETA = 'cerrada';
      const tercera = await createWorkspace({ name: 'Cerrada CV108', extra: { config: { plan: { id: 'beta' } } } });
      mails.push(tercera.users[0].email);
      w = await call('GET', '/api/workspace', { as: tercera.users[0] });
      assert.equal(w.body.workspace.bienvenida_beta, false, 'con la beta cerrada no');
    } finally {
      delete process.env.HALYON_BETA;
    }
  });

  it('una empresa recién armada en la beta la ve su dueño', async () => {
    process.env.HALYON_BETA = 'abierta';
    try {
      const uid = `test-beta-${randomUUID().slice(0, 8)}`;
      const email = `${uid}@test.halyon`;
      mails.push(email);
      await ensureEmulatorUser(uid, email);
      const c = await call('POST', '/api/registro/completar', { as: { uid, email }, body: { nombre: 'Beto Beta', negocio: `Beta ${sufijo}`, plantilla: 'ventas', rubro: 'ventas', acepta_terminos: true }, headers: { 'x-forwarded-for': ipAlAzar() } });
      assert.equal(c.status, 201, JSON.stringify(c.body));
      empresas.push(c.body.empresa.id);
      assert.equal(c.body.empresa.verificado, true);
      const w = await call('GET', '/api/workspace', { as: { uid, email } });
      assert.equal(w.body.workspace.bienvenida_beta, await feedbackBetaActivo());
      assert.equal(w.body.workspace.mail_sin_confirmar, false);
    } finally {
      delete process.env.HALYON_BETA;
    }
  });
});

