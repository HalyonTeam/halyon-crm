// Cifrado en reposo de las claves que guardamos de los clientes (Riesgo 1 de
// la auditoría del 05/10): los tokens de Google Calendar y las contraseñas de
// las casillas de mail (IMAP/SMTP). AES-256-GCM con la clave de entorno
// CLAVE_CIFRADO (32 bytes en base64: `openssl rand -base64 32`).
//
// Formato: "enc:v1:" + base64(iv de 12 bytes + etiqueta de 16 + texto cifrado).
// La versión permite cambiar el formato más adelante. Para rotar la clave:
// la nueva va en CLAVE_CIFRADO y la vieja en CLAVE_CIFRADO_ANTERIOR (se lee
// con las dos; lo que se guarda, siempre con la nueva) y se corre
// `node scripts/cifrar-claves.mjs`.
//
// Compatibilidad: sin CLAVE_CIFRADO todo sigue como antes (se guarda en texto
// y se avisa una vez en el registro). Leer acepta siempre texto y cifrado.
// Una clave equivocada da un ErrorCifrado claro, nunca tira la API.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export const PREFIJO = 'enc:v1:';

export class ErrorCifrado extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.name = 'ErrorCifrado';
    this.code = 'CIFRADO';
  }
}

const avisado = new Set();
function avisarUnaVez(clave, texto, nivel = 'warn') {
  if (avisado.has(clave)) return;
  avisado.add(clave);
  console[nivel](texto);
}

/** La clave de una variable (32 bytes en base64), o null si no está o no sirve (avisa una vez). */
function claveDe(nombre) {
  const valor = String(process.env[nombre] ?? '').trim();
  if (!valor) return null;
  const clave = Buffer.from(valor, 'base64');
  if (clave.length !== 32) {
    avisarUnaVez(`mal:${nombre}`, `[cifrado] ${nombre} no tiene 32 bytes en base64 (generala con: openssl rand -base64 32): no se usa`, 'error');
    return null;
  }
  return clave;
}

/** true si hay una clave de cifrado cargada y válida. */
export const cifradoListo = () => !!claveDe('CLAVE_CIFRADO');

/** true si el valor está guardado cifrado. */
export const estaCifrado = (v) => typeof v === 'string' && v.startsWith(PREFIJO);

/**
 * Cifra un secreto para guardarlo. Sin clave (o vacío), lo devuelve tal cual
 * (compatibilidad) y avisa una vez. Lo ya cifrado no se vuelve a cifrar.
 */
export function cifrar(texto) {
  if (texto === null || texto === undefined || texto === '') return texto;
  if (estaCifrado(texto)) return texto;
  const clave = claveDe('CLAVE_CIFRADO');
  if (!clave) {
    avisarUnaVez('sin', '[cifrado] CLAVE_CIFRADO no está cargada: las claves de Google y de las casillas de mail se guardan sin cifrar');
    return texto;
  }
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', clave, iv);
  const cifrado = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return PREFIJO + Buffer.concat([iv, c.getAuthTag(), cifrado]).toString('base64');
}

function abrir(datos, clave) {
  const d = createDecipheriv('aes-256-gcm', clave, datos.subarray(0, 12));
  d.setAuthTag(datos.subarray(12, 28));
  return Buffer.concat([d.update(datos.subarray(28)), d.final()]).toString('utf8');
}

/**
 * Descifra un secreto guardado. Un valor viejo (sin el prefijo) se devuelve
 * tal cual. Si está cifrado y no hay clave, o la clave no es la que lo cifró,
 * tira ErrorCifrado (quien llama decide: la conexión queda como "no se pudo leer").
 */
export function descifrar(valor) {
  if (!estaCifrado(valor)) return valor;
  const claves = [claveDe('CLAVE_CIFRADO'), claveDe('CLAVE_CIFRADO_ANTERIOR')].filter(Boolean);
  if (!claves.length) throw new ErrorCifrado('Hay una clave guardada cifrada y falta CLAVE_CIFRADO en el servidor');
  const datos = Buffer.from(valor.slice(PREFIJO.length), 'base64');
  if (datos.length < 29) throw new ErrorCifrado('La clave guardada está dañada');
  for (const clave of claves) {
    try {
      return abrir(datos, clave);
    } catch {
      /* se prueba con la siguiente */
    }
  }
  throw new ErrorCifrado('No se pudo descifrar una clave guardada: CLAVE_CIFRADO no es la misma con la que se guardó');
}

/** Cifra los campos `campos` de un objeto (copia). */
export function cifrarCampos(obj, campos) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = { ...obj };
  for (const k of campos) if (out[k] !== undefined) out[k] = cifrar(out[k]);
  return out;
}

/** Descifra los campos `campos` de un objeto (copia). Tira ErrorCifrado si no puede. */
export function descifrarCampos(obj, campos) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = { ...obj };
  for (const k of campos) if (out[k] !== undefined) out[k] = descifrar(out[k]);
  return out;
}

/** true si alguno de los campos está en texto (y no vacío): hay que cifrarlo cuando se pueda. */
export const faltaCifrar = (obj, campos) => !!obj && campos.some((k) => typeof obj[k] === 'string' && obj[k] !== '' && !estaCifrado(obj[k]));

/** Solo pruebas: vuelve a avisar como la primera vez. */
export const _olvidarAvisos = () => avisado.clear();
