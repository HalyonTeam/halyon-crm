// Cupo diario de los mails del sistema (Resend gratis: 100 por día).
import { strict as assert } from 'node:assert';
import { beforeEach, describe, it } from 'node:test';
import { _reiniciarCupo, cupoDelDia, enviarPorHttp, prioridadDelMail } from '../src/lib/email.js';
// Sin base ni claves (corre también en GitHub): el cliente de Supabase se crea con valores de mentira
process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_KEY ||= 'sin-clave';


const env = { EMAIL_PROVEEDOR: 'http', EMAIL_API_FORMATO: 'resend', EMAIL_API_KEY: 'k', EMAIL_REMITENTE: 'avisos@estudiosol.com.ar', EMAIL_TOPE_DIA: '10' };
const ahora = new Date('2026-10-03T15:00:00Z');
let llamadas = 0;
const hacer = async () => {
  llamadas += 1;
  return { ok: true, status: 200, json: async () => ({ id: `m${llamadas}` }) };
};
const mandar = (plantilla, extra = {}) => enviarPorHttp({ to: 'a@b.com', subject: 's', text: 't', plantilla, ahora, ...extra }, { env, hacer });

describe('cupo diario de mails', () => {
  beforeEach(() => {
    _reiniciarCupo();
    llamadas = 0;
  });

  it('cada plantilla tiene su prioridad', () => {
    assert.equal(prioridadDelMail('codigo_entrar'), 'esencial');
    assert.equal(prioridadDelMail('crear_contrasena'), 'esencial');
    assert.equal(prioridadDelMail('bienvenida'), 'importante');
    assert.equal(prioridadDelMail('aviso', true), 'importante');
    assert.equal(prioridadDelMail('aviso'), 'comun');
  });

  it('los avisos comunes paran al 60 %, los importantes al 85 % y los de entrar siguen hasta el tope', async () => {
    for (let i = 0; i < 6; i++) assert.equal((await mandar('aviso')).ok, true);
    const comun = await mandar('aviso');
    assert.equal(comun.ok, false);
    assert.equal(comun.code, 'cupo_mails');
    assert.equal((await mandar('bienvenida')).ok, true);
    assert.equal((await mandar('aviso', { prioridad: 'importante' })).ok, true);
    assert.equal((await mandar('bienvenida')).ok, false, '8 de 10 ya es el techo de los importantes');
    assert.equal((await mandar('codigo_entrar')).ok, true);
    assert.equal((await mandar('link_entrar')).ok, true);
    assert.equal((await mandar('codigo_entrar')).ok, false, 'el tope del día');
    assert.equal(llamadas, 10, 'lo que no tenía cupo ni se pidió a Resend');
    assert.deepEqual(cupoDelDia({ env, ahora }), { dia: '2026-10-03', usados: 10, tope: 10, lleno: false });
  });

  it('al otro día vuelve a cero', async () => {
    for (let i = 0; i < 6; i++) await mandar('aviso');
    assert.equal((await mandar('aviso')).ok, false);
    const r = await enviarPorHttp({ to: 'a@b.com', subject: 's', text: 't', plantilla: 'aviso', ahora: new Date('2026-10-04T00:05:00Z') }, { env, hacer });
    assert.equal(r.ok, true);
  });

  it('un 429 persistente tiene reintentos acotados y no bloquea los códigos del resto del día', async () => {
    let intentos = 0;
    const lleno = async () => { intentos++; return { ok: false, status: 429, json: async () => ({ message: 'rate limit' }) }; };
    const r = await enviarPorHttp({ to: 'a@b.com', subject: 's', text: 't', plantilla: 'codigo_entrar', ahora }, { env, hacer: lleno, esperar: async () => {} });
    assert.equal(r.code, 'mail_temporal');
    assert.equal(intentos, 3);
    assert.equal(cupoDelDia({ env, ahora }).lleno, false);
    assert.equal((await mandar('codigo_entrar')).ok, true);
    assert.equal(llamadas, 1);
  });

  it('respeta Retry-After y reintenta el mismo código sin contarlo dos veces', async () => {
    const cuerpos = [], pausas = [];
    const r = await enviarPorHttp({ to: 'a@b.com', subject: 'Código 123456', text: '123456', plantilla: 'codigo', ahora }, {
      env: { ...env, EMAIL_API_FORMATO: 'plunk' }, esperar: async (ms) => pausas.push(ms),
      hacer: async (_url, init) => {
        cuerpos.push(init.body);
        return cuerpos.length === 1
          ? { ok: false, status: 429, headers: new Headers({ 'retry-after': '2' }), json: async () => ({ error: { code: 'RATE_LIMIT_EXCEEDED' } }) }
          : { ok: true, status: 200, json: async () => ({ success: true, data: { emails: [{ email: 'mail-1' }] } }) };
      },
    });
    assert.equal(r.ok, true);
    assert.deepEqual(pausas, [2000]);
    assert.equal(cuerpos[0], cuerpos[1]);
    assert.equal(cupoDelDia({ env, ahora }).usados, 1);
  });

  it('una espera larga o un 5xx no producen reenvíos ambiguos', async () => {
    for (const status of [429, 500]) {
      let intentos = 0;
      const r = await enviarPorHttp({ to: 'a@b.com', subject: 's', text: 't', ahora }, { env,
        hacer: async () => { intentos++; return { ok: false, status, headers: new Headers({ 'retry-after': '60' }), json: async () => ({}) }; },
        esperar: async () => assert.fail('no debe esperar'),
      });
      assert.equal(r.ok, false);
      assert.equal(intentos, 1);
    }
  });
});

describe('qué avisos salen por mail', async () => {
  const { mandaMail } = await import('../src/services/notificaciones.js');
  it('solo lo urgente para resolver', () => {
    for (const t of ['whatsapp', 'canal', 'plan', 'ia_cupo_100', 'backup']) assert.equal(mandaMail(t), true, t);
    for (const t of ['turno', 'turno_cambio', 'reserva', 'derivada', 'reunion', 'ia_cupo_80']) assert.equal(mandaMail(t), false, t);
  });
});

describe('Plunk como proveedor', () => {
  beforeEach(() => _reiniciarCupo());
  it('arma el pedido como pide Plunk y saca el id de su respuesta', async () => {
    let pedido = null;
    const hacer = async (url, init) => {
      pedido = { url, init, cuerpo: JSON.parse(init.body) };
      return { ok: true, status: 200, json: async () => ({ success: true, data: { emails: [{ contact: { id: 'c1', email: 'a@b.com' }, email: 'e123' }] } }) };
    };
    const envP = { EMAIL_PROVEEDOR: 'http', EMAIL_API_FORMATO: 'plunk', EMAIL_API_KEY: 'sk_x', EMAIL_REMITENTE: 'avisos@estudiosol.com.ar', EMAIL_REMITENTE_NOMBRE: 'Halyon', EMAIL_RESPONDER_A: 'info@estudiosol.com.ar' };
    const r = await enviarPorHttp({ to: 'a@b.com', subject: 'Tu código', html: '<p>123</p>', text: '123', plantilla: 'codigo_entrar' }, { env: envP, hacer });
    assert.equal(r.ok, true);
    assert.equal(r.messageId, 'e123');
    assert.equal(pedido.url, 'https://next-api.useplunk.com/v1/send');
    assert.equal(pedido.init.headers.authorization, 'Bearer sk_x');
    assert.deepEqual(pedido.cuerpo, { to: 'a@b.com', subject: 'Tu código', body: '<p>123</p>', from: { name: 'Halyon', email: 'avisos@estudiosol.com.ar' }, subscribed: false, reply: 'info@estudiosol.com.ar' });
  });
});
