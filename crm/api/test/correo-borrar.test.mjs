// CV-123 · borrar mails sincronizado con la casilla. IMAP simulado y base de desarrollo:
// nunca conecta una casilla real.
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ImapFlow } from 'imapflow';
import dns from 'node:dns';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { syncIncomingEmails } from '../src/lib/email-sync.js';
import { _olvidarRevisiones, carpetaPapelera } from '../src/lib/email-papelera.js';

let ws, dueña, entrada, papelera, movidos, conPapelera, falla;
const config = { user: 'ventas@negocio.test', imap_host: 'imap.negocio.test', imap_port: 993, smtp_host: 'smtp.negocio.test', smtp_port: 465, desde: '2026-10-01T00:00:00Z' };
const mail = (uid, de = 'cliente@cliente.test') => ({ uid, envelope: { from: [{ address: de }], to: [{ address: config.user }], messageId: `<${uid}@cliente.test>`, subject: `Consulta ${uid}`, date: new Date() }, source: Buffer.from(`Content-Type: text/plain\r\n\r\nConsulta ${uid}`) });

before(async () => {
  ws = await createWorkspace({ name: 'Borrar mails', members: [{ role: 'owner' }] });
  [dueña] = ws.users;
  mock.method(dns.promises, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  mock.method(ImapFlow.prototype, 'connect', async function () {
    if (falla) throw new Error('sin conexión');
  });
  mock.method(ImapFlow.prototype, 'logout', async function () {});
  mock.method(ImapFlow.prototype, 'list', async function () {
    return [{ path: 'INBOX' }, ...(conPapelera ? [{ path: '[Gmail]/Papelera', specialUse: '\\Trash' }] : [])];
  });
  mock.method(ImapFlow.prototype, 'getMailboxLock', async function (carpeta) {
    this._carpeta = carpeta;
    this.mailbox = { uidValidity: 7n };
    return { release() {} };
  });
  mock.method(ImapFlow.prototype, 'search', async function (criterio) {
    const lista = this._carpeta === 'INBOX' ? entrada : papelera;
    if (criterio.header) return lista.filter((m) => m.envelope.messageId === criterio.header['message-id']).map((m) => m.uid);
    return lista.map((m) => m.uid);
  });
  mock.method(ImapFlow.prototype, 'fetch', async function* (uids) {
    const lista = this._carpeta === 'INBOX' ? entrada : papelera;
    for (const m of lista) if (uids.includes(m.uid)) yield m;
  });
  mock.method(ImapFlow.prototype, 'messageFlagsAdd', async function () {});
  mock.method(ImapFlow.prototype, 'messageMove', async function (uids, destino) {
    movidos.push({ uids: [...uids], destino });
    const van = entrada.filter((m) => uids.includes(m.uid));
    entrada = entrada.filter((m) => !uids.includes(m.uid));
    papelera.push(...van);
  });
});

beforeEach(async () => {
  entrada = [mail(1), mail(2), mail(3, 'otra@cliente.test')];
  papelera = [];
  movidos = [];
  conPapelera = true;
  falla = false;
  _olvidarRevisiones();
  await db.from('mensajes').delete().eq('workspace_id', ws.id);
  await db.from('conversaciones').delete().eq('workspace_id', ws.id);
  const { error } = await db.from('integrations').upsert({ workspace_id: ws.id, module_key: 'sales', provider: 'email-imap', api_key: 'solo-prueba', config }, { onConflict: 'workspace_id,module_key,provider' });
  assert.ifError(error);
  assert.equal((await syncIncomingEmails(db, ws.id)).inserted, 3);
  _olvidarRevisiones();
});

after(async () => {
  mock.restoreAll();
  await cleanup();
  await stopApi();
});

const charlaDe = async (de) => (await db.from('conversaciones').select('id').eq('workspace_id', ws.id).eq('contacto_ref', de).maybeSingle()).data;

describe('borrar mails (CV-123)', () => {
  it('borrar en Halyon: va a la papelera de la casilla y sale de Halyon', async () => {
    const charla = await charlaDe('cliente@cliente.test');
    assert.ok(charla);
    const r = await call('DELETE', `/api/conversaciones/${charla.id}`, { as: dueña });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.en_la_casilla, 2);
    assert.deepEqual(movidos.map((m) => m.destino), ['[Gmail]/Papelera', '[Gmail]/Papelera']);
    assert.deepEqual(entrada.map((m) => m.uid), [3]);
    assert.equal(await charlaDe('cliente@cliente.test'), null);
    // La otra charla no se toca
    assert.ok(await charlaDe('otra@cliente.test'));
    const { data: activos } = await db.from('mensajes').select('id').eq('workspace_id', ws.id).is('deleted_at', null);
    assert.equal(activos.length, 1);
  });

  it('si no llega a la casilla, no borra nada', async () => {
    const charla = await charlaDe('cliente@cliente.test');
    falla = true;
    const r = await call('DELETE', `/api/conversaciones/${charla.id}`, { as: dueña });
    assert.equal(r.status, 502);
    assert.ok(await charlaDe('cliente@cliente.test'));
    assert.equal(entrada.length, 3);
  });

  it('sin papelera en la casilla: sale de Halyon y en la casilla queda donde estaba', async () => {
    conPapelera = false;
    const charla = await charlaDe('cliente@cliente.test');
    const r = await call('DELETE', `/api/conversaciones/${charla.id}`, { as: dueña });
    assert.equal(r.status, 200);
    assert.equal(r.body.sin_papelera, true);
    assert.equal(entrada.length, 3);
    assert.equal(await charlaDe('cliente@cliente.test'), null);
  });

  it('borrar en la casilla: lo que está en la papelera también sale de Halyon', async () => {
    const [uno] = entrada.splice(0, 1);
    papelera.push(uno);
    const r = await syncIncomingEmails(db, ws.id);
    assert.equal(r.borrados, 1, JSON.stringify(r));
    const { data: activos } = await db.from('mensajes').select('external_id').eq('workspace_id', ws.id).is('deleted_at', null);
    assert.deepEqual(activos.map((m) => m.external_id).sort(), ['<2@cliente.test>', '<3@cliente.test>']);
    // La charla sigue (le queda un mail) y no se revisa de nuevo enseguida
    assert.ok(await charlaDe('cliente@cliente.test'));
    assert.equal((await syncIncomingEmails(db, ws.id)).borrados, 0);
  });

  it('solo se borran mails y con permiso', async () => {
    const { data: wa } = await db.from('conversaciones').insert({ workspace_id: ws.id, canal: 'whatsapp', cuenta: 'cuenta:prueba', contacto_ref: '5491100000000' }).select('id').single();
    assert.equal((await call('DELETE', `/api/conversaciones/${wa.id}`, { as: dueña })).status, 400);
    const charla = await charlaDe('cliente@cliente.test');
    assert.equal((await call('DELETE', `/api/conversaciones/${charla.id}`)).status, 401);
  });

  it('encuentra la papelera por su marca o por su nombre', async () => {
    assert.equal(await carpetaPapelera({ list: async () => [{ path: 'INBOX' }, { path: 'Deleted Messages', specialUse: '\\Trash' }] }), 'Deleted Messages');
    assert.equal(await carpetaPapelera({ list: async () => [{ path: 'INBOX' }, { path: 'INBOX.Trash' }] }), 'INBOX.Trash');
    assert.equal(await carpetaPapelera({ list: async () => [{ path: 'INBOX' }, { path: 'Archivo' }] }), null);
  });
});
