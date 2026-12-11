// Mi cuenta → Seguridad (login nuevo, 30/09): la contraseña, Google y la
// verificación en dos pasos de cada persona. Son de la persona, no de una
// empresa: andan también para el Super Admin sin empresa.
//
// Estas rutas piden el login de Firebase pero NO el dispositivo de confianza
// (son justamente las que sirven para conseguirlo). Las que cambian algo de la
// seguridad (apagar los dos pasos, olvidar otros dispositivos) lo revisan
// adentro: con los dos pasos prendidos, solo desde un dispositivo de confianza.
import { getAuth } from 'firebase-admin/auth';
import { cerrarPase, invalidateWsCache, olvidarRevocacion } from '../auth.js';
import { MARCA } from '../config.js';
import { mailDelSistemaListo, mandarPlantilla } from '../lib/email.js';
import { json, readBody } from '../lib/http.js';
import { ipDe, ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { validar, z } from '../lib/validar.js';
import { auditar } from '../services/auditoria.js';
import {
  anotarContrasena,
  cambiarDosPasos,
  crearDispositivo,
  dispositivosDe,
  dispositivoValido,
  dosPasosDe,
  ENCABEZADO_DISPOSITIVO,
  esperaParaReenviar,
  guardarCodigo,
  nombreDelNavegador,
  probarCodigo,
  REGLAS_DOS_PASOS,
  revisarDosPasos,
  mailDeSeguridad,
  revocarDispositivo,
  revocarOtros,
  seguridadDe,
} from '../services/dos-pasos.js';

const HORA = 3600_000;
/** Límites (valores provisorios, se cambian acá). */
export const LIMITES_CUENTA = Object.freeze({ codigoPorIpHora: 20, confirmarPorIpHora: 20, confirmarPorMailHora: 20, contrasenaPorMailHora: 10 });

const tokenDe = (req) => (typeof req.headers[ENCABEZADO_DISPOSITIVO] === 'string' ? req.headers[ENCABEZADO_DISPOSITIVO] : null);
/** "REDACTED" en base64: Firebase no muestra la huella de la contraseña si la cuenta de servicio no tiene permiso. */
const OCULTA = 'UkVEQUNURUQ=';

/** Qué formas de entrar tiene: contraseña (true, false o null si no se sabe) y Google. */
async function formasDeEntrar(persona, fila) {
  try {
    const u = await getAuth().getUser(persona.uid);
    const hash = u.passwordHash;
    let contrasena = typeof hash === 'string' && hash && hash !== OCULTA ? true : hash === undefined ? false : null;
    if (fila.contrasena_at) contrasena = true;
    return { contrasena, google: u.providerData.some((p) => p.providerId === 'google.com') };
  } catch (err) {
    console.warn('[cuenta] no se pudo leer la cuenta de login:', err.message);
    return { contrasena: fila.contrasena_at ? true : null, google: false };
  }
}

const sinMailVerificado = (res) => json(res, 403, { ok: false, code: 'mail_sin_verificar', error: 'Para esto necesitamos tu mail verificado. Entrá con el link del mail o con Google.' });

/** GET /api/cuenta/seguridad — cómo entra y si este dispositivo ya es de confianza. */
export const handleSeguridad = async (req, res, _p, _u, persona) => {
  // Alto 1 (06/10): el mail guardado en el CRM, no el del login
  const email = await mailDeSeguridad(persona);
  const [fila, dos] = await Promise.all([seguridadDe(email), dosPasosDe(email)]);
  const token = tokenDe(req);
  const dispositivo = token ? await dispositivoValido(token, email) : null;
  const formas = await formasDeEntrar(persona, fila);
  json(res, 200, {
    ok: true,
    email,
    verificado: persona.email_verified === true,
    ...formas,
    dos_pasos: dos.propio,
    exigido_por: dos.exigidoPor,
    requerido: dos.requerido,
    dispositivo_ok: !dos.requerido || !!dispositivo,
    dispositivo_confiable: !!dispositivo,
    codigo: { minutos: REGLAS_DOS_PASOS.minutos, reenviar_en: esperaParaReenviar(fila) },
  });
};

/**
 * POST /api/cuenta/dos-pasos/codigo { motivo: entrar | prender } — manda el
 * código de 6 números al mail de la cuenta. Con espera entre uno y otro y un
 * tope por hora.
 */
export const handlePedirCodigo = async (req, res, _p, _u, persona) => {
  const d = validar(res, z.object({ motivo: z.enum(['entrar', 'prender']).default('entrar') }), await readBody(req));
  if (!d) return;
  // Alto 1 (06/10): el mail guardado en el CRM, no el del login
  const email = await mailDeSeguridad(persona);
  if (!email || persona.email_verified !== true) return sinMailVerificado(res);
  if (!dentroDelLimite(`dos-pasos:codigo:ip:${ipParaLimite(req)}`, LIMITES_CUENTA.codigoPorIpHora, HORA)) return json(res, 429, { ok: false, error: 'Pediste muchos códigos seguidos. Esperá un rato.' });
  const fila = await seguridadDe(email);
  const espera = esperaParaReenviar(fila);
  if (espera > 0) return json(res, 429, { ok: false, code: 'codigo_espera', error: 'Esperá un minuto antes de pedir otro código.', reenviar_en: espera });
  if (!dentroDelLimite(`dos-pasos:codigo:hora:${email}`, REGLAS_DOS_PASOS.porHora, HORA)) return json(res, 429, { ok: false, error: 'Pediste muchos códigos para este mail. Probá en una hora.' });
  if (!mailDelSistemaListo()) return json(res, 503, { ok: false, error: 'No podemos mandar mails en este momento. Probá de nuevo en un rato.' });
  const codigo = await guardarCodigo({ email, uid: persona.uid });
  const r = await mandarPlantilla('codigo_entrar', { codigo, minutos: REGLAS_DOS_PASOS.minutos, dispositivo: nombreDelNavegador(req.headers['user-agent']), motivo: d.motivo }, { to: email });
  if (!r.ok) {
    console.error('[cuenta] no se pudo mandar el código:', r.error);
    return json(res, 503, { ok: false, error: 'No pudimos mandarte el código. Probá de nuevo en un momento.' });
  }
  json(res, 200, { ok: true, minutos: REGLAS_DOS_PASOS.minutos, reenviar_en: REGLAS_DOS_PASOS.esperaReenvio });
};

const CODIGO_INVALIDO = `Ese código no sirve. Revisá los 6 números del último mail: vence a los ${REGLAS_DOS_PASOS.minutos} minutos y se puede probar ${REGLAS_DOS_PASOS.intentos} veces. Si no, pedí otro.`;

/**
 * POST /api/cuenta/dos-pasos/confirmar { codigo, prender? } — con el código
 * bueno, este navegador queda de confianza (devuelve su token, una sola vez).
 * Con `prender`, además prende los dos pasos.
 */
export const handleConfirmarCodigo = async (req, res, _p, _u, persona) => {
  const d = validar(res, z.object({ codigo: z.string().trim().max(20), prender: z.boolean().optional() }), await readBody(req));
  if (!d) return;
  // Alto 1 (06/10): el mail guardado en el CRM, no el del login
  const email = await mailDeSeguridad(persona);
  if (!email || persona.email_verified !== true) return sinMailVerificado(res);
  if (!dentroDelLimite(`dos-pasos:confirmar:ip:${ipParaLimite(req)}`, LIMITES_CUENTA.confirmarPorIpHora, HORA) || !dentroDelLimite(`dos-pasos:confirmar:mail:${email}`, LIMITES_CUENTA.confirmarPorMailHora, HORA)) {
    return json(res, 429, { ok: false, error: 'Probaste muchos códigos seguidos. Esperá un rato.' });
  }
  const codigo = d.codigo.replace(/\D/g, '');
  if (codigo.length !== 6) return json(res, 400, { ok: false, code: 'codigo_formato', error: 'El código tiene 6 números.' });
  const r = await probarCodigo(email, codigo);
  if (r.estado !== 'ok') return json(res, 400, { ok: false, code: 'codigo_invalido', error: CODIGO_INVALIDO, restantes: r.restantes ?? 0 });
  if (d.prender) {
    await cambiarDosPasos({ email, uid: persona.uid, activo: true });
    await auditar({ user: persona, workspaceId: null, accion: 'dos_pasos_prendido', detalle: { dispositivo: nombreDelNavegador(req.headers['user-agent']) }, req });
  }
  const token = await crearDispositivo({ email, uid: persona.uid, userAgent: req.headers['user-agent'], ip: ipDe(req) });
  json(res, 200, { ok: true, token, dos_pasos: d.prender ? true : (await dosPasosDe(email)).propio });
};

/** Con los dos pasos pedidos, estas acciones solo desde un dispositivo de confianza. */
async function desdeDispositivoDeConfianza(persona, req, res) {
  const bloqueo = await revisarDosPasos(persona, req);
  if (!bloqueo) return true;
  json(res, 403, bloqueo);
  return false;
}

/** POST /api/cuenta/dos-pasos/apagar — apaga los dos pasos (si su empresa no los pide). Avisa por mail. */
export const handleApagar = async (req, res, _p, _u, persona) => {
  // Alto 1 (06/10): el mail guardado en el CRM, no el del login
  const email = await mailDeSeguridad(persona);
  if (!email) return sinMailVerificado(res);
  if (!(await desdeDispositivoDeConfianza(persona, req, res))) return;
  const dos = await dosPasosDe(email);
  if (dos.exigidoPor.length) {
    return json(res, 409, { ok: false, code: 'dos_pasos_exigido', error: `${dos.exigidoPor.join(', ')} pide la verificación en dos pasos a todo su equipo: no se puede apagar. Si hace falta, hablalo con el dueño.` });
  }
  await cambiarDosPasos({ email, uid: persona.uid, activo: false });
  await auditar({ user: persona, workspaceId: null, accion: 'dos_pasos_apagado', detalle: { dispositivo: nombreDelNavegador(req.headers['user-agent']) }, req });
  if (mailDelSistemaListo()) {
    mandarPlantilla('aviso', { titulo: 'Apagaste la verificación en dos pasos', cuerpo: `Desde ahora, para entrar a ${MARCA.nombre} alcanza con tu mail y tu contraseña (o Google). Si no fuiste vos, entrá, cambiá tu contraseña y volvé a prenderla en Mi cuenta → Seguridad.`, link: null, importante: true }, { to: email })
      .then((r) => !r.ok && console.warn('[cuenta] aviso de dos pasos:', r.error))
      .catch(() => {});
  }
  json(res, 200, { ok: true, dos_pasos: false });
};

/** POST /api/cuenta/dispositivo/salir — al cerrar sesión: este navegador deja de ser de confianza. */
export const handleSalirDelDispositivo = async (req, res, _p, _u, persona) => {
  const token = tokenDe(req);
  const revocado = token ? await revocarDispositivo(token, await mailDeSeguridad(persona)) : false;
  json(res, 200, { ok: true, revocado });
};

/** GET /api/cuenta/dispositivos — sus dispositivos de confianza (marca el de ahora). */
export const handleDispositivos = async (req, res, _p, _u, persona) => {
  if (!(await desdeDispositivoDeConfianza(persona, req, res))) return;
  // Alto 1 (06/10): el mail guardado en el CRM, no el del login
  const email = await mailDeSeguridad(persona);
  const token = tokenDe(req);
  const actual = token ? await dispositivoValido(token, email) : null;
  const lista = await dispositivosDe(email);
  json(res, 200, { ok: true, dispositivos: lista.map((x) => ({ ...x, actual: x.id === actual?.id })) });
};

/** POST /api/cuenta/dispositivos/olvidar-otros — los demás dispositivos vuelven a pedir el código. */
export const handleOlvidarOtros = async (req, res, _p, _u, persona) => {
  if (!(await desdeDispositivoDeConfianza(persona, req, res))) return;
  // Alto 1 (06/10): el mail guardado en el CRM, no el del login
  const email = await mailDeSeguridad(persona);
  const token = tokenDe(req);
  const actual = token ? await dispositivoValido(token, email) : null;
  const olvidados = await revocarOtros(email, actual?.id ?? null);
  await auditar({ user: persona, workspaceId: null, accion: 'dispositivos_olvidados', detalle: { cantidad: olvidados }, req });
  json(res, 200, { ok: true, olvidados });
};

/**
 * POST /api/cuenta/contrasena/lista — la app avisa que la persona creó o
 * cambió su contraseña (la guarda Firebase). Queda anotado y le llega un aviso
 * por mail, por si no fue ella.
 */
export const handleContrasenaLista = async (req, res, _p, _u, persona) => {
  // Alto 1 (06/10): el mail guardado en el CRM, no el del login
  const email = await mailDeSeguridad(persona);
  if (!email) return json(res, 200, { ok: true });
  if (!dentroDelLimite(`contrasena:lista:${email}`, LIMITES_CUENTA.contrasenaPorMailHora, HORA)) return json(res, 429, { ok: false, error: 'Demasiados cambios seguidos. Esperá un rato.' });
  const antes = await seguridadDe(email);
  await anotarContrasena({ email, uid: persona.uid });
  await auditar({ user: persona, workspaceId: null, accion: antes.contrasena_at ? 'contrasena_cambiada' : 'contrasena_creada', detalle: {}, req });
  if (mailDelSistemaListo()) {
    mandarPlantilla(
      'aviso',
      {
        titulo: antes.contrasena_at ? 'Cambiaste tu contraseña' : 'Creaste tu contraseña',
        cuerpo: `Desde ahora entrás a ${MARCA.nombre} con tu mail y esa contraseña. Si no fuiste vos, tocá "¿Olvidaste tu contraseña?" en la pantalla de entrar y escribinos a ${MARCA.soporte}.`,
        link: null,
        importante: true,
      },
      { to: email },
    )
      .then((r) => !r.ok && console.warn('[cuenta] aviso de contraseña:', r.error))
      .catch(() => {});
  }
  json(res, 200, { ok: true });
};

/** POST /api/cuenta/salir — al cerrar sesión: este pase deja de valer también en el servidor. */
export const handleSalir = async (req, res, _p, _u, persona) => {
  const pase = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1];
  if (pase) await cerrarPase(pase, persona?.exp);
  json(res, 200, { ok: true });
};

/**
 * POST /api/cuenta/salir-de-todos — cierra la sesión en todos los dispositivos (también este)
 * y les saca la confianza: en todos, la próxima entrada vuelve a pedir el código del mail.
 * Auditoría 08/12 (pista 3): antes solo cerraba las sesiones, y un teléfono perdido o una
 * compu ajena seguían de confianza (entraban sin el código).
 */
export const handleSalirDeTodos = async (req, res, _p, _u, persona) => {
  if (!dentroDelLimite(`salir-todos:${persona.uid}`, 5, 60 * 60_000)) return json(res, 429, { ok: false, error: 'Probá de nuevo en un rato.' });
  // A propósito en este orden: si la base falla acá, la sesión sigue abierta y la persona puede
  // reintentar. Al revés quedaría sin sesión y con los dispositivos todavía de confianza.
  // El mail es el guardado en el CRM, no el del login (alto 1, 06/10).
  const email = await mailDeSeguridad(persona);
  const olvidados = email ? await revocarOtros(email) : 0;
  await getAuth().revokeRefreshTokens(persona.uid);
  olvidarRevocacion(persona.uid);
  invalidateWsCache(persona.uid);
  // Si no se pudo anotar, igual quedó hecho: la auditoría no frena el cierre
  await auditar({ user: persona, workspaceId: null, accion: 'salir_de_todos', detalle: { dispositivos_olvidados: olvidados }, req }).catch(() => {});
  json(res, 200, { ok: true });
};

/** Con login de Firebase, sin exigir empresa ni dispositivo de confianza (ver arriba). */
export const rutasDeLaCuenta = [
  ['GET', '/api/cuenta/seguridad', handleSeguridad],
  ['POST', '/api/cuenta/dos-pasos/codigo', handlePedirCodigo],
  ['POST', '/api/cuenta/dos-pasos/confirmar', handleConfirmarCodigo],
  ['POST', '/api/cuenta/dos-pasos/apagar', handleApagar],
  ['POST', '/api/cuenta/salir', handleSalir],
  ['POST', '/api/cuenta/salir-de-todos', handleSalirDeTodos],
  ['POST', '/api/cuenta/dispositivo/salir', handleSalirDelDispositivo],
  ['GET', '/api/cuenta/dispositivos', handleDispositivos],
  ['POST', '/api/cuenta/dispositivos/olvidar-otros', handleOlvidarOtros],
  ['POST', '/api/cuenta/contrasena/lista', handleContrasenaLista],
];
