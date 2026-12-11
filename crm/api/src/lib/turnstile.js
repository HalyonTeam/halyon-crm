// Anti-robots del registro (Cloudflare Turnstile). La app manda el token del
// widget en `turnstile`; acá se verifica contra Cloudflare con la clave
// secreta TURNSTILE_SECRET_KEY. Sin clave (local, o hasta que Maxi la cree en
// Cloudflare) no se verifica nada y se avisa una vez en el log.
//
// Además de "pasó", se revisa que el token sea de este widget en uso: la
// acción ("registro") y el dominio donde se resolvió (TURNSTILE_HOSTNAMES,
// separados por coma; por defecto, solo el de la app). Así un token sacado
// en otro sitio no sirve acá.
import { APP_URL } from '../config.js';

let avisado = false;

export const turnstileActivo = () => !!process.env.TURNSTILE_SECRET_KEY;

/** Los dominios donde vale el widget. */
export function dominiosTurnstile(env = process.env) {
  if (env.TURNSTILE_HOSTNAMES) return new Set(env.TURNSTILE_HOSTNAMES.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));
  const deLaApp = (() => {
    try {
      return new URL(APP_URL).hostname;
    } catch {
      return null;
    }
  })();
  return new Set([deLaApp].filter(Boolean));
}

/** Las claves de prueba de Cloudflare (1x…, 2x…, 3x…) no devuelven acción ni dominio reales. */
const esClaveDePrueba = (secreto) => /^[123]x0{20,}/.test(secreto);

/** ¿La respuesta de Cloudflare es buena para esta acción? (exportada para las pruebas) */
export function respuestaValida(d, { accion, secreto, dominios = dominiosTurnstile() }) {
  if (d?.success !== true) return false;
  if (esClaveDePrueba(secreto)) return true;
  if (d.action !== accion) return false;
  return dominios.has(String(d.hostname ?? '').toLowerCase());
}

/** true si pasa (o si Turnstile no está configurado). */
export async function verificarTurnstile(token, ip, { accion = 'registro' } = {}) {
  const secreto = process.env.TURNSTILE_SECRET_KEY;
  if (!secreto) {
    if (!avisado) {
      avisado = true;
      console.warn('[registro] TURNSTILE_SECRET_KEY no está: el registro anda sin anti-robots (solo límites por IP)');
    }
    return true;
  }
  if (!token || String(token).length > 2048) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: secreto, response: String(token), ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`siteverify ${r.status}`);
    const d = await r.json();
    const ok = respuestaValida(d, { accion, secreto });
    if (!ok && d?.success === true) console.warn(`[registro] Turnstile de otra acción o dominio: ${d.action} en ${d.hostname}`);
    return ok;
  } catch (err) {
    console.warn('[registro] Turnstile no respondió:', err.message);
    return false;
  }
}
