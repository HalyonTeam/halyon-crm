// Bloque 8 (2.8 / A6): registro propio y planes. Una persona sin invitación
// se registra (con mail o con Google), entra, tiene su empresa con la
// plantilla del rubro y 14 días del plan Negocio; al vencer (simulado)
// vuelve al plan gratis (Prueba) con sus datos intactos, con avisos antes.
// Cuidados: mail verificado, términos, límites por IP, campo trampa, sin
// empresas repetidas. Super Admin ve los registros y las pruebas.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
delete process.env.TURNSTILE_SECRET_KEY;
// Esto prueba la prueba de 14 días: la de después de la beta (06/10)
process.env.HALYON_BETA = 'cerrada';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, ensureEmulatorUser, stopApi, tokenFor } from './helpers.mjs';

const { _mailsSimulados } = await import('../src/lib/email.js');
const { esperarRegistros } = await import('../src/routes/registro.js');
const { esperarLinksDeEntrada } = await import('../src/routes/entrar.js');
const { revisarPruebas, estadoPrueba, DIAS_PRUEBA } = await import('../src/services/prueba.js');
const EMU = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const DIA = 86_400_000;

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const ip = () => `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const sufijo = randomBytes(3).toString('hex');
const empresasCreadas = [];
let casa;

const registro = (body, extra = {}) => call('POST', '/api/public/registro', { body, headers: { 'x-forwarded-for': ip(), ...extra } });
const mailsA = (email) => _mailsSimulados.filter((m) => m.to === email);

/** Entra con el link del mail como hace la app: devuelve el idToken del emulador. */
async function entrarConElLink(email) {
  const [mail] = mailsA(email);
  assert.ok(mail, `le llegó el mail a ${email}`);
  const link = new URL(mail.text.match(/https?:\/\/\S+/)[0]);
  assert.equal(link.pathname, '/login');
  assert.equal(link.searchParams.get('registro'), '1', 'el link vuelve a la app marcado como registro');
  const r = await fetch(`${EMU}/identitytoolkit.googleapis.com/v1/accounts:signInWithEmailLink?key=clave-de-prueba`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, oobCode: link.searchParams.get('oobCode') }),
  }).then((x) => x.json());
  assert.ok(r.idToken, JSON.stringify(r));
  return { token: r.idToken, uid: r.localId, mail };
}

before(async () => {
  casa = await createWorkspace({ name: 'Casa', members: [] });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
});

after(async () => {
  await db.from('registros').delete().ilike('email', `%-${sufijo}@test.halyon`);
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  for (const id of empresasCreadas) {
    for (const t of ['notificaciones', 'avisos_enviados', 'auditoria', 'contacts']) await db.from(t).delete().eq('workspace_id', id);
    await db.from('workspaces').delete().eq('id', id);
  }
  await cleanup();
  await stopApi();
});

describe('Registro propio (Bloque 8)', () => {
  const email = `lucia-${sufijo}@test.halyon`;
  let empresa;
  let token;
  let uid;

  it('con mail: deja sus datos, le llega el link de Halyon (sin nombrar al proveedor) y con eso entra sin empresa', async () => {
    const r = await registro({ nombre: 'Lucía Prueba', email, telefono: '+54 9 249 400 0456', negocio: `Estudio Sol ${sufijo}`, plantilla: 'turnos', acepta_terminos: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.mensaje, /mail/);
    await esperarRegistros();
    const { data: reg } = await db.from('registros').select('estado, plantilla, origen').ilike('email', email).single();
    assert.deepEqual(reg, { estado: 'pendiente', plantilla: 'turnos', origen: 'mail' });
    const entrada = await entrarConElLink(email);
    token = entrada.token;
    uid = entrada.uid;
    assert.doesNotMatch(`${entrada.mail.text}${entrada.mail.html}`, /kapso|zernio|firebaseapp/i);
    // Entró, pero todavía no tiene empresa: la app le muestra "Completá tu registro"
    const ws = await call('GET', '/api/workspace', { as: token });
    assert.equal(ws.status, 403);
    assert.equal(ws.body.code, 'user_not_registered');
  });

  it('lo que dejó en /registro se le devuelve para no volver a escribirlo', async () => {
    const r = await call('GET', '/api/registro/pendiente', { as: token });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.verificado, true);
    assert.equal(r.body.dias_prueba, DIAS_PRUEBA);
    assert.deepEqual(r.body.pendiente, { nombre: 'Lucía Prueba', telefono: '+54 9 249 400 0456', negocio: `Estudio Sol ${sufijo}`, plantilla: 'turnos', tipo_negocio: 'servicios' }, 'turnos de a uno si no eligió (Bloque 15)');
  });

  it('al completar se crea su empresa con la plantilla del rubro, ella como dueña, el primer ingreso pendiente y 14 días de Negocio', async () => {
    const r = await call('POST', '/api/registro/completar', { as: token, body: { nombre: 'Lucía Prueba', telefono: '+54 9 249 400 0456', negocio: `Estudio Sol ${sufijo}`, plantilla: 'turnos', acepta_terminos: true }, headers: { 'x-forwarded-for': ip() } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    empresa = r.body.empresa.id;
    empresasCreadas.push(empresa);
    assert.ok(r.body.empresa.prueba_hasta);
    const ws = await call('GET', '/api/workspace', { as: token });
    assert.equal(ws.status, 200, JSON.stringify(ws.body));
    assert.equal(ws.body.workspace.id, empresa);
    assert.deepEqual(ws.body.workspace.plantillas, ['turnos']);
    assert.equal(ws.body.workspace.primer_ingreso, 'pendiente');
    assert.equal(ws.body.role, 'owner');
    assert.equal(ws.body.me.telefono, '+54 9 249 400 0456');
    assert.equal(ws.body.workspace.prueba.plan_id, 'negocio');
    assert.equal(ws.body.workspace.prueba.dias, DIAS_PRUEBA);
    assert.equal(ws.body.workspace.prueba.vuelve_a, 'prueba');
    const plan = await call('GET', '/api/me/plan', { as: token });
    assert.equal(plan.body.plan.id, 'negocio');
    assert.equal(plan.body.prueba.dias, DIAS_PRUEBA);
    assert.equal(plan.body.ia.tope_usd, null, 'la empresa no ve dólares de IA (Maxi, 06/10)');
    const { data: reg } = await db.from('registros').select('estado, workspace_id, completado_at').ilike('email', email).single();
    assert.equal(reg.estado, 'completado');
    assert.equal(reg.workspace_id, empresa);
    assert.ok(reg.completado_at);
    // Puede empezar a trabajar: carga un cliente
    const c = await call('POST', '/api/contacts', { as: token, body: { name: 'Cliente de la prueba', phone: '+5492494000000' } });
    assert.equal(c.status, 201, JSON.stringify(c.body));
  });

  it('no se crea una segunda empresa para el mismo mail y el mismo negocio', async () => {
    const r = await call('POST', '/api/registro/completar', { as: token, body: { nombre: 'Lucía', negocio: `Estudio Sol ${sufijo}`, plantilla: 'turnos', acepta_terminos: true }, headers: { 'x-forwarded-for': ip() } });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'ya_tenes_empresa');
    const { count } = await db.from('team_members').select('id', { count: 'exact', head: true }).eq('firebase_uid', uid).is('deleted_at', null);
    assert.equal(count, 1);
  });

  it('al vencer la prueba (simulado) vuelve al plan gratis con sus datos intactos, y avisa antes (3 días y 1 día) una sola vez', async () => {
    const { data: w } = await db.from('workspaces').select('config').eq('id', empresa).single();
    const desde = new Date(w.config.prueba.desde);
    // Faltan 3 días
    let r = await revisarPruebas(new Date(desde.getTime() + (DIAS_PRUEBA - 2.8) * DIA), { solo: [empresa] });
    assert.equal(r.avisadas, 1);
    r = await revisarPruebas(new Date(desde.getTime() + (DIAS_PRUEBA - 2.5) * DIA), { solo: [empresa] });
    assert.equal(r.avisadas, 0, 'el aviso de 3 días no se repite');
    // Falta 1 día
    r = await revisarPruebas(new Date(desde.getTime() + (DIAS_PRUEBA - 0.8) * DIA), { solo: [empresa] });
    assert.equal(r.avisadas, 1);
    assert.equal(r.vencidas, 0);
    // Venció
    r = await revisarPruebas(new Date(desde.getTime() + (DIAS_PRUEBA + 0.1) * DIA), { solo: [empresa] });
    assert.equal(r.vencidas, 1);
    r = await revisarPruebas(new Date(desde.getTime() + (DIAS_PRUEBA + 1) * DIA), { solo: [empresa] });
    assert.equal(r.vencidas, 0, 'no vence dos veces');

    const { data: despues } = await db.from('workspaces').select('config, plantillas').eq('id', empresa).single();
    assert.equal(despues.config.plan.id, 'prueba', 'volvió al plan gratis');
    // CV-49: el plan Gratis no incluye IA (antes tenía USD 2)
    assert.equal(despues.config.ia.tope_usd_mes, 0, 'sin IA en Gratis');
    assert.equal(despues.config.plan.nombre, 'Gratis');
    assert.ok(despues.config.prueba.vencida_at);
    assert.equal(estadoPrueba(despues.config), null);
    assert.deepEqual(despues.plantillas, ['turnos'], 'la plantilla sigue igual');
    // Nada se borró
    const contactos = await call('GET', '/api/contacts', { as: token });
    assert.equal(contactos.status, 200);
    assert.ok(contactos.body.contacts.some((c) => c.name === "Cliente de la prueba"), JSON.stringify(contactos.body).slice(0, 400));
    const { data: equipo } = await db.from('team_members').select('id').eq('workspace_id', empresa).is('deleted_at', null);
    assert.equal(equipo.length, 1);
    // Los tres avisos a la dueña, en la app y por mail
    const { data: avisos } = await db.from('notificaciones').select('titulo, tipo').eq('workspace_id', empresa).order('created_at');
    assert.deepEqual(
      avisos.map((a) => a.titulo),
      ['Tu prueba de Negocio termina en 3 días', 'Tu prueba de Negocio termina mañana', 'Tu prueba de Negocio terminó'],
    );
    assert.ok(mailsA(email).some((m) => /termin/.test(m.subject)), 'también por mail');
    const plan = await call('GET', '/api/me/plan', { as: token });
    assert.equal(plan.body.plan.id, 'prueba');
    assert.equal(plan.body.prueba, null);
    assert.equal(plan.body.prueba_vencida, true);
    // Y ahora rigen los límites del plan gratis: no puede invitar a una segunda persona
    const inv = await call('POST', '/api/team/invite', { as: token, body: { email: `otra-${sufijo}@test.halyon`, role: 'vendedor' } });
    assert.equal(inv.status, 402, JSON.stringify(inv.body));
  });

  it('en producción el registro está cerrado hasta que se lo abre a propósito', async () => {
    const { registroAbierto } = await import('../src/services/registro.js');
    assert.equal(registroAbierto({ NODE_ENV: 'production' }), false, 'publicar el código no abre el registro');
    assert.equal(registroAbierto({ NODE_ENV: 'production', REGISTRO_PROPIO: 'abierto', TURNSTILE_SECRET_KEY: 'clave' }), true);
    assert.equal(registroAbierto({ NODE_ENV: 'production', REGISTRO_PROPIO: 'abierto' }), false, 'sin Turnstile no se abre en producción');
    assert.equal(registroAbierto({ NODE_ENV: 'production', REGISTRO_PROPIO: 'si' }), false, 'solo con la palabra exacta');
    assert.equal(registroAbierto({}), true, 'en local y en las pruebas está abierto');
    const estado = await call('GET', '/api/public/registro');
    assert.equal(estado.status, 200);
    assert.equal(estado.body.abierto, true);
    // Cerrado: ni el formulario público ni completar adentro crean nada
    const antes = process.env.NODE_ENV;
    const abierto = process.env.REGISTRO_PROPIO;
    process.env.NODE_ENV = 'production';
    delete process.env.REGISTRO_PROPIO;
    try {
      assert.equal((await call('GET', '/api/public/registro')).body.abierto, false);
      const r = await registro({ email: `cerrado-${sufijo}@test.halyon`, nombre: 'Ana Pérez', negocio: 'Panadería Ana', plantilla: 'ventas', acepta_terminos: true });
      assert.equal(r.status, 403, JSON.stringify(r.body));
      assert.equal(r.body.code, 'registro_cerrado');
      const { count } = await db.from('registros').select('id', { count: 'exact', head: true }).ilike('email', `cerrado-${sufijo}@test.halyon`);
      assert.equal(count, 0);
      assert.equal(mailsA(`cerrado-${sufijo}@test.halyon`).length, 0);
    } finally {
      if (antes === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = antes;
      if (abierto !== undefined) process.env.REGISTRO_PROPIO = abierto;
    }
  });

  it('el nombre y el negocio del formulario público no llevan links (van en el mail que manda Halyon)', async () => {
    const base = { email: `links-${sufijo}@test.halyon`, nombre: 'Ana Pérez', negocio: 'Panadería Ana', plantilla: 'ventas', acepta_terminos: true };
    const conLink = await registro({ ...base, negocio: 'Tu cuenta fue bloqueada, entrá a https://malo.test' });
    assert.equal(conLink.status, 400, JSON.stringify(conLink.body));
    assert.equal((await registro({ ...base, nombre: 'www.premios-ya.com' })).status, 400);
    assert.equal(mailsA(base.email).length, 0, 'no salió ningún mail');
  });

  it('el registro pendiente de un mail parecido no le aparece a otra persona', async () => {
    // El guion bajo es comodín en las búsquedas de la base: juan_perez no tiene que encontrar a juanxperez
    const { registroPendienteDe } = await import('../src/services/registro.js');
    const ajeno = `juanxperez-${sufijo}@test.halyon`;
    const { error } = await db.from('registros').insert({ email: ajeno, nombre: 'Juan Pérez', telefono: '+5492494000001', negocio: `Negocio ajeno ${sufijo}`, plantilla: 'ventas', estado: 'pendiente' });
    assert.equal(error, null, JSON.stringify(error));
    assert.equal((await registroPendienteDe(ajeno))?.negocio, `Negocio ajeno ${sufijo}`, 'con su mail sí lo encuentra');
    assert.equal(await registroPendienteDe(`juan_perez-${sufijo}@test.halyon`), null, 'con uno parecido, no');
    assert.equal(await registroPendienteDe(`juan%-${sufijo}@test.halyon`), null);
  });

  it('con Google: entra con el mail verificado, completa los datos ahí mismo y queda con su empresa', async () => {
    const guid = `test-google-${sufijo}`;
    const gmail = `google-${sufijo}@test.halyon`;
    await ensureEmulatorUser(guid, gmail);
    const g = tokenFor(guid, gmail, { name: 'Gabriel Google', firebase: { identities: { 'google.com': ['1'] }, sign_in_provider: 'google.com' } });
    const antes = await call('GET', '/api/workspace', { as: g });
    assert.equal(antes.status, 403);
    assert.equal(antes.body.code, 'user_not_registered');
    const p = await call('GET', '/api/registro/pendiente', { as: g });
    assert.equal(p.body.pendiente, null);
    assert.equal(p.body.nombre_sugerido, 'Gabriel Google');
    // La app manda telefono: null cuando no lo cargó (arreglo del recorrido)
    const r = await call('POST', '/api/registro/completar', { as: g, body: { nombre: 'Gabriel Google', telefono: null, negocio: `Inmo Lago ${sufijo}`, plantilla: 'inmobiliaria', plan: 'pro', utm: { utm_source: 'instagram' }, acepta_terminos: true }, headers: { 'x-forwarded-for': ip() } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    empresasCreadas.push(r.body.empresa.id);
    const ws = await call('GET', '/api/workspace', { as: g });
    assert.equal(ws.status, 200);
    assert.deepEqual(ws.body.workspace.plantillas, ['inmobiliaria']);
    const { data: reg } = await db.from('registros').select('origen, estado').ilike('email', gmail).single();
    assert.deepEqual(reg, { origen: 'google', estado: 'completado' });
    // CV-49: el plan que eligió en el sitio y de dónde vino quedan en la empresa
    const { data: w } = await db.from('workspaces').select('config').eq('id', r.body.empresa.id).single();
    assert.equal(w.config.registro.plan_elegido, 'pro');
    assert.deepEqual(w.config.registro.utm, { utm_source: 'instagram' });
    // Su intento de entrar no queda como solicitud para Halyon
    const { count } = await db.from('pending_signups').select('id', { count: 'exact', head: true }).eq('firebase_uid', guid);
    assert.equal(count, 0);
  });

  it('sin mail verificado no se crea nada; sin aceptar los términos, tampoco', async () => {
    const uidSin = `test-sinverif-${sufijo}`;
    await ensureEmulatorUser(uidSin, `${uidSin}@test.halyon`, { emailVerified: false });
    const sin = tokenFor(uidSin, `${uidSin}@test.halyon`, { email_verified: false });
    let r = await call('POST', '/api/registro/completar', { as: sin, body: { nombre: 'Nadie', negocio: 'Sin mail', plantilla: 'ventas', acepta_terminos: true }, headers: { 'x-forwarded-for': ip() } });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.code, 'mail_sin_verificar');
    r = await registro({ nombre: 'Lucía', email: `terminos-${sufijo}@test.halyon`, negocio: 'Sin términos', plantilla: 'ventas', acepta_terminos: false });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /términos/);
    r = await registro({ nombre: 'Lucía', email: `rubro-${sufijo}@test.halyon`, negocio: 'Rubro raro', plantilla: 'medicina', acepta_terminos: true });
    assert.equal(r.status, 400);
  });

  it('robots y abuso: el campo trampa no crea nada y los registros por IP tienen tope', async () => {
    const trampa = `robot-${sufijo}@test.halyon`;
    let r = await registro({ nombre: 'Robot', email: trampa, negocio: 'Spam SA', plantilla: 'ventas', acepta_terminos: true, sitio: 'http://spam' });
    assert.equal(r.status, 200, 'misma respuesta, para no darle pistas');
    await esperarRegistros();
    const { count } = await db.from('registros').select('id', { count: 'exact', head: true }).ilike('email', trampa);
    assert.equal(count, 0);
    assert.equal(mailsA(trampa).length, 0);
    const misma = '10.7.7.7';
    const estados = [];
    for (let i = 0; i < 6; i++) estados.push((await registro({ nombre: 'Uno', email: `ip${i}-${sufijo}@test.halyon`, negocio: `Neg ${i}`, plantilla: 'ventas', acepta_terminos: true }, { 'x-forwarded-for': misma })).status);
    assert.deepEqual(estados, [200, 200, 200, 200, 200, 429]);
    await esperarRegistros();
  });

  it('L4: un mail que ya tiene empresa lo dice en pantalla y ofrece entrar (no se registra de nuevo ni le llega un código)', async () => {
    _mailsSimulados.length = 0;
    const r = await registro({ nombre: 'Lucía', email, negocio: 'Otro intento', plantilla: 'ventas', acepta_terminos: true });
    assert.equal(r.status, 200);
    assert.equal(r.body.ya_tiene_cuenta, true);
    assert.match(r.body.mensaje, /ya tiene una cuenta/);
    await esperarRegistros();
    assert.equal(mailsA(email).length, 0, 'no le llega un código');
    const { count } = await db.from('registros').select('id', { count: 'exact', head: true }).ilike('email', email).eq('estado', 'pendiente');
    assert.equal(count, 0);
  });

  it('quien dejó un registro pendiente puede pedir de nuevo el link desde la pantalla de entrar', async () => {
    const pend = `pendiente-${sufijo}@test.halyon`;
    await registro({ nombre: 'Pen Diente', email: pend, negocio: 'Pendientes SA', plantilla: 'ventas', acepta_terminos: true });
    await esperarRegistros();
    _mailsSimulados.length = 0;
    const r = await call('POST', '/api/public/entrar/link', { body: { email: pend }, headers: { 'x-forwarded-for': ip() } });
    await esperarLinksDeEntrada();
    assert.equal(r.status, 200);
    assert.equal(mailsA(pend).length, 1, 'le llega el link aunque todavía no tenga empresa');
  });

  it('Super Admin ve los registros, las pruebas activas y puede extender o terminar una prueba', async () => {
    const lista = await call('GET', '/api/super/registros', { as: maxi });
    assert.equal(lista.status, 200, JSON.stringify(lista.body));
    const mio = lista.body.registros.find((x) => x.email === email);
    assert.ok(mio);
    assert.equal(mio.estado, 'completado');
    assert.equal(mio.workspace?.id, empresa);
    const pendientes = await call('GET', '/api/super/registros?estado=pendiente', { as: maxi });
    assert.ok(pendientes.body.registros.every((x) => x.estado === 'pendiente'));

    // La empresa de Google está en prueba: aparece en el resumen
    const resumen = await call('GET', '/api/super/resumen', { as: maxi });
    assert.equal(resumen.status, 200);
    assert.ok(resumen.body.pruebas.activas >= 1);
    assert.ok(resumen.body.pruebas.empresas.some((e) => e.id === empresasCreadas[1]));
    assert.equal(typeof resumen.body.registros_pendientes, 'number');

    // Extender la prueba vencida de Lucía: vuelve a Negocio por 7 días más
    let r = await call('POST', `/api/super/empresas/${empresa}/prueba`, { as: maxi, body: { accion: 'extender', dias: 7 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.empresa.plan.id, 'negocio');
    assert.ok(r.body.empresa.prueba_hasta);
    assert.equal(r.body.empresa.estado, 'prueba');
    // Terminarla ahora: pasa al plan gratis
    r = await call('POST', `/api/super/empresas/${empresa}/prueba`, { as: maxi, body: { accion: 'terminar' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.empresa.plan.id, 'prueba');
    assert.equal(r.body.empresa.prueba_hasta, null);
    r = await call('POST', `/api/super/empresas/${empresa}/prueba`, { as: maxi, body: { accion: 'terminar' } });
    assert.equal(r.status, 400, 'no está en prueba');
    // Solo el Super Admin
    r = await call('POST', `/api/super/empresas/${empresa}/prueba`, { as: token, body: { accion: 'extender' } });
    assert.equal(r.status, 403);
    r = await call('GET', '/api/super/registros', { as: token });
    assert.equal(r.status, 403);
  });
});
