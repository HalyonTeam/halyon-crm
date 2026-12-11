// ─── Link para entrar por mail ──────────────────────────────────────────────
// Lo arma y lo manda la API, no Firebase: con la marca de Halyon, en
// castellano, directo a la app y solo a quien tiene lugar en algún equipo
// (invitación pendiente o activa). A un mail que no está no le llega nada y
// la respuesta es la misma, así no se puede averiguar quién está. Antes lo
// mandaba Firebase a cualquier mail, con su plantilla en inglés y el nombre
// interno del proyecto (igual no daba acceso: la API rechaza a quien no está
// en un equipo).
import { getAuth } from 'firebase-admin/auth';
import { APP_URL, MARCA, SUPER_ADMIN_EMAILS } from '../config.js';
import { supabase } from '../db.js';
import { mandarPlantilla } from '../lib/email.js';
import { json, readBody } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { sinComodines, validar, z } from '../lib/validar.js';
import { marcarCuentaSinVerificar, neutralizarCuentaSinVerificar } from '../lib/cuenta-sin-verificar.js';

const HORA = 3600_000;
const RESPUESTA = { ok: true, mensaje: `Si ese mail tiene acceso a ${MARCA.nombre}, en un minuto te llega el link para entrar.` };
const enCurso = new Set();

/** ¿Tiene lugar en algún equipo, o dejó un registro pendiente (Bloque 8) que espera confirmar el mail? */
export async function tieneLugar(email, { contarRegistros = true } = {}) {
  if (SUPER_ADMIN_EMAILS.includes(email)) return true;
  const { data } = await supabase.from('team_members').select('id').eq('email', email).is('deleted_at', null).neq('status', 'inactivo').limit(1);
  if (data?.length) return true;
  if (!contarRegistros) return false;
  const { data: registro } = await supabase.from('registros').select('id').ilike('email', sinComodines(email)).eq('estado', 'pendiente').gte('created_at', new Date(Date.now() - 14 * 86_400_000).toISOString()).limit(1);
  return !!registro?.length;
}

/** El link de Firebase, pero directo a la app (sin pasar por la página de Firebase). */
export function linkALaApp(linkFirebase) {
  const origen = new URL(linkFirebase);
  const destino = new URL(`${APP_URL}/login`);
  for (const k of ['apiKey', 'oobCode', 'mode']) {
    const v = origen.searchParams.get(k);
    if (v) destino.searchParams.set(k, v);
  }
  // Lo que se pidió llevar en la vuelta (por ejemplo, registro=1 del Bloque 8)
  try {
    const vuelta = new URL(origen.searchParams.get('continueUrl') ?? '');
    for (const [k, v] of vuelta.searchParams) if (!destino.searchParams.has(k)) destino.searchParams.set(k, v);
  } catch {
    /* sin continueUrl */
  }
  destino.searchParams.set('lang', 'es');
  return destino.toString();
}

// La cuenta "adelantada" (con contraseña y el mail sin confirmar): ver lib/cuenta-sin-verificar.js
export { neutralizarCuentaSinVerificar };

/** El link de Firebase para entrar con ese mail, directo a la app (`vuelta`: a dónde llega). */
export async function linkDeEntradaPara(email, vuelta = `${APP_URL}/login`, { comprobado = false } = {}) {
  // Auditoría 14/10: solo se anula la contraseña si quien pide demostró que el mail es suyo; si no, se marca
  if (comprobado) await neutralizarCuentaSinVerificar(email);
  else await marcarCuentaSinVerificar(email);
  return linkALaApp(await getAuth().generateSignInWithEmailLink(email, { url: vuelta, handleCodeInApp: true }));
}

/**
 * El link para crear (o volver a crear) la contraseña: entra con el link y la
 * app pide "Creá tu contraseña". Sirve para la invitación, para quien entraba
 * solo con el link o con Google y para "Olvidé mi contraseña". Si Firebase no
 * responde, el botón lleva a la pantalla de entrar ("Es la primera vez").
 */
export async function linkParaContrasena(email, { invitacion = false } = {}) {
  try {
    return await linkDeEntradaPara(email, `${APP_URL}/login?contrasena=1${invitacion ? '&invitacion=1' : ''}`);
  } catch (err) {
    console.warn('[entrar] no se pudo armar el link para la contraseña:', err.message);
    return `${APP_URL}/login?primera=1`;
  }
}

/** Manda el link de entrada si el mail tiene lugar. Devuelve si lo tenía. */
export async function mandarLinkSiTieneLugar(email, opciones) {
  if (!(await tieneLugar(email, opciones))) return false;
  const link = await linkDeEntradaPara(email);
  const r = await mandarPlantilla('link_entrar', { link }, { to: email });
  if (!r.ok) console.error('[entrar] no se pudo mandar el link:', r.error);
  return true;
}

const mandarLink = mandarLinkSiTieneLugar;

/**
 * POST /api/public/entrar/link { email } — pide el link para entrar. Responde
 * enseguida y siempre lo mismo; el link se arma y se manda por detrás.
 */
export const handleLinkDeEntrada = async (req, res) => {
  const datos = validar(res, z.object({ email: z.string().trim().toLowerCase().email().max(200) }), await readBody(req));
  if (!datos) return;
  if (!dentroDelLimite(`entrar:ip:${ipParaLimite(req)}`, 10, HORA) || !dentroDelLimite(`entrar:mail:${datos.email}`, 4, HORA)) {
    return json(res, 429, { ok: false, error: 'Pediste muchos links seguidos. Esperá un rato y probá de nuevo.' });
  }
  const p = mandarLink(datos.email)
    .catch((err) => console.error('[entrar] link:', err.message))
    .finally(() => enCurso.delete(p));
  enCurso.add(p);
  json(res, 200, RESPUESTA);
};

// ─── Crear la contraseña (o "Olvidé mi contraseña") ──────────────────────────

/** Límites (por IP y por mail): valores provisorios, se cambian acá. */
export const LIMITES_CONTRASENA = Object.freeze({ porIpHora: 10, porMailHora: 4 });

/** La MISMA respuesta para "crear" y "olvidé", exista o no el mail. */
export const RESPUESTA_CONTRASENA = { ok: true, mensaje: `Si ese mail tiene acceso a ${MARCA.nombre}, en un minuto te llega un link para crear tu contraseña.` };

/** Manda el link para crear la contraseña si el mail tiene lugar. Devuelve si lo tenía. */
export async function mandarLinkDeContrasena(email, motivo = 'crear') {
  if (!(await tieneLugar(email))) return false;
  const link = await linkParaContrasena(email);
  const r = await mandarPlantilla('crear_contrasena', { motivo, link }, { to: email });
  if (!r.ok) console.error('[entrar] no se pudo mandar el link de la contraseña:', r.error);
  return true;
}

/**
 * POST /api/public/entrar/contrasena { email, motivo: crear | olvido } — "Es la
 * primera vez / no tengo contraseña" y "¿Olvidaste tu contraseña?". Responde
 * enseguida y siempre lo mismo (no se puede averiguar quién está); el link se
 * arma y se manda por detrás, con la marca de Halyon.
 */
export const handleLinkDeContrasena = async (req, res) => {
  const datos = validar(res, z.object({ email: z.string().trim().toLowerCase().email().max(200), motivo: z.enum(['crear', 'olvido']).default('crear') }), await readBody(req));
  if (!datos) return;
  if (!dentroDelLimite(`contrasena:ip:${ipParaLimite(req)}`, LIMITES_CONTRASENA.porIpHora, HORA) || !dentroDelLimite(`contrasena:mail:${datos.email}`, LIMITES_CONTRASENA.porMailHora, HORA)) {
    return json(res, 429, { ok: false, error: 'Pediste muchos links seguidos. Esperá un rato y probá de nuevo.' });
  }
  const p = mandarLinkDeContrasena(datos.email, datos.motivo)
    .catch((err) => console.error('[entrar] contraseña:', err.message))
    .finally(() => enCurso.delete(p));
  enCurso.add(p);
  json(res, 200, RESPUESTA_CONTRASENA);
};

/** Solo pruebas: espera a que se terminen de mandar los links pedidos. */
export const esperarLinksDeEntrada = () => Promise.all([...enCurso]);

export const rutasPublicas = [
  ['POST', '/api/public/entrar/link', handleLinkDeEntrada],
  ['POST', '/api/public/entrar/contrasena', handleLinkDeContrasena],
];
