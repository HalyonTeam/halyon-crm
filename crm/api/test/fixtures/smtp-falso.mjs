// Servidor SMTP de mentira para las pruebas: acepta un solo usuario con su
// contraseña (AUTH PLAIN o LOGIN), sin TLS, y guarda lo que recibe (el mail
// entero, con sus encabezados).
import net from 'node:net';

export async function smtpFalso({ usuario, clave }) {
  const recibidos = [];
  const logins = [];
  const server = net.createServer((sock) => {
    let buf = '';
    let enDatos = false;
    let esperando = null; // 'usuario' | 'clave' para AUTH LOGIN
    let userLogin = '';
    let autenticado = false;
    let datos = [];
    const out = (l) => sock.write(`${l}\r\n`);
    const probar = (u, c) => {
      logins.push({ u, ok: u === usuario && c === clave });
      if (u === usuario && c === clave) {
        autenticado = true;
        out('235 ok');
      } else out('535 clave incorrecta');
    };
    out('220 smtp falso');
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const linea = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (enDatos) {
          if (linea === '.') {
            enDatos = false;
            recibidos.push(datos.join('\r\n'));
            datos = [];
            out('250 recibido');
          } else datos.push(linea.startsWith('..') ? linea.slice(1) : linea);
          continue;
        }
        if (esperando === 'usuario') {
          userLogin = Buffer.from(linea, 'base64').toString();
          esperando = 'clave';
          out('334 UGFzc3dvcmQ6');
          continue;
        }
        if (esperando === 'clave') {
          esperando = null;
          probar(userLogin, Buffer.from(linea, 'base64').toString());
          continue;
        }
        const cmd = linea.toUpperCase();
        if (cmd.startsWith('EHLO') || cmd.startsWith('HELO')) {
          out('250-smtp falso');
          out('250 AUTH PLAIN LOGIN');
        } else if (cmd.startsWith('AUTH PLAIN')) {
          const [, u, c] = Buffer.from(linea.split(' ')[2] || '', 'base64').toString().split('\0');
          probar(u, c);
        } else if (cmd.startsWith('AUTH LOGIN')) {
          esperando = 'usuario';
          out('334 VXNlcm5hbWU6');
        } else if (cmd.startsWith('MAIL FROM')) {
          out(autenticado ? '250 ok' : '530 falta autenticarse');
        } else if (cmd.startsWith('RCPT TO')) out('250 ok');
        else if (cmd === 'DATA') {
          enDatos = true;
          out('354 dale');
        } else if (cmd === 'QUIT') {
          out('221 chau');
          sock.end();
        } else if (cmd === 'RSET' || cmd === 'NOOP') out('250 ok');
        else out('502 no');
      }
    });
    sock.on('error', () => {});
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    puerto: server.address().port,
    recibidos,
    logins,
    cerrar: () => new Promise((r) => server.close(r)),
  };
}
