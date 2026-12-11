// Mail: cada empresa usa su casilla; la de Halyon (variables INFO_EMAIL_*)
// es solo de Halyon (auditoría SEG-05). Nada de esto se conecta a un
// servidor de mail real.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WORKSPACE_ID } from '../src/config.js';
import { loadEmailConfig, syncIncomingEmails, usaCasillaDeHalyon } from '../src/lib/email-sync.js';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let turnos; // negocio de Turnos con su casilla (guardada con el módulo "appointments")
let sinMail; // empresa sin casilla

// Casilla de Halyon falsa: si algo fallara, la prueba jamás toca la real.
process.env.INFO_EMAIL_USER = 'halyon@test.halyon';
process.env.INFO_EMAIL_PASSWORD = 'x';
process.env.INFO_EMAIL_IMAP_HOST = 'imap.invalido.test';
process.env.INFO_EMAIL_SMTP_HOST = 'smtp.invalido.test';

before(async () => {
  turnos = await createWorkspace({ name: 'Mail turnos', extra: { plantillas: ['turnos'], primary_module: 'appointments' } });
  sinMail = await createWorkspace({ name: 'Mail ninguno' });
  const { error } = await db.from('integrations').insert({
    workspace_id: turnos.id,
    module_key: 'appointments',
    provider: 'email-imap',
    api_key: 'clave',
    config: { user: 'turnos@test.halyon', imap_host: 'imap.invalido', imap_port: 993, smtp_host: 'smtp.invalido', smtp_port: 465 },
  });
  if (error) throw error;
});

after(async () => {
  await db.from('integrations').delete().in('workspace_id', [turnos.id, sinMail.id]);
  await cleanup();
  await stopApi();
});

describe('casilla de cada empresa', () => {
  it('la casilla de Halyon es solo de Halyon', () => {
    assert.equal(usaCasillaDeHalyon(WORKSPACE_ID), true);
    assert.equal(usaCasillaDeHalyon(turnos.id), false);
  });

  it('un negocio de Turnos encuentra su casilla aunque se pida otro módulo', async () => {
    const cfg = await loadEmailConfig(db, turnos.id);
    assert.equal(cfg.user, 'turnos@test.halyon');
    const otra = await loadEmailConfig(db, turnos.id, 'sales');
    assert.equal(otra.user, 'turnos@test.halyon');
  });

  it('una empresa sin casilla no lee la de Halyon', async () => {
    const r = await syncIncomingEmails(db, sinMail.id);
    assert.deepEqual(r, { ok: false, error: 'email_not_configured' });
  });

  it('la configuración de mail no muestra la casilla de Halyon a otra empresa', async () => {
    const r = await call('GET', '/api/integrations/email-imap', { as: sinMail.users[0] });
    assert.equal(r.status, 200);
    assert.equal(r.body.configured, false);
    assert.ok(!JSON.stringify(r.body).includes(process.env.INFO_EMAIL_USER));
    const suya = await call('GET', '/api/integrations/email-imap', { as: turnos.users[0] });
    assert.equal(suya.body.user, 'turnos@test.halyon');
  });

  it('responder un mail sin casilla propia no sale por la de Halyon', async () => {
    const { data: conv, error } = await db
      .from('conversaciones')
      .insert({ workspace_id: sinMail.id, canal: 'email', cuenta: 'halyon@test.halyon', contacto_ref: 'cliente@test.halyon' })
      .select('id')
      .single();
    if (error) throw error;
    const r = await call('POST', `/api/conversaciones/${conv.id}/mensajes`, { as: sinMail.users[0], body: { texto: 'Hola' } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'mail_sin_conectar');
    const { count } = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', conv.id);
    assert.equal(count, 0);
  });
});
