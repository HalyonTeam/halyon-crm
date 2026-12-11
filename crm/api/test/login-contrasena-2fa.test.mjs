// Login nuevo (30/09): entrar con mail y contraseña, el link solo de respaldo
// (crear la contraseña, "olvidé", invitación), la verificación en dos pasos
// por mail validada por la API, cuentas unidas por mail y el soporte que en
// una empresa demo actúa como su dueño. Mail simulado: no sale nada real.
import { randomBytes, randomUUID } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, ensureEmulatorUser, stopApi, tokenFor } from './helpers.mjs';

const { _mailsSimulados } = await import('../src/lib/email.js');
const { esperarLinksDeEntrada } = await import('../src/routes/entrar.js');
const { olvidarSeguridad, huellaDe, nombreDelNavegador } = await import('../src/services/dos-pasos.js');
const { _cubetas } = await import('../src/lib/limite.js');

const EMU = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const PROJECT = process.env.FIREBASE_PROJECT_ID || 'demo-halyon';
const rnd = () => randomBytes(4).toString('hex');
const ip = () => `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const mailsA = (email) => _mailsSimulados.filter((m) => m.to === email);
const ultimoA = (email) => mailsA(email).at(-1);
const codigoDe = (mail) => mail?.subject.match(/^(\d{6}) /)?.[1];
const emu = (ruta, body, admin = false) =>
  fetch(admin ? `${EMU}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/${ruta}` : `${EMU}/identitytoolkit.googleapis.com/v1/${ruta}?key=clave-de-prueba`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(admin ? { authorization: 'Bearer owner' } : {}) },
    body: JSON.stringify(body),
  }).then((r) => r.json());
const dispositivo = (token) => ({ 'x-halyon-dispositivo': token });

let empresa;
let duena;
let vendedor;
const super_ = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const personas = [];

before(async () => {
  empresa = await createWorkspace({ name: 'Login', members: [{ role: 'owner' }, { role: 'vendedor' }] });
  [duena, vendedor] = empresa.users;
  personas.push(duena.email, vendedor.email, super_.email);
});

after(async () => {
  await db.from('dispositivos_confiables').delete().in('email', personas);
  await db.from('seguridad_cuentas').delete().in('email', personas);
  await db.from('auditoria').delete().in('actor_email', personas);
  await cleanup();
  await stopApi();
});

/** Pide un código (espera a que pase el minuto de espera si hace falta) y lo devuelve del mail. */
async function pedirCodigo(persona, motivo = 'entrar') {
  await db.from('seguridad_cuentas').update({ codigo_enviado_at: null }).eq('email', persona.email);
  const r = await call('POST', '/api/cuenta/dos-pasos/codigo', { as: persona, body: { motivo }, headers: { 'x-forwarded-for': ip() } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return codigoDe(ultimoA(persona.email));
}

/** Prende los dos pasos y devuelve el token de este "navegador". */
async function prender(persona) {
  const codigo = await pedirCodigo(persona, 'prender');
  const r = await call('POST', '/api/cuenta/dos-pasos/confirmar', { as: persona, body: { codigo, prender: true }, headers: { 'x-forwarded-for': ip() } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.token;
}

describe('Crear la contraseña y "Olvidé mi contraseña"', () => {
  it('a un invitado le llega el link con la marca, entra con él, crea su contraseña y después entra con la contraseña', async () => {
    const email = `invitada-${rnd()}@test.halyon`;
    personas.push(email);
    await db.from('team_members').insert({ workspace_id: empresa.id, email, name: 'Invitada', role: 'vendedor', status: 'pendiente' });
    const r = await call('POST', '/api/public/entrar/contrasena', { body: { email, motivo: 'crear' }, headers: { 'x-forwarded-for': ip() } });
    await esperarLinksDeEntrada();
    assert.equal(r.status, 200);
    const mail = ultimoA(email);
    assert.ok(mail, 'le llegó el mail');
    assert.match(mail.subject, /Creá tu contraseña/);
    assert.doesNotMatch(`${mail.text}${mail.html}`, /firebaseapp|nexo/i, 'sin nada de Firebase ni de Nexo');
    const link = new URL(mail.text.match(/https?:\/\/\S+/)[0]);
    assert.equal(link.pathname, '/login');
    assert.equal(link.searchParams.get('contrasena'), '1', 'vuelve a "Creá tu contraseña"');
    const entra = await emu('accounts:signInWithEmailLink', { email, oobCode: link.searchParams.get('oobCode') });
    assert.ok(entra.idToken, JSON.stringify(entra));
    // La app hace updatePassword: la contraseña la guarda Firebase
    const conClave = await emu('accounts:update', { idToken: entra.idToken, password: 'una-frase-larga', returnSecureToken: true });
    assert.ok(conClave.idToken, JSON.stringify(conClave));
    assert.equal((await call('POST', '/api/cuenta/contrasena/lista', { as: conClave.idToken })).status, 200);
    const conPass = await emu('accounts:signInWithPassword', { email, password: 'una-frase-larga', returnSecureToken: true });
    assert.equal(conPass.localId, entra.localId, 'la misma cuenta');
    const ws = await call('GET', '/api/workspace', { as: conPass.idToken });
    assert.equal(ws.status, 200, 'entra a su empresa con la contraseña');
    assert.equal(ws.body.me.email, email);
    const seg = await call('GET', '/api/cuenta/seguridad', { as: conPass.idToken });
    assert.equal(seg.body.contrasena, true);
    assert.ok(mailsA(email).some((m) => /Creaste tu contraseña/.test(m.subject)), 'le avisa por mail que creó la contraseña');
  });

  it('"Olvidé" y "crear" responden lo mismo, exista o no el mail, y a uno desconocido no le llega nada', async () => {
    const desconocido = `nadie-${rnd()}@gmail.com`;
    const a = await call('POST', '/api/public/entrar/contrasena', { body: { email: desconocido, motivo: 'olvido' }, headers: { 'x-forwarded-for': ip() } });
    const b = await call('POST', '/api/public/entrar/contrasena', { body: { email: duena.email, motivo: 'olvido' }, headers: { 'x-forwarded-for': ip() } });
    const c = await call('POST', '/api/public/entrar/contrasena', { body: { email: desconocido, motivo: 'crear' }, headers: { 'x-forwarded-for': ip() } });
    await esperarLinksDeEntrada();
    assert.deepEqual(a.body, b.body);
    assert.deepEqual(a.body, c.body);
    assert.equal(mailsA(desconocido).length, 0);
    assert.match(ultimoA(duena.email).subject, /contraseña nueva/);
  });

  it('valida el mail y limita por mail y por IP', async () => {
    assert.equal((await call('POST', '/api/public/entrar/contrasena', { body: { email: 'no-es-mail' } })).status, 400);
    const otro = `limite-${rnd()}@test.halyon`;
    const estados = [];
    for (let i = 0; i < 5; i++) estados.push((await call('POST', '/api/public/entrar/contrasena', { body: { email: otro }, headers: { 'x-forwarded-for': ip() } })).status);
    assert.deepEqual(estados, [200, 200, 200, 200, 429]);
    const fija = ip();
    const porIp = [];
    for (let i = 0; i < 11; i++) porIp.push((await call('POST', '/api/public/entrar/contrasena', { body: { email: `ip-${i}-${rnd()}@test.halyon` }, headers: { 'x-forwarded-for': fija } })).status);
    assert.equal(porIp.at(-1), 429);
    await esperarLinksDeEntrada();
  });

  it('una cuenta con contraseña creada por otro con un mail ajeno (sin verificar) pierde esa contraseña cuando el dueño entra con el link', async () => {
    const email = `tomada-${rnd()}@test.halyon`;
    personas.push(email);
    const intruso = await emu('accounts:signUp', { email, password: 'clave-del-intruso', returnSecureToken: true });
    assert.ok(intruso.idToken);
    // Sin mail verificado no entra a nada
    await db.from('team_members').insert({ workspace_id: empresa.id, email, name: 'Tomada', role: 'vendedor', status: 'pendiente' });
    assert.equal((await call('GET', '/api/workspace', { as: intruso.idToken })).status, 403);
    await call('POST', '/api/public/entrar/contrasena', { body: { email }, headers: { 'x-forwarded-for': ip() } });
    await esperarLinksDeEntrada();
    // Auditoría 14/10: pedir el link (sin demostrar el mail) ya no cambia la contraseña: solo marca la cuenta
    const todavia = await emu('accounts:signInWithPassword', { email, password: 'clave-del-intruso', returnSecureToken: true });
    assert.ok(todavia.idToken, 'pedir un link no rompe la contraseña de nadie');
    // El dueño real entra con el link: el mail queda confirmado y el pase trae la marca
    await emu('accounts:update', { localId: intruso.localId, emailVerified: true }, true);
    const conMail = await emu('accounts:signInWithPassword', { email, password: 'clave-del-intruso', returnSecureToken: true });
    assert.equal((await call('GET', '/api/workspace', { as: conMail.idToken })).status, 401, 'se cierran todas las sesiones');
    const otraVez = await emu('accounts:signInWithPassword', { email, password: 'clave-del-intruso', returnSecureToken: true });
    assert.ok(otraVez.error, 'la contraseña del intruso ya no sirve');
  });

  it('la invitación al equipo trae el botón para crear la contraseña', async () => {
    const email = `nuevo-${rnd()}@test.halyon`;
    personas.push(email);
    const r = await call('POST', '/api/team/invite', { as: duena, body: { email, role: 'vendedor' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    for (let i = 0; i < 40 && !ultimoA(email); i++) await new Promise((ok) => setTimeout(ok, 100));
    const mail = ultimoA(email);
    assert.ok(mail, 'le llegó la invitación');
    assert.match(mail.text, /creá tu contraseña/i);
    const link = new URL(mail.text.match(/Crear mi contraseña y entrar: (\S+)/)[1]);
    assert.equal(link.searchParams.get('contrasena'), '1');
    assert.equal(link.searchParams.get('invitacion'), '1');
    assert.equal(link.searchParams.get('mode'), 'signIn');
  });
});

describe('Verificación en dos pasos (la valida la API)', () => {
  let token;

  it('apagada: entra sin pedir nada y Mi cuenta lo dice', async () => {
    const seg = await call('GET', '/api/cuenta/seguridad', { as: duena });
    assert.equal(seg.status, 200);
    assert.equal(seg.body.dos_pasos, false);
    assert.equal(seg.body.dispositivo_ok, true);
    assert.equal((await call('GET', '/api/workspace', { as: duena })).status, 200);
  });

  it('prenderla pide el código del mail: uno equivocado no sirve y dice cuántos intentos quedan', async () => {
    const codigo = await pedirCodigo(duena, 'prender');
    assert.match(codigo, /^\d{6}$/);
    assert.match(ultimoA(duena.email).text, /prender la verificación/);
    const malo = String((Number(codigo) + 1) % 1_000_000).padStart(6, '0');
    const r = await call('POST', '/api/cuenta/dos-pasos/confirmar', { as: duena, body: { codigo: malo, prender: true } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'codigo_invalido');
    assert.equal(r.body.restantes, 4);
    assert.equal((await call('GET', '/api/cuenta/seguridad', { as: duena })).body.dos_pasos, false, 'sigue apagada');
    const ok = await call('POST', '/api/cuenta/dos-pasos/confirmar', { as: duena, body: { codigo, prender: true } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.dos_pasos, true);
    token = ok.body.token;
    assert.match(token, /^[0-9a-f-]{36}\.[A-Za-z0-9_-]+$/);
    // Solo se guarda la huella, nunca el token
    const { data } = await db.from('dispositivos_confiables').select('huella, nombre').eq('email', duena.email);
    assert.ok(data.some((d) => d.huella === huellaDe(token)));
    assert.ok(!JSON.stringify(data).includes(token.split('.')[1]));
  });

  it('prendida: sin el dispositivo de confianza la API no deja pasar (en ninguna ruta)', async () => {
    for (const ruta of ['/api/workspace', '/api/contacts', '/api/team', '/api/registro/pendiente']) {
      const r = await call('GET', ruta, { as: duena });
      assert.equal(r.status, 403, ruta);
      assert.equal(r.body.code, 'dos_pasos_requerido', ruta);
    }
    assert.equal((await call('GET', '/api/workspace', { as: duena, headers: dispositivo('basura') })).status, 403);
    assert.equal((await call('GET', '/api/workspace', { as: duena, headers: dispositivo(`${token.split('.')[0]}.${'x'.repeat(43)}`) })).status, 403, 'con el id bueno y el secreto falso tampoco');
    const bien = await call('GET', '/api/workspace', { as: duena, headers: dispositivo(token) });
    assert.equal(bien.status, 200);
    // Las rutas para conseguir el dispositivo sí andan
    const seg = await call('GET', '/api/cuenta/seguridad', { as: duena });
    assert.equal(seg.body.requerido, true);
    assert.equal(seg.body.dispositivo_ok, false);
    assert.equal((await call('GET', '/api/cuenta/seguridad', { as: duena, headers: dispositivo(token) })).body.dispositivo_ok, true);
  });

  it('el token de otra persona no sirve', async () => {
    const tokenVendedor = await prender(vendedor);
    assert.equal((await call('GET', '/api/workspace', { as: duena, headers: dispositivo(tokenVendedor) })).status, 403);
    assert.equal((await call('GET', '/api/workspace', { as: vendedor, headers: dispositivo(token) })).status, 403);
    assert.equal((await call('GET', '/api/workspace', { as: vendedor, headers: dispositivo(tokenVendedor) })).status, 200);
    await call('POST', '/api/cuenta/dos-pasos/apagar', { as: vendedor, headers: dispositivo(tokenVendedor) });
  });

  it('desde otro dispositivo pide el código y lo deja de confianza; al cerrar sesión lo vuelve a pedir', async () => {
    const codigo = await pedirCodigo(duena);
    assert.match(ultimoA(duena.email).text, /Tu código para entrar/);
    const r = await call('POST', '/api/cuenta/dos-pasos/confirmar', { as: duena, body: { codigo }, headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1' } });
    assert.equal(r.status, 200);
    const celular = r.body.token;
    assert.equal((await call('GET', '/api/workspace', { as: duena, headers: dispositivo(celular) })).status, 200);
    const lista = await call('GET', '/api/cuenta/dispositivos', { as: duena, headers: dispositivo(celular) });
    assert.ok(lista.body.dispositivos.some((d) => d.actual && d.nombre === 'Safari en iPhone'));
    // Cerrar sesión: el token de ese dispositivo deja de servir
    assert.equal((await call('POST', '/api/cuenta/dispositivo/salir', { as: duena, headers: dispositivo(celular) })).body.revocado, true);
    const despues = await call('GET', '/api/workspace', { as: duena, headers: dispositivo(celular) });
    assert.equal(despues.status, 403);
    assert.equal(despues.body.code, 'dos_pasos_requerido');
    assert.equal((await call('GET', '/api/workspace', { as: duena, headers: dispositivo(token) })).status, 200, 'el otro sigue');
  });

  it('el código vence, tiene 5 intentos y espera para reenviar', async () => {
    const codigo = await pedirCodigo(duena);
    const otra = await call('POST', '/api/cuenta/dos-pasos/codigo', { as: duena, body: {} });
    assert.equal(otra.status, 429, 'hay que esperar un minuto');
    assert.ok(otra.body.reenviar_en > 0);
    const malo = String((Number(codigo) + 7) % 1_000_000).padStart(6, '0');
    for (let i = 0; i < 5; i++) await call('POST', '/api/cuenta/dos-pasos/confirmar', { as: duena, body: { codigo: malo } });
    assert.equal((await call('POST', '/api/cuenta/dos-pasos/confirmar', { as: duena, body: { codigo } })).status, 400, 'al quinto error el bueno tampoco sirve');
    const nuevo = await pedirCodigo(duena);
    await db.from('seguridad_cuentas').update({ codigo_vence_at: new Date(Date.now() - 1000).toISOString() }).eq('email', duena.email);
    assert.equal((await call('POST', '/api/cuenta/dos-pasos/confirmar', { as: duena, body: { codigo: nuevo } })).status, 400, 'vencido');
    assert.equal((await call('POST', '/api/cuenta/dos-pasos/confirmar', { as: duena, body: { codigo: '12' } })).body.code, 'codigo_formato');
  });

  it('apagarla solo desde un dispositivo de confianza, y avisa por mail', async () => {
    const sin = await call('POST', '/api/cuenta/dos-pasos/apagar', { as: duena });
    assert.equal(sin.status, 403);
    assert.equal(sin.body.code, 'dos_pasos_requerido');
    const r = await call('POST', '/api/cuenta/dos-pasos/apagar', { as: duena, headers: dispositivo(token) });
    assert.equal(r.status, 200);
    assert.match(ultimoA(duena.email).subject, /Apagaste la verificación en dos pasos/);
    assert.equal((await call('GET', '/api/workspace', { as: duena })).status, 200, 'ya no pide nada');
    const { data } = await db.from('auditoria').select('accion').eq('actor_email', duena.email).in('accion', ['dos_pasos_prendido', 'dos_pasos_apagado']);
    assert.deepEqual(data.map((x) => x.accion).sort(), ['dos_pasos_apagado', 'dos_pasos_prendido']);
  });

  it('el Super Admin (sin empresa) también la puede prender, y Super Admin la exige', async () => {
    const t = await prender(super_);
    assert.equal((await call('GET', '/api/super/empresas', { as: super_ })).status, 403);
    assert.equal((await call('GET', '/api/super/empresas', { as: super_, headers: dispositivo(t) })).status, 200);
    // Y en modo soporte también
    assert.equal((await call('GET', '/api/workspace', { as: super_, headers: { 'x-halyon-soporte': empresa.id } })).status, 403);
    assert.equal((await call('GET', '/api/workspace', { as: super_, headers: { 'x-halyon-soporte': empresa.id, ...dispositivo(t) } })).status, 200);
    await call('POST', '/api/cuenta/dos-pasos/apagar', { as: super_, headers: dispositivo(t) });
  });
});

describe('Equipo: quién la tiene y el dueño la puede pedir a todos', () => {
  it('el dueño ve quién la tiene prendida', async () => {
    const t = await prender(vendedor);
    const r = await call('GET', '/api/team', { as: duena });
    assert.equal(r.status, 200);
    assert.equal(r.body.members.find((m) => m.email === vendedor.email).dos_pasos, true);
    assert.equal(r.body.members.find((m) => m.email === duena.email).dos_pasos, false);
    assert.equal(r.body.seguridad.exigir_dos_pasos, false, 'apagado por defecto');
    await call('POST', '/api/cuenta/dos-pasos/apagar', { as: vendedor, headers: dispositivo(t) });
  });

  it('solo el dueño la exige; con eso a todos se les pide el código y no la pueden apagar', async () => {
    assert.equal((await call('PUT', '/api/team/seguridad', { as: vendedor, body: { exigir_dos_pasos: true } })).status, 403);
    assert.equal((await call('PUT', '/api/team/seguridad', { as: duena, body: { exigir_dos_pasos: true } })).status, 200);
    const r = await call('GET', '/api/contacts', { as: vendedor });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'dos_pasos_requerido');
    const seg = await call('GET', '/api/cuenta/seguridad', { as: vendedor });
    assert.equal(seg.body.requerido, true);
    assert.equal(seg.body.dos_pasos, false);
    assert.ok(seg.body.exigido_por.length === 1);
    const codigo = await pedirCodigo(vendedor);
    const t = (await call('POST', '/api/cuenta/dos-pasos/confirmar', { as: vendedor, body: { codigo } })).body.token;
    assert.equal((await call('GET', '/api/contacts', { as: vendedor, headers: dispositivo(t) })).status, 200);
    assert.equal((await call('POST', '/api/cuenta/dos-pasos/apagar', { as: vendedor, headers: dispositivo(t) })).status, 409);
    // El dueño la vuelve a dejar apagada (con su propio dispositivo, porque ahora también se la piden)
    const cd = await pedirCodigo(duena);
    const td = (await call('POST', '/api/cuenta/dos-pasos/confirmar', { as: duena, body: { codigo: cd } })).body.token;
    assert.equal((await call('PUT', '/api/team/seguridad', { as: duena, body: { exigir_dos_pasos: false }, headers: dispositivo(td) })).status, 200);
    assert.equal((await call('GET', '/api/contacts', { as: vendedor })).status, 200);
  });
});

describe('Cuentas unidas por mail', () => {
  it('con otra cuenta de login pero el mismo mail verificado es la misma persona: queda el uid nuevo y no se duplica', async () => {
    const ws = await createWorkspace({ name: 'Unir', members: [{ role: 'owner' }] });
    const email = `unida-${rnd()}@test.halyon`;
    personas.push(email);
    const { data: fila } = await db.from('team_members').insert({ workspace_id: ws.id, email, name: 'Unida', role: 'vendedor', status: 'activo', firebase_uid: `test-viejo-${rnd()}` }).select('id').single();
    const nueva = { uid: `test-nuevo-${rnd()}`, email };
    await ensureEmulatorUser(nueva.uid, email);
    const r = await call('GET', '/api/workspace', { as: nueva });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.me.id, fila.id, 'la misma persona del equipo');
    const { data } = await db.from('team_members').select('id, firebase_uid').eq('workspace_id', ws.id).eq('email', email);
    assert.equal(data.length, 1, 'sin duplicar');
    assert.equal(data[0].firebase_uid, nueva.uid, 'queda guardado el uid nuevo');
  });

  it('con el mail sin verificar no se une a nada', async () => {
    const ws = await createWorkspace({ name: 'NoUnir', members: [{ role: 'owner' }] });
    const email = `sinverif-${rnd()}@test.halyon`;
    const viejo = `test-viejo-${rnd()}`;
    await db.from('team_members').insert({ workspace_id: ws.id, email, name: 'X', role: 'vendedor', status: 'activo', firebase_uid: viejo });
    const otro = `test-otro-${rnd()}`;
    await ensureEmulatorUser(otro, email, { emailVerified: false });
    const r = await call('GET', '/api/workspace', { as: tokenFor(otro, email, { email_verified: false }) });
    assert.equal(r.status, 403);
    const { data } = await db.from('team_members').select('firebase_uid').eq('workspace_id', ws.id).eq('email', email).single();
    assert.equal(data.firebase_uid, viejo);
  });
});

describe('Soporte en una empresa demo: actúa como su dueño', () => {
  let demo;
  let real;
  let duenoDemo;

  before(async () => {
    demo = await createWorkspace({ name: 'Demo', members: [{ role: 'vendedor' }], extra: { config: { demo: true } } });
    real = await createWorkspace({ name: 'Real', members: [{ role: 'owner' }] });
    const { data } = await db
      .from('team_members')
      .insert({ workspace_id: demo.id, email: `duena-${rnd()}@demo.test.halyon`, name: 'Dueña demo', role: 'owner', roles: ['owner'], status: 'pendiente' })
      .select('id, email')
      .single();
    duenoDemo = data;
  });

  after(async () => {
    for (const id of [demo.id, real.id]) for (const t of ['notificaciones', 'actividad', 'cuentas_canal', 'dispositivos_push']) await db.from(t).delete().eq('workspace_id', id);
    await db.from('auditoria').delete().eq('actor_uid', super_.uid);
  });

  const comoSoporte = (id, extra = {}) => ({ 'x-halyon-soporte': id, ...extra });

  it('en la demo edita lo personal (nombre, avisos, calendario) y queda en el dueño demo, activado', async () => {
    const ws = await call('GET', '/api/workspace', { as: super_, headers: comoSoporte(demo.id) });
    assert.equal(ws.status, 200);
    assert.equal(ws.body.soporte, true);
    assert.equal(ws.body.soporte_demo, true);
    assert.equal(ws.body.me.id, duenoDemo.id, 'es el dueño demo');
    const yo = await call('PATCH', '/api/yo', { as: super_, headers: comoSoporte(demo.id), body: { name: 'Maxi probando', telefono: '249 400-0000' } });
    assert.equal(yo.status, 200, JSON.stringify(yo.body));
    const { data } = await db.from('team_members').select('name, status').eq('id', duenoDemo.id).single();
    assert.equal(data.name, 'Maxi probando');
    assert.equal(data.status, 'activo', 'la invitación del dueño demo quedó activa');
    assert.equal((await call('POST', '/api/me/calendario', { as: super_, headers: comoSoporte(demo.id) })).status, 200);
    const avisos = await call('GET', '/api/yo/avisos', { as: super_, headers: comoSoporte(demo.id) });
    assert.equal(avisos.status, 200);
    assert.equal((await call('PUT', '/api/yo/avisos', { as: super_, headers: comoSoporte(demo.id), body: {} })).status, 200);
  });

  it('en la demo lo que va a cuentas de prueba no pide confirmar, pero conectar un canal real y crear empresas sí', async () => {
    const bot = await call('PUT', '/api/ajustes/bot', { as: super_, headers: comoSoporte(demo.id), body: {} });
    assert.notEqual(bot.body?.code, 'soporte_confirmar');
    const conectar = await call('POST', '/api/canales/conectar', { as: super_, headers: comoSoporte(demo.id), body: { canal: 'whatsapp' } });
    assert.equal(conectar.status, 409);
    assert.equal(conectar.body.code, 'soporte_confirmar');
    assert.equal((await call('POST', '/api/me/empresas', { as: super_, headers: comoSoporte(demo.id), body: { nombre: 'Otra' } })).status, 403);
  });

  it('todo queda en la auditoría como "soporte actuando como dueño (demo)"', async () => {
    const { data } = await db.from('auditoria').select('accion, detalle').eq('workspace_id', demo.id).eq('accion', 'soporte_cambio');
    assert.ok(data.some((a) => a.detalle.ruta === '/api/yo' && a.detalle.como_dueno_demo === true && a.detalle.miembro === duenoDemo.id));
  });

  it('en una empresa real sigue como siempre: lo personal no se usa', async () => {
    const yo = await call('PATCH', '/api/yo', { as: super_, headers: comoSoporte(real.id), body: { name: 'No' } });
    assert.equal(yo.status, 403);
    assert.equal(yo.body.code, 'soporte_sin_persona');
    const ws = await call('GET', '/api/workspace', { as: super_, headers: comoSoporte(real.id) });
    assert.equal(ws.body.soporte_demo, false);
    assert.equal(ws.body.me, null);
    const bot = await call('PUT', '/api/ajustes/bot', { as: super_, headers: comoSoporte(real.id), body: {} });
    assert.equal(bot.body.code, 'soporte_confirmar');
  });

  it('un usuario común no puede usarlo en la demo, ni marcándola demo desde el navegador', async () => {
    const [vend] = demo.users;
    const r = await call('PATCH', '/api/yo', { as: vend, headers: comoSoporte(demo.id), body: { name: 'Hack' } });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'soporte_no_permitido');
    const conEncabezado = await call('PATCH', '/api/yo', { as: super_, headers: comoSoporte(real.id, { 'x-halyon-demo': '1' }), body: { name: 'No' } });
    assert.equal(conEncabezado.body.code, 'soporte_sin_persona', 'la demo la decide la API, no un encabezado');
  });
});

describe('Piezas', () => {
  it('nombre corto del navegador', () => {
    assert.equal(nombreDelNavegador('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'), 'Chrome en Mac');
    assert.equal(nombreDelNavegador('Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36'), 'Chrome en Android');
    assert.equal(nombreDelNavegador(''), 'Navegador');
  });

  it('el caché se puede olvidar', () => {
    olvidarSeguridad();
    assert.ok(_cubetas instanceof Map);
    assert.ok(randomUUID());
  });
});
