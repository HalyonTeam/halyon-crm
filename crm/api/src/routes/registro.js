// Registro propio (Bloque 8): la página pública /registro y el "Completá tu
// registro" de quien entró sin empresa. Ver services/registro.js.
//
// Bloque 18 A (ON2): el mail trae un código de 6 números además del link
// (vence en 10 minutos, 5 intentos, reenviar con espera), hay límites por IP
// y por mail, y los mails descartables no se aceptan. Turnstile sigue igual:
// se prende solo con TURNSTILE_SECRET_KEY. El registro sigue cerrado en
// producción hasta REGISTRO_PROPIO=abierto.
import { getAuth } from 'firebase-admin/auth';
import { supabase } from '../db.js';
import { invalidateWsCache } from '../auth.js';
import { APP_URL, DOMINIO_PAGINAS } from '../config.js';
import { mailDelSistemaListo, mandarPlantilla } from '../lib/email.js';
import { json, readBody } from '../lib/http.js';
import { ipDe, ipParaLimite, prefijoParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { esMailDescartable, MAIL_DESCARTABLE } from '../lib/mails-descartables.js';
import { verificarTurnstile } from '../lib/turnstile.js';
import { validar, z, nombreDeAfuera } from '../lib/validar.js';
import { embudoInicial, IDS_PLANTILLAS, PLANTILLAS } from '../services/plantillas.js';
import { ESTADOS } from '../services/pedidos.js';
import {
  bienvenidasAlConfirmar,
  completarRegistro,
  crearRegistroPendiente,
  probarCodigoDeCuenta,
  registroDeCuenta,
  unirCuentaAlRegistro,
  esperaParaReenviar,
  guardarCodigo,
  probarCodigo,
  registroPendienteDe,
  RegistroRechazado,
  REGISTRO_CERRADO,
  REGLAS_CODIGO,
  registroAbierto,
  modoRegistro,
} from '../services/registro.js';
import { direccionDe, revisarDireccion, slugLibre } from '../services/empresas.js';
import { PAISES_FERIADOS } from '../services/feriados.js';
import { avisarAlSuperAdmin } from '../services/notificaciones.js';
import { betaAbierta, betaSinLugar, DIAS_PRUEBA } from '../services/prueba.js';

/** 06/10: el cupo de la beta se llenó (las primeras 100 empresas). */
const BETA_COMPLETA = { ok: false, code: 'beta_completa', error: 'Se completaron los lugares de la beta. Escribinos y te avisamos cuando abramos más.' };
const betaLlena = () => betaSinLugar().catch(() => false);
import { linkDeEntradaPara, mandarLinkSiTieneLugar, tieneLugar } from './entrar.js';
import { olvidarMarca } from '../lib/cuenta-sin-verificar.js';

const HORA = 3600_000;
const DIA = 24 * HORA;
const enCurso = new Set();

/** Límites del registro (por IP y por mail). Valores provisorios, se cambian acá. */
export const LIMITES_REGISTRO = Object.freeze({
  /** Registros por IP por día y por mail por hora. */
  porIpDia: 5,
  porMailHora: 3,
  /** Pruebas del código por IP por hora (el tope de 5 por código lo pone la base). */
  codigoPorIpHora: 20,
  /** Pedidos de reenvío por IP por hora. */
  reenvioPorIpHora: 10,
});

const PAISES_ALTA = PAISES_FERIADOS.filter((p) => p.id !== 'ninguno').map((p) => p.id);

const datosDelNegocio = {
  nombre: nombreDeAfuera(),
  telefono: z.string().trim().max(40).nullish().transform((v) => (v ? v : null)),
  negocio: nombreDeAfuera(),
  plantilla: z.enum(IDS_PLANTILLAS),
  // T1 (Bloque 15): si es de turnos, qué tipo de negocio (de a uno, clases o mesas)
  tipo_negocio: z.enum(['servicios', 'clases', 'gastronomia']).nullish(),
  // CV-49: lo que eligió en el sitio de venta (el plan) y de dónde vino (utm)
  plan: z.enum(['gratis', 'inicial', 'negocio', 'pro', 'personalizado']).nullish(),
  utm: z.object(Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].map((k) => [k, z.string().trim().max(100).optional()]))).strict().nullish(),
  acepta_terminos: z.literal(true, { message: 'Para registrarte tenés que aceptar los términos y la privacidad.' }),
  // CV-68: "Cómo trabajás" y "Dónde estás" (el país no se saltea en la app nueva)
  equipo: z.enum(['solo', 'chico', 'grande']).nullish(),
  canales: z.array(z.enum(['whatsapp', 'instagram', 'facebook', 'telefono', 'web', 'mail'])).max(6).nullish(),
  objetivo: z.enum(['turnos', 'whatsapp', 'clientes', 'vender']).nullish(),
  rubro: z.enum(['estetica', 'salud', 'gimnasio', 'restaurante', 'inmobiliaria', 'ventas', 'otro']).nullish(),
  // Maxi (11/10): si vende productos (eligió "Comercio"), "Proyectos" arranca como "Pedidos"
  vende: z.enum(['productos', 'servicios']).nullish(),
  // CV-170: restauración y comida (con salón: mesas y caja; con envíos)
  pedidos_inicial: z.object({ mesas: z.boolean(), envio: z.boolean() }).nullish(),
  // CV-135: "¿Qué hacés exactamente?" (queda como "A qué se dedica" de la empresa)
  que_hace: z.string().trim().max(300).nullish(),
  pais: z.enum(PAISES_ALTA).nullish(),
  ciudad: z.string().trim().max(80).nullish(),
  // CV-68: la dirección de su página (negocio.tudominio.com), si eligió otra que la del nombre
  direccion: z.string().trim().toLowerCase().max(50).nullish(),
};

const mailPublico = z.string().trim().toLowerCase().email().max(200);

// CV-68: el alta nueva arranca con el mail solo (los datos llegan en los pasos de adentro)
const esquemaPublico = z.object({
  ...datosDelNegocio,
  nombre: nombreDeAfuera().nullish(),
  negocio: nombreDeAfuera().nullish(),
  plantilla: z.enum(IDS_PLANTILLAS).nullish(),
  email: mailPublico,
  // CV-108: el registro nuevo trae la contraseña (la cuenta se crea acá y entra enseguida)
  contrasena: z.string().min(8, 'La contraseña tiene que tener 8 caracteres o más.').max(128).optional(),
  turnstile: z.string().max(4096).optional(),
  /** Campo trampa para robots: una persona no lo ve ni lo llena. */
  sitio: z.string().max(200).optional(),
});

const RESPUESTA = (email) => ({
  ok: true,
  mensaje: `Te mandamos un mail a ${email} con un código de 6 números y un botón. Usá cualquiera de los dos.`,
  codigo: { digitos: 6, minutos: REGLAS_CODIGO.minutos, reenviar_en: REGLAS_CODIGO.esperaReenvio },
});

/** L4: el mail ya tiene una cuenta (no se crea nada ni se manda un código). */
export const YA_TIENE_CUENTA = { ok: true, ya_tiene_cuenta: true, mensaje: 'Ese mail ya tiene una cuenta. Entrá con tu contraseña o pedí un link para entrar.' };

/** CV-108: ese mail ya tiene una cuenta de login (con contraseña o Google), aunque todavía sin empresa. */
export const YA_TIENE_CUENTA_LOGIN = { ok: true, ya_tiene_cuenta: true, mensaje: 'Ese mail ya tiene una cuenta. Entrá con tu contraseña o con Google; si no te acordás la contraseña, pedí una nueva desde la pantalla de entrar.' };

const MUCHOS = { ok: false, error: 'Hubo muchos registros seguidos desde acá. Esperá un rato y probá de nuevo.' };

/**
 * Le manda el código (y el link) a un registro pendiente. CV-108: si el
 * registro ya tiene su cuenta (mail y contraseña), va solo el código, que se
 * escribe adentro del CRM (un link para entrar no hace falta: ya está adentro).
 */
async function mandarCodigo(registro) {
  const codigo = await guardarCodigo(registro);
  const adentro = !!registro.firebase_uid;
  const link = adentro ? null : await linkDeEntradaPara(registro.email, `${APP_URL}/login?registro=1`);
  const r = await mandarPlantilla('codigo', { nombre: registro.nombre, negocio: registro.negocio, codigo, minutos: REGLAS_CODIGO.minutos, link, adentro }, { to: registro.email });
  if (!r.ok) throw new Error(r.error || 'El servicio de mails no aceptó el código');
}

/**
 * CV-108: el registro con mail y contraseña. Crea la cuenta de login (con el
 * mail sin verificar), la une al registro pendiente y manda el código. Si el
 * mail no sale, la persona entra igual y lo pide de nuevo adentro.
 * Devuelve { yaExiste } si ese mail ya tiene una cuenta de login.
 */
async function registrarConContrasena(d, ip) {
  let uid;
  try {
    uid = (await getAuth().createUser({ email: d.email, password: d.contrasena, emailVerified: false })).uid;
  } catch (err) {
    if (err?.code === 'auth/email-already-exists') return { yaExiste: true };
    if (err?.code === 'auth/invalid-password') return { contrasenaInvalida: true };
    throw err;
  }
  let registro;
  try {
    const previo = await registroPendienteDe(d.email);
    registro = previo ? await unirCuentaAlRegistro(previo.id, uid) : await crearRegistroPendiente({ email: d.email, ip, firebaseUid: uid });
  } catch (err) {
    // Sin el registro, la cuenta no serviría para crear la empresa: se borra y se puede volver a intentar
    await getAuth().deleteUser(uid).catch(() => {});
    throw err;
  }
  try {
    await mandarCodigo(registro);
    return { enviado: true };
  } catch (err) {
    console.error('[registro] cuenta creada, pero no salió el código:', err.message);
    return { enviado: false };
  }
}

async function registrar(d, ip) {
  // Si ya tiene lugar en alguna empresa, le llega el link de siempre para entrar (no se crea nada)
  if (await mandarLinkSiTieneLugar(d.email, { contarRegistros: false })) return;
  // CV-78: si ya empezó el alta y vuelve a mandar el formulario (se equivocó, tocó "Atrás"),
  // le llega un código nuevo para el mismo registro, no el link para entrar
  const previo = await registroPendienteDe(d.email);
  if (previo) return mandarCodigo(previo);
  const registro = await crearRegistroPendiente({ email: d.email, nombre: d.nombre ?? null, telefono: d.telefono ?? null, negocio: d.negocio ?? null, plantilla: d.plantilla ?? null, tipoNegocio: d.tipo_negocio ?? null, ip });
  await mandarCodigo(registro);
}

const enSegundoPlano = (p) => {
  const x = p.catch((err) => console.error('[registro]', err.message)).finally(() => enCurso.delete(x));
  enCurso.add(x);
};

/**
 * POST /api/public/registro — confirma el envío después de que el proveedor
 * lo acepta. Un fallo deja el formulario disponible para volver a intentar.
 */
export const handleRegistroPublico = async (req, res) => {
  if (!registroAbierto()) return json(res, 403, REGISTRO_CERRADO);
  if (await betaLlena()) return json(res, 403, BETA_COMPLETA);
  const d = validar(res, esquemaPublico, await readBody(req));
  if (!d) return;
  const ip = ipDe(req);
  // ON2: nada de casillas temporales (antes de gastar un intento)
  if (esMailDescartable(d.email)) return json(res, 400, { ok: false, code: 'mail_descartable', error: MAIL_DESCARTABLE });
  if (!dentroDelLimite(`registro:ip:${prefijoParaLimite(ip)}`, LIMITES_REGISTRO.porIpDia, DIA) || !dentroDelLimite(`registro:mail:${d.email}`, LIMITES_REGISTRO.porMailHora, HORA)) {
    return json(res, 429, MUCHOS);
  }
  // Robots: el campo trampa lleno o Turnstile sin pasar → misma respuesta, sin hacer nada
  if (d.sitio) return json(res, 200, RESPUESTA(d.email));
  if (!(await verificarTurnstile(d.turnstile, ip))) {
    return json(res, 400, { ok: false, code: 'anti_robots', error: 'No pudimos comprobar que sos una persona. Recargá la página y probá de nuevo.' });
  }
  // L4 (decisión de Maxi, 04/10): un mail que ya tiene cuenta se dice en pantalla y se ofrece entrar
  // (Turnstile y los límites de intentos siguen antes de esto)
  if (await tieneLugar(d.email, { contarRegistros: false })) return json(res, 200, YA_TIENE_CUENTA);
  if (d.contrasena) {
    // CV-108: la cuenta queda creada y la app entra con el mail y la contraseña; el mail se confirma adentro
    try {
      const r = await registrarConContrasena(d, ip);
      if (r.yaExiste) return json(res, 200, YA_TIENE_CUENTA_LOGIN);
      if (r.contrasenaInvalida) return json(res, 400, { ok: false, code: 'contrasena', error: 'Elegí otra contraseña: tiene que tener 8 caracteres o más.' });
      return json(res, 200, { ok: true, cuenta: true, codigo_enviado: r.enviado, codigo: { digitos: 6, minutos: REGLAS_CODIGO.minutos, reenviar_en: REGLAS_CODIGO.esperaReenvio } });
    } catch (err) {
      console.error('[registro] no se pudo crear la cuenta:', err.message);
      return json(res, 503, { ok: false, code: 'cuenta_no_creada', error: 'No pudimos crear tu cuenta. Probá de nuevo en un minuto o entrá con Google.' });
    }
  }
  try {
    await registrar(d, ip);
  } catch (err) {
    console.error('[registro] no se pudo mandar el código:', err.message);
    return json(res, 503, { ok: false, code: 'mail_no_enviado', error: 'No pudimos enviarte el código. Probá de nuevo en un minuto o entrá con Google.' });
  }
  json(res, 200, RESPUESTA(d.email));
};

const CODIGO_INVALIDO = `Ese código no sirve. Revisá los 6 números del último mail: vence a los ${REGLAS_CODIGO.minutos} minutos y se puede probar ${REGLAS_CODIGO.intentos} veces. Si no, pedí uno nuevo.`;

/**
 * POST /api/public/registro/codigo { email, codigo } — confirma el mail con
 * el código de 6 números. Si está bien, devuelve el link para entrar (el
 * mismo del botón del mail) y la app entra con él: desde ahí sigue igual que
 * con el link. Vence a los 10 minutos y al quinto error hay que pedir otro.
 */
export const handleCodigo = async (req, res) => {
  if (!registroAbierto()) return json(res, 403, REGISTRO_CERRADO);
  const d = validar(res, z.object({ email: mailPublico, codigo: z.string().trim().max(20) }), await readBody(req));
  if (!d) return;
  if (!dentroDelLimite(`registro:codigo:ip:${ipParaLimite(req)}`, LIMITES_REGISTRO.codigoPorIpHora, HORA)) return json(res, 429, { ok: false, error: 'Probaste muchos códigos seguidos. Esperá un rato.' });
  const codigo = d.codigo.replace(/\D/g, '');
  if (codigo.length !== 6) return json(res, 400, { ok: false, code: 'codigo_formato', error: 'El código tiene 6 números.' });
  const r = await probarCodigo(d.email, codigo);
  if (r.estado === 'ok') {
    // Con el código bueno ya demostró que el mail es suyo: la contraseña de una cuenta adelantada se anula ya
    const link = await linkDeEntradaPara(d.email, `${APP_URL}/login?registro=1`, { comprobado: true });
    return json(res, 200, { ok: true, link });
  }
  // Equivocado, vencido, sin intentos o sin registro pendiente: la MISMA
  // respuesta. Si no, probando un código cualquiera se sabría si un mail ya es
  // cliente (no tiene registro pendiente) o si alguien empezó a registrarse.
  return json(res, 400, { ok: false, code: 'codigo_invalido', error: CODIGO_INVALIDO });
};

/**
 * POST /api/public/registro/reenviar { email } — manda un código nuevo (y un
 * link nuevo). Con espera entre uno y otro y un tope por hora. Responde
 * siempre lo mismo, haya o no un registro con ese mail (no se puede averiguar
 * quién se registró); la espera es por mail, exista o no.
 */
export const handleReenviar = async (req, res) => {
  if (!registroAbierto()) return json(res, 403, REGISTRO_CERRADO);
  const d = validar(res, z.object({ email: mailPublico }), await readBody(req));
  if (!d) return;
  if (!dentroDelLimite(`registro:reenviar:ip:${ipParaLimite(req)}`, LIMITES_REGISTRO.reenvioPorIpHora, HORA)) return json(res, 429, { ok: false, error: 'Pediste muchos códigos seguidos. Esperá un rato.' });
  if (!dentroDelLimite(`registro:reenviar:espera:${d.email}`, 1, REGLAS_CODIGO.esperaReenvio * 1000)) {
    return json(res, 429, { ok: false, code: 'codigo_espera', error: 'Esperá un minuto antes de pedir otro código.', reenviar_en: REGLAS_CODIGO.esperaReenvio });
  }
  if (!dentroDelLimite(`registro:reenviar:hora:${d.email}`, REGLAS_CODIGO.porHora, HORA)) return json(res, 429, { ok: false, error: 'Pediste muchos códigos para este mail. Probá en una hora o usá el botón del último mail.' });
  enSegundoPlano(
    (async () => {
      const registro = await registroPendienteDe(d.email);
      if (!registro || esperaParaReenviar(registro) > 0) return;
      await mandarCodigo(registro);
    })(),
  );
  json(res, 200, { ok: true, mensaje: `Si ${d.email} tiene un registro pendiente, te llega un código nuevo en un minuto.`, reenviar_en: REGLAS_CODIGO.esperaReenvio });
};

/** Solo pruebas: espera a que se terminen los registros pedidos. */
export const esperarRegistros = () => Promise.all([...enCurso]);

/**
 * GET /api/registro/pendiente — para quien entró (Firebase) sin empresa: si
 * dejó sus datos en /registro, se le devuelven para no volver a escribirlos.
 */
export const handleRegistroPendiente = async (_req, res, _params, _url, persona) => {
  const verificado = !!persona.email && persona.email_verified === true;
  // CV-108: sin el mail confirmado, solo el registro de su propia cuenta (mail y contraseña)
  const propio = !verificado && persona.email ? await registroPendienteDe(persona.email).then((r) => (r?.firebase_uid && r.firebase_uid === persona.uid ? r : null)) : null;
  const [pendiente, exEquipo] = verificado ? await Promise.all([registroPendienteDe(persona.email), sacadoDeUnEquipo(persona.email)]) : [propio, null];
  json(res, 200, {
    ok: true,
    email: persona.email ?? null,
    verificado: persona.email_verified === true,
    // CV-108: puede armar su empresa (con Google o el mail confirmado, o con la cuenta que creó nuestro registro)
    puede_crear: verificado || !!propio,
    nombre_sugerido: persona.name ?? null,
    dias_prueba: DIAS_PRUEBA,
    // 06/10: con la beta abierta no hay prueba de 14 días (entra con todo abierto mientras dure)
    beta: await betaAbierta().catch(() => false),
    registro_abierto: registroAbierto() && !(await betaLlena()),
    beta_completa: await betaLlena(),
    modo: modoRegistro(),
    pendiente: pendiente ? { nombre: pendiente.nombre, telefono: pendiente.telefono, negocio: pendiente.negocio, plantilla: pendiente.plantilla, tipo_negocio: pendiente.tipo_negocio ?? null } : null,
    // CV-44: si lo sacaron de un equipo, la pantalla dice eso (y no "todavía damos de alta a mano")
    ex_equipo: exEquipo,
  });
};

/**
 * CV-44: el último equipo del que sacaron a esta persona (con su mail
 * verificado), o null. Sirve para decirle "Ya no formás parte del equipo de
 * X" en vez de la pantalla de registro.
 */
async function sacadoDeUnEquipo(email) {
  const { data } = await supabase
    .from('team_members')
    .select('deleted_at, workspace:workspaces(name, commercial_name)')
    .eq('email', String(email).toLowerCase())
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data?.workspace) return null;
  return { empresa: data.workspace.commercial_name || data.workspace.name, cuando: data.deleted_at };
}

/** POST /api/registro/completar — crea la empresa de quien entró sin tener una. */
export const handleCompletarRegistro = async (req, res, _params, _url, persona) => {
  if (!registroAbierto()) return json(res, 403, REGISTRO_CERRADO);
  if (await betaLlena()) return json(res, 403, BETA_COMPLETA);
  // CV-108: tu nombre y el del negocio se pueden dejar para después (el tipo de negocio, no)
  const d0 = validar(res, z.object({ ...datosDelNegocio, nombre: nombreDeAfuera().nullish(), negocio: nombreDeAfuera().nullish() }), await readBody(req));
  if (!d0) return;
  const ip = ipDe(req);
  if (!dentroDelLimite(`registro:completar:${prefijoParaLimite(ip)}`, 5, DIA)) return json(res, 429, { ok: false, error: 'Hubo muchos registros seguidos desde acá. Esperá un rato y probá de nuevo.' });
  const pendiente = persona.email ? await registroPendienteDe(persona.email) : null;
  try {
    const empresa = await completarRegistro({ persona, datos: d0, ip, origen: pendiente ? 'mail' : 'google' });
    const d = { ...d0, nombre: empresa.persona, negocio: empresa.nombre };
    const email = String(persona.email).toLowerCase();
    if (empresa.alta === 'esperando') {
      // CV-68 (modo beta): a Halyon le llega el aviso (y el mail) para habilitarla; a la persona, que la recibimos
      enSegundoPlano(
        avisarAlSuperAdmin({
          tipo: 'alta',
          titulo: `Alta para habilitar: ${d.negocio}`,
          cuerpo: `${d.nombre} (${email}) · ${d.plantilla}${d.pais ? ` · ${d.pais}` : ''}${d.ciudad ? `, ${d.ciudad}` : ''}. Entrá a Super Admin → Pedidos y tocá Habilitar.`,
          link: '/super/pedidos?ver=altas',
        }),
      );
      // CV-78: con su plantilla propia (antes, la de avisos del equipo). La bienvenida sale al habilitarla.
      if (mailDelSistemaListo()) enSegundoPlano(mandarPlantilla('alta_recibida', { nombre: d.nombre, negocio: d.negocio, diasPrueba: DIAS_PRUEBA, link: `${APP_URL}/login` }, { to: email }));
    } else if (mailDelSistemaListo() && empresa.verificado) {
      // ON3: el mail de bienvenida (si los mails del sistema están listos; nunca frena el alta).
      // CV-108: sin el mail confirmado, sale cuando lo confirma (no se le escribe a un mail que no es suyo)
      enSegundoPlano(mandarPlantilla('bienvenida', { nombre: d.nombre, negocio: d.negocio, diasPrueba: DIAS_PRUEBA, beta: !!empresa.beta, link: `${APP_URL}/crm/hoy` }, { to: email }));
    }
    json(res, 201, { ok: true, empresa });
  } catch (err) {
    if (err instanceof RegistroRechazado) return json(res, err.status, { ok: false, code: err.code, error: err.message });
    throw err;
  }
};

/**
 * POST /api/registro/verificar { codigo } (CV-108) — confirma el mail ya
 * adentro, con el código de 6 números que le llegó al registrarse. Con el
 * código bueno, la cuenta de login queda con el mail verificado (la app pide
 * un token nuevo) y recién ahí puede conectar canales, invitar gente o pagar.
 */
export const handleVerificarMail = async (req, res, _params, _url, persona) => {
  if (persona.email_verified === true) return json(res, 200, { ok: true, verificado: true });
  const d = validar(res, z.object({ codigo: z.string().trim().max(20) }), await readBody(req));
  if (!d) return;
  if (!dentroDelLimite(`registro:verificar:ip:${ipParaLimite(req)}`, LIMITES_REGISTRO.codigoPorIpHora, HORA) || !dentroDelLimite(`registro:verificar:cuenta:${persona.uid}`, LIMITES_REGISTRO.codigoPorIpHora, HORA)) {
    return json(res, 429, { ok: false, error: 'Probaste muchos códigos seguidos. Esperá un rato.' });
  }
  const codigo = d.codigo.replace(/\D/g, '');
  if (codigo.length !== 6) return json(res, 400, { ok: false, code: 'codigo_formato', error: 'El código tiene 6 números.' });
  const r = await probarCodigoDeCuenta(persona.uid, String(persona.email ?? '').toLowerCase(), codigo);
  if (r.estado !== 'ok') return json(res, 400, { ok: false, code: 'codigo_invalido', error: CODIGO_INVALIDO });
  // 14/10: primero se saca la marca de "cuenta sin verificar" (quien confirma acá sabe la contraseña: no la pierde)
  await olvidarMarca(persona.uid);
  await getAuth().updateUser(persona.uid, { emailVerified: true });
  // Con el mail confirmado se vuelve a mirar a qué empresas entra (por ejemplo, una invitación a su mail)
  invalidateWsCache(persona.uid);
  if (mailDelSistemaListo()) {
    const email = String(persona.email).toLowerCase();
    enSegundoPlano(
      bienvenidasAlConfirmar(persona.uid).then((listas) =>
        Promise.all(listas.map((w) => mandarPlantilla('bienvenida', { nombre: w.nombre, negocio: w.negocio, diasPrueba: DIAS_PRUEBA, beta: w.beta, link: `${APP_URL}/crm/hoy` }, { to: email }))),
      ),
    );
  }
  json(res, 200, { ok: true, verificado: true });
};

/**
 * POST /api/registro/verificar/reenviar (CV-108) — un código nuevo al mail de
 * la cuenta, con la misma espera y el mismo tope por hora del registro.
 */
export const handleReenviarCodigoCuenta = async (req, res, _params, _url, persona) => {
  if (persona.email_verified === true) return json(res, 200, { ok: true, verificado: true });
  if (!dentroDelLimite(`registro:reenviar:ip:${ipParaLimite(req)}`, LIMITES_REGISTRO.reenvioPorIpHora, HORA)) return json(res, 429, { ok: false, error: 'Pediste muchos códigos seguidos. Esperá un rato.' });
  const registro = await registroDeCuenta(persona.uid);
  if (!registro) {
    return json(res, 404, { ok: false, code: 'sin_registro', error: 'No encontramos tu alta para mandarte un código. Salí y entrá con "¿Olvidaste tu contraseña?": con el link del mail tu cuenta queda confirmada.' });
  }
  const espera = esperaParaReenviar(registro);
  if (espera > 0 || !dentroDelLimite(`registro:reenviar:espera:cuenta:${persona.uid}`, 1, REGLAS_CODIGO.esperaReenvio * 1000)) {
    return json(res, 429, { ok: false, code: 'codigo_espera', error: 'Esperá un minuto antes de pedir otro código.', reenviar_en: espera || REGLAS_CODIGO.esperaReenvio });
  }
  if (!dentroDelLimite(`registro:reenviar:hora:cuenta:${persona.uid}`, REGLAS_CODIGO.porHora, HORA)) return json(res, 429, { ok: false, error: 'Pediste muchos códigos para este mail. Probá en una hora.' });
  try {
    await mandarCodigo(registro);
  } catch (err) {
    console.error('[registro] no se pudo reenviar el código:', err.message);
    return json(res, 503, { ok: false, code: 'mail_no_enviado', error: 'No pudimos mandarte el código. Probá de nuevo en un minuto.' });
  }
  json(res, 200, { ok: true, minutos: REGLAS_CODIGO.minutos, reenviar_en: REGLAS_CODIGO.esperaReenvio });
};

/** GET /api/public/registro — si el registro por cuenta propia está abierto (para que la app no muestre un formulario que no anda). */
export const handleEstadoDelRegistro = async (_req, res) => {
  const llena = await betaLlena();
  json(res, 200, { ok: true, abierto: registroAbierto() && !llena, modo: modoRegistro(), beta: await betaAbierta().catch(() => false), beta_completa: llena });
};

/**
 * GET /api/public/registro/direccion?nombre=…|direccion=… (CV-68): la
 * dirección de la página que le tocaría (o la que pidió) y si está libre.
 */
export const handleDireccionLibre = async (req, res, _params, url) => {
  const ip = ipParaLimite(req);
  if (!dentroDelLimite(`registro:direccion:${ip}`, 120, HORA)) return json(res, 429, MUCHOS);
  const pedida = url.searchParams.get('direccion');
  const nombre = url.searchParams.get('nombre');
  if (pedida) {
    const r = await revisarDireccion(pedida.trim().toLowerCase());
    return json(res, 200, r.error ? { ok: true, libre: false, direccion: pedida.trim().toLowerCase(), error: r.error } : { ok: true, libre: true, direccion: r.slug, dominio: DOMINIO_PAGINAS });
  }
  if (!nombre?.trim()) return json(res, 400, { ok: false, error: 'Falta el nombre del negocio.' });
  const direccion = await slugLibre(direccionDe(nombre));
  json(res, 200, { ok: true, libre: true, direccion, dominio: DOMINIO_PAGINAS });
};

/**
 * GET /api/public/registro/vista?plantilla=&vende=&tipo= — CV-135: lo que se
 * arma con el rubro elegido, para mostrarlo en el alta mientras elige: el
 * embudo, lo que se guarda de cada cliente y la sección de entregas (o, en
 * turnos y clases, la agenda y la página). Sale de las mismas plantillas que
 * usa crearEmpresa.
 */
export const handleVistaDelAlta = async (_req, res, _params, url) => {
  const plantilla = url.searchParams.get('plantilla');
  if (!IDS_PLANTILLAS.includes(plantilla)) return json(res, 400, { ok: false, error: 'Rubro desconocido' });
  const p = PLANTILLAS[plantilla];
  res.setHeader('Cache-Control', 'public, max-age=600');
  if (p.turnos) {
    const clases = url.searchParams.get('tipo') === 'clases';
    return json(res, 200, { ok: true, vista: { tipo: clases ? 'clases' : 'turnos', dominio: DOMINIO_PAGINAS } });
  }
  const pedidos = plantilla === 'ventas' && url.searchParams.get('vende') === 'productos';
  // CV-170: el comercio arranca con Pedidos (sus estados, sin "Cancelado")
  const etapasSeccion = pedidos ? ESTADOS.filter((e) => e.id !== 'cancelado' && e.id !== 'en_camino') : p.proyectos.etapas;
  json(res, 200, {
    ok: true,
    vista: {
      tipo: 'ventas',
      nombre_embudo: p.textos.embudo,
      embudo: (embudoInicial([plantilla]) ?? []).map((e) => ({ nombre: e.nombre, tipo: e.tipo })),
      datos: [...p.campos.map((c) => c.nombre), ...(p.necesidades.length ? ['Qué busca'] : [])],
      seccion: { nombre: pedidos ? 'Pedidos' : p.textos.proyectos, etapas: etapasSeccion.filter((e) => e.id !== 'pausada').map((e) => e.nombre) },
    },
  });
};

export const rutasPublicas = [
  ['GET', '/api/public/registro', handleEstadoDelRegistro],
  ['GET', '/api/public/registro/vista', handleVistaDelAlta],
  ['GET', '/api/public/registro/direccion', handleDireccionLibre],
  ['POST', '/api/public/registro', handleRegistroPublico],
  ['POST', '/api/public/registro/codigo', handleCodigo],
  ['POST', '/api/public/registro/reenviar', handleReenviar],
];

/** Con login de Firebase pero sin empresa todavía. */
export const rutasSoloLogin = [
  ['GET', '/api/registro/pendiente', handleRegistroPendiente],
  ['POST', '/api/registro/completar', handleCompletarRegistro],
  // CV-108: confirmar el mail ya adentro (con o sin empresa)
  ['POST', '/api/registro/verificar', handleVerificarMail],
  ['POST', '/api/registro/verificar/reenviar', handleReenviarCodigoCuenta],
];
