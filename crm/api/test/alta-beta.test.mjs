// El alta en la beta (Maxi, 06/10): mientras la beta está abierta, quien se
// registra entra directo con el plan Beta (todo abierto, sin prueba que
// venza), sin que Halyon la habilite, y la app muestra que está en la beta.
// Cerrada la beta, vuelve la prueba de 14 días.
import { randomBytes } from 'node:crypto';
process.env.EMAIL_MODE = 'simulado';
delete process.env.REGISTRO_PROPIO;
import { after, afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, db, stopApi } from './helpers.mjs';

const { completarRegistro } = await import('../src/services/registro.js');
const { PLANTILLAS_MAIL } = await import('../src/lib/mail-plantillas.js');

const creadas = [];
const persona = () => {
  const uid = `test-${randomBytes(6).toString('hex')}`;
  return { uid, email: `${uid}@test.halyon`, email_verified: true };
};
const datos = (n) => ({ nombre: 'Gaby Prueba', negocio: `Beta ${n} ${randomBytes(3).toString('hex')}`, plantilla: 'turnos', acepta_terminos: true });

afterEach(() => delete process.env.HALYON_BETA);
after(async () => {
  if (creadas.length) await db.from('workspaces').delete().in('id', creadas);
  await cleanup();
  await stopApi();
});

describe('Alta en la beta', () => {
  it('con la beta abierta: plan Beta, sin prueba y sin esperar a Halyon; la app sabe que está en la beta', async () => {
    process.env.HALYON_BETA = 'abierta';
    const p = persona();
    const e = await completarRegistro({ persona: p, datos: datos('A') });
    creadas.push(e.id);
    assert.equal(e.beta, true);
    assert.equal(e.alta, null, 'no espera que la habiliten');
    assert.equal(e.prueba_hasta, null, 'la prueba de 14 días no corre');
    const { data: w } = await db.from('workspaces').select('config').eq('id', e.id).single();
    assert.equal(w.config.plan.id, 'beta');
    assert.equal(w.config.alta, undefined);
    const ws = await call('GET', '/api/workspace', { as: p });
    assert.equal(ws.status, 200, JSON.stringify(ws.body));
    assert.equal(ws.body.workspace.en_beta, true);
    assert.equal(ws.body.workspace.prueba, null);
  });

  it('con la beta cerrada: la prueba de 14 días de siempre', async () => {
    process.env.HALYON_BETA = 'cerrada';
    const p = persona();
    const e = await completarRegistro({ persona: p, datos: datos('B') });
    creadas.push(e.id);
    assert.equal(e.beta, false);
    assert.ok(e.prueba_hasta);
    const ws = await call('GET', '/api/workspace', { as: p });
    assert.equal(ws.body.workspace.en_beta, false);
  });

  it('el estado del registro dice si la beta está abierta', async () => {
    process.env.HALYON_BETA = 'abierta';
    const r = await call('GET', '/api/public/registro');
    assert.equal(r.body.beta, true);
  });

  it('con el cupo de la beta lleno, el registro se cierra (y avisa por qué)', async () => {
    process.env.HALYON_BETA = 'abierta';
    process.env.BETA_CUPO = '0';
    try {
      const e = await call('GET', '/api/public/registro');
      assert.equal(e.body.abierto, false);
      assert.equal(e.body.beta_completa, true);
      const r = await call('POST', '/api/public/registro', { body: { email: 'alguien@test.halyon', acepta_terminos: true }, headers: { 'x-forwarded-for': '10.9.9.9' } });
      assert.equal(r.status, 403);
      assert.equal(r.body.code, 'beta_completa');
      // Con la beta cerrada, el cupo no importa
      process.env.HALYON_BETA = 'cerrada';
      assert.equal((await call('GET', '/api/public/registro')).body.beta_completa, false);
    } finally {
      delete process.env.BETA_CUPO;
    }
  });

  it('el mail de bienvenida de la beta no habla de 14 días', () => {
    const m = PLANTILLAS_MAIL.bienvenida.armar({ nombre: 'Gaby', negocio: 'Estudio', diasPrueba: 14, beta: true, link: 'https://app.example.com/crm/hoy' });
    const texto = JSON.stringify(m);
    assert.match(texto, /beta/);
    assert.doesNotMatch(texto, /14 días/);
  });
});
