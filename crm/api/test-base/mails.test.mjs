// ON3 (Bloque 18 A) · Mails con la marca y proveedor configurable.
//  - Cada plantilla se arma con sus datos, en HTML y en texto, sin nada sin
//    reemplazar, con la firma y el mail de soporte, y lo que viene de afuera
//    se escapa.
//  - El proveedor se elige por variables: SMTP por defecto (como siempre),
//    HTTP tipo Resend o Brevo (sin clave no sale nada) y el modo simulado.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MARCA } from '../src/config.js';
import { armar, armarMail, ejemploDe, IDS_PLANTILLAS_MAIL, PLANTILLAS_MAIL } from '../src/lib/mail-plantillas.js';
import { enviarPorHttp, mailDelSistemaListo, proveedorDeMail, remitenteDelSistema } from '../src/lib/email.js';

const SIN_REEMPLAZAR = /undefined|\bnull\b|NaN|\{\{|\}\}|\$\{|\[object Object\]/;

describe('plantillas de mail con la marca (ON3)', () => {
  it('están todas las ocasiones pedidas', () => {
    for (const id of ['bienvenida', 'codigo', 'link_entrar', 'invitacion_equipo', 'recordatorio_turno', 'fin_prueba', 'aviso_plan', 'aviso']) assert.ok(PLANTILLAS_MAIL[id], id);
  });

  for (const id of IDS_PLANTILLAS_MAIL) {
    it(`${id}: asunto, HTML y texto, sin placeholders, con la firma`, () => {
      const m = ejemploDe(id);
      assert.ok(m.subject && m.subject.length < 120, 'asunto corto');
      assert.doesNotMatch(m.subject, SIN_REEMPLAZAR);
      assert.doesNotMatch(m.html, SIN_REEMPLAZAR, 'HTML');
      assert.doesNotMatch(m.text, SIN_REEMPLAZAR, 'texto');
      assert.match(m.html, /^<!doctype html>/);
      assert.match(m.html, /max-width:540px/, 'ancho de mail (CV-173: el diseño nuevo)');
      assert.match(m.html, /<meta name="viewport"/, 'se ve bien en el celular');
      assert.match(m.text, /Hecho en Argentina/);
      if (id === 'recordatorio_turno') {
        // Lo manda el negocio: su nombre arriba y Halyon chico abajo
        assert.match(m.html, /Estudio Sol/);
        assert.match(m.text, new RegExp(`con ${MARCA.nombre}`));
      } else {
        assert.ok(m.html.includes(MARCA.soporte) && m.text.includes(MARCA.soporte), 'mail de soporte');
        assert.ok(m.html.includes(MARCA.empresa) && m.text.includes(MARCA.empresa), 'firma');
        assert.ok(m.html.includes(MARCA.logoMail), 'logo');
      }
      // El texto trae el link del botón (para quien no ve HTML)
      const boton = m.html.match(/<a href="([^"]+)" target="_blank"/);
      if (boton) assert.ok(m.text.includes(boton[1].replace(/&amp;/g, '&')), 'el link del botón está en el texto');
      // El botón tiene su versión para Outlook
      if (boton) assert.match(m.html, /v:roundrect/);
    });
  }

  it('el código va grande en el mail, en el asunto y en el texto', () => {
    const m = armarMail('codigo', { nombre: 'Ana', negocio: 'Casa Yoga', codigo: '004213', minutos: 10, link: 'https://crm.estudiosol.com.ar/login?registro=1' });
    assert.match(m.subject, /^004213 /);
    assert.match(m.html, /letter-spacing:10px[^>]*>004213</);
    assert.match(m.text, /Tu código: 004213/);
    assert.match(m.text, /vence en 10 minutos/);
  });

  it('lo que viene de afuera se escapa y un link raro no se vuelve botón', () => {
    const m = armarMail('invitacion_equipo', { motivo: 'equipo', quien: '<script>alert(1)</script>', empresa: 'Sol & "Luna"', rol: 'vendedor', email: 'a@b.com', link: 'javascript:alert(1)' });
    assert.doesNotMatch(m.html, /<script>/);
    assert.match(m.html, /&lt;script&gt;/);
    assert.match(m.html, /Sol &amp; &quot;Luna&quot;/);
    assert.doesNotMatch(m.html, /javascript:/);
  });

  it('el armado común acepta un color de negocio válido y descarta uno raro', () => {
    assert.match(armar({ asunto: 'x', titulo: 'x', marca: { nombre: 'N', color: '#b0613f' }, boton: { texto: 'Ir', url: 'https://a.com' } }).html, /background:#b0613f/);
    assert.doesNotMatch(armar({ asunto: 'x', titulo: 'x', marca: { nombre: 'N', color: 'red;x:y' }, boton: { texto: 'Ir', url: 'https://a.com' } }).html, /red;x:y/);
  });

  it('una plantilla que no existe se avisa', () => {
    assert.throws(() => armarMail('no-existe', {}), /No existe la plantilla/);
  });
});

describe('proveedor de los mails del sistema (ON3)', () => {
  it('por defecto es el SMTP de siempre (listo solo con la casilla y su servidor cargados)', () => {
    assert.equal(proveedorDeMail({}).tipo, 'smtp');
    assert.equal(proveedorDeMail({}).listo, false);
    // Sin servidor por defecto (10/12): cada instalación indica el suyo
    assert.deepEqual(proveedorDeMail({ INFO_EMAIL_USER: 'info@x.com', INFO_EMAIL_PASSWORD: 'p' }), { tipo: 'smtp', listo: false, falta: ['INFO_EMAIL_SMTP_HOST'] });
    const casilla = { INFO_EMAIL_USER: 'info@x.com', INFO_EMAIL_PASSWORD: 'p', INFO_EMAIL_SMTP_HOST: 'smtp.x.com' };
    assert.deepEqual(proveedorDeMail(casilla), { tipo: 'smtp', listo: true, falta: [] });
    assert.equal(mailDelSistemaListo(casilla), true);
  });

  it('el simulado manda (sin mandar nada) fuera de producción, nunca en producción', () => {
    assert.equal(proveedorDeMail({ EMAIL_MODE: 'simulado' }).tipo, 'simulado');
    assert.equal(proveedorDeMail({ EMAIL_MODE: 'simulado', NODE_ENV: 'production' }).tipo, 'smtp');
  });

  it('el HTTP se elige por variable y sin clave ni remitente no está listo', () => {
    const p = proveedorDeMail({ EMAIL_PROVEEDOR: 'http' });
    assert.equal(p.tipo, 'http');
    assert.equal(p.formato, 'resend');
    assert.equal(p.listo, false);
    assert.deepEqual(p.falta, ['EMAIL_API_KEY', 'EMAIL_REMITENTE']);
    assert.equal(proveedorDeMail({ EMAIL_PROVEEDOR: 'http', EMAIL_API_FORMATO: 'otro', EMAIL_API_KEY: 'k', EMAIL_REMITENTE: 'a@b.com' }).listo, false);
    const brevo = proveedorDeMail({ EMAIL_PROVEEDOR: 'http', EMAIL_API_FORMATO: 'brevo', EMAIL_API_KEY: 'k', EMAIL_REMITENTE: 'avisos@mail.estudiosol.com.ar' });
    assert.equal(brevo.listo, true);
    assert.equal(brevo.url, 'https://api.brevo.com/v3/smtp/email');
  });

  it('sin clave no sale nada y lo dice', async () => {
    let llamado = false;
    const r = await enviarPorHttp({ to: 'a@b.com', subject: 's', html: '<p>h</p>', text: 't' }, { env: { EMAIL_PROVEEDOR: 'http' }, hacer: async () => (llamado = true) });
    assert.equal(r.ok, false);
    assert.match(r.error, /EMAIL_API_KEY/);
    assert.equal(llamado, false);
  });

  it('con Resend arma el pedido con el remitente, el HTML, el texto y a quién responder', async () => {
    const pedidos = [];
    const hacer = async (url, init) => {
      pedidos.push({ url, init });
      return { ok: true, status: 200, json: async () => ({ id: 'res_123' }) };
    };
    const env = { EMAIL_PROVEEDOR: 'http', EMAIL_API_FORMATO: 'resend', EMAIL_API_KEY: 'clave-de-prueba', EMAIL_REMITENTE: 'avisos@mail.estudiosol.com.ar', EMAIL_RESPONDER_A: 'info@estudiosol.com.ar' };
    const m = ejemploDe('link_entrar');
    const r = await enviarPorHttp({ to: 'ana@ejemplo.com', ...m }, { env, hacer });
    assert.deepEqual(r, { ok: true, messageId: 'res_123', proveedor: 'resend' });
    assert.equal(pedidos[0].url, 'https://api.resend.com/emails');
    assert.equal(pedidos[0].init.headers.authorization, 'Bearer clave-de-prueba');
    const b = JSON.parse(pedidos[0].init.body);
    assert.equal(b.from, `${MARCA.nombre} <avisos@mail.estudiosol.com.ar>`);
    assert.deepEqual(b.to, ['ana@ejemplo.com']);
    assert.equal(b.reply_to, 'info@estudiosol.com.ar');
    assert.equal(b.subject, m.subject);
    assert.ok(b.html.includes('<!doctype html>') && b.text.length > 20);
  });

  it('con Brevo usa su formato y un error del servicio vuelve como error', async () => {
    const pedidos = [];
    const env = { EMAIL_PROVEEDOR: 'http', EMAIL_API_FORMATO: 'brevo', EMAIL_API_KEY: 'k', EMAIL_REMITENTE: 'avisos@mail.estudiosol.com.ar', EMAIL_REMITENTE_NOMBRE: 'Halyon' };
    const bien = await enviarPorHttp({ to: ['a@b.com'], subject: 's', html: 'h', text: 't' }, { env, hacer: async (url, init) => (pedidos.push({ url, init }), { ok: true, status: 201, json: async () => ({ messageId: '<m1>' }) }) });
    assert.equal(bien.messageId, '<m1>');
    const b = JSON.parse(pedidos[0].init.body);
    assert.equal(pedidos[0].init.headers['api-key'], 'k');
    assert.deepEqual(b.sender, { email: 'avisos@mail.estudiosol.com.ar', name: 'Halyon' });
    assert.deepEqual(b.to, [{ email: 'a@b.com' }]);
    assert.equal(b.htmlContent, 'h');
    const mal = await enviarPorHttp({ to: 'a@b.com', subject: 's', html: 'h', text: 't' }, { env, hacer: async () => ({ ok: false, status: 401, json: async () => ({ message: 'Key not found' }) }) });
    assert.equal(mal.ok, false);
    assert.match(mal.error, /401: Key not found/);
  });

  it('el remitente sale de la variable (hoy es la casilla vieja de Nexo: AU-81)', () => {
    assert.deepEqual(remitenteDelSistema({ EMAIL_REMITENTE: 'avisos@mail.estudiosol.com.ar' }), { from: 'avisos@mail.estudiosol.com.ar', fromNombre: MARCA.nombre });
    assert.equal(remitenteDelSistema({ INFO_EMAIL_USER: 'info@example.com' }).from, 'info@example.com', 'sin variable, sigue la casilla de siempre');
    assert.equal(remitenteDelSistema({ EMAIL_REMITENTE_NOMBRE: 'Halyon "CRM"\r\nBcc: x' }).fromNombre, 'Halyon CRMBcc: x', 'sin comillas ni saltos');
  });
});
