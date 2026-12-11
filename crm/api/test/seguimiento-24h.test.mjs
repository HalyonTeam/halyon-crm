// El mail de seguimiento a las 24 h del alta, firmado por quien dice MARCA_FIRMA_NOMBRE.
// Sale una sola vez, entre las 24 h y las 72 h del alta; no va a las demos ni
// a los mails de la marca; con canal pregunta cómo le va, sin canal ofrece una
// mano con las conexiones. Todo en modo simulado: no sale nada.
import { randomBytes, randomUUID } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.SUPER_ADMIN_EMAILS = `${process.env.SUPER_ADMIN_UID}@test.halyon`;
process.env.EMAIL_MODE = 'simulado';
// Sin firma no hay seguimiento: estas pruebas usan una firma de ejemplo.
process.env.MARCA_FIRMA_NOMBRE = 'Ana';
process.env.MARCA_FIRMA_MAIL = 'ana@example.com';
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, createWorkspace, db } from './helpers.mjs';

const { _mailsSimulados } = await import('../src/lib/email.js');
const { revisarSeguimientos } = await import('../src/services/seguimiento.js');
const { armarMail, PLANTILLAS_MAIL } = await import('../src/lib/mail-plantillas.js');
const { MARCA } = await import('../src/config.js');

const HORA = 3_600_000;
const alta = new Date(Date.now() - 2 * HORA);
const en = (h) => new Date(alta.getTime() + h * HORA);
const mailsA = (to) => _mailsSimulados.filter((m) => m.to === to && m.plantilla === 'seguimiento');

const empresa = (config = {}, members = [{ role: 'owner' }]) => createWorkspace({ name: 'Seguimiento', members, extra: { created_at: alta.toISOString(), config } });

after(cleanup);

describe('el seguimiento a las 24 h', () => {
  it('sale una sola vez a las 24 h, no antes ni después de las 72 h', async () => {
    const w = await empresa();
    const to = w.users[0].email;
    assert.deepEqual(await revisarSeguimientos(en(23), { solo: [w.id] }), { enviados: 0 });
    assert.equal(mailsA(to).length, 0);
    assert.deepEqual(await revisarSeguimientos(en(25), { solo: [w.id] }), { enviados: 1 });
    assert.equal(mailsA(to).length, 1);
    // No se repite en la pasada siguiente
    assert.deepEqual(await revisarSeguimientos(en(26), { solo: [w.id] }), { enviados: 0 });
    assert.equal(mailsA(to).length, 1);
    const { data } = await db.from('workspaces').select('config').eq('id', w.id).single();
    assert.equal(data.config.seguimiento.conectado, false);
    assert.ok(data.config.seguimiento.enviado_at);

    // Una empresa vieja (más de 72 h) no lo recibe al publicar
    const vieja = await empresa();
    assert.deepEqual(await revisarSeguimientos(en(73), { solo: [vieja.id] }), { enviados: 0 });
    assert.equal(mailsA(vieja.users[0].email).length, 0);
  });

  it('sin canal ofrece una mano con las conexiones; con canal pregunta cómo le va', async () => {
    const sin = await empresa();
    const con = await empresa();
    const id = randomUUID();
    await db.from('cuentas_canal').insert({ id, workspace_id: con.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_cuenta_id: `acc-${id.slice(0, 6)}`, estado: 'conectada' });
    assert.deepEqual(await revisarSeguimientos(en(24.5), { solo: [sin.id, con.id] }), { enviados: 2 });

    const [mSin] = mailsA(sin.users[0].email);
    assert.equal(mSin.subject, '¿Te doy una mano con las conexiones?');
    assert.match(mSin.html, /Conectar mi canal/);
    assert.match(mSin.html, /\/crm\/ajustes\?seccion=canales/);

    const [mCon] = mailsA(con.users[0].email);
    assert.equal(mCon.subject, `¿Cómo te va con ${MARCA.nombre}?`);
    assert.match(mCon.html, new RegExp(`Abrir ${MARCA.nombre}`));
    assert.match(mCon.html, /\/crm\/hoy/);
    await db.from('cuentas_canal').delete().eq('id', id);
  });

  it('no va a las demos, a la empresa de Halyon, a las altas en espera ni a los mails de Halyon', async () => {
    const demo = await empresa({ demo: { activa: true } });
    const espera = await empresa({ alta: { estado: 'esperando' } });
    const halyon = await empresa({}, []);
    for (const email of [process.env.SUPER_ADMIN_EMAILS, `alguien-${randomBytes(2).toString('hex')}@${MARCA.dominio}`]) {
      await db.from('team_members').insert({ workspace_id: halyon.id, email, name: 'Del equipo', role: 'owner', status: 'activo' });
    }
    // Una empresa con un dueño de Halyon y otro cliente: solo le llega al cliente
    const mixta = await empresa();
    await db.from('team_members').insert({ workspace_id: mixta.id, email: process.env.SUPER_ADMIN_EMAILS, name: 'Dueño', role: 'owner', status: 'activo' });

    const antes = _mailsSimulados.length;
    assert.deepEqual(await revisarSeguimientos(en(25), { solo: [demo.id, espera.id, halyon.id, mixta.id] }), { enviados: 1 });
    const nuevos = _mailsSimulados.slice(antes).map((m) => m.to);
    assert.deepEqual(nuevos, [mixta.users[0].email]);
  });
});

describe('la plantilla de seguimiento', () => {
  it('sale con el nombre de quien firma, se presenta y cierra ofreciendo ayuda', () => {
    const m = armarMail('seguimiento', { ...PLANTILLAS_MAIL.seguimiento.ejemplo, negocio: 'Estudio Sol' });
    assert.equal(m.replyTo, MARCA.firma.mail);
    assert.match(m.text, /Ayer creaste la cuenta de Estudio Sol y quería saber cómo te fue\./);
    assert.match(m.text, /Estamos para ayudarte en lo que necesites\. Respondé este mail: lo leo yo\./);
    assert.match(m.text, /Hola, Lucía,/);
  });
  it('la firma dice el nombre a secas, sin apellido, en la bienvenida y en el seguimiento', () => {
    for (const id of ['bienvenida', 'seguimiento']) {
      const m = armarMail(id, PLANTILLAS_MAIL[id].ejemplo);
      assert.equal(m.fromName, `Ana de ${MARCA.nombre}`);
      assert.match(m.html, />Ana<\/p>/);
      assert.doesNotMatch(m.html + m.text, /undefined|null/);
    }
  });
});
