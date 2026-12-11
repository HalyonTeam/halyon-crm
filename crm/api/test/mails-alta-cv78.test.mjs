// CV-78 · los mails del alta: a cada uno le llega solo lo suyo.
// Al cliente: el código, "Recibimos el alta" (beta) y, al habilitarla, la
// bienvenida. Al Super Admin: "Alta para habilitar". Nada más: ni el viejo
// "X pidió entrar" (pending_signups) al dueño de la empresa por defecto, ni
// avisos a todo el equipo de Halyon. Todo en modo simulado: no sale nada.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.SUPER_ADMIN_EMAILS = `${process.env.SUPER_ADMIN_UID}@test.halyon`;
process.env.EMAIL_MODE = 'simulado';
process.env.REGISTRO_PROPIO = 'aprobacion';
delete process.env.TURNSTILE_SECRET_KEY;
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, ensureEmulatorUser, stopApi, tokenFor } from './helpers.mjs';

const { _mailsSimulados } = await import('../src/lib/email.js');
const { esperarRegistros } = await import('../src/routes/registro.js');
const { avisoPorEntrarSinEmpresa, recordPendingSignup } = await import('../src/auth.js');
const { mailsDelSuperAdmin } = await import('../src/services/notificaciones.js');
const { revisarPruebas } = await import('../src/services/prueba.js');
const { WORKSPACE_ID } = await import('../src/config.js');

const EMU = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const maxi = { uid: process.env.SUPER_ADMIN_UID, email: process.env.SUPER_ADMIN_EMAILS };
const ip = () => `10.78.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const sufijo = randomBytes(3).toString('hex');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const empresasCreadas = [];
let equipoHalyon = [];

/** Los mails "mandados" desde la marca, en simple: a quién y con qué plantilla. */
const mails = () => _mailsSimulados.map((m) => ({ to: m.to, plantilla: m.plantilla, subject: m.subject }));
const nuevos = (desde) => mails().slice(desde);

before(async () => {
  const casa = await createWorkspace({ name: 'Casa CV78', members: [] });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
  // El equipo de la empresa por defecto (Halyon Team en producción): a nadie de ahí le tiene que llegar nada del alta
  const { data } = await db.from('team_members').select('email').eq('workspace_id', WORKSPACE_ID).is('deleted_at', null);
  equipoHalyon = (data ?? []).map((m) => String(m.email ?? '').toLowerCase()).filter((e) => e && e !== maxi.email);
  _mailsSimulados.length = 0;
});

after(async () => {
  await db.from('registros').delete().ilike('email', `%-${sufijo}@test.halyon`);
  await db.from('notificaciones').delete().eq('workspace_id', WORKSPACE_ID).ilike('titulo', `%${sufijo}%`);
  for (const id of empresasCreadas) {
    for (const t of ['notificaciones', 'avisos_enviados', 'auditoria']) await db.from(t).delete().eq('workspace_id', id);
    await db.from('workspaces').delete().eq('id', id);
  }
  await cleanup();
  await stopApi();
});

describe('CV-78 · qué aviso corresponde al entrar sin empresa', () => {
  it('con el registro abierto o en beta, ninguno; cerrado, solo al Super Admin', () => {
    assert.equal(avisoPorEntrarSinEmpresa({ registroAbierto: true }), 'ninguno');
    assert.equal(avisoPorEntrarSinEmpresa({ registroAbierto: false }), 'super_admin');
  });

  it('los mails del Super Admin: los de SUPER_ADMIN_EMAILS o, si no hay, el de su usuario', async () => {
    assert.deepEqual(await mailsDelSuperAdmin({ emails: ['a@x.com'], uid: 'u1', buscarMail: async () => 'b@x.com' }), ['a@x.com']);
    assert.deepEqual(await mailsDelSuperAdmin({ emails: [], uid: 'u1', buscarMail: async () => 'B@X.com' }), ['b@x.com']);
    assert.deepEqual(await mailsDelSuperAdmin({ emails: [], uid: '', buscarMail: async () => 'b@x.com' }), []);
    assert.deepEqual(await mailsDelSuperAdmin({ emails: [], uid: 'u1', buscarMail: async () => { throw new Error('no está'); } }), []);
  });
});

describe('CV-78 · vuelve a mandar el formulario antes de confirmar', () => {
  it('le llega otro código para la misma alta, no "Tu link para entrar"', async () => {
    const email = `beto-${sufijo}@test.halyon`;
    const desde = mails().length;
    for (let i = 0; i < 2; i++) {
      const r = await call('POST', '/api/public/registro', { body: { email, acepta_terminos: true }, headers: { 'x-forwarded-for': ip() } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      await esperarRegistros();
    }
    assert.deepEqual(nuevos(desde).map((m) => [m.to, m.plantilla]), [[email, 'codigo'], [email, 'codigo']]);
    const { count } = await db.from('registros').select('id', { count: 'exact', head: true }).eq('email', email).eq('estado', 'pendiente');
    assert.equal(count, 1, 'una sola alta pendiente');
  });
});

describe('CV-78 · el alta de punta a punta (modo beta, con mail)', () => {
  const email = `ana-${sufijo}@test.halyon`;
  const negocio = `Estudio Ana ${sufijo}`;
  let token;
  let empresa;
  const deAna = () => mails().filter((m) => m.to === email);

  it('1. deja el mail: le llega solo el código', async () => {
    const desde = mails().length;
    const r = await call('POST', '/api/public/registro', { body: { email, acepta_terminos: true }, headers: { 'x-forwarded-for': ip() } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await esperarRegistros();
    const n = nuevos(desde);
    assert.deepEqual(n.map((m) => [m.to, m.plantilla]), [[email, 'codigo']]);
    assert.match(n[0].subject, /^\d{6} es tu código/);
    // CV-77: el mail del código no muestra el link largo para copiar
    const m = _mailsSimulados.at(-1);
    assert.doesNotMatch(m.html, /copiá este link/);
    const link = new URL(m.text.match(/https?:\/\/\S+/)[0]);
    const e = await fetch(`${EMU}/identitytoolkit.googleapis.com/v1/accounts:signInWithEmailLink?key=clave-de-prueba`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, oobCode: link.searchParams.get('oobCode') }) }).then((x) => x.json());
    assert.ok(e.idToken, JSON.stringify(e));
    token = e.idToken;
  });

  it('2. entra sin empresa (la app pide varias cosas a la vez): no sale ningún mail, ni "pidió entrar"', async () => {
    const desde = mails().length;
    const rs = await Promise.all([call('GET', '/api/workspace', { as: token }), call('GET', '/api/workspace', { as: token }), call('GET', '/api/workspace', { as: token })]);
    for (const r of rs) assert.equal(r.body.code, 'user_not_registered');
    const p = await call('GET', '/api/registro/pendiente', { as: token });
    assert.equal(p.body.modo, 'aprobacion');
    await esperar(800);
    assert.deepEqual(nuevos(desde), [], 'ningún mail por entrar sin empresa');
    assert.ok(!mails().some((m) => /pidió entrar/.test(m.subject)));
  });

  it('3. completa los pasos: a ella "Recibimos el alta" y al Super Admin "Alta para habilitar", nada más', async () => {
    const desde = mails().length;
    const r = await call('POST', '/api/registro/completar', {
      as: token,
      headers: { 'x-forwarded-for': ip() },
      body: { nombre: 'Ana Pérez', negocio, plantilla: 'turnos', tipo_negocio: 'servicios', pais: 'AR', acepta_terminos: true },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.empresa.alta, 'esperando');
    empresa = r.body.empresa.id;
    empresasCreadas.push(empresa);
    await esperarRegistros();
    const n = nuevos(desde).sort((a, b) => a.to.localeCompare(b.to));
    assert.deepEqual(n.map((m) => [m.to, m.plantilla]).sort(), [[email, 'alta_recibida'], [maxi.email, 'aviso']].sort());
    const alCliente = n.find((m) => m.to === email);
    assert.equal(alCliente.subject, `Recibimos el alta de ${negocio}`);
    const alSuper = n.find((m) => m.to === maxi.email);
    assert.match(alSuper.subject, new RegExp(`Alta para habilitar: ${negocio}`));
    assert.match(_mailsSimulados.find((m) => m.to === maxi.email && m.plantilla === 'aviso').text, /sos Super Admin/);
    // Su intento de entrar sin empresa ya no queda como pedido
    const { count } = await db.from('pending_signups').select('id', { count: 'exact', head: true }).ilike('email', email);
    assert.equal(count, 0);
  });

  it('4. mientras espera, entrar no manda nada', async () => {
    const desde = mails().length;
    const ws = await call('GET', '/api/workspace', { as: token });
    assert.equal(ws.body.code, 'alta_esperando');
    await esperar(300);
    assert.deepEqual(nuevos(desde), []);
  });

  it('5. el Super Admin la habilita: a ella le llega la bienvenida, nada más', async () => {
    const desde = mails().length;
    const h = await call('POST', `/api/super/altas/${empresa}/habilitar`, { as: maxi });
    assert.equal(h.status, 200, JSON.stringify(h.body));
    await esperar(500);
    assert.deepEqual(nuevos(desde).map((m) => [m.to, m.plantilla]), [[email, 'bienvenida']]);
  });

  it('en total: 3 mails a ella, 1 al Super Admin y ninguno al equipo de Halyon', () => {
    assert.deepEqual(deAna().map((m) => m.plantilla), ['codigo', 'alta_recibida', 'bienvenida']);
    assert.deepEqual(mails().filter((m) => m.to === maxi.email).map((m) => m.plantilla), ['aviso']);
    const alEquipo = mails().filter((m) => equipoHalyon.includes(String(m.to).toLowerCase()));
    assert.deepEqual(alEquipo, [], 'nada al equipo de la empresa por defecto');
  });
});

describe('CV-78 · otros caminos', () => {
  it('entra con Google sin pasar por el registro: ve el alta y no sale ningún mail', async () => {
    const uid = `test-g78-${sufijo}`;
    const gmail = `gabi-${sufijo}@test.halyon`;
    await ensureEmulatorUser(uid, gmail);
    const g = tokenFor(uid, gmail, { name: 'Gabi Google', firebase: { identities: { 'google.com': ['1'] }, sign_in_provider: 'google.com' } });
    const desde = mails().length;
    const ws = await call('GET', '/api/workspace', { as: g });
    assert.equal(ws.body.code, 'user_not_registered');
    const p = await call('GET', '/api/registro/pendiente', { as: g });
    assert.equal(p.body.registro_abierto, true, 'la app le muestra los pasos del alta');
    await esperar(800);
    assert.deepEqual(nuevos(desde), []);
    // Queda como pedido en Super Admin (sin mail) hasta que complete el alta
    const { count } = await db.from('pending_signups').select('id', { count: 'exact', head: true }).eq('firebase_uid', uid);
    assert.equal(count, 1);
  });

  it('con el registro abierto (sin beta): solo la bienvenida, nada al Super Admin', async () => {
    const antes = process.env.REGISTRO_PROPIO;
    process.env.REGISTRO_PROPIO = 'abierto';
    try {
      const uid = `test-ab78-${sufijo}`;
      const mail = `beto-${sufijo}@test.halyon`;
      await ensureEmulatorUser(uid, mail);
      const t = tokenFor(uid, mail, { name: 'Beto', firebase: { identities: { 'google.com': ['1'] }, sign_in_provider: 'google.com' } });
      const desde = mails().length;
      await call('GET', '/api/workspace', { as: t });
      const r = await call('POST', '/api/registro/completar', { as: t, headers: { 'x-forwarded-for': ip() }, body: { nombre: 'Beto', negocio: `Beto Ventas ${sufijo}`, plantilla: 'ventas', acepta_terminos: true } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      empresasCreadas.push(r.body.empresa.id);
      await esperarRegistros();
      await esperar(500);
      assert.deepEqual(nuevos(desde).map((m) => [m.to, m.plantilla]), [[mail, 'bienvenida']]);
    } finally {
      process.env.REGISTRO_PROPIO = antes;
    }
  });

  it('con el registro cerrado, alguien sin empresa es un pedido de acceso: un mail solo al Super Admin, una vez', async () => {
    const uid = `test-cerr-${sufijo}`;
    const mail = `caro-${sufijo}@test.halyon`;
    const desde = mails().length;
    await recordPendingSignup({ uid, email: mail, displayName: 'Caro' }, { abierto: false });
    await recordPendingSignup({ uid, email: mail, displayName: 'Caro' }, { abierto: false });
    const n = nuevos(desde);
    assert.deepEqual(n.map((m) => [m.to, m.plantilla]), [[maxi.email, 'aviso']]);
    assert.match(n[0].subject, /pidió entrar/);
    assert.match(_mailsSimulados.at(-1).text, /Super Admin → Pedidos/);
  });

  it('una prueba no avisa que vence mientras el alta espera que la habiliten', async () => {
    const hasta = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const w = await createWorkspace({ name: 'Espera CV78', members: [{ role: 'owner' }], extra: { config: { alta: { estado: 'esperando' }, plan: { nombre: 'Negocio' }, prueba: { hasta } } } });
    const desde = mails().length;
    const r1 = await revisarPruebas(new Date(), { solo: [w.id] });
    assert.deepEqual(r1, { vencidas: 0, avisadas: 0 });
    // Ya habilitada, sí avisa (a su dueña)
    await db.from('workspaces').update({ config: { alta: { estado: 'habilitada' }, plan: { nombre: 'Negocio' }, prueba: { hasta } } }).eq('id', w.id);
    const r2 = await revisarPruebas(new Date(), { solo: [w.id] });
    assert.equal(r2.avisadas, 1);
    await esperar(500);
    assert.deepEqual(nuevos(desde).map((m) => [m.to, m.plantilla]), [[w.users[0].email, 'aviso_plan']]);
    for (const t of ['notificaciones', 'avisos_enviados']) await db.from(t).delete().eq('workspace_id', w.id);
  });
});
