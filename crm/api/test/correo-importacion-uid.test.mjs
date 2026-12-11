// IMAP simulado y base de desarrollo: nunca conecta una casilla real.
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ImapFlow } from 'imapflow';
import dns from 'node:dns';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { syncIncomingEmails } from '../src/lib/email-sync.js';
let ws, dueña, mensajes, criterios, validez, marcados, alLeer;
const config = { user: 'ventas@negocio.test', imap_host: 'imap.negocio.test', imap_port: 993, smtp_host: 'smtp.negocio.test', smtp_port: 465, desde: '2026-10-01T00:00:00Z' };
const mail = (uid, seen = false, messageId = `<${uid}@cliente.test>`) => ({ uid, seen, envelope: { from: [{ address: 'cliente@cliente.test' }], to: [{ address: config.user }], messageId, subject: `Consulta ${uid}`, date: new Date() }, source: Buffer.from(`Content-Type: text/plain\r\n\r\nConsulta ${uid}`) });
before(async () => {
  ws = await createWorkspace({ name: 'Importación UID', members: [{ role: 'owner' }] }); [dueña] = ws.users;
  // Medio 4: la casilla busca la dirección del servidor al conectar; acá, una pública de mentira
  mock.method(dns.promises, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  mock.method(ImapFlow.prototype, 'connect', async function () {});
  mock.method(ImapFlow.prototype, 'logout', async function () {});
  mock.method(ImapFlow.prototype, 'getMailboxLock', async function () { this.mailbox = { uidValidity: BigInt(validez) }; return { release() {} }; });
  mock.method(ImapFlow.prototype, 'search', async function (criterio) {
    criterios.push(criterio);
    const desde = Number(criterio.uid?.split(':')[0] ?? 0), max = mensajes.at(-1)?.uid ?? 0;
    return mensajes.filter((m) => (criterio.seen !== false || !m.seen) && m.uid >= Math.min(desde, max)).map((m) => m.uid);
  });
  mock.method(ImapFlow.prototype, 'fetch', async function* (uids) { if (alLeer) { const f = alLeer; alLeer = null; await f(); } for (const m of mensajes) if (uids.includes(m.uid)) yield m; });
  mock.method(ImapFlow.prototype, 'messageFlagsAdd', async function (uids) { marcados.push(...uids); });
});
beforeEach(async () => {
  mensajes = [mail(1, true), mail(2), mail(3, true)]; criterios = []; validez = '42'; marcados = []; alLeer = null;
  await db.from('mensajes').delete().eq('workspace_id', ws.id);
  const { error } = await db.from('integrations').upsert({ workspace_id: ws.id, module_key: 'sales', provider: 'email-imap', api_key: 'solo-prueba', config }, { onConflict: 'workspace_id,module_key,provider' }); assert.ifError(error);
});
after(async () => { mock.restoreAll(); await cleanup(); await stopApi(); });
const cursor = async () => (await db.from('integrations').select('config').eq('workspace_id', ws.id).eq('provider', 'email-imap').single()).data.config.sincronizacion;
describe('correo por UID y UIDVALIDITY', () => {
  it('importa leídos y no leídos en tandas, persiste la posición y no repite la última', async () => {
    const r = await syncIncomingEmails(db, ws.id, { limit: 2 }); assert.equal(r.inserted, 2, JSON.stringify(r));
    assert.equal(criterios[0].seen, undefined);
    assert.deepEqual(await cursor(), { uidValidity: '42', ultimoUid: 2 });
    assert.equal((await syncIncomingEmails(db, ws.id, { limit: 2 })).inserted, 1);
    assert.equal((await syncIncomingEmails(db, ws.id)).fetched, 0);
    assert.deepEqual(await cursor(), { uidValidity: '42', ultimoUid: 3 });
  });
  it('un fallo al guardar no salta el mail fallido ni los posteriores', async () => {
    const conFallo = { from(tabla) {
      const q = db.from(tabla);
      if (tabla === 'mensajes') { const insert = q.insert.bind(q); q.insert = (datos) => datos.raw.uid === 2 ? { select: () => ({ single: async () => ({ error: { message: 'fallo de prueba' } }) }) } : insert(datos); }
      return q;
    } };
    const r = await syncIncomingEmails(conFallo, ws.id);
    assert.equal(r.ok, false); assert.equal(r.inserted, 1);
    assert.deepEqual(await cursor(), { uidValidity: '42', ultimoUid: 1 }); assert.deepEqual(marcados, [1]);
    assert.equal((await syncIncomingEmails(db, ws.id)).inserted, 2);
  });
  it('si cambia UIDVALIDITY vuelve a revisar y distingue mails sin Message-ID', async () => {
    mensajes = [mail(1, true, null)];
    assert.equal((await syncIncomingEmails(db, ws.id)).inserted, 1);
    await db.from('integrations').update({ config }).eq('workspace_id', ws.id).eq('provider', 'email-imap');
    assert.equal((await syncIncomingEmails(db, ws.id)).inserted, 0);
    validez = '43'; assert.equal((await syncIncomingEmails(db, ws.id)).inserted, 1);
    assert.deepEqual(await cursor(), { uidValidity: '43', ultimoUid: 1 });
  });
  it('si cambian la casilla durante la lectura, el cursor no pisa la nueva configuración', async () => {
    const nueva = { ...config, user: 'otra@negocio.test', remitente: 'hola@negocio.test' };
    alLeer = async () => { const { error } = await db.from('integrations').update({ config: nueva }).eq('workspace_id', ws.id).eq('provider', 'email-imap'); assert.ifError(error); };
    const r = await syncIncomingEmails(db, ws.id);
    assert.equal(r.ok, false); assert.equal(r.error, 'email_cursor_not_saved');
    const { data } = await db.from('integrations').select('config').eq('workspace_id', ws.id).eq('provider', 'email-imap').single();
    assert.deepEqual(data.config, nueva);
  });
  it('dos sincronizaciones simultáneas comparten una única vuelta', async () => {
    const [a, b] = await Promise.all([syncIncomingEmails(db, ws.id), syncIncomingEmails(db, ws.id)]);
    assert.equal(a, b); assert.equal(criterios.length, 1); assert.equal(a.inserted, 3);
  });
  it('Outlook personal se rechaza antes de probar o guardar credenciales', async () => {
    for (const [metodo, ruta] of [['POST', '/api/integrations/email-imap/test'], ['PUT', '/api/integrations/email-imap']]) {
      const r = await call(metodo, ruta, { as: dueña, body: { user: 'persona@hotmail.com', password: 'no-se-envia', imap_host: 'outlook.office365.com', smtp_host: 'smtp.office365.com' } });
      assert.equal(r.status, 400, JSON.stringify(r.body)); assert.equal(r.body.code, 'casilla_no_disponible');
    }
    assert.equal(criterios.length, 0);
    const { data } = await db.from('integrations').select('config').eq('workspace_id', ws.id).eq('provider', 'email-imap').single(); assert.equal(data.config.user, config.user);
  });
});
