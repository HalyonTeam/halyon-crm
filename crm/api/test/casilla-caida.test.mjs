// La prueba de la casilla no puede tirar abajo la API (05/10): con la clave mala,
// la conexión IMAP quedaba a medio abrir, vencía minutos después y ese error
// (que nadie escuchaba) cortaba el proceso entero. Ahora se cierra al fallar.
process.env.EMAIL_MODE = 'simulado';
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';

const { verifyImap, getImapClient, limpiarClave, normalizeEmailConfig } = await import('../src/lib/email.js');

// Un servidor IMAP de mentira: saluda, rechaza el usuario y deja la conexión abierta
const abiertas = new Set();
const servidor = net.createServer((s) => {
  abiertas.add(s);
  s.on('close', () => abiertas.delete(s));
  s.on('error', () => {});
  s.write('* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] listo\r\n');
  s.on('data', (d) => {
    for (const linea of String(d).split('\r\n').filter(Boolean)) {
      const [tag, cmd] = linea.split(' ');
      if (/^CAPABILITY$/i.test(cmd)) s.write(`* CAPABILITY IMAP4rev1 AUTH=PLAIN\r\n${tag} OK listo\r\n`);
      else if (/^(LOGIN|AUTHENTICATE)$/i.test(cmd)) s.write(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)\r\n`);
      else s.write(`${tag} OK\r\n`);
    }
  });
});
await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
const puerto = servidor.address().port;
after(() => servidor.close());

const cfg = (extra = {}) => ({
  user: 'dueno@ejemplo.com',
  password: 'mala',
  imap: { host: '127.0.0.1', port: puerto, secure: false, socketTimeout: 150, ...extra },
  smtp: { host: '127.0.0.1', port: 1 },
});

describe('la casilla no tira abajo la API', () => {
  it('clave mala: dice que la clave está mal y cierra la conexión', async () => {
    const caidas = [];
    const anotar = (e) => caidas.push(e);
    process.on('uncaughtException', anotar);
    try {
      const r = await verifyImap(cfg());
      assert.equal(r.ok, false);
      assert.equal(r.codigo, 'clave');
      // Pasado el tiempo de espera de la conexión, no tiene que explotar nada
      await new Promise((ok) => setTimeout(ok, 400));
      assert.equal(caidas.length, 0, `error sin atrapar: ${caidas[0]?.message}`);
      assert.equal(abiertas.size, 0, 'la conexión quedó abierta');
    } finally {
      process.off('uncaughtException', anotar);
    }
  });

  it('un error que llega después de conectar queda anotado, no corta el proceso', async () => {
    const c = cfg();
    await assert.rejects(getImapClient(c));
    // El cliente tiene quien escuche sus errores: emitirlo a mano no explota
    const { ImapFlow } = await import('imapflow');
    const original = ImapFlow.prototype.connect;
    let cliente;
    ImapFlow.prototype.connect = async function () { cliente = this; };
    try {
      await getImapClient(c);
      assert.doesNotThrow(() => cliente.emit('error', Object.assign(new Error('Socket timeout'), { code: 'ETIMEOUT' })));
    } finally {
      ImapFlow.prototype.connect = original;
      cliente?.close();
    }
  });
});

describe('la clave de aplicación', () => {
  it('Gmail e iCloud: se sacan todos los espacios (también los especiales)', () => {
    assert.equal(limpiarClave('abcd efgh ijkl mnop', 'imap.gmail.com'), 'abcdefghijklmnop');
    assert.equal(limpiarClave(' abcd efgh ijkl mnop\n', 'imap.gmail.com'), 'abcdefghijklmnop');
    assert.equal(limpiarClave('abcd-efgh-ijkl-mnop ', 'imap.mail.me.com'), 'abcd-efgh-ijkl-mnop');
  });

  it('otras casillas: solo los de las puntas', () => {
    assert.equal(limpiarClave('  mi clave 1 ', 'imap.hostinger.com'), 'mi clave 1');
  });

  it('la configuración queda limpia', () => {
    const c = normalizeEmailConfig({ user: ' yo@gmail.com ', password: 'abcd efgh ijkl mnop', imap_host: ' imap.gmail.com', smtp_host: 'smtp.gmail.com ', smtp_port: '465' });
    assert.deepEqual(c, {
      user: 'yo@gmail.com', remitente: null, desde: null, password: 'abcdefghijklmnop',
      imap: { host: 'imap.gmail.com', port: 993 }, smtp: { host: 'smtp.gmail.com', port: 465 },
    });
  });
});
