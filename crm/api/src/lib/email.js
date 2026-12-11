/**
 * Email — cliente IMAP (recibir) + SMTP (mandar).
 * Usa imapflow para IMAP y nodemailer para SMTP.
 *
 * Config: acepta objeto explícito {user, password, imap_host, imap_port,
 * smtp_host, smtp_port} O cae a env vars como fallback.
 *
 * Todas las funciones que abren conexión aceptan un argumento opcional `cfg`.
 * Si no se pasa, se usan las env vars INFO_EMAIL_*.
 */

import { MARCA } from '../config.js';
import { armarMail } from './mail-plantillas.js';
import { soporteActual } from '../ia/contexto.js';
import { ImapFlow } from 'imapflow';
import { createHash } from 'node:crypto';
import nodemailer from 'nodemailer';
import { destinoDeMail } from './red-segura.js';

// ─── Config helpers ─────────────────────────────────────────────────────────

/**
 * Construye config interna a partir de env vars.
 * A propósito sin servidor por defecto: con uno fijo, la contraseña de la
 * casilla de quien instala se mandaba a un proveedor que no era el suyo.
 * Sin INFO_EMAIL_SMTP_HOST la casilla no está configurada; sin
 * INFO_EMAIL_IMAP_HOST manda pero no lee (ver usaCasillaDeHalyon).
 */
function configFromEnv() {
  const user     = process.env.INFO_EMAIL_USER;
  const password = process.env.INFO_EMAIL_PASSWORD;
  const smtpHost = process.env.INFO_EMAIL_SMTP_HOST;
  if (!user || !password || !smtpHost) return null;
  return {
    user,
    password,
    imap: {
      host: process.env.INFO_EMAIL_IMAP_HOST || null,
      port: Number(process.env.INFO_EMAIL_IMAP_PORT || 993),
    },
    smtp: {
      host: smtpHost,
      port: Number(process.env.INFO_EMAIL_SMTP_PORT || 465),
    },
  };
}

/**
 * Normaliza el objeto plano {user, password, imap_host, ...}
 * que viene del DB/frontend al formato interno {user, password, imap: {...}, smtp: {...}}.
 */
export function normalizeEmailConfig(flat) {
  const imapHost = String(flat.imap_host ?? '').trim();
  return {
    user:     String(flat.user ?? '').trim(),
    // 06/10: la dirección que ven los clientes, si es otra que la de entrar (un dominio propio con
    // iCloud+ o Google Workspace: se entra con la @icloud.com y se manda como info@tunegocio.com)
    remitente: remitenteValido(flat.remitente),
    // 06/10: desde cuándo se traen mails (el día que se conectó): una casilla con miles sin leer no se vuelca entera
    desde: flat.desde && !Number.isNaN(new Date(flat.desde).getTime()) ? new Date(flat.desde).toISOString() : null,
    ...(flat.sincronizacion ? { sincronizacion: flat.sincronizacion } : {}),
    password: limpiarClave(flat.password, imapHost),
    imap: {
      host: imapHost,
      port: Number(flat.imap_port || 993),
    },
    smtp: {
      host: String(flat.smtp_host ?? '').trim(),
      port: Number(flat.smtp_port || 465),
    },
  };
}

/** La dirección que ven los clientes: un mail válido, o null (se manda con el de la casilla). */
export function remitenteValido(direccion) {
  const d = String(direccion ?? '').trim().toLowerCase();
  return /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/.test(d) && d.length <= 200 ? d : null;
}

/** De qué dirección salen los mails de la casilla: la que ven los clientes o, si no hay, la de entrar. */
export const direccionDeCasilla = (cfg) => cfg?.remitente || cfg?.user || null;

// Gmail muestra la contraseña de aplicación en 4 grupos con espacios
// ("abcd efgh ijkl mnop") y al copiarla a veces viene con espacios especiales.
// En Gmail e iCloud las contraseñas de aplicación nunca llevan espacios: se sacan
// todos. En las demás casillas solo los de las puntas (la clave puede tener espacios).
const SIN_ESPACIOS = /(^|\.)(gmail\.com|googlemail\.com|me\.com|icloud\.com)$/i;
export function limpiarClave(clave, imapHost = '') {
  const texto = String(clave ?? '');
  if (SIN_ESPACIOS.test(String(imapHost).trim())) return texto.replace(/[\s\u00a0\u200b-\u200d\u2060\ufeff]/g, '');
  return texto.replace(/^[\s\u00a0\u200b\ufeff]+|[\s\u00a0\u200b\ufeff]+$/g, '');
}

/** Resuelve la config a usar: explícita > env vars > error. */
function resolveConfig(explicit) {
  if (explicit) return explicit;
  const env = configFromEnv();
  if (env) return env;
  throw new Error('Email no configurado — falta INFO_EMAIL_USER, INFO_EMAIL_PASSWORD o INFO_EMAIL_SMTP_HOST');
}

/**
 * Estado de configuración de email (sin exponer password).
 * Acepta config explícita o usa env vars.
 */
export function emailConfigStatus(cfg) {
  if (cfg) {
    return {
      configured: Boolean(cfg.user && cfg.password),
      user:       cfg.user || null,
      imap_host:  cfg.imap?.host || cfg.imap_host || null,
      smtp_host:  cfg.smtp?.host || cfg.smtp_host || null,
      source:     'db',
    };
  }
  const ok = Boolean(process.env.INFO_EMAIL_USER && process.env.INFO_EMAIL_PASSWORD && process.env.INFO_EMAIL_SMTP_HOST);
  return {
    configured: ok,
    user:       process.env.INFO_EMAIL_USER || null,
    imap_host:  process.env.INFO_EMAIL_IMAP_HOST || null,
    smtp_host:  process.env.INFO_EMAIL_SMTP_HOST || null,
    source:     'env',
  };
}

// ─── IMAP ───────────────────────────────────────────────────────────────────

/** 143 es el puerto sin cifrar de entrada (sube a seguro con STARTTLS); los demás, cifrado directo. */
const imapSeguro = (imap) => imap.secure ?? imap.port !== 143;

/** Un servidor de mail en la misma máquina (solo las pruebas: en producción la red segura no deja conectar a uno local). */
const esLocal = (host) => ['127.0.0.1', 'localhost', '::1'].includes(String(host || '').toLowerCase());

/**
 * Las opciones de ImapFlow para una casilla (exportada para las pruebas).
 * `destino` (Medio 4): la IP ya revisada a la que se conecta y el nombre del
 * servidor para el certificado; sin destino, el nombre tal cual (pruebas).
 */
export function opcionesImap(c, destino = null) {
  return {
    host:   destino?.ip ?? c.imap.host,
    ...(destino?.servername ? { servername: destino.servername } : {}),
    port:   c.imap.port,
    // 143 es el puerto sin cifrar de entrada (sube a seguro con STARTTLS); los demás, cifrado directo
    secure: imapSeguro(c.imap),
    // Auditoría 05/10 (medio 5): sin cifrado directo, STARTTLS es obligatorio (si el servidor no lo ofrece, no se conecta).
    // Con cifrado directo no se pide: imapflow da error si están los dos
    doSTARTTLS: imapSeguro(c.imap) || esLocal(c.imap.host) ? undefined : true,
    auth:   { user: c.user, pass: c.password },
    logger: false,
    connectionTimeout: 20_000,
    greetingTimeout:   15_000,
    ...(c.imap.socketTimeout ? { socketTimeout: c.imap.socketTimeout } : {}),
  };
}

/**
 * Abre conexión IMAP. Acepta config explícita o usa env vars.
 * El llamador debe cerrar con client.logout().
 */
export async function getImapClient(cfg) {
  const c = resolveConfig(cfg);
  // Medio 4: la dirección se revisa al conectar (no solo al guardar) y se conecta a esa IP
  const client = new ImapFlow(opcionesImap(c, await destinoDeMail(c.imap.host)));
  // Sin esto, un error que llega después (la conexión se cuelga y vence) tiraba
  // abajo toda la API: Node corta el proceso con un "error" que nadie escucha.
  client.on('error', (err) => {
    console.warn(`[casilla] ${c.imap.host}: ${err?.code || ''} ${err?.message || err}`);
  });
  try {
    await client.connect();
  } catch (err) {
    // Si no se pudo entrar (clave mala, servidor que no responde), la conexión
    // a medio abrir se cierra acá: antes quedaba viva y vencía minutos después.
    client.close();
    throw err;
  }
  return client;
}

/** Cierra una conexión IMAP: avisa al servidor y, si no contesta, la corta. */
export async function cerrarImap(client) {
  if (!client) return;
  await client.logout().catch(() => client.close());
}

/**
 * El error de un servidor de mail, en simple y con un código para la pantalla
 * ('clave' = mail o contraseña mal; 'servidor' = no existe; 'tiempo' = no responde).
 */
export function errorDeCasilla(err) {
  const codigo = String(err?.code ?? '');
  // Medio 4: un servidor de la red interna (o que apunta a ella) no se usa
  if (codigo === 'DIRECCION_NO_PERMITIDA') return { codigo: 'servidor', error: 'No pudimos usar ese servidor de mail. Revisá que esté bien escrito.' };
  const texto = `${err?.message ?? ''} ${err?.responseText ?? ''} ${err?.response ?? ''}`.toLowerCase();
  if (err?.authenticationFailed || codigo === 'EAUTH' || /authenticationfailed|authentication failed|invalid credentials|invalid login|username and password|application-specific password|login failed|\b53[45]\b/.test(texto)) {
    return { codigo: 'clave', error: 'El mail o la contraseña no son correctos.' };
  }
  if (['ENOTFOUND', 'EAI_AGAIN', 'EDNS'].includes(codigo) || /getaddrinfo/.test(texto)) {
    return { codigo: 'servidor', error: 'No encontramos ese servidor de mail. Revisá que esté bien escrito.' };
  }
  if (['ETIMEDOUT', 'ETIMEOUT', 'CONNECT_TIMEOUT', 'GREETING_TIMEOUT', 'ECONNREFUSED', 'ECONNRESET', 'ECONNECTION', 'EHOSTUNREACH', 'ENETUNREACH'].includes(codigo) || /timeout|timed out/.test(texto)) {
    return { codigo: 'tiempo', error: 'El servidor de mail no respondió. Revisá el servidor y el puerto, o probá en un rato.' };
  }
  if (codigo === 'ESOCKET' || codigo === 'ETLS' || codigo.startsWith('ClosedAfterConnect') || codigo.startsWith('ERR_SSL') || codigo.startsWith('ERR_TLS') || codigo === 'EPROTO' || /ssl|tls|certificate|wrong version number|unexpected close/.test(texto)) {
    return { codigo: 'conexion', error: 'El servidor de mail cortó la conexión. Revisá el servidor y el puerto (993 para recibir; 465 o 587 para mandar).' };
  }
  // Nunca el texto técnico del servidor (en inglés) en la pantalla: queda en los registros
  return { codigo: 'otro', error: 'No pudimos entrar a la casilla. Revisá el mail y la contraseña, o escribinos.' };
}

/**
 * Qué mails se traen de la casilla (06/10, Maxi: su iCloud tiene más de 10.000).
 * Leídos y no leídos; con dirección propia (info@tunegocio.com en un iCloud
 * o Workspace con muchas direcciones), solo los que van a esa dirección (para o
 * con copia); y desde el día que se conectó la casilla.
 */
export function criterioDeBusqueda(cfg) {
  // Las casillas antiguas sin fecha empiezan hoy: no vuelcan todo el archivo.
  const c = { since: new Date(cfg?.desde || Date.now()) };
  if (cfg?.remitente) c.or = [{ to: cfg.remitente }, { cc: cfg.remitente }];
  if (cfg?.desde) c.since = new Date(cfg.desde);
  return c;
}

/**
 * Verifica conexión IMAP.
 * @param {object} [cfg] Config explícita. Si no se pasa usa env vars.
 */
export async function verifyImap(cfg) {
  let client;
  try {
    client = await getImapClient(cfg);
    const list = await client.list();
    return { ok: true, mailboxes: list.map((b) => b.path) };
  } catch (err) {
    registrarFallo('imap', cfg, err);
    return { ok: false, ...errorDeCasilla(err) };
  } finally {
    await cerrarImap(client);
  }
}

/** El motivo técnico de una prueba fallida, en los registros (sin la contraseña). */
function registrarFallo(lado, cfg, err) {
  const host = lado === 'imap' ? cfg?.imap?.host : cfg?.smtp?.host;
  const port = lado === 'imap' ? cfg?.imap?.port : cfg?.smtp?.port;
  const detalle = `${err?.message ?? err} ${err?.responseText ?? err?.response ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 300);
  console.warn(`[casilla] prueba ${lado} ${host}:${port} usuario=…@${String(cfg?.user ?? '').split('@')[1] ?? '?'} → ${err?.code ?? ''} ${detalle}`);
}

/**
 * Lee una tanda de INBOX desde la última posición, aunque estén leídos.
 * @param {object} opts
 * @param {object} [opts.cfg]     Config explícita (si no, usa env vars)
 * @param {number} [opts.limit]
 * @param {boolean} [opts.markRead]
 * @param {string} [opts.mailbox]
 */
export async function pollNewEmails(opts = {}) {
  const { cfg, limit = 50, markRead = true, mailbox = 'INBOX', conCursor = false, cursor = cfg?.sincronizacion } = opts;
  const criterio = criterioDeBusqueda(cfg);

  let client;
  try {
    client = await getImapClient(cfg);
    const lock = await client.getMailboxLock(mailbox);

    try {
      const uidValidity = String(client.mailbox.uidValidity);
      const ultimoUid = cursor?.uidValidity === uidValidity && Number.isSafeInteger(cursor.ultimoUid) && cursor.ultimoUid >= 0 ? cursor.ultimoUid : 0;
      if (ultimoUid) {
        criterio.uid = `${ultimoUid + 1}:*`;
        if (!cfg?.desde) delete criterio.since;
      }
      const encontrados = await client.search(criterio, { uid: true });
      // IMAP invierte un rango N:* si N supera el último UID: se filtra también acá.
      const uids = (encontrados || []).filter((uid) => uid > ultimoUid).sort((a, b) => a - b);
      if (!uids.length) return conCursor ? { emails: [], uidValidity } : [];

      const toFetch = uids.slice(0, Math.max(1, Math.min(500, limit)));
      const results = [];

      for await (const msg of client.fetch(toFetch, {
        uid: true, envelope: true, bodyStructure: true, source: true,
      }, { uid: true })) {
        const env  = msg.envelope;
        const from = env.from?.[0];
        const to   = env.to ?? [];
        // Un carácter por byte: la decodificación (base64, acentos) la hace extractBodyFromMime
        const raw  = msg.source?.toString('latin1') || '';
        const { text, html } = extractBodyFromMime(raw);

        results.push({
          uid:        msg.uid,
          messageId:  env.messageId || `<${createHash('sha256').update(JSON.stringify([resolveConfig(cfg).imap.host, resolveConfig(cfg).user, mailbox, uidValidity, msg.uid])).digest('hex')}@imap.local>`,
          from:       from ? { name: from.name || '', address: from.address || '' } : null,
          to:         to.map((a) => ({ name: a.name || '', address: a.address || '' })),
          // 14/10 (Maxi): "responder a todos" necesita a los que iban con copia
          cc:         (env.cc ?? []).map((a) => ({ name: a.name || '', address: a.address || '' })),
          subject:    env.subject || '(sin asunto)',
          date:       env.date || new Date(),
          text:       text || '',
          html:       html || null,
          inReplyTo:  env.inReplyTo || null,
          references: env.references || [],
        });
      }

      if (markRead && results.length > 0) {
        const uidsToMark = results.map((r) => r.uid);
        await client.messageFlagsAdd(uidsToMark, ['\\Seen'], { uid: true });
      }

      results.sort((a, b) => a.uid - b.uid);
      return conCursor ? { emails: results, uidValidity } : results;
    } finally {
      lock.release();
    }
  } finally {
    await cerrarImap(client);
  }
}

/**
 * Cuerpo de un mail crudo (MIME): texto y HTML, ya decodificados (AU-36).
 * Antes no se decodificaba el "Content-Transfer-Encoding": un mail en base64
 * se veía como "SG9sYSwg…" y uno en quoted-printable con "=C3=B1". Respeta el
 * juego de caracteres (utf-8, latin1…) y las partes anidadas (un mail con
 * adjuntos trae el texto dentro de otra parte). raw: el mail como texto
 * "binario" (latin1, un carácter por byte) para no romper los bytes.
 */
export function extractBodyFromMime(raw) {
  if (!raw) return { text: '', html: null };
  const out = { text: '', html: null };
  recorrerParte(raw, out, 0);
  return { text: out.text.trim(), html: out.html ? out.html.trim() : null };
}

function separarEncabezado(parte) {
  const m = /\r?\n\r?\n/.exec(parte);
  if (!m) return { encabezado: parte, cuerpo: '' };
  return { encabezado: parte.slice(0, m.index), cuerpo: parte.slice(m.index + m[0].length) };
}

function recorrerParte(parte, out, nivel) {
  if (nivel > 5) return;
  const { encabezado, cuerpo } = separarEncabezado(parte);
  // Encabezados en varias líneas (las que siguen empiezan con espacio o tab)
  const h = encabezado.replace(/\r?\n[ \t]+/g, ' ');
  const tipo = (h.match(/^Content-Type:\s*([^;\r\n]+)/im)?.[1] || 'text/plain').toLowerCase().trim();
  if (tipo.startsWith('multipart/')) {
    const limite = h.match(/boundary="?([^";\r\n]+)"?/i)?.[1];
    if (!limite) return;
    for (const sub of cuerpo.split(`--${limite}`)) {
      const t = sub.replace(/^\r?\n/, '');
      if (!t.trim() || t.startsWith('--')) continue;
      recorrerParte(t, out, nivel + 1);
    }
    return;
  }
  // Los adjuntos no son el cuerpo
  if (/^Content-Disposition:\s*attachment/im.test(h)) return;
  if (!tipo.startsWith('text/plain') && !tipo.startsWith('text/html')) return;
  const codif = (h.match(/^Content-Transfer-Encoding:\s*([^\s;]+)/im)?.[1] || '7bit').toLowerCase();
  const juego = (h.match(/charset="?([^";\s]+)"?/i)?.[1] || 'utf-8').toLowerCase();
  const texto = decodificarCuerpo(cuerpo, codif, juego);
  if (tipo.startsWith('text/plain') && !out.text) out.text = texto;
  if (tipo.startsWith('text/html') && !out.html) out.html = texto;
}

/** De la codificación del mail (base64, quoted-printable, 8bit) a texto. */
export function decodificarCuerpo(cuerpo, codificacion = '7bit', juego = 'utf-8') {
  let bytes;
  if (codificacion === 'base64') bytes = Buffer.from(cuerpo.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  else if (codificacion === 'quoted-printable') {
    const sinCortes = cuerpo.replace(/=\r?\n/g, '');
    const lista = [];
    for (let i = 0; i < sinCortes.length; i++) {
      const c = sinCortes[i];
      if (c === '=' && /^[0-9A-Fa-f]{2}$/.test(sinCortes.slice(i + 1, i + 3))) {
        lista.push(parseInt(sinCortes.slice(i + 1, i + 3), 16));
        i += 2;
      } else lista.push(c.charCodeAt(0) & 0xff);
    }
    bytes = Buffer.from(lista);
  } else bytes = Buffer.from(cuerpo, 'latin1');
  try {
    return new TextDecoder(juego === 'us-ascii' ? 'utf-8' : juego).decode(bytes);
  } catch {
    return bytes.toString('utf8');
  }
}

// ─── SMTP ───────────────────────────────────────────────────────────────────

// Conexiones de envío guardadas para reusar. La clave incluye la empresa y una
// huella de la contraseña: dos empresas nunca comparten conexión, y una
// contraseña cambiada (o mala) arma la suya en vez de usar la vieja (SA-02).
// La contraseña nunca queda como texto en la clave.
const _transporterCache = new Map(); // clave → { ws, t }

function claveSmtp(c, workspaceId) {
  const huella = createHash('sha256').update(`${c.user}\0${c.password}`).digest('hex').slice(0, 24);
  return `${workspaceId || 'global'}|${c.smtp.host}:${c.smtp.port}|${huella}`;
}

async function nuevoTransporter(c) {
  // Medio 4: la dirección se revisa al conectar y se conecta a esa IP (con el nombre para el certificado)
  const destino = await destinoDeMail(c.smtp.host);
  return nodemailer.createTransport({
    host:   destino.ip,
    ...(destino.servername ? { servername: destino.servername, tls: { servername: destino.servername } } : {}),
    port:   c.smtp.port,
    secure: c.smtp.port === 465,
    // Auditoría 05/10 (medio 5): fuera del 465, el pase a cifrado (STARTTLS) es obligatorio
    requireTLS: c.smtp.port !== 465 && !esLocal(c.smtp.host),
    auth:   { user: c.user, pass: c.password },
    connectionTimeout: 20_000,
    greetingTimeout:   15_000,
    socketTimeout:     60_000,
  });
}

async function getSmtpTransporter(cfg, workspaceId = null) {
  const c   = resolveConfig(cfg);
  const key = claveSmtp(c, workspaceId);
  const guardado = _transporterCache.get(key);
  if (guardado) return { t: guardado.t, key };
  const t = await nuevoTransporter(c);
  // Dos envíos a la vez: si otro ya guardó la suya mientras se buscaba la dirección, se usa esa
  const otro = _transporterCache.get(key);
  if (otro) {
    t.close?.();
    return { t: otro.t, key };
  }
  _transporterCache.set(key, { ws: workspaceId || 'global', t });
  return { t, key };
}

/** Olvida las conexiones guardadas: de una empresa (al cambiar o borrar su casilla) o todas. */
export function resetSmtpCache(workspaceId = null) {
  for (const [key, v] of _transporterCache) {
    if (!workspaceId || v.ws === workspaceId) {
      v.t.close?.();
      _transporterCache.delete(key);
    }
  }
}

/** Verifica SMTP con una conexión nueva (nunca con una guardada). */
export async function verifySmtp(cfg) {
  let t;
  try {
    t = await nuevoTransporter(resolveConfig(cfg));
    await t.verify();
    return { ok: true };
  } catch (err) {
    registrarFallo('smtp', cfg, err);
    return { ok: false, ...errorDeCasilla(err) };
  } finally {
    t?.close?.();
  }
}

if (process.env.EMAIL_MODE === 'simulado' && process.env.NODE_ENV === 'production') {
  console.error('[email] EMAIL_MODE=simulado no se puede usar en producción');
  process.exit(1);
}

// ─── Mails del sistema: proveedor configurable (ON3, Bloque 18 A) ─────────────
// Los mails automáticos del CRM (códigos, links para entrar, invitaciones,
// avisos, fin de la prueba) salen por un proveedor que se elige con variables:
//  - EMAIL_PROVEEDOR=smtp (por defecto): la casilla INFO_EMAIL_* de siempre.
//    No cambia nada respecto de antes.
//  - EMAIL_PROVEEDOR=http: un servicio transaccional por su API (tipo Resend o
//    Brevo o Plunk). EMAIL_API_FORMATO=resend|brevo|plunk elige cómo se arma el pedido,
//    EMAIL_API_URL lo cambia si hace falta y EMAIL_API_KEY es la clave. Sin
//    clave o sin remitente no sale nada (y se dice por qué).
//  - EMAIL_MODE=simulado (solo local): no sale nada; se ven en /dev/mails.
// El remitente sale de EMAIL_REMITENTE (por ejemplo avisos@mail.tudominio.com) y
// su nombre de EMAIL_REMITENTE_NOMBRE (si no, el nombre de la marca). Las
// respuestas van a EMAIL_RESPONDER_A (si está). Los mails de las casillas de
// cada empresa (Correo, recordatorios de un negocio) siguen por su SMTP.

const FORMATOS_HTTP = {
  resend: {
    url: 'https://api.resend.com/emails',
    cabeceras: (clave) => ({ authorization: `Bearer ${clave}` }),
    cuerpo: (m) => ({ from: m.fromNombre ? `${m.fromNombre} <${m.from}>` : m.from, to: m.to, subject: m.subject, html: m.html, text: m.text, ...(m.replyTo ? { reply_to: m.replyTo } : {}) }),
    id: (d) => d?.id ?? null,
  },
  brevo: {
    url: 'https://api.brevo.com/v3/smtp/email',
    cabeceras: (clave) => ({ 'api-key': clave }),
    cuerpo: (m) => ({ sender: { email: m.from, ...(m.fromNombre ? { name: m.fromNombre } : {}) }, to: m.to.map((email) => ({ email })), subject: m.subject, htmlContent: m.html, textContent: m.text, ...(m.replyTo ? { replyTo: { email: m.replyTo } } : {}) }),
    id: (d) => d?.messageId ?? null,
  },
  // Plunk (useplunk.com): paga por mail enviado, sin tope diario. En una
  // instalación propia, EMAIL_API_URL apunta a esa API. `subscribed: false`:
  // quien recibe un código no queda anotado para campañas.
  plunk: {
    url: 'https://next-api.useplunk.com/v1/send',
    cabeceras: (clave) => ({ authorization: `Bearer ${clave}` }),
    cuerpo: (m) => ({ to: m.to.length === 1 ? m.to[0] : m.to, subject: m.subject, body: m.html || `<pre style="font-family:inherit;white-space:pre-wrap">${String(m.text ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])}</pre>`, from: m.fromNombre ? { name: m.fromNombre, email: m.from } : m.from, subscribed: false, ...(m.replyTo ? { reply: m.replyTo } : {}) }),
    id: (d) => d?.data?.emails?.[0]?.email ?? null,
  },
};

/** El proveedor de los mails del sistema, según las variables (ver arriba). */
export function proveedorDeMail(env = process.env) {
  if (env.EMAIL_MODE === 'simulado' && env.NODE_ENV !== 'production') return { tipo: 'simulado', listo: true };
  const pedido = String(env.EMAIL_PROVEEDOR || 'smtp').toLowerCase();
  if (pedido === 'http') {
    const formato = String(env.EMAIL_API_FORMATO || 'resend').toLowerCase();
    const f = FORMATOS_HTTP[formato];
    const falta = [!f && `EMAIL_API_FORMATO (${formato} no existe: resend, brevo o plunk)`, !env.EMAIL_API_KEY && 'EMAIL_API_KEY', !env.EMAIL_REMITENTE && 'EMAIL_REMITENTE'].filter(Boolean);
    return { tipo: 'http', formato, url: env.EMAIL_API_URL || f?.url || null, listo: falta.length === 0, falta };
  }
  // El servidor de salida también es obligatorio: no hay uno por defecto (cada instalación usa el suyo)
  const falta = ['INFO_EMAIL_USER', 'INFO_EMAIL_PASSWORD', 'INFO_EMAIL_SMTP_HOST'].filter((v) => !env[v]);
  return { tipo: 'smtp', listo: !falta.length, falta };
}

/** ¿Pueden salir los mails del sistema? (antes: emailConfigStatus().configured). */
export const mailDelSistemaListo = (env = process.env) => proveedorDeMail(env).listo;

/** Remitente de los mails del sistema: { from, fromNombre }. */
export function remitenteDelSistema(env = process.env, porDefecto = null) {
  const from = env.EMAIL_REMITENTE || porDefecto || env.INFO_EMAIL_USER || null;
  const fromNombre = String(env.EMAIL_REMITENTE_NOMBRE || env.INFO_EMAIL_FROM_NAME || MARCA.nombre).replace(/["\r\n<>]/g, '');
  return { from, fromNombre };
}

// ─── Cupo diario de los mails del sistema ─────────────────────────────────────
// El plan gratis de Resend da 100 mails por día (y 3.000 por mes). Para que un
// día con muchos turnos no deje a nadie sin su código para entrar, cada mail
// tiene una prioridad y cada una tiene su techo dentro del cupo del día:
//  - esencial (entrar, contraseña, invitaciones): hasta el tope (EMAIL_TOPE_DIA, 100).
//  - importante (bienvenida, plan, WhatsApp caído, backup): hasta el 85 %.
//  - comun (avisos de turnos, reservas, charlas): hasta el 60 %. Esos avisos
//    igual llegan a la campanita y al celular; el mail es un extra.
// El día es el de Resend (UTC). Se cuenta en memoria: si la API se reinicia,
// vuelve a cero. Los límites temporales del proveedor no llenan este contador.
const ESENCIALES = new Set(['codigo', 'codigo_entrar', 'link_entrar', 'crear_contrasena', 'invitacion_equipo']);
const IMPORTANTES_MAIL = new Set(['bienvenida', 'seguimiento', 'alta_recibida', 'aviso_plan']);
const TECHO = { esencial: 1, importante: 0.85, comun: 0.6 };

/** La prioridad de un mail del sistema según su plantilla. */
export function prioridadDelMail(plantilla, importante = false) {
  if (ESENCIALES.has(plantilla)) return 'esencial';
  if (IMPORTANTES_MAIL.has(plantilla) || importante) return 'importante';
  return 'comun';
}

const cupo = { dia: null, usados: 0, lleno: false, avisado: false };
const hoyUTC = (ahora = new Date()) => ahora.toISOString().slice(0, 10);
function cupoDeHoy(ahora) {
  const d = hoyUTC(ahora);
  if (cupo.dia !== d) Object.assign(cupo, { dia: d, usados: 0, lleno: false, avisado: false });
  return cupo;
}

/** ¿Puede salir un mail de esta prioridad hoy? (no lo cuenta). */
export function hayCupo(prioridad, { env = process.env, ahora } = {}) {
  const c = cupoDeHoy(ahora);
  const tope = Math.max(1, Number(env.EMAIL_TOPE_DIA) || 100);
  if (c.lleno) return false;
  return c.usados < Math.floor(tope * (TECHO[prioridad] ?? TECHO.comun));
}

/** Cuántos se mandaron hoy (para Super Admin y las pruebas). */
export function cupoDelDia({ env = process.env, ahora } = {}) {
  const c = cupoDeHoy(ahora);
  return { dia: c.dia, usados: c.usados, tope: Math.max(1, Number(env.EMAIL_TOPE_DIA) || 100), lleno: c.lleno };
}

/** Solo pruebas. */
export function _reiniciarCupo() {
  Object.assign(cupo, { dia: null, usados: 0, lleno: false, avisado: false });
}

function contarEnviado(env, ahora) {
  const c = cupoDeHoy(ahora);
  c.usados += 1;
  const tope = Math.max(1, Number(env.EMAIL_TOPE_DIA) || 100);
  if (!c.avisado && c.usados >= Math.floor(tope * TECHO.comun)) {
    c.avisado = true;
    console.warn(`[email] cupo del día: ${c.usados} de ${tope}. Desde ahora salen solo los mails importantes y los de entrar.`);
  }
}

/** Manda por el servicio transaccional (EMAIL_PROVEEDOR=http). `hacer` reemplaza a fetch en las pruebas. */
export async function enviarPorHttp(args, { env = process.env, hacer = fetch, esperar = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const p = proveedorDeMail(env);
  if (!p.listo) return { ok: false, error: `El proveedor de mails no está configurado: falta ${p.falta.join(', ')}` };
  const prioridad = args.prioridad ?? prioridadDelMail(args.plantilla);
  if (!hayCupo(prioridad, { env, ahora: args.ahora })) {
    console.warn(`[email] sin cupo hoy para un mail ${prioridad} (${args.plantilla ?? 'sin plantilla'}): no se mandó`);
    return { ok: false, error: 'Se llegó al cupo de mails del día', code: 'cupo_mails' };
  }
  const f = FORMATOS_HTTP[p.formato];
  const { from, fromNombre } = remitenteDelSistema(env);
  const to = (Array.isArray(args.to) ? args.to : [args.to]).map((x) => String(x).trim()).filter(Boolean);
  // CV-174: la bienvenida puede salir desde el mail de Maxi (MARCA_FIRMA_DESDE, con el dominio verificado)
  const cuerpo = f.cuerpo({ from: args.fromEmail || from, fromNombre: args.fromName ? String(args.fromName).replace(/["\r\n<>]/g, '') : fromNombre, to, subject: args.subject, html: args.html, text: args.text, replyTo: args.replyTo || env.EMAIL_RESPONDER_A || null });
  try {
    // Un 429 puede ser una pausa breve, no el cupo del día. Se reintenta el
    // mismo mail (mismo código) hasta dos veces, dentro de 15 s en total.
    // No se reintentan timeouts ni 5xx: el proveedor pudo haberlo aceptado.
    const vence = Date.now() + 15_000;
    let r, d;
    for (let intento = 0; intento < 3; intento++) {
      r = await hacer(p.url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...f.cabeceras(env.EMAIL_API_KEY) }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(Math.max(1, vence - Date.now())) });
      d = await r.json().catch(() => ({}));
      if (r.status !== 429 || intento === 2) break;
      const retryAfter = r.headers?.get('retry-after');
      const pausa = retryAfter == null ? 1000 * (intento + 1) : /^\d+(\.\d+)?$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
      const ms = Number.isFinite(pausa) ? Math.max(250, pausa) : 1000;
      // Una espera larga se devuelve a la pantalla, sin retener el pedido.
      if (ms > 5000 || Date.now() + ms >= vence) break;
      await esperar(ms);
    }
    if (!r.ok) return { ok: false, error: `El servicio de mails respondió ${r.status}: ${String(d?.message ?? d?.error?.message ?? d?.error ?? '').slice(0, 200)}`, ...(r.status === 429 ? { code: 'mail_temporal' } : {}) };
    contarEnviado(env, args.ahora);
    return { ok: true, messageId: f.id(d), proveedor: p.formato };
  } catch (err) {
    return { ok: false, error: `No se pudo hablar con el servicio de mails: ${err.message}` };
  }
}

/**
 * Envía un email.
 * @param {object} args
 * @param {object} [args.cfg]  Casilla de una empresa (Correo, recordatorios). Si no, la de Halyon.
 * @param {string} [args.workspaceId]  Empresa dueña de la casilla (separa las conexiones guardadas).
 * @param {boolean} [args.sistema]  Mail automático del CRM: sale por el proveedor elegido (ON3).
 */
/** Solo pruebas y local: los últimos mails "mandados" con EMAIL_MODE=simulado. */
export const _mailsSimulados = [];

export async function sendEmail(args) {
  // Halyon como soporte no le manda un mail a un cliente sin confirmar (B2).
  // Los mails del sistema (invitaciones, avisos) salen igual.
  const soporte = !args.sistema ? soporteActual() : null;
  if (soporte && !soporte.confirmado) return { ok: false, error: `No se mandó: estás como soporte en ${soporte.empresa || 'esta empresa'} y no se confirmó el envío.`, code: 'soporte_confirmar' };
  // EMAIL_MODE=simulado (solo local): no sale ningún mail real.
  if (process.env.EMAIL_MODE === 'simulado') {
    if (process.env.NODE_ENV === 'production') return { ok: false, error: 'EMAIL_MODE=simulado no se usa en producción' };
    const id = `<simulado-${Date.now()}@halyon.local>`;
    console.log(`[email simulado] a ${Array.isArray(args.to) ? args.to.join(', ') : args.to}: ${args.subject}`);
    const { from, fromNombre } = args.cfg ? { from: direccionDeCasilla(args.cfg), fromNombre: args.fromName ?? null } : remitenteDelSistema(process.env, 'sistema@halyon.local');
    _mailsSimulados.push({ to: args.to, cc: args.cc ?? null, bcc: args.bcc ?? null, subject: args.subject, text: args.text, html: args.html, plantilla: args.plantilla ?? null, sistema: !!args.sistema, from, fromNombre: args.fromName ?? fromNombre, at: new Date().toISOString() });
    if (_mailsSimulados.length > 50) _mailsSimulados.shift();
    return { ok: true, messageId: id, simulado: true };
  }
  // Los mails del sistema por el servicio transaccional, si se eligió
  if (args.sistema && !args.cfg && proveedorDeMail().tipo === 'http') return enviarPorHttp(args);
  let enviando = null;
  try {
    const cfg = resolveConfig(args.cfg);
    const { t, key } = await getSmtpTransporter(cfg, args.cfg ? args.workspaceId : null);
    enviando = key;

    const headers = {};
    if (args.inReplyTo)  headers['In-Reply-To'] = args.inReplyTo;
    if (args.references) headers['References']  = args.references.join(' ');

    // El remitente: la casilla, o la dirección que ven los clientes si es un
    // dominio propio de la misma cuenta (06/10: iCloud+ o Workspace lo permiten).
    // Con EMAIL_REMITENTE, los mails del sistema pueden salir desde otra
    // dirección del mismo servidor (si el servidor lo permite).
    const direccion = args.sistema && !args.cfg && args.fromEmail ? args.fromEmail : args.sistema && !args.cfg && process.env.EMAIL_REMITENTE ? process.env.EMAIL_REMITENTE : direccionDeCasilla(cfg);
    const nombre = String(args.fromName || (args.sistema && process.env.EMAIL_REMITENTE_NOMBRE) || process.env.INFO_EMAIL_FROM_NAME || MARCA.nombre).replace(/["\r\n<>]/g, '');
    const info = await t.sendMail({
      from:    `"${nombre}" <${direccion}>`,
      to:      Array.isArray(args.to) ? args.to.join(', ') : args.to,
      cc:      args.cc?.length ? args.cc.join(', ') : undefined,
      bcc:     args.bcc?.length ? args.bcc.join(', ') : undefined,
      subject: args.subject,
      text:    args.text,
      html:    args.html,
      replyTo: args.replyTo || (args.sistema && process.env.EMAIL_RESPONDER_A) || undefined,
      headers,
    });

    return { ok: true, messageId: info.messageId };
  } catch (err) {
    // Una conexión que falló no se reusa (así una contraseña mala no queda guardada)
    if (enviando) _transporterCache.get(enviando)?.t.close?.();
    if (enviando) _transporterCache.delete(enviando);
    return { ok: false, error: err.message };
  }
}

/**
 * Manda un mail del sistema con una de las plantillas con la marca (ON3).
 * `datos`: los de la plantilla (ver lib/mail-plantillas.js). Nunca tira: devuelve { ok, error }.
 */
export async function mandarPlantilla(id, datos, { to, replyTo } = {}) {
  try {
    const m = armarMail(id, datos);
    return await sendEmail({ to, ...m, replyTo: replyTo ?? m.replyTo, sistema: true, plantilla: id, prioridad: prioridadDelMail(id, !!datos?.importante) });
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
