// Riesgo 1 (auditoría 05/10): los tokens de Google y las contraseñas de las
// casillas se guardan cifrados (AES-256-GCM, CLAVE_CIFRADO). Compatibilidad
// con lo viejo (texto), sin clave todo sigue como antes, clave equivocada da
// un error claro sin tirar la API, y nada de esto vuelve a la app.
// Medio 4: el servidor de la casilla se revisa al conectar (no solo al guardar).
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { after, afterEach, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const cifrado = await import('../src/lib/cifrado.js');
const { getGoogleIntegration, saveGoogleIntegration, getAccessToken, _pruebasGoogle } = await import('../src/lib/google-oauth.js');
const { loadEmailConfig } = await import('../src/lib/email-sync.js');
const { destinoDeMail } = await import('../src/lib/red-segura.js');
const { opcionesImap, verifyImap, verifySmtp, errorDeCasilla } = await import('../src/lib/email.js');

const CLAVE = randomBytes(32).toString('base64');
const OTRA = randomBytes(32).toString('base64');
const API = fileURLToPath(new URL('..', import.meta.url));
let ws;
let duena;

before(async () => {
  ws = await createWorkspace({ name: 'Cifrado', members: [{ role: 'owner' }] });
  [duena] = ws.users;
});
afterEach(() => {
  delete process.env.CLAVE_CIFRADO;
  delete process.env.CLAVE_CIFRADO_ANTERIOR;
  _pruebasGoogle.refrescar = null;
});
after(async () => {
  await db.from('integrations').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

/** Captura console.warn y console.error mientras corre fn. */
async function conAvisos(fn) {
  const avisos = [];
  const [w, e] = [console.warn, console.error];
  console.warn = (...a) => avisos.push(a.join(' '));
  console.error = (...a) => avisos.push(a.join(' '));
  try {
    await fn();
  } finally {
    console.warn = w;
    console.error = e;
  }
  return avisos;
}

const fila = async (provider) => (await db.from('integrations').select('api_key, config').eq('workspace_id', ws.id).eq('provider', provider).single()).data;

describe('cifrar y descifrar', () => {
  it('ida y vuelta con el prefijo versionado; cada vez con otro vector', () => {
    process.env.CLAVE_CIFRADO = CLAVE;
    const a = cifrado.cifrar('mi-clave-secreta ñ');
    const b = cifrado.cifrar('mi-clave-secreta ñ');
    assert.ok(a.startsWith('enc:v1:'));
    assert.notEqual(a, b);
    assert.ok(!a.includes('mi-clave'));
    assert.equal(cifrado.descifrar(a), 'mi-clave-secreta ñ');
    assert.equal(cifrado.cifrar(a), a, 'lo ya cifrado no se vuelve a cifrar');
  });

  it('lo viejo (en texto) se lee tal cual', () => {
    process.env.CLAVE_CIFRADO = CLAVE;
    assert.equal(cifrado.descifrar('texto-viejo'), 'texto-viejo');
    assert.equal(cifrado.descifrar(null), null);
  });

  it('sin clave guarda en texto como hoy y avisa una sola vez', async () => {
    cifrado._olvidarAvisos();
    const avisos = await conAvisos(() => {
      assert.equal(cifrado.cifrar('uno'), 'uno');
      assert.equal(cifrado.cifrar('dos'), 'dos');
    });
    assert.equal(avisos.filter((x) => /CLAVE_CIFRADO no está cargada/.test(x)).length, 1);
    assert.equal(cifrado.cifradoListo(), false);
  });

  it('una clave mal armada no se usa (y lo dice)', async () => {
    process.env.CLAVE_CIFRADO = 'corta';
    cifrado._olvidarAvisos();
    const avisos = await conAvisos(() => assert.equal(cifrado.cifrar('x'), 'x'));
    assert.ok(avisos.some((x) => /32 bytes/.test(x)));
  });

  it('clave equivocada o faltante: error claro (ErrorCifrado), sin tirar nada', () => {
    process.env.CLAVE_CIFRADO = CLAVE;
    const guardado = cifrado.cifrar('secreto');
    process.env.CLAVE_CIFRADO = OTRA;
    assert.throws(() => cifrado.descifrar(guardado), (e) => e instanceof cifrado.ErrorCifrado && /no es la misma/.test(e.message));
    delete process.env.CLAVE_CIFRADO;
    assert.throws(() => cifrado.descifrar(guardado), (e) => e instanceof cifrado.ErrorCifrado && /falta CLAVE_CIFRADO/.test(e.message));
    assert.throws(() => cifrado.descifrar('enc:v1:AAAA'), cifrado.ErrorCifrado);
  });

  it('rotar: con la anterior en CLAVE_CIFRADO_ANTERIOR se sigue leyendo', () => {
    process.env.CLAVE_CIFRADO = CLAVE;
    const guardado = cifrado.cifrar('secreto');
    process.env.CLAVE_CIFRADO = OTRA;
    process.env.CLAVE_CIFRADO_ANTERIOR = CLAVE;
    assert.equal(cifrado.descifrar(guardado), 'secreto');
  });
});

describe('Google Calendar', () => {
  const tokens = { access_token: 'ya29.acceso-de-prueba', refresh_token: '1//refresco-de-prueba', expiry_date: Date.now() + 3_600_000, scope: 'calendar', token_type: 'Bearer' };

  it('con clave, se guardan cifrados y se leen en claro', async () => {
    process.env.CLAVE_CIFRADO = CLAVE;
    await saveGoogleIntegration(db, ws.id, { tokens, email: 'agenda@test.halyon' });
    const f = await fila('google');
    assert.ok(f.config.access_token.startsWith('enc:v1:'));
    assert.ok(f.config.refresh_token.startsWith('enc:v1:'));
    assert.ok(f.api_key.startsWith('enc:v1:'));
    assert.equal(f.config.email, 'agenda@test.halyon', 'el mail queda a la vista');
    const r = await getGoogleIntegration(db, ws.id);
    assert.equal(r.ok, true);
    assert.equal(r.config.access_token, tokens.access_token);
    assert.equal(r.config.refresh_token, tokens.refresh_token);
  });

  it('lo viejo en texto se cifra la próxima vez que se usa', async () => {
    await db.from('integrations').update({ api_key: tokens.refresh_token, config: { ...tokens, email: 'agenda@test.halyon' } }).eq('workspace_id', ws.id).eq('provider', 'google');
    process.env.CLAVE_CIFRADO = CLAVE;
    const r = await getGoogleIntegration(db, ws.id);
    assert.equal(r.config.refresh_token, tokens.refresh_token);
    const f = await fila('google');
    assert.ok(f.config.refresh_token.startsWith('enc:v1:'));
    assert.ok(f.api_key.startsWith('enc:v1:'));
  });

  it('al refrescar el token, lo nuevo también queda cifrado', async () => {
    process.env.CLAVE_CIFRADO = CLAVE;
    const f0 = await fila('google');
    await db.from('integrations').update({ config: { ...f0.config, expiry_date: Date.now() - 1000 } }).eq('workspace_id', ws.id).eq('provider', 'google');
    _pruebasGoogle.refrescar = async (cfg) => {
      assert.equal(cfg.refresh_token, tokens.refresh_token, 'Google recibe el token descifrado');
      return { access_token: 'ya29.nuevo', expiry_date: Date.now() + 3_600_000 };
    };
    assert.equal(await getAccessToken(db, ws.id), 'ya29.nuevo');
    const f = await fila('google');
    assert.ok(f.config.access_token.startsWith('enc:v1:'));
    assert.ok(!JSON.stringify(f).includes('ya29.nuevo'));
  });

  it('con la clave equivocada no se puede usar, pero la API sigue y lo dice', async () => {
    process.env.CLAVE_CIFRADO = OTRA;
    const avisos = await conAvisos(async () => {
      const r = await getGoogleIntegration(db, ws.id);
      assert.deepEqual(r, { ok: false, error: 'clave_cifrado' });
      const s = await call('GET', '/api/integrations/google/status', { as: duena });
      assert.equal(s.status, 200);
      assert.equal(s.body.connected, false);
    });
    assert.ok(avisos.some((x) => /CLAVE_CIFRADO no es la misma/.test(x)));
  });
});

describe('casilla de mail', () => {
  const base = { workspace_id: '', module_key: 'sales', provider: 'email-imap' };
  const config = { user: 'ventas@negocio.test', imap_host: 'imap.negocio.test', imap_port: 993, smtp_host: 'smtp.negocio.test', smtp_port: 465 };

  it('la contraseña vieja (texto) se lee y queda cifrada; sin clave, sigue como estaba', async () => {
    await db.from('integrations').insert({ ...base, workspace_id: ws.id, api_key: 'clave-de-la-casilla', config });
    let cfg = await loadEmailConfig(db, ws.id, 'sales');
    assert.equal(cfg.password, 'clave-de-la-casilla');
    assert.equal((await fila('email-imap')).api_key, 'clave-de-la-casilla', 'sin CLAVE_CIFRADO no se toca');

    process.env.CLAVE_CIFRADO = CLAVE;
    cfg = await loadEmailConfig(db, ws.id, 'sales');
    assert.equal(cfg.password, 'clave-de-la-casilla');
    const f = await fila('email-imap');
    assert.ok(f.api_key.startsWith('enc:v1:'));
    // La marca para guardar la posición de lectura se actualiza (si no, la próxima tanda no se guardaba)
    const { data } = await db.from('integrations').select('updated_at').eq('workspace_id', ws.id).eq('provider', 'email-imap').single();
    assert.equal(cfg.integracion.updatedAt, data.updated_at);
    assert.equal((await loadEmailConfig(db, ws.id, 'sales')).password, 'clave-de-la-casilla');
  });

  it('con la clave equivocada da un error claro', async () => {
    process.env.CLAVE_CIFRADO = OTRA;
    await conAvisos(async () => {
      await assert.rejects(() => loadEmailConfig(db, ws.id, 'sales'), /revisá CLAVE_CIFRADO/);
      // La pantalla de la casilla no se cae
      assert.equal((await call('GET', '/api/integrations/email-imap', { as: duena })).status, 200);
    });
  });

  it('nada de esto vuelve a la app', async () => {
    process.env.CLAVE_CIFRADO = CLAVE;
    for (const ruta of ['/api/integrations', '/api/integrations/email-imap', '/api/integrations/google/status']) {
      const r = await call('GET', ruta, { as: duena });
      assert.equal(r.status, 200, ruta);
      const texto = JSON.stringify(r.body);
      for (const secreto of ['enc:v1:', 'clave-de-la-casilla', 'ya29.', '1//refresco']) assert.ok(!texto.includes(secreto), `${ruta} no trae ${secreto}`);
    }
  });

  it('el script cifra lo que está en texto (--ver solo cuenta)', async () => {
    await db.from('integrations').update({ api_key: 'clave-de-la-casilla' }).eq('workspace_id', ws.id).eq('provider', 'email-imap');
    const correr = (...extra) => spawnSync(process.execPath, ['--env-file-if-exists=.env', 'scripts/cifrar-claves.mjs', `--empresa=${ws.id}`, ...extra], { cwd: API, encoding: 'utf8', env: { ...process.env, CLAVE_CIFRADO: CLAVE } });
    const ver = correr('--ver');
    assert.equal(ver.status, 0, ver.stderr);
    assert.match(ver.stdout, /Claves en texto: 1/);
    assert.equal((await fila('email-imap')).api_key, 'clave-de-la-casilla', '--ver no cambia nada');
    const hecho = correr();
    assert.equal(hecho.status, 0, hecho.stderr);
    assert.match(hecho.stdout, /Filas guardadas: 1/);
    assert.ok(!hecho.stdout.includes('clave-de-la-casilla'), 'nunca muestra los secretos');
    assert.ok((await fila('email-imap')).api_key.startsWith('enc:v1:'));
    process.env.CLAVE_CIFRADO = CLAVE;
    assert.equal((await loadEmailConfig(db, ws.id, 'sales')).password, 'clave-de-la-casilla');
  });
});

describe('Medio 4 · el servidor de la casilla se revisa al conectar', () => {
  const dns = (...ips) => async () => ips.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));

  it('un nombre público: se conecta a esa IP, con el nombre para el certificado', async () => {
    assert.deepEqual(await destinoDeMail('imap.gmail.com', { produccion: true, buscar: dns('142.250.0.108') }), { ip: '142.250.0.108', servername: 'imap.gmail.com' });
    const o = opcionesImap({ user: 'a', password: 'b', imap: { host: 'imap.gmail.com', port: 993 } }, { ip: '142.250.0.108', servername: 'imap.gmail.com' });
    assert.equal(o.host, '142.250.0.108');
    assert.equal(o.servername, 'imap.gmail.com');
  });

  it('con IPv6 e IPv4, se conecta por IPv4 (el servidor puede no tener salida por IPv6)', async () => {
    const d = await destinoDeMail('imap.gmail.com', { produccion: true, buscar: dns('2607:f8b0:4023:c06::6c', '142.250.0.108') });
    assert.equal(d.ip, '142.250.0.108');
  });

  it('un nombre que (ahora) apunta a la red interna no se usa, aunque sea una sola de sus direcciones', async () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.10', '169.254.169.254', '172.16.3.4', '::1', 'fd00::1']) {
      await assert.rejects(() => destinoDeMail('mail.cambiado.com', { produccion: true, buscar: dns(ip) }), { code: 'DIRECCION_NO_PERMITIDA' }, ip);
    }
    await assert.rejects(() => destinoDeMail('mail.mixto.com', { produccion: true, buscar: dns('142.250.0.108', '10.1.1.1') }), { code: 'DIRECCION_NO_PERMITIDA' });
  });

  it('IPs y nombres internos escritos a mano tampoco; fuera de producción solo se acepta la misma máquina (pruebas)', async () => {
    for (const host of ['10.0.0.1', '192.168.0.1', '169.254.169.254', 'localhost', 'servidor.local', 'algo.internal']) {
      await assert.rejects(() => destinoDeMail(host, { produccion: true }), { code: 'DIRECCION_NO_PERMITIDA' }, host);
    }
    await assert.rejects(() => destinoDeMail('127.0.0.1', { produccion: true }), { code: 'DIRECCION_NO_PERMITIDA' });
    assert.equal((await destinoDeMail('127.0.0.1', { produccion: false })).ip, '127.0.0.1');
    await assert.rejects(() => destinoDeMail('192.168.0.1', { produccion: false }), { code: 'DIRECCION_NO_PERMITIDA' });
  });

  it('probar la casilla contra la red interna falla sin conectarse, con un mensaje claro', async () => {
    const cfg = { user: 'a@b.com', password: 'x', imap: { host: '169.254.169.254', port: 993 }, smtp: { host: '10.0.0.1', port: 465 } };
    await conAvisos(async () => {
      const i = await verifyImap(cfg);
      assert.equal(i.ok, false);
      assert.equal(i.codigo, 'servidor');
      const s = await verifySmtp(cfg);
      assert.equal(s.ok, false);
      assert.equal(s.codigo, 'servidor');
    });
    assert.equal(errorDeCasilla({ code: 'DIRECCION_NO_PERMITIDA' }).codigo, 'servidor');
  });
});
