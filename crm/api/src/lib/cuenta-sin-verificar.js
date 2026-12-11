// Cuentas con contraseña y el mail sin confirmar (login nuevo, 30/09; auditoría 14/10).
//
// Firebase deja crear una cuenta con cualquier mail y una contraseña. Si alguien
// la crea con un mail ajeno ("cuenta adelantada"), cuando el dueño real entra
// con un link su mail queda confirmado y esa contraseña seguiría sirviendo.
//
// Hasta el 14/10, cada vez que alguien PEDÍA un link para un mail se le
// cambiaba la contraseña a la cuenta. Pero desde el alta propia (CV-108) las
// cuentas nuevas también tienen contraseña y el mail sin confirmar, así que
// cualquiera, sin login, le rompía la contraseña a un cliente nuevo pidiendo un
// link con su mail. Ahora:
//  - si quien pide el link NO demostró que el mail es suyo, la cuenta solo
//    queda marcada (no cambia nada);
//  - si lo demostró (el código de 6 números), se anula en el momento;
//  - si alguien entra con la marca y el mail ya confirmado, se anula la
//    contraseña vieja y se cierran las sesiones (tiene que entrar de nuevo);
//  - quien confirma su mail con el código adentro de la app (y sabe la
//    contraseña) se saca la marca antes: nunca pierde su contraseña.
import { randomBytes } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';

export const MARCA_NEUTRALIZAR = 'neutralizar_al_entrar';

const tieneContrasena = (u) => (u.providerData ?? []).some((p) => p.providerId === 'password');
const mailCorto = (email) => String(email ?? '').replace(/^(.{0,2})[^@]*(@.*)$/, '$1***$2');
const sinMarca = (claims) => {
  const { [MARCA_NEUTRALIZAR]: _fuera, ...resto } = claims ?? {};
  return resto;
};

/** Pedido sin comprobar el mail: solo marca la cuenta (si tiene contraseña y el mail sin confirmar). */
export async function marcarCuentaSinVerificar(email) {
  try {
    const u = await getAuth().getUserByEmail(email);
    if (u.emailVerified || !tieneContrasena(u) || u.customClaims?.[MARCA_NEUTRALIZAR]) return false;
    await getAuth().setCustomUserClaims(u.uid, { ...(u.customClaims ?? {}), [MARCA_NEUTRALIZAR]: true });
    return true;
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') console.warn('[entrar] no se pudo revisar la cuenta:', err?.message);
    return false;
  }
}

/** Quien pide demostró que el mail es suyo (código de 6 números): se anula la contraseña ya. */
export async function neutralizarCuentaSinVerificar(email) {
  try {
    const u = await getAuth().getUserByEmail(email);
    if (u.emailVerified || !tieneContrasena(u)) return false;
    await getAuth().updateUser(u.uid, { password: randomBytes(24).toString('base64url') });
    if (u.customClaims?.[MARCA_NEUTRALIZAR]) await getAuth().setCustomUserClaims(u.uid, sinMarca(u.customClaims));
    console.warn(`[entrar] cuenta sin verificar con contraseña: se anuló la contraseña (${mailCorto(email)})`);
    return true;
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') console.warn('[entrar] no se pudo revisar la cuenta:', err?.message);
    return false;
  }
}

/** La persona confirmó su mail con el código adentro (sabe la contraseña): se saca la marca. */
export async function olvidarMarca(uid) {
  try {
    const u = await getAuth().getUser(uid);
    if (u.customClaims?.[MARCA_NEUTRALIZAR]) await getAuth().setCustomUserClaims(uid, sinMarca(u.customClaims));
  } catch (err) {
    console.warn('[entrar] no se pudo sacar la marca de la cuenta:', err?.message);
  }
}

/**
 * Entró alguien con la marca y el mail ya confirmado (el dueño real con el
 * link, o quien adelantó la cuenta con su contraseña vieja): se anula esa
 * contraseña y se cierran las sesiones. Devuelve true si cerró las sesiones
 * (el pedido de ahora tampoco sigue: entra de nuevo, ya sin la marca).
 */
export async function neutralizarAlEntrar(decoded) {
  if (decoded?.[MARCA_NEUTRALIZAR] !== true || decoded.email_verified !== true) return false;
  const u = await getAuth().getUser(decoded.uid);
  if (!u.customClaims?.[MARCA_NEUTRALIZAR]) return false; // ya se hizo (el pase es de antes)
  const conContrasena = tieneContrasena(u);
  if (conContrasena) {
    await getAuth().updateUser(u.uid, { password: randomBytes(24).toString('base64url') });
    await getAuth().revokeRefreshTokens(u.uid);
  }
  await getAuth().setCustomUserClaims(u.uid, sinMarca(u.customClaims));
  console.warn(`[auth] cuenta marcada que entró con el mail confirmado: ${conContrasena ? 'contraseña anulada y sesiones cerradas' : 'marca sacada'} (${mailCorto(u.email)})`);
  return conContrasena;
}
