// CV-68 · alta nueva: arranca con el mail solo, pide los datos en pasos y, en
// modo beta (REGISTRO_PROPIO=aprobacion), la empresa espera que Halyon la habilite.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
process.env.REGISTRO_PROPIO = 'aprobacion';
delete process.env.TURNSTILE_SECRET_KEY;
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { _mailsSimulados } = await import('../src/lib/email.js');
const { esperarRegistros } = await import('../src/routes/registro.js');
const EMU = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const ip = () => `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const sufijo = randomBytes(3).toString('hex');
const empresasCreadas = [];
let casa;

before(async () => {
  casa = await createWorkspace({ name: 'Casa CV68', members: [] });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
});
after(async () => {
  await db.from('registros').delete().ilike('email', `%-${sufijo}@test.halyon`);
  for (const id of empresasCreadas) {
    for (const t of ['notificaciones', 'avisos_enviados', 'auditoria']) await db.from(t).delete().eq('workspace_id', id);
    await db.from('workspaces').delete().eq('id', id);
  }
  await cleanup();
  await stopApi();
});

describe('CV-68 · alta nueva con aprobación', () => {
  const email = `ana-${sufijo}@test.halyon`;
  let token;
  let empresa;

  it('el primer paso es solo el mail: le llega el código', async () => {
    const r = await call('POST', '/api/public/registro', { body: { email, acepta_terminos: true }, headers: { 'x-forwarded-for': ip() } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await esperarRegistros();
    const mail = _mailsSimulados.find((m) => m.to === email);
    assert.ok(mail, 'le llegó el mail');
    assert.match(mail.subject, /es tu código para crear tu cuenta/);
    const link = new URL(mail.text.match(/https?:\/\/\S+/)[0]);
    const e = await fetch(`${EMU}/identitytoolkit.googleapis.com/v1/accounts:signInWithEmailLink?key=clave-de-prueba`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, oobCode: link.searchParams.get('oobCode') }) }).then((x) => x.json());
    assert.ok(e.idToken, JSON.stringify(e));
    token = e.idToken;
    const p = await call('GET', '/api/registro/pendiente', { as: token });
    assert.equal(p.body.modo, 'aprobacion');
  });

  it('ve la dirección de su página y si está libre', async () => {
    const r = await call('GET', `/api/public/registro/direccion?nombre=${encodeURIComponent(`Barbería Lola ${sufijo}`)}`, { headers: { 'x-forwarded-for': ip() } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.direccion, `barberialola${sufijo}`, 'sin guiones');
    const reservada = await call('GET', '/api/public/registro/direccion?direccion=app', { headers: { 'x-forwarded-for': ip() } });
    assert.equal(reservada.body.libre, false);
  });

  it('completa los pasos: la empresa queda esperando, con su país y su dirección', async () => {
    const r = await call('POST', '/api/registro/completar', {
      as: token,
      headers: { 'x-forwarded-for': ip() },
      body: { nombre: 'Ana Pérez', telefono: '+598 99 123 456', negocio: `Barbería Lola ${sufijo}`, plantilla: 'turnos', tipo_negocio: 'servicios', rubro: 'estetica', equipo: 'chico', canales: ['whatsapp', 'instagram'], objetivo: 'turnos', pais: 'UY', ciudad: 'Montevideo', direccion: `lola-${sufijo}`, que_hace: 'Barbería: cortes y barba', acepta_terminos: true },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.empresa.alta, 'esperando');
    assert.equal(r.body.empresa.direccion, `lola-${sufijo}`);
    empresa = r.body.empresa.id;
    empresasCreadas.push(empresa);
    const { data: w } = await db.from('workspaces').select('slug, config').eq('id', empresa).single();
    assert.equal(w.config.turnos.pais, 'UY');
    assert.equal(w.config.negocio.ciudad, 'Montevideo');
    // CV-135: "¿Qué hacés exactamente?" queda como "A qué se dedica"
    assert.equal(w.config.negocio.descripcion, 'Barbería: cortes y barba');
    assert.deepEqual(w.config.registro.respuestas, { rubro: 'estetica', que_hace: 'Barbería: cortes y barba', equipo: 'chico', canales: ['whatsapp', 'instagram'], objetivo: 'turnos', pais: 'UY', ciudad: 'Montevideo' });
    // Mientras espera, la app no entra
    const ws = await call('GET', '/api/workspace', { as: token });
    assert.equal(ws.status, 403);
    assert.equal(ws.body.code, 'alta_esperando');
    // A Halyon le llega el aviso (en la campana de su empresa, la de Halyon Team)
    await esperarRegistros();
    const { WORKSPACE_ID } = await import('../src/config.js');
    const { data: avisos } = await db.from('notificaciones').select('id, titulo').eq('workspace_id', WORKSPACE_ID).eq('tipo', 'alta').ilike('titulo', `%${sufijo}%`);
    assert.equal(avisos?.length, 1);
    await db.from('notificaciones').delete().in('id', avisos.map((a) => a.id));
  });

  it('Halyon la ve en Altas y la habilita: entra con el plan Beta (todo abierto, sin vencimiento)', async () => {
    const lista = await call('GET', '/api/super/altas', { as: maxi });
    assert.equal(lista.status, 200, JSON.stringify(lista.body));
    const fila = lista.body.altas.find((a) => a.id === empresa);
    assert.ok(fila);
    assert.equal(fila.dueno.email, email);
    assert.equal(fila.respuestas.pais, 'UY');
    const h = await call('POST', `/api/super/altas/${empresa}/habilitar`, { as: maxi });
    assert.equal(h.status, 200, JSON.stringify(h.body));
    // 05/10: en la beta no hay prueba que venza; recibe el plan Beta
    assert.equal(h.body.empresa.prueba_hasta, null);
    const { data: w } = await db.from('workspaces').select('config').eq('id', empresa).single();
    assert.equal(w.config.plan.id, 'beta');
    assert.equal(w.config.prueba ?? null, null);
    const ws = await call('GET', '/api/workspace', { as: token });
    assert.equal(ws.status, 200, JSON.stringify(ws.body));
    // L2 y L3: el primer ingreso recibe la ciudad y el rubro del alta (no los vuelve a pedir; los ejemplos son del rubro)
    const negocio = await call('GET', '/api/negocio', { as: token });
    assert.equal(negocio.status, 200, JSON.stringify(negocio.body));
    assert.equal(negocio.body.negocio.ciudad, 'Montevideo');
    assert.equal(negocio.body.negocio.rubro, 'estetica');
    assert.equal((await call('POST', `/api/super/altas/${empresa}/habilitar`, { as: maxi })).status, 409, 'ya no está esperando');
    const otro = await call('GET', '/api/super/altas', { as: { uid: 'cualquiera' } });
    assert.equal(otro.status, 403);
  });
});
