// Tarjeta de fidelidad en Google Wallet y Apple Wallet (T4, Bloque 15).
//
// Queda todo armado pero APAGADO hasta que existan las cuentas de emisor:
// sin las variables de entorno, los botones "Agregar a Google Wallet" y
// "Agregar a Apple Wallet" no aparecen y las rutas responden 404. Nunca se
// generan pases reales sin credenciales.
//
// Google Wallet (cuenta de emisor en pay.google.com/business/console y una
// cuenta de servicio de Google Cloud con la API de Google Wallet):
//   GOOGLE_WALLET_ISSUER_ID     id del emisor (números)
//   GOOGLE_WALLET_SA_EMAIL      mail de la cuenta de servicio
//   GOOGLE_WALLET_SA_KEY        su clave privada (PEM; los \n como "\n")
// El pase se entrega con el link "Guardar en Google Wallet" (un JWT firmado
// con la cuenta de servicio) y se actualiza solo con la API de Google Wallet
// cada vez que suma un sello o puntos.
//
// Apple Wallet (Apple Developer Program, USD 99 por año):
//   APPLE_WALLET_PASS_TYPE_ID   p. ej. pass.team.halyon.fidelidad
//   APPLE_WALLET_TEAM_ID        el Team ID de la cuenta
//   APPLE_WALLET_CERT           certificado del Pass Type ID (PEM)
//   APPLE_WALLET_KEY            su clave privada (PEM)
//   APPLE_WALLET_WWDR           certificado intermedio de Apple (WWDR G4, PEM)
// El .pkpass se arma acá (pass.json + manifest firmado con openssl + zip).
// Para que se actualice solo hace falta además el servicio web de Apple
// (webServiceURL + avisos por APNs): queda para después; mientras tanto, se
// vuelve a bajar desde la página de la tarjeta.
import { spawn } from 'node:child_process';
import { createHash, createSign } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { APP_URL, PAGINAS_URL } from '../config.js';

const pem = (v) => String(v ?? '').replace(/\\n/g, '\n').trim();

/** Qué wallets están disponibles (según las variables de entorno). */
export function walletDisponible(env = process.env) {
  return {
    google: !!(env.GOOGLE_WALLET_ISSUER_ID && env.GOOGLE_WALLET_SA_EMAIL && env.GOOGLE_WALLET_SA_KEY),
    apple: !!(env.APPLE_WALLET_PASS_TYPE_ID && env.APPLE_WALLET_TEAM_ID && env.APPLE_WALLET_CERT && env.APPLE_WALLET_KEY && env.APPLE_WALLET_WWDR),
  };
}

/** Lo que muestra el pase, igual en los dos. */
export function datosDelPase({ w, tarjeta, cfg, nombre }) {
  const negocio = w.commercial_name || w.name;
  const listo = tarjeta.saldo >= cfg.meta;
  return {
    negocio,
    nombre: String(nombre || '').trim() || 'Cliente',
    saldo: tarjeta.saldo,
    meta: cfg.meta,
    unidad: cfg.tipo === 'puntos' ? 'puntos' : 'sellos',
    premio: cfg.premio,
    estado: listo ? `¡Premio listo! ${cfg.premio}` : `Te faltan ${cfg.meta - tarjeta.saldo} para: ${cfg.premio}`,
    color: /^#[0-9a-f]{6}$/i.test(w.brand_color ?? '') ? w.brand_color : '#1A1712',
    logo: w.logo_url ?? null,
    link: `${PAGINAS_URL}/tarjeta/${tarjeta.token}`,
    id: tarjeta.token,
    // La clase de Google Wallet es una por empresa (por su id: dos negocios con el mismo nombre no comparten)
    empresa: w.id ?? null,
  };
}

// ─── Google Wallet ─────────────────────────────────────────────────────────

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

/** La clase (una por negocio) y el objeto (uno por tarjeta) de Google Wallet. */
export function paseGoogle(d, env = process.env) {
  const emisor = env.GOOGLE_WALLET_ISSUER_ID;
  const clase = {
    id: `${emisor}.halyon-fidelidad-${createHash('sha256').update(d.empresa ?? d.negocio).digest('hex').slice(0, 16)}`,
    issuerName: d.negocio,
    programName: `Tarjeta de ${d.negocio}`,
    hexBackgroundColor: d.color,
    reviewStatus: 'UNDER_REVIEW',
    ...(d.logo ? { programLogo: { sourceUri: { uri: d.logo } } } : {}),
  };
  const objeto = {
    id: `${emisor}.halyon-${d.id}`,
    classId: clase.id,
    state: 'ACTIVE',
    accountName: d.nombre,
    accountId: d.id,
    loyaltyPoints: { label: d.unidad === 'puntos' ? 'Puntos' : 'Sellos', balance: { string: `${d.saldo} de ${d.meta}` } },
    textModulesData: [{ header: 'Premio', body: d.estado }],
    linksModuleData: { uris: [{ uri: d.link, description: 'Ver mi tarjeta' }] },
    barcode: { type: 'QR_CODE', value: d.link },
  };
  return { clase, objeto };
}

/** Link "Guardar en Google Wallet" (JWT firmado con la cuenta de servicio). */
export function linkGoogle(d, env = process.env) {
  const { clase, objeto } = paseGoogle(d, env);
  const ahora = Math.floor(Date.now() / 1000);
  const cuerpo = { iss: env.GOOGLE_WALLET_SA_EMAIL, aud: 'google', typ: 'savetowallet', iat: ahora, origins: [APP_URL], payload: { loyaltyClasses: [clase], loyaltyObjects: [objeto] } };
  const sinFirma = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url(cuerpo)}`;
  const firma = createSign('RSA-SHA256').update(sinFirma).sign(pem(env.GOOGLE_WALLET_SA_KEY)).toString('base64url');
  return `https://pay.google.com/gp/v/save/${sinFirma}.${firma}`;
}

/**
 * Actualiza el pase de Google cuando suma (si el cliente lo guardó). No tira
 * errores: si falla, el cliente igual ve lo último en la página de la tarjeta.
 */
export async function actualizarGoogle(d, env = process.env) {
  if (!walletDisponible(env).google) return false;
  try {
    const { JWT } = await import('google-auth-library');
    const cliente = new JWT({ email: env.GOOGLE_WALLET_SA_EMAIL, key: pem(env.GOOGLE_WALLET_SA_KEY), scopes: ['https://www.googleapis.com/auth/wallet_object.issuer'] });
    const { objeto } = paseGoogle(d, env);
    await cliente.request({
      url: `https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/${encodeURIComponent(objeto.id)}`,
      method: 'PATCH',
      data: { loyaltyPoints: objeto.loyaltyPoints, textModulesData: objeto.textModulesData },
    });
    return true;
  } catch (err) {
    // 404: todavía no lo guardó en su Google Wallet
    if (err?.response?.status !== 404) console.warn('[wallet] Google no se actualizó:', err.message);
    return false;
  }
}

// ─── Apple Wallet ──────────────────────────────────────────────────────────

const aRgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

/** El pass.json de Apple Wallet (tipo storeCard). */
export function paseApple(d, env = process.env) {
  return {
    formatVersion: 1,
    passTypeIdentifier: env.APPLE_WALLET_PASS_TYPE_ID,
    teamIdentifier: env.APPLE_WALLET_TEAM_ID,
    serialNumber: d.id,
    organizationName: d.negocio,
    description: `Tarjeta de fidelidad de ${d.negocio}`,
    logoText: d.negocio,
    backgroundColor: aRgb(d.color),
    foregroundColor: 'rgb(255, 255, 255)',
    labelColor: 'rgb(255, 255, 255)',
    storeCard: {
      headerFields: [{ key: 'saldo', label: d.unidad === 'puntos' ? 'PUNTOS' : 'SELLOS', value: `${d.saldo} de ${d.meta}` }],
      primaryFields: [{ key: 'nombre', label: 'TARJETA DE', value: d.nombre }],
      secondaryFields: [{ key: 'premio', label: 'PREMIO', value: d.estado }],
      backFields: [{ key: 'link', label: 'Ver mi tarjeta', value: d.link }],
    },
    barcodes: [{ format: 'PKBarcodeFormatQR', message: d.link, messageEncoding: 'iso-8859-1' }],
  };
}

/** Un .zip sin comprimir (lo único que pide Apple). archivos: [[nombre, Buffer]]. */
export function zipSimple(archivos) {
  const partes = [];
  const centrales = [];
  let offset = 0;
  for (const [nombre, datos] of archivos) {
    const n = Buffer.from(nombre);
    const crc = crc32(datos);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(datos.length, 18);
    local.writeUInt32LE(datos.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(datos.length, 20);
    central.writeUInt32LE(datos.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    partes.push(local, n, datos);
    centrales.push(central, n);
    offset += local.length + n.length + datos.length;
  }
  const dir = Buffer.concat(centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(archivos.length, 8);
  fin.writeUInt16LE(archivos.length, 10);
  fin.writeUInt32LE(dir.length, 12);
  fin.writeUInt32LE(offset, 16);
  return Buffer.concat([...partes, dir, fin]);
}

// Un ícono cuadrado de 1x1 del color de la marca no hace falta: Apple exige
// icon.png. Se usa un PNG transparente mínimo (el logo del negocio va como texto).
const PNG_VACIO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/**
 * Corre openssl sin entrada: con la entrada abierta (como la deja execFile),
 * OpenSSL 3 intenta pedir la contraseña por consola y falla aunque tenga -passin.
 */
function openssl(args, env) {
  return new Promise((resolve, reject) => {
    const p = spawn('openssl', args, { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let error = '';
    p.stderr.on('data', (d) => (error += d));
    p.on('error', reject);
    p.on('close', (codigo) => (codigo === 0 ? resolve() : reject(new Error(`openssl terminó con ${codigo}: ${error.slice(0, 300)}`))));
  });
}

/** Arma el .pkpass firmado (Buffer). Necesita openssl en el servidor. */
export async function pkpass(d, env = process.env) {
  const archivos = [
    ['pass.json', Buffer.from(JSON.stringify(paseApple(d, env)))],
    ['icon.png', PNG_VACIO],
    ['icon@2x.png', PNG_VACIO],
  ];
  const manifest = Buffer.from(JSON.stringify(Object.fromEntries(archivos.map(([n, b]) => [n, createHash('sha1').update(b).digest('hex')]))));
  const dir = await mkdtemp(join(tmpdir(), 'halyon-pase-'));
  try {
    await Promise.all([
      writeFile(join(dir, 'manifest.json'), manifest),
      writeFile(join(dir, 'cert.pem'), pem(env.APPLE_WALLET_CERT)),
      writeFile(join(dir, 'key.pem'), pem(env.APPLE_WALLET_KEY), { mode: 0o600 }),
      writeFile(join(dir, 'wwdr.pem'), pem(env.APPLE_WALLET_WWDR)),
    ]);
    // La contraseña de la clave va por una variable del proceso de openssl, no en la línea de comando (ps la mostraría)
    await openssl(
      [
        'smime', '-binary', '-sign', '-certfile', join(dir, 'wwdr.pem'), '-signer', join(dir, 'cert.pem'), '-inkey', join(dir, 'key.pem'),
        '-in', join(dir, 'manifest.json'), '-out', join(dir, 'signature'), '-outform', 'DER',
        ...(env.APPLE_WALLET_KEY_PASS ? ['-passin', 'env:HALYON_CLAVE_PASE'] : []),
      ],
      env.APPLE_WALLET_KEY_PASS ? { ...process.env, HALYON_CLAVE_PASE: env.APPLE_WALLET_KEY_PASS } : process.env,
    );
    const firma = await readFile(join(dir, 'signature'));
    return zipSimple([...archivos, ['manifest.json', manifest], ['signature', firma]]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
