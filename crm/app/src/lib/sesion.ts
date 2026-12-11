/**
 * Login nuevo (30/09): lo que la app guarda de la sesión en este navegador y
 * las piezas que no dependen de la pantalla (para probarlas solas).
 *
 * - El token del dispositivo de confianza (verificación en dos pasos): lo da
 *   la API al confirmar el código y se manda en cada pedido. Queda en este
 *   navegador hasta cerrar sesión. La API lo valida siempre: tenerlo no
 *   alcanza si no es de esta persona o si se revocó.
 * - El paso "Creá tu contraseña" pendiente (al volver del link del mail).
 * - El medidor de la contraseña.
 * - La cuenta de Google que quedó por unir (cuando el mail ya tenía contraseña).
 */

type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const local = (): Almacen | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
const pestana = (): Almacen | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

// ─── Dispositivo de confianza ────────────────────────────────────────────────

export const CLAVE_DISPOSITIVO = 'halyon:dispositivo';

/** El token del dispositivo, si es de este mail (o de cualquiera si no se pasa). */
export function tokenDelDispositivo(email?: string | null, a: Almacen | null = local()): string | null {
  try {
    const v = JSON.parse(a?.getItem(CLAVE_DISPOSITIVO) ?? 'null') as { email?: string; token?: string } | null;
    if (!v?.token) return null;
    if (email && v.email !== email.trim().toLowerCase()) return null;
    return v.token;
  } catch {
    return null;
  }
}

export function guardarDispositivo(email: string, token: string, a: Almacen | null = local()) {
  try {
    a?.setItem(CLAVE_DISPOSITIVO, JSON.stringify({ email: email.trim().toLowerCase(), token }));
  } catch {
    /* sin almacenamiento: se pide el código en cada ingreso */
  }
}

export function olvidarDispositivo(a: Almacen | null = local()) {
  try {
    a?.removeItem(CLAVE_DISPOSITIVO);
  } catch {
    /* nada */
  }
}

// ─── "Creá tu contraseña" pendiente ──────────────────────────────────────────

/** Por qué se pide crear la contraseña al entrar con el link. */
export type MotivoContrasena = 'crear' | 'invitacion' | 'registro';
const CLAVE_CREAR = 'halyon:crear-contrasena';

export function pedirCrearContrasena(motivo: MotivoContrasena, a: Almacen | null = pestana()) {
  try {
    a?.setItem(CLAVE_CREAR, motivo);
  } catch {
    /* sin almacenamiento: la crea desde Mi cuenta */
  }
}

export function crearContrasenaPendiente(a: Almacen | null = pestana()): MotivoContrasena | null {
  try {
    const v = a?.getItem(CLAVE_CREAR);
    return v === 'crear' || v === 'invitacion' || v === 'registro' ? v : null;
  } catch {
    return null;
  }
}

export function listaLaContrasena(a: Almacen | null = pestana()) {
  try {
    a?.removeItem(CLAVE_CREAR);
  } catch {
    /* nada */
  }
}

/** ¿La dirección trae el pedido de crear la contraseña? (?contrasena=1, ?registro=1, ?invitacion=1) */
export function motivoDeLaDireccion(busqueda: string): MotivoContrasena | null {
  const p = new URLSearchParams(busqueda);
  if (p.get('registro') === '1') return 'registro';
  if (p.get('contrasena') !== '1') return null;
  return p.get('invitacion') === '1' ? 'invitacion' : 'crear';
}

// ─── La contraseña ──────────────────────────────────────────────────────────

export const MINIMO_CONTRASENA = 8;

export interface Fuerza {
  /** 0 (muy corta) a 4 (muy buena). */
  nivel: 0 | 1 | 2 | 3 | 4;
  texto: string;
  /** Se puede usar (8 o más caracteres). */
  ok: boolean;
}

const COMUNES = ['12345678', '123456789', 'password', 'contraseña', 'contrasena', 'qwerty', 'asdfgh', '11111111', 'abc12345', 'argentina', 'bocajuniors', 'riverplate'];

/**
 * Un medidor simple: largo, variedad (minúsculas, mayúsculas, números,
 * símbolos o espacios) y si es de las más usadas o se repite. Menos de 8
 * caracteres no se acepta.
 */
export function fuerzaDeContrasena(clave: string): Fuerza {
  const c = clave ?? '';
  if (c.length < MINIMO_CONTRASENA) return { nivel: 0, texto: `Muy corta: poné ${MINIMO_CONTRASENA} caracteres o más`, ok: false };
  const baja = c.toLowerCase();
  if (COMUNES.some((x) => baja.includes(x)) || /^(.)\1+$/.test(c) || /^(0123|1234|2345|3456|4567|5678|6789|abcd)/.test(baja)) {
    return { nivel: 1, texto: 'Débil: es muy fácil de adivinar', ok: true };
  }
  const variedad = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(c)).length;
  let puntos = variedad;
  if (c.length >= 12) puntos += 1;
  if (c.length >= 16) puntos += 1;
  if (puntos <= 1) return { nivel: 1, texto: 'Débil: sumale números, mayúsculas o más largo', ok: true };
  if (puntos === 2) return { nivel: 2, texto: 'Aceptable', ok: true };
  if (puntos <= 4) return { nivel: 3, texto: 'Buena', ok: true };
  return { nivel: 4, texto: 'Muy buena', ok: true };
}

// ─── Los errores de Firebase, en castellano ─────────────────────────────────

/** El mensaje para la persona según el error de Firebase (sin decir si el mail existe). */
export function errorDeEntrada(err: unknown): string | null {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const code = (err as { code?: string } | null)?.code ?? msg;
  const es = (x: string) => code.includes(x) || msg.includes(x);
  if (es('popup-closed') || es('cancelled-popup')) return null;
  if (es('popup-blocked')) return 'El navegador bloqueó la ventana de Google. Permití las ventanas emergentes para este sitio y probá de nuevo.';
  if (es('invalid-credential') || es('wrong-password') || es('user-not-found') || es('invalid-login-credentials'))
    return 'El mail o la contraseña no coinciden. Si nunca creaste una contraseña, tocá "Es la primera vez".';
  if (es('invalid-email')) return 'Ese mail no parece bien escrito. Revisalo y probá de nuevo.';
  if (es('too-many-requests')) return 'Hubo muchos intentos seguidos. Esperá unos minutos o creá una contraseña nueva con "¿Olvidaste tu contraseña?".';
  if (es('user-disabled')) return 'Esta cuenta está desactivada. Escribinos y lo vemos.';
  if (es('weak-password') || es('password-does-not-meet')) return `La contraseña es muy débil: poné ${MINIMO_CONTRASENA} caracteres o más.`;
  if (es('requires-recent-login')) return 'Por seguridad, para esto tenés que haber entrado hace poco. Te mandamos un link al mail para crearla.';
  if (es('credential-already-in-use') || es('email-already-in-use')) return 'Esa cuenta de Google ya está unida a otro usuario. Escribinos y lo resolvemos.';
  if (es('provider-already-linked')) return 'Ya estaba unida.';
  if (es('invalid-action-code') || es('expired-action-code')) return 'Ese link ya se usó o venció. Pedí uno nuevo.';
  if (es('network-request-failed')) return 'No hay conexión. Revisá internet y probá de nuevo.';
  if (es('operation-not-allowed')) return 'Esta forma de entrar no está prendida. Escribinos y lo vemos.';
  return 'No pudimos entrar. Probá de nuevo en un momento.';
}

// ─── Google que quedó por unir ──────────────────────────────────────────────

/**
 * Entró con Google y ese mail ya tenía cuenta con contraseña: Firebase pide
 * entrar primero con la contraseña y después une Google. La credencial de
 * Google queda en esta pestaña un rato (sessionStorage) para unirla al entrar.
 */
const CLAVE_GOOGLE = 'halyon:google-por-unir';
const VIDA_GOOGLE_MS = 30 * 60_000;

export function guardarGooglePorUnir(email: string, credencial: object, a: Almacen | null = pestana(), ahora = Date.now()) {
  try {
    a?.setItem(CLAVE_GOOGLE, JSON.stringify({ email: email.trim().toLowerCase(), credencial, hasta: ahora + VIDA_GOOGLE_MS }));
  } catch {
    /* sin almacenamiento: se une después desde Mi cuenta */
  }
}

export function googlePorUnir(email: string | null | undefined, a: Almacen | null = pestana(), ahora = Date.now()): object | null {
  try {
    const v = JSON.parse(a?.getItem(CLAVE_GOOGLE) ?? 'null') as { email?: string; credencial?: object; hasta?: number } | null;
    if (!v?.credencial || !email || v.email !== email.trim().toLowerCase() || (v.hasta ?? 0) < ahora) return null;
    return v.credencial;
  } catch {
    return null;
  }
}

export function olvidarGooglePorUnir(a: Almacen | null = pestana()) {
  try {
    a?.removeItem(CLAVE_GOOGLE);
  } catch {
    /* nada */
  }
}
