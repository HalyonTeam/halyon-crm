// Verificación en dos pasos (login nuevo, 30/09).
//
// Es opcional: cada persona la prende en Mi cuenta → Seguridad (y el dueño
// puede pedírsela a toda su empresa, apagado por defecto). Con los dos pasos
// prendidos, al entrar desde un navegador nuevo (o después de cerrar sesión)
// se pide un código de 6 números que llega por mail. Ese navegador queda "de
// confianza" hasta que se cierra sesión.
//
// Todo lo valida la API, sin depender de la parte paga de Firebase (Identity
// Platform): al confirmar el código, la API arma un token del dispositivo
// (`<id>.<secreto>`), guarda solo su huella firmada (HMAC con una clave del
// servidor) y lo exige en cada pedido (`X-Halyon-Dispositivo`) de quien tiene
// los dos pasos prendidos. Sin el token, la API responde 403
// `dos_pasos_requerido` y la app pide el código. El navegador no se lo puede
// saltear: no hay nada que prender en la pantalla.
//
// Las reglas del código son las del registro (Bloque 18 A): vence a los 10
// minutos, 5 intentos y espera para pedir otro. La persona es su mail: si
// entra con Google o con contraseña con el mismo mail, es la misma.
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { supabase } from '../db.js';

export const REGLAS_DOS_PASOS = Object.freeze({
  /** Minutos que dura el código. */
  minutos: 10,
  /** Intentos fallidos antes de que el código deje de servir. */
  intentos: 5,
  /** Segundos de espera entre un código y el siguiente. */
  esperaReenvio: 60,
  /** Códigos por mail en una hora. */
  porHora: 5,
});

/** El encabezado con el token del dispositivo. */
export const ENCABEZADO_DISPOSITIVO = 'x-halyon-dispositivo';

const CACHE_MS = 60_000;
const mail = (x) => String(x ?? '').trim().toLowerCase();

/** La clave con la que se firman las huellas de los tokens (de una variable propia o de la clave del servidor). */
function clave(env = process.env) {
  const base = env.DISPOSITIVOS_CLAVE || env.SUPABASE_SERVICE_KEY || '';
  if (!base && env.NODE_ENV === 'production') throw new Error('Falta la clave para los dispositivos de confianza');
  return createHash('sha256').update(`halyon-dispositivos:${base || 'solo-local'}`).digest();
}

/** La huella de un token (lo único que se guarda). */
export const huellaDe = (token) => createHmac('sha256', clave()).update(String(token)).digest('hex');

/** La huella del código de 6 números (el código no se guarda). */
export const huellaDeCodigo = (email, codigo) => createHash('sha256').update(`dos-pasos:${mail(email)}:${String(codigo)}`).digest('hex');

// ─── Caché (un pedido tras otro no va a la base cada vez) ───────────────────

/** email → { valor: { propio, exigidoPor: [] }, vence } */
const _requerido = new Map();
/** sha256(token) → { email, id, vence } o { invalido, vence } */
const _dispositivos = new Map();
/** id → último "usado" anotado (una vez por hora) */
const _usado = new Map();

export function olvidarSeguridad(email = null) {
  if (!email) {
    _requerido.clear();
    _dispositivos.clear();
    return;
  }
  _requerido.delete(mail(email));
  for (const [k, v] of _dispositivos) if (v.email === mail(email)) _dispositivos.delete(k);
}
/** Cuando el dueño cambia lo que pide la empresa: se recalcula para todos. */
export const olvidarRequeridos = () => {
  _requerido.clear();
  _mailGuardado.clear();
};

/**
 * Auditoría 05/10 (alto 1), decisión de Maxi del 06/10: el mail de la
 * seguridad es el que la persona tiene guardado en el CRM (su lugar en el
 * equipo, por su uid), no el del login. Si cambia el mail de su cuenta de
 * Google o de su contraseña, el código sigue yendo al mail guardado y lo que
 * pide su empresa (los dos pasos) no se pierde. Sin lugar en ningún equipo
 * (el registro, el Super Admin sin empresa), vale el del login.
 */
const _mailGuardado = new Map(); // uid → { mail, vence }
export async function mailDeSeguridad(persona) {
  const delLogin = mail(persona?.email);
  const uid = persona?.uid;
  if (!uid) return delLogin;
  const c = _mailGuardado.get(uid);
  if (c && c.vence > Date.now()) return c.mail ?? delLogin;
  const { data, error } = await supabase.from('team_members').select('email').eq('firebase_uid', uid).is('deleted_at', null).neq('status', 'inactivo').order('created_at', { ascending: true }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  const guardado = data?.email ? mail(data.email) : null;
  _mailGuardado.set(uid, { mail: guardado, vence: Date.now() + CACHE_MS });
  return guardado ?? delLogin;
}

// ─── Qué tiene y qué se le pide ─────────────────────────────────────────────

/** La fila de seguridad de la persona (o una vacía). */
export async function seguridadDe(email) {
  const { data, error } = await supabase
    .from('seguridad_cuentas')
    .select('email, dos_pasos, dos_pasos_at, contrasena_at, codigo_hash, codigo_enviado_at, codigo_envios')
    .eq('email', mail(email))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return { email: mail(email), dos_pasos: false, dos_pasos_at: null, contrasena_at: null, codigo_pendiente: false, codigo_enviado_at: null, codigo_envios: 0 };
  // La huella del código no sale de acá: solo si hay uno sin usar
  const { codigo_hash, ...resto } = data;
  return { ...resto, codigo_pendiente: !!codigo_hash };
}

/**
 * ¿Hay que pedirle el dispositivo de confianza? Por su cuenta (lo prendió) o
 * porque alguna empresa donde está activa lo pide a todo el equipo.
 * Devuelve { requerido, propio, exigidoPor: [nombres de empresas] }.
 */
export async function dosPasosDe(email) {
  const e = mail(email);
  if (!e) return { requerido: false, propio: false, exigidoPor: [] };
  const cache = _requerido.get(e);
  if (cache && cache.vence > Date.now()) return cache.valor;
  const [fila, { data: lugares, error }] = await Promise.all([
    seguridadDe(e),
    // Auditoría 05/10 (alto 2): también las invitaciones pendientes, que se aceptan en este mismo pedido
    supabase.from('team_members').select('workspace_id').eq('email', e).in('status', ['activo', 'pendiente']).is('deleted_at', null).limit(50),
  ]);
  if (error) throw new Error(error.message);
  let exigidoPor = [];
  const ids = [...new Set((lugares ?? []).map((l) => l.workspace_id))];
  if (ids.length) {
    const { data: empresas, error: e2 } = await supabase.from('workspaces').select('id, name, commercial_name, exigir:config->seguridad->exigir_dos_pasos').in('id', ids);
    if (e2) throw new Error(e2.message);
    exigidoPor = (empresas ?? []).filter((w) => w.exigir === true).map((w) => w.commercial_name || w.name);
  }
  const valor = { requerido: fila.dos_pasos === true || exigidoPor.length > 0, propio: fila.dos_pasos === true, exigidoPor };
  _requerido.set(e, { valor, vence: Date.now() + CACHE_MS });
  return valor;
}

// ─── Dispositivos de confianza ──────────────────────────────────────────────

/** Un nombre corto del navegador para la lista ("Chrome en Mac"). */
export function nombreDelNavegador(ua = '') {
  const s = String(ua);
  const nav = /Edg\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /Firefox\//.test(s) ? 'Firefox' : /CriOS|Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : 'Navegador';
  const so = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android' : /Mac OS X|Macintosh/.test(s) ? 'Mac' : /Windows/.test(s) ? 'Windows' : /Linux/.test(s) ? 'Linux' : null;
  return so ? `${nav} en ${so}` : nav;
}

/** Deja este navegador de confianza. Devuelve el token (se le da a la app una sola vez). */
export async function crearDispositivo({ email, uid = null, userAgent = '', ip = null }) {
  const id = randomUUID();
  const token = `${id}.${randomBytes(32).toString('base64url')}`;
  const { error } = await supabase.from('dispositivos_confiables').insert({ id, email: mail(email), firebase_uid: uid, huella: huellaDe(token), nombre: nombreDelNavegador(userAgent), ip });
  if (error) throw new Error(error.message);
  return token;
}

const partes = (token) => {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,100})$/.exec(String(token ?? ''));
  return m ? { id: m[1] } : null;
};
const claveCache = (token) => createHash('sha256').update(String(token)).digest('hex');

/** El dispositivo del token si es de esa persona y sigue de confianza; si no, null. */
export async function dispositivoValido(token, email) {
  const p = partes(token);
  const e = mail(email);
  if (!p || !e) return null;
  const k = claveCache(token);
  const cache = _dispositivos.get(k);
  if (cache && cache.vence > Date.now()) return cache.invalido || cache.email !== e ? null : { id: cache.id };
  const { data, error } = await supabase.from('dispositivos_confiables').select('id, email, huella, revocado_at').eq('id', p.id).maybeSingle();
  if (error) throw new Error(error.message);
  const esperada = Buffer.from(huellaDe(token), 'hex');
  const guardada = data?.huella && /^[0-9a-f]{64}$/.test(data.huella) ? Buffer.from(data.huella, 'hex') : null;
  // El token es auténtico y sigue vigente (de quien sea): se recuerda con el mail de su dueño
  const autentico = !!data && !data.revocado_at && !!guardada && guardada.length === esperada.length && timingSafeEqual(guardada, esperada);
  // 05/10: los vencidos se borran cuando la memoria crece (antes quedaban para
  // siempre, también los tokens inválidos que mandara cualquiera)
  if (_dispositivos.size > 2000) for (const [c, v] of _dispositivos) if (v.vence <= Date.now()) _dispositivos.delete(c);
  _dispositivos.set(k, autentico ? { email: data.email, id: data.id, vence: Date.now() + CACHE_MS } : { invalido: true, vence: Date.now() + CACHE_MS });
  if (!autentico || data.email !== e) return null;
  anotarUso(data.id);
  return { id: data.id };
}

function anotarUso(id) {
  const antes = _usado.get(id) ?? 0;
  if (Date.now() - antes < 3600_000) return;
  _usado.set(id, Date.now());
  supabase
    .from('dispositivos_confiables')
    .update({ usado_at: new Date().toISOString() })
    .eq('id', id)
    .then(({ error }) => error && console.warn('[dos-pasos] no se pudo anotar el uso:', error.message));
}

/** Cierra sesión en este dispositivo: el token deja de servir. */
export async function revocarDispositivo(token, email) {
  const p = partes(token);
  if (!p) return false;
  const { data } = await supabase.from('dispositivos_confiables').select('id, email, huella').eq('id', p.id).is('revocado_at', null).maybeSingle();
  if (!data || data.email !== mail(email) || data.huella !== huellaDe(token)) return false;
  await supabase.from('dispositivos_confiables').update({ revocado_at: new Date().toISOString() }).eq('id', data.id);
  _dispositivos.delete(claveCache(token));
  return true;
}

/** Los dispositivos de confianza de la persona (sin tokens ni huellas). */
export async function dispositivosDe(email) {
  const { data, error } = await supabase
    .from('dispositivos_confiables')
    .select('id, nombre, created_at, usado_at')
    .eq('email', mail(email))
    .is('revocado_at', null)
    .order('usado_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Saca la confianza de todos sus dispositivos menos `salvo` (el de ahora). Devuelve cuántos. */
export async function revocarOtros(email, salvo = null) {
  let q = supabase.from('dispositivos_confiables').update({ revocado_at: new Date().toISOString() }).eq('email', mail(email)).is('revocado_at', null);
  if (salvo) q = q.neq('id', salvo);
  const { data, error } = await q.select('id');
  if (error) throw new Error(error.message);
  olvidarSeguridad(email);
  return data?.length ?? 0;
}

// ─── El código de 6 números ─────────────────────────────────────────────────

export const codigoNuevo = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

/** Cuántos segundos faltan para poder pedir otro código (0 = ya se puede). */
export function esperaParaReenviar(fila, ahora = new Date()) {
  // Si el último ya se usó (por ejemplo, prendió los dos pasos y salió enseguida), sale otro sin esperar
  if (!fila?.codigo_enviado_at || fila.codigo_pendiente === false) return 0;
  const pasaron = (ahora.getTime() - new Date(fila.codigo_enviado_at).getTime()) / 1000;
  return Math.max(0, Math.ceil(REGLAS_DOS_PASOS.esperaReenvio - pasaron));
}

/** Guarda un código nuevo (su huella, vence en 10 minutos, intentos en cero) y lo devuelve para el mail. */
export async function guardarCodigo({ email, uid = null }, ahora = new Date()) {
  const e = mail(email);
  const fila = await seguridadDe(e);
  const codigo = codigoNuevo();
  const { error } = await supabase.from('seguridad_cuentas').upsert(
    {
      email: e,
      ...(uid ? { firebase_uid: uid } : {}),
      codigo_hash: huellaDeCodigo(e, codigo),
      codigo_vence_at: new Date(ahora.getTime() + REGLAS_DOS_PASOS.minutos * 60_000).toISOString(),
      codigo_intentos: 0,
      codigo_enviado_at: ahora.toISOString(),
      codigo_envios: (fila.codigo_envios ?? 0) + 1,
      updated_at: ahora.toISOString(),
    },
    { onConflict: 'email' },
  );
  if (error) throw new Error(error.message);
  return codigo;
}

/** Prueba un código: { estado: ok | incorrecto | sin_intentos | vencido | sin_codigo, restantes }. */
export async function probarCodigo(email, codigo) {
  const limpio = String(codigo ?? '').replace(/\D/g, '');
  const { data, error } = await supabase.rpc('halyon_dos_pasos_probar_codigo', { p_email: mail(email), p_hash: huellaDeCodigo(email, limpio), p_max: REGLAS_DOS_PASOS.intentos });
  if (error) throw new Error(error.message);
  return data ?? { estado: 'sin_codigo', restantes: 0 };
}

// ─── Prender, apagar y la contraseña ────────────────────────────────────────

export async function cambiarDosPasos({ email, uid = null, activo }) {
  const ahora = new Date().toISOString();
  const { error } = await supabase
    .from('seguridad_cuentas')
    .upsert({ email: mail(email), ...(uid ? { firebase_uid: uid } : {}), dos_pasos: !!activo, dos_pasos_at: ahora, updated_at: ahora }, { onConflict: 'email' });
  if (error) throw new Error(error.message);
  olvidarSeguridad(email);
}

/** La persona creó o cambió su contraseña desde la app (la guarda Firebase; acá solo cuándo). */
export async function anotarContrasena({ email, uid = null }) {
  const ahora = new Date().toISOString();
  const { error } = await supabase.from('seguridad_cuentas').upsert({ email: mail(email), ...(uid ? { firebase_uid: uid } : {}), contrasena_at: ahora, updated_at: ahora }, { onConflict: 'email' });
  if (error) throw new Error(error.message);
}

/** Quiénes de una lista de mails tienen los dos pasos prendidos (para Equipo). */
export async function conDosPasos(emails) {
  const lista = [...new Set((emails ?? []).map(mail).filter(Boolean))];
  if (!lista.length) return new Set();
  const { data, error } = await supabase.from('seguridad_cuentas').select('email').in('email', lista).eq('dos_pasos', true);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((f) => f.email));
}

// ─── La revisión de cada pedido ─────────────────────────────────────────────

export const DOS_PASOS_REQUERIDO = Object.freeze({
  ok: false,
  code: 'dos_pasos_requerido',
  error: 'Para entrar desde este dispositivo, confirmá el código que te mandamos por mail.',
});

/**
 * La revisión de cada pedido con login: si la persona tiene los dos pasos
 * prendidos (o su empresa los pide), el pedido tiene que traer el token de un
 * dispositivo de confianza suyo. Devuelve null (sigue) o la respuesta 403.
 */
export async function revisarDosPasos(persona, req) {
  if (!persona?.email) return null;
  // Alto 1: con el mail guardado (si cambió el del login, lo que se pide sigue igual)
  const email = await mailDeSeguridad(persona);
  const { requerido } = await dosPasosDe(email);
  // Por las dudas, también lo que pide el mail del login (si es otro)
  const otro = mail(persona.email) !== email ? (await dosPasosDe(persona.email)).requerido : false;
  if (!requerido && !otro) return null;
  const token = req.headers[ENCABEZADO_DISPOSITIVO];
  if (typeof token === 'string' && (await dispositivoValido(token, email))) return null;
  return DOS_PASOS_REQUERIDO;
}
