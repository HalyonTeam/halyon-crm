// Bloque 18 A · ON2: alta oficial con anti-bot.
//  - El mail del registro trae un código de 6 números además del link: vence
//    a los 10 minutos, tiene 5 intentos y el reenvío tiene espera.
//  - Con el código bien, la API devuelve el link para entrar y desde ahí
//    sigue igual que con el link (completa y crea la empresa); le llega la
//    bienvenida.
//  - Límites por IP y por mail, y los mails descartables no pasan (tampoco
//    con Google).
// Todo con los mails simulados.
import { randomBytes } from 'node:crypto';
process.env.EMAIL_MODE = 'simulado';
delete process.env.TURNSTILE_SECRET_KEY;
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, db, ensureEmulatorUser, stopApi, tokenFor } from './helpers.mjs';

const { _mailsSimulados } = await import('../src/lib/email.js');
const { esperarRegistros, LIMITES_REGISTRO } = await import('../src/routes/registro.js');
const { REGLAS_CODIGO } = await import('../src/services/registro.js');
const { _cubetas } = await import('../src/lib/limite.js');
const EMU = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;

const sufijo = randomBytes(3).toString('hex');
const ipAlAzar = () => `10.18.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const empresas = [];
const datos = (email, extra = {}) => ({ nombre: 'Ana Código', email, telefono: null, negocio: `Casa Yoga ${sufijo}`, plantilla: 'turnos', tipo_negocio: 'clases', acepta_terminos: true, ...extra });
const registrar = (body, ip = ipAlAzar()) => call('POST', '/api/public/registro', { body, headers: { 'x-forwarded-for': ip } });
const probar = (email, codigo, ip = ipAlAzar()) => call('POST', '/api/public/registro/codigo', { body: { email, codigo }, headers: { 'x-forwarded-for': ip } });
const reenviar = (email, ip = ipAlAzar()) => call('POST', '/api/public/registro/reenviar', { body: { email }, headers: { 'x-forwarded-for': ip } });
const mailsA = (email) => _mailsSimulados.filter((m) => m.to === email);
const codigoDe = (m) => m.text.match(/Tu código: (\d{6})/)?.[1];
/** Hace como que pasó la espera del reenvío (en la memoria de la API y en la base). */
async function pasarLaEspera(email) {
  for (const k of [..._cubetas.keys()]) if (k.startsWith(`registro:reenviar:espera:${email}`)) _cubetas.delete(k);
  await db.from('registros').update({ codigo_enviado_at: new Date(Date.now() - 5 * 60_000).toISOString() }).ilike('email', email);
}

after(async () => {
  await db.from('registros').delete().ilike('email', `%-${sufijo}@test.halyon`);
  for (const id of empresas) {
    for (const t of ['notificaciones', 'avisos_enviados', 'auditoria', 'contacts', 'tenant_modules', 'bot_configs', 'team_members']) await db.from(t).delete().eq('workspace_id', id);
    await db.from('workspaces').delete().eq('id', id);
  }
  await cleanup();
  await stopApi();
});

describe('código de 6 números (ON2)', () => {
  const email = `ana-${sufijo}@test.halyon`;
  let codigo;

  it('el mail del registro trae el código (en el asunto, grande y en el texto) y el link', async () => {
    const r = await registrar(datos(email));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.codigo, { digitos: 6, minutos: 10, reenviar_en: 60 });
    await esperarRegistros();
    const [m] = mailsA(email);
    assert.equal(m.plantilla, 'codigo');
    codigo = codigoDe(m);
    assert.match(codigo, /^\d{6}$/);
    assert.ok(m.subject.startsWith(codigo));
    assert.match(m.text, /https?:\/\/\S+registro=1/);
    const { data: reg } = await db.from('registros').select('codigo_hash, codigo_vence_at, codigo_intentos, codigo_envios').ilike('email', email).single();
    assert.ok(reg.codigo_hash && reg.codigo_hash !== codigo, 'se guarda la huella, no el código');
    const minutos = (new Date(reg.codigo_vence_at) - Date.now()) / 60_000;
    assert.ok(minutos > 9 && minutos <= 10, `vence en 10 minutos (${minutos})`);
    assert.equal(reg.codigo_intentos, 0);
    assert.equal(reg.codigo_envios, 1);
  });

  it('un código mal escrito no gasta intentos; uno equivocado dice que no sirve y cuánto dura', async () => {
    let r = await probar(email, '12');
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'codigo_formato');
    const otro = codigo === '000000' ? '111111' : '000000';
    r = await probar(email, otro);
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'codigo_invalido');
    assert.match(r.body.error, /10 minutos y se puede probar 5 veces/);
    assert.equal(r.body.restantes, undefined, 'no dice cuántos intentos quedan (eso contaba que hay un registro pendiente)');
  });

  it('al quinto error el código deja de servir, aunque después se escriba bien', async () => {
    const otro = codigo === '000000' ? '111111' : '000000';
    for (let i = 0; i < 3; i++) await probar(email, otro);
    let r = await probar(email, otro);
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'codigo_invalido');
    r = await probar(email, codigo);
    assert.equal(r.status, 400, 'ni con el bueno');
    assert.equal(r.body.code, 'codigo_invalido');
    const { data: reg } = await db.from('registros').select('codigo_intentos').ilike('email', email).single();
    assert.equal(reg.codigo_intentos, REGLAS_CODIGO.intentos);
  });

  it('reenviar tiene espera: enseguida no, pasado el minuto sí (con código nuevo e intentos en cero)', async () => {
    // El registro recién mandó el suyo: el primer reenvío abre la espera
    let r = await reenviar(email);
    assert.equal(r.status, 200);
    r = await reenviar(email);
    assert.equal(r.status, 429);
    assert.equal(r.body.code, 'codigo_espera');
    assert.equal(r.body.reenviar_en, 60);
    await esperarRegistros();
    await pasarLaEspera(email);
    const antes = mailsA(email).length;
    r = await reenviar(email);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await esperarRegistros();
    assert.equal(mailsA(email).length, antes + 1, 'llegó uno nuevo');
    const nuevo = codigoDe(mailsA(email).at(-1));
    assert.match(nuevo, /^\d{6}$/);
    const { data: reg } = await db.from('registros').select('codigo_intentos, codigo_envios').ilike('email', email).single();
    assert.equal(reg.codigo_intentos, 0);
    assert.ok(reg.codigo_envios >= 2);
    codigo = nuevo;
  });

  it('un código vencido no sirve', async () => {
    await db.from('registros').update({ codigo_vence_at: new Date(Date.now() - 1000).toISOString() }).ilike('email', email);
    const r = await probar(email, codigo);
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'codigo_invalido');
    await db.from('registros').update({ codigo_vence_at: new Date(Date.now() + 5 * 60_000).toISOString() }).ilike('email', email);
  });

  it('con el código bien devuelve el link, entra, completa y le llega la bienvenida', async () => {
    const r = await probar(email, codigo);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const link = new URL(r.body.link);
    assert.equal(link.pathname, '/login');
    assert.equal(link.searchParams.get('registro'), '1');
    // El código se usa una sola vez
    const otra = await probar(email, codigo);
    assert.equal(otra.status, 400);
    assert.equal(otra.body.code, 'codigo_invalido');
    // Entra con ese link como hace la app
    const e = await fetch(`${EMU}/identitytoolkit.googleapis.com/v1/accounts:signInWithEmailLink?key=clave-de-prueba`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, oobCode: link.searchParams.get('oobCode') }) }).then((x) => x.json());
    assert.ok(e.idToken, JSON.stringify(e));
    const pendiente = await call('GET', '/api/registro/pendiente', { as: e.idToken });
    assert.equal(pendiente.body.pendiente.tipo_negocio, 'clases');
    const c = await call('POST', '/api/registro/completar', { as: e.idToken, body: { nombre: 'Ana Código', negocio: `Casa Yoga ${sufijo}`, plantilla: 'turnos', tipo_negocio: 'clases', acepta_terminos: true }, headers: { 'x-forwarded-for': ipAlAzar() } });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    empresas.push(c.body.empresa.id);
    await esperarRegistros();
    const bienvenida = mailsA(email).find((m) => m.plantilla === 'bienvenida');
    assert.ok(bienvenida, 'le llegó la bienvenida');
    assert.match(bienvenida.subject, /ya está listo/);
    assert.match(bienvenida.text, /\/crm\/hoy/);
    const { data: reg } = await db.from('registros').select('estado, codigo_usado_at').ilike('email', email).single();
    assert.equal(reg.estado, 'completado');
    assert.ok(reg.codigo_usado_at);
  });

  it('probar un código no deja averiguar si un mail ya es cliente o empezó a registrarse (pasada final de la etapa 5)', async () => {
    // Un mail con registro pendiente, uno que ya completó (es cliente) y uno que nunca se registró:
    // la respuesta a un código cualquiera es idéntica en los tres.
    const pendiente = `pendiente-${sufijo}@test.halyon`;
    assert.equal((await registrar(datos(pendiente))).status, 200);
    await esperarRegistros();
    const falso = codigoDe(mailsA(pendiente)[0]) === '123456' ? '654321' : '123456';
    const respuestas = [];
    for (const mail of [pendiente, email, `nunca-${sufijo}@test.halyon`]) {
      const r = await probar(mail, falso);
      respuestas.push({ status: r.status, body: r.body });
    }
    assert.deepEqual(respuestas[1], respuestas[0], 'el que ya es cliente responde igual que el pendiente');
    assert.deepEqual(respuestas[2], respuestas[0], 'el que nunca se registró responde igual que el pendiente');
  });

  it('reenviar a un mail que no se registró responde igual (no se puede averiguar quién se registró)', async () => {
    const r = await reenviar(`nadie-${sufijo}@test.halyon`);
    assert.equal(r.status, 200);
    assert.match(r.body.mensaje, /Si .* tiene un registro pendiente/);
    await esperarRegistros();
    assert.equal(mailsA(`nadie-${sufijo}@test.halyon`).length, 0);
  });
});

describe('límites y mails descartables (ON2)', () => {
  it('los mails descartables no se aceptan (también sus subdominios) y no llega nada', async () => {
    for (const mail of [`x-${sufijo}@mailinator.com`, `x-${sufijo}@yopmail.com`, `x-${sufijo}@algo.guerrillamail.com`]) {
      const r = await registrar(datos(mail));
      assert.equal(r.status, 400, mail);
      assert.equal(r.body.code, 'mail_descartable');
      assert.match(r.body.error, /casillas temporales/);
    }
    await esperarRegistros();
    assert.equal(_mailsSimulados.filter((m) => /mailinator|yopmail|guerrilla/.test(m.to)).length, 0);
  });

  it('con Google (o un link) tampoco se crea una empresa con un mail descartable', async () => {
    const uid = `test-desc-${sufijo}`;
    const mail = `x-${sufijo}@10minutemail.com`;
    await ensureEmulatorUser(uid, mail);
    const r = await call('POST', '/api/registro/completar', { as: tokenFor(uid, mail), body: { nombre: 'Robot', negocio: `Negocio ${sufijo}`, plantilla: 'ventas', acepta_terminos: true }, headers: { 'x-forwarded-for': ipAlAzar() } });
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.equal(r.body.code, 'mail_descartable');
  });

  it(`por mail: ${LIMITES_REGISTRO.porMailHora} registros por hora`, async () => {
    const mail = `muchos-${sufijo}@test.halyon`;
    for (let i = 0; i < LIMITES_REGISTRO.porMailHora; i++) assert.equal((await registrar(datos(mail))).status, 200);
    const r = await registrar(datos(mail));
    assert.equal(r.status, 429);
    await esperarRegistros();
  });

  it(`por IP: ${LIMITES_REGISTRO.porIpDia} registros por día`, async () => {
    const ip = ipAlAzar();
    for (let i = 0; i < LIMITES_REGISTRO.porIpDia; i++) assert.equal((await registrar(datos(`ip${i}-${sufijo}@test.halyon`), ip)).status, 200, `registro ${i + 1}`);
    const r = await registrar(datos(`ip-otro-${sufijo}@test.halyon`), ip);
    assert.equal(r.status, 429);
    await esperarRegistros();
  });

  it(`por IP: ${LIMITES_REGISTRO.codigoPorIpHora} pruebas de código por hora`, async () => {
    const ip = ipAlAzar();
    for (let i = 0; i < LIMITES_REGISTRO.codigoPorIpHora; i++) await probar(`ip-codigo-${sufijo}@test.halyon`, 'x', ip);
    const r = await probar(`ip-codigo-${sufijo}@test.halyon`, '123456', ip);
    assert.equal(r.status, 429);
  });

  it('con el registro cerrado, el código y el reenvío también están cerrados', async () => {
    const antes = { NODE_ENV: process.env.NODE_ENV, REGISTRO_PROPIO: process.env.REGISTRO_PROPIO };
    // registroAbierto() mira las variables en cada pedido
    process.env.NODE_ENV = 'production';
    delete process.env.REGISTRO_PROPIO;
    try {
      assert.equal((await probar('a@b.com', '123456')).status, 403);
      assert.equal((await reenviar('a@b.com')).status, 403);
    } finally {
      if (antes.NODE_ENV === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = antes.NODE_ENV;
      if (antes.REGISTRO_PROPIO !== undefined) process.env.REGISTRO_PROPIO = antes.REGISTRO_PROPIO;
    }
  });
});
