// Registro propio (Bloque 8, 2.8 / A6): que un cliente se dé de alta solo.
//
// Dos caminos que terminan en el mismo lugar:
//  - Con mail: deja sus datos en /registro → queda un registro `pendiente` y
//    le llega el link para entrar (así confirma el mail). Al abrirlo entra
//    con Firebase sin empresa, y la app le muestra "Completá tu registro" con
//    los datos ya cargados.
//  - Con Google: entra con Google (mail verificado por Google) sin empresa y
//    la app le pide los datos ahí mismo.
// `completarRegistro` crea la empresa con la plantilla del rubro, la persona
// como dueña, el primer ingreso pendiente y la prueba de 14 días (services/prueba.js).
import { MARCA } from '../config.js';
import { createHash, randomInt } from 'node:crypto';
import { supabase } from '../db.js';
import { invalidateWsCache, lugaresDe } from '../auth.js';
import { auditar } from './auditoria.js';
import { crearEmpresa, revisarDireccion, slugDe } from './empresas.js';
import { betaAbierta, configConBeta, configConPrueba, DIAS_PRUEBA } from './prueba.js';
import { IDS_PLANTILLAS } from './plantillas.js';
import { sinComodines } from '../lib/validar.js';
import { esMailDescartable, MAIL_DESCARTABLE } from '../lib/mails-descartables.js';

const CAMPOS = 'id, email, nombre, telefono, negocio, plantilla, tipo_negocio, origen, estado, workspace_id, created_at, completado_at, codigo_enviado_at, codigo_envios, firebase_uid';
const DIAS_VALIDO = 14;

/**
 * ¿Está abierto el registro por cuenta propia? En producción hay que abrirlo a
 * propósito (REGISTRO_PROPIO=abierto): publicar el código no le abre la puerta
 * a cualquiera antes de que estén definidos el plan gratis, los términos y el
 * "no soy un robot". En local y en las pruebas está siempre abierto.
 */
/**
 * En producción el registro abre solo con REGISTRO_PROPIO=abierto **y** la clave
 * de Turnstile: sin el "no soy un robot", abrirlo dejaría entrar a cualquier robot
 * (pasada final de la etapa 5). En local y en las pruebas está abierto.
 */
let avisadoSinTurnstile = false;
/**
 * CV-68: cómo está el registro. 'cerrado' (hoy en producción), 'abierto'
 * (cualquiera entra y usa) o 'aprobacion' (modo beta: cualquiera se anota,
 * pero la empresa queda esperando hasta que Halyon la habilita desde Super
 * Admin, y recién ahí arranca la prueba). En local está abierto, salvo
 * REGISTRO_PROPIO=aprobacion para probar ese modo.
 */
export const modoRegistro = (env = process.env) => {
  const pedido = env.REGISTRO_PROPIO === 'aprobacion' ? 'aprobacion' : env.REGISTRO_PROPIO === 'abierto' ? 'abierto' : null;
  if (env.NODE_ENV !== 'production') return pedido ?? 'abierto';
  if (!pedido) return 'cerrado';
  if (env.TURNSTILE_SECRET_KEY) return pedido;
  if (!avisadoSinTurnstile) {
    avisadoSinTurnstile = true;
    console.warn(`[registro] REGISTRO_PROPIO=${pedido} pero falta TURNSTILE_SECRET_KEY: el registro sigue cerrado hasta cargarla`);
  }
  return 'cerrado';
};

export const registroAbierto = (env = process.env) => modoRegistro(env) !== 'cerrado';

export const REGISTRO_CERRADO = { ok: false, code: 'registro_cerrado', error: 'El registro todavía no está abierto. Escribinos y te damos de alta.' };

/** El último registro pendiente de ese mail (de los últimos 14 días), o null. */
export async function registroPendienteDe(email) {
  const { data, error } = await supabase
    .from('registros')
    .select(CAMPOS)
    .ilike('email', sinComodines(String(email ?? '').toLowerCase()))
    .eq('estado', 'pendiente')
    .gte('created_at', new Date(Date.now() - DIAS_VALIDO * 86_400_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

/** Guarda lo que dejó en el formulario público (antes de confirmar el mail). */
export async function crearRegistroPendiente({ email, nombre = null, telefono = null, negocio = null, plantilla = null, tipoNegocio = null, ip = null, firebaseUid = null }) {
  // CV-68: el alta nueva arranca con el mail solo; lo demás llega en los pasos siguientes
  // CV-108: con mail y contraseña, la cuenta de login que creó la API queda unida al registro
  const { data, error } = await supabase
    .from('registros')
    .insert({ email: email.toLowerCase(), nombre, telefono, negocio, plantilla, tipo_negocio: plantilla === 'turnos' ? (tipoNegocio ?? 'servicios') : null, origen: 'mail', estado: 'pendiente', ip, acepto_terminos_at: new Date().toISOString(), ...(firebaseUid ? { firebase_uid: firebaseUid } : {}) })
    .select(CAMPOS)
    .single();
  if (error) throw error;
  return data;
}

/** CV-108: une la cuenta de login que creó la API a un registro pendiente que ya estaba (volvió a registrarse). */
export async function unirCuentaAlRegistro(id, uid) {
  const { data, error } = await supabase.from('registros').update({ firebase_uid: uid }).eq('id', id).select(CAMPOS).single();
  if (error) throw error;
  return data;
}

/**
 * CV-108: las empresas de esta persona que esperaban que confirme el mail para
 * mandarle la bienvenida (las marca como mandadas y las devuelve con el plan).
 */
export async function bienvenidasAlConfirmar(uid) {
  const { data: lugares } = await supabase.from('team_members').select('workspace_id, name').eq('firebase_uid', uid).eq('role', 'owner').is('deleted_at', null);
  const ids = (lugares ?? []).map((l) => l.workspace_id);
  if (!ids.length) return [];
  const { data: ws } = await supabase.from('workspaces').select('id, name, commercial_name, config').in('id', ids);
  const listas = [];
  for (const w of ws ?? []) {
    if (w.config?.registro?.bienvenida !== 'al_confirmar') continue;
    const config = { ...w.config, registro: { ...w.config.registro, bienvenida: 'mandada' } };
    await supabase.from('workspaces').update({ config }).eq('id', w.id);
    listas.push({ id: w.id, negocio: w.commercial_name || w.name, nombre: lugares.find((l) => l.workspace_id === w.id)?.name ?? null, beta: w.config?.plan?.id === 'beta' });
  }
  return listas;
}

export class RegistroRechazado extends Error {
  constructor(code, mensaje, status = 409) {
    super(mensaje);
    this.code = code;
    this.status = status;
  }
}

/**
 * Crea la empresa de quien se registró. `persona`: el token de Firebase
 * (uid, email, email_verified, name). `datos`: nombre, telefono, negocio,
 * plantilla. Tira RegistroRechazado si ya tiene empresa o repite el negocio.
 */
export async function completarRegistro({ persona, datos, ip = null, origen = 'google' }) {
  if (!persona?.email) throw new RegistroRechazado('mail_sin_verificar', 'Para crear tu empresa necesitamos tu mail. Entrá con Google o registrate con tu mail y una contraseña.', 403);
  if (!IDS_PLANTILLAS.includes(datos.plantilla)) throw new RegistroRechazado('rubro', 'Elegí un rubro válido.', 400);
  const email = String(persona.email).toLowerCase();
  const verificado = persona.email_verified === true;
  // ON2: tampoco con Google (o un link) se crea una empresa con un mail descartable
  if (esMailDescartable(email)) throw new RegistroRechazado('mail_descartable', MAIL_DESCARTABLE, 400);
  const pendiente = await registroPendienteDe(email);
  // CV-108: con el mail todavía sin confirmar, solo la cuenta que creó nuestro registro (pasó el
  // "no soy un robot", los límites y el control de mails descartables). Una cuenta hecha por fuera
  // (Firebase deja crear una con cualquier mail) no arma empresas a nombre de un mail ajeno.
  if (!verificado && (!pendiente?.firebase_uid || pendiente.firebase_uid !== persona.uid)) {
    throw new RegistroRechazado('mail_sin_verificar', 'Para crear tu empresa necesitamos tu mail confirmado. Entrá con Google o registrate con tu mail y una contraseña.', 403);
  }

  // CV-108: el nombre y el negocio se pueden dejar para después (el tipo de negocio no)
  const nombre = datos.nombre?.trim() || pendiente?.nombre || persona.name?.trim() || nombreDelMail(email);
  const negocio = datos.negocio?.trim() || pendiente?.negocio || `Negocio de ${nombre.split(' ')[0]}`;
  datos = { ...datos, nombre, negocio };

  // Ya está en un equipo (activo o con invitación pendiente que se acepta acá): no se crea otra empresa.
  // CV-108: las invitaciones se aceptan solo con el mail verificado (si no, cualquiera tomaría la de otro).
  const lugares = await lugaresDe(persona.uid, email, verificado);
  if (lugares.some((m) => m.status !== 'inactivo')) throw new RegistroRechazado('ya_tenes_empresa', `Tu mail ya tiene una empresa en ${MARCA.nombre}. Entrá con ese mail y la vas a ver.`);

  // El mismo negocio, con el mismo mail, no se registra dos veces
  const { data: previos } = await supabase.from('registros').select('negocio, workspace_id').ilike('email', sinComodines(email)).eq('estado', 'completado');
  const repetido = (previos ?? []).find((r) => r.workspace_id && slugDe(r.negocio) === slugDe(datos.negocio));
  if (repetido) {
    const { data: w } = await supabase.from('workspaces').select('id').eq('id', repetido.workspace_id).is('archivada_at', null).maybeSingle();
    if (w) throw new RegistroRechazado('empresa_repetida', `"${datos.negocio}" ya está registrado con tu mail. Entrá con ese mail para verlo, o escribinos si necesitás ayuda.`);
  }

  // T1 (Bloque 15): el tipo de negocio de turnos se elige acá y queda fijo (lo cambia Halyon)
  const tipo = datos.plantilla === 'turnos' ? (datos.tipo_negocio ?? pendiente?.tipo_negocio ?? 'servicios') : null;
  // CV-68: la dirección de su página (si eligió una, se revisa que siga libre)
  let direccion = null;
  if (datos.direccion) {
    const r = await revisarDireccion(datos.direccion);
    if (r.error) throw new RegistroRechazado('direccion', r.error, r.status);
    direccion = r.slug;
  }
  // CV-68: lo que contestó en "Cómo trabajás" y "Dónde estás"
  const respuestas = Object.fromEntries(Object.entries({ rubro: datos.rubro, vende: datos.vende, que_hace: datos.que_hace, equipo: datos.equipo, canales: datos.canales, objetivo: datos.objetivo, pais: datos.pais, ciudad: datos.ciudad }).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)));
  const conAprobacion = modoRegistro() === 'aprobacion';
  // 06/10 (Maxi): mientras la beta esté abierta, la empresa recibe el plan Beta (todo abierto, sin vencimiento)
  // y entra directo; cerrada la beta, la prueba de 14 días. Que Halyon la habilite a mano es aparte (modo aprobación).
  const beta = await betaAbierta();
  const armar = beta ? configConBeta : configConPrueba;
  const config = await armar({
    primer_ingreso: 'pendiente',
    negocio: { ...(datos.ciudad ? { ciudad: datos.ciudad } : {}), ...(datos.pais ? { pais: datos.pais } : {}), ...(datos.que_hace ? { descripcion: datos.que_hace } : {}) },
    // CV-108: sin el mail confirmado, la bienvenida por mail espera a que lo confirme (no se le escribe a un mail ajeno)
    registro: { origen, at: new Date().toISOString(), ...(datos.plan ? { plan_elegido: datos.plan } : {}), ...(datos.utm && Object.keys(datos.utm).length ? { utm: datos.utm } : {}), ...(Object.keys(respuestas).length ? { respuestas } : {}), ...(verificado ? {} : { bienvenida: 'al_confirmar' }) },
    // El país pone los feriados de sus turnos (CV-66)
    ...(tipo ? { turnos: { tipo, ...(datos.pais ? { pais: datos.pais } : {}) } } : {}),
    // CV-170 (12/10): un comercio tiene Pedidos (el gestor propio) en lugar de Proyectos
    ...(datos.plantilla === 'ventas' && datos.vende === 'productos'
      ? {
          pedidos: {
            usar: true,
            // CV-170: restauración y comida: con salón, mesas y caja; con envíos, el envío prendido
            ...(datos.pedidos_inicial ? { caja: datos.pedidos_inicial.mesas, entrega: { retiro: true, mesa: datos.pedidos_inicial.mesas, envio: datos.pedidos_inicial.envio } } : {}),
          },
          proyectos: { usar: false },
        }
      : {}),
    // Modo beta: la empresa queda esperando que Halyon la habilite
    ...(conAprobacion ? { alta: { estado: 'esperando', pedida_at: new Date().toISOString() } } : {}),
  });
  const w = await crearEmpresa({ nombre: datos.negocio, plantillas: [datos.plantilla], config, ia: true, direccion });
  const { error } = await supabase.from('team_members').insert({
    workspace_id: w.id,
    email,
    name: datos.nombre,
    telefono: datos.telefono ?? null,
    role: 'owner',
    roles: ['owner'],
    status: 'activo',
    firebase_uid: persona.uid,
    accepted_at: new Date().toISOString(),
  });
  if (error) {
    await supabase.from('workspaces').delete().eq('id', w.id);
    throw error;
  }
  const ahora = new Date().toISOString();
  if (pendiente) {
    await supabase.from('registros').update({ estado: 'completado', workspace_id: w.id, completado_at: ahora, nombre: datos.nombre, telefono: datos.telefono ?? pendiente.telefono, negocio: datos.negocio, plantilla: datos.plantilla, tipo_negocio: tipo, respuestas }).eq('id', pendiente.id);
  } else {
    await supabase.from('registros').insert({ email, nombre: datos.nombre, telefono: datos.telefono ?? null, negocio: datos.negocio, plantilla: datos.plantilla, tipo_negocio: tipo, origen, estado: 'completado', ip, workspace_id: w.id, acepto_terminos_at: ahora, completado_at: ahora, respuestas });
  }
  // Su intento de entrar sin empresa ya no es una solicitud para Halyon
  await supabase.from('pending_signups').delete().eq('firebase_uid', persona.uid);
  invalidateWsCache(persona.uid);
  await auditar({ user: { uid: persona.uid, email }, workspaceId: w.id, accion: 'registro', detalle: { negocio: datos.negocio, plantilla: datos.plantilla, tipo_negocio: tipo, origen, plan: config.plan?.id ?? null, prueba_hasta: config.prueba?.hasta ?? null } });
  return { id: w.id, nombre: w.commercial_name || w.name, prueba_hasta: config.prueba?.hasta ?? null, direccion: w.slug, alta: conAprobacion ? 'esperando' : null, beta: config.plan?.id === 'beta', verificado, persona: datos.nombre };
}

/** "ana.perez@gmail.com" → "Ana Perez" (cuando dejó su nombre para después). */
export function nombreDelMail(email) {
  const antes = String(email ?? '').split('@')[0].replace(/[._\-+0-9]+/g, ' ').trim();
  const lindo = antes.split(/\s+/).filter(Boolean).slice(0, 3).map((p) => p[0].toUpperCase() + p.slice(1).toLowerCase()).join(' ');
  return lindo.length >= 2 ? lindo.slice(0, 60) : 'Sin nombre';
}

/**
 * CV-68: Halyon habilita un alta que estaba esperando (modo beta). La prueba
 * arranca recién ahora (14 días desde hoy). Devuelve la empresa y su dueño
 * (para el mail), o null si no estaba esperando.
 */
export async function habilitarAlta(workspaceId, quien = null, ahora = new Date()) {
  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name, config').eq('id', workspaceId).maybeSingle();
  if (!w || w.config?.alta?.estado !== 'esperando') return null;
  const prueba = w.config?.prueba ? { ...w.config.prueba, desde: ahora.toISOString(), hasta: new Date(ahora.getTime() + DIAS_PRUEBA * 86_400_000).toISOString() } : w.config?.prueba;
  const config = { ...w.config, alta: { ...w.config.alta, estado: 'habilitada', habilitada_at: ahora.toISOString(), ...(quien ? { por: quien } : {}) }, ...(prueba ? { prueba } : {}) };
  const { error } = await supabase.from('workspaces').update({ config }).eq('id', w.id);
  if (error) throw error;
  const { data: dueno } = await supabase.from('team_members').select('email, name, firebase_uid').eq('workspace_id', w.id).eq('role', 'owner').is('deleted_at', null).limit(1).maybeSingle();
  if (dueno?.firebase_uid) invalidateWsCache(dueno.firebase_uid);
  return { id: w.id, nombre: w.commercial_name || w.name, dueno, prueba_hasta: prueba?.hasta ?? null };
}

// ─── Código de 6 números por mail (ON2, Bloque 18 A) ────────────────────────
// Alternativa al link del mail (que a veces se abre en otro navegador o lo
// "abre" el antivirus del correo). Reglas (valores provisorios, se cambian acá):
export const REGLAS_CODIGO = Object.freeze({
  /** Minutos que dura el código. */
  minutos: 10,
  /** Intentos fallidos antes de que el código deje de servir. */
  intentos: 5,
  /** Segundos de espera entre un código y el siguiente. */
  esperaReenvio: 60,
  /** Códigos por mail en una hora (entre el registro y los reenvíos). */
  porHora: 5,
});

/** La huella del código (nunca se guarda el código). */
export const huellaDeCodigo = (email, codigo) => createHash('sha256').update(`registro:${String(email).toLowerCase()}:${String(codigo)}`).digest('hex');

/** Un código nuevo de 6 números (con ceros adelante si toca). */
export const codigoNuevo = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

/**
 * Le da un código nuevo al registro: se guarda su huella, vence en 10
 * minutos y los intentos vuelven a cero. Devuelve el código (para el mail).
 */
export async function guardarCodigo(registro, ahora = new Date()) {
  const codigo = codigoNuevo();
  const { error } = await supabase
    .from('registros')
    .update({
      codigo_hash: huellaDeCodigo(registro.email, codigo),
      codigo_vence_at: new Date(ahora.getTime() + REGLAS_CODIGO.minutos * 60_000).toISOString(),
      codigo_intentos: 0,
      codigo_enviado_at: ahora.toISOString(),
      codigo_envios: (registro.codigo_envios ?? 0) + 1,
    })
    .eq('id', registro.id);
  if (error) throw error;
  return codigo;
}

/** Prueba un código: { estado: ok | incorrecto | sin_intentos | vencido | sin_codigo, restantes }. */
export async function probarCodigo(email, codigo) {
  const limpio = String(codigo ?? '').replace(/\D/g, '');
  const { data, error } = await supabase.rpc('halyon_registro_probar_codigo', { p_email: String(email).toLowerCase(), p_hash: huellaDeCodigo(email, limpio), p_max: REGLAS_CODIGO.intentos });
  if (error) throw error;
  return data ?? { estado: 'sin_codigo', restantes: 0 };
}

/**
 * CV-108: el registro de una cuenta creada con mail y contraseña (pendiente o
 * ya con empresa), el más nuevo. Sirve para confirmar el mail ya adentro.
 */
export async function registroDeCuenta(uid) {
  if (!uid) return null;
  const { data, error } = await supabase.from('registros').select(CAMPOS).eq('firebase_uid', uid).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data ?? null;
}

/** CV-108: prueba el código de la cuenta (adentro, con o sin empresa). Mismo resultado que probarCodigo. */
export async function probarCodigoDeCuenta(uid, email, codigo) {
  const limpio = String(codigo ?? '').replace(/\D/g, '');
  const { data, error } = await supabase.rpc('halyon_registro_probar_codigo_cuenta', { p_uid: uid, p_hash: huellaDeCodigo(email, limpio), p_max: REGLAS_CODIGO.intentos });
  if (error) throw error;
  return data ?? { estado: 'sin_codigo', restantes: 0 };
}

/** Cuántos segundos faltan para poder pedir otro código (0 = ya se puede). */
export function esperaParaReenviar(registro, ahora = new Date()) {
  if (!registro?.codigo_enviado_at) return 0;
  const pasaron = (ahora.getTime() - new Date(registro.codigo_enviado_at).getTime()) / 1000;
  return Math.max(0, Math.ceil(REGLAS_CODIGO.esperaReenvio - pasaron));
}

/** Para Super Admin: los registros, paginados. */
export async function listarRegistros({ estado = null, pagina = 1, porPagina = 25 } = {}) {
  let q = supabase
    .from('registros')
    .select(`${CAMPOS}, workspace:workspaces(id, name, commercial_name, archivada_at)`, { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((pagina - 1) * porPagina, pagina * porPagina - 1);
  if (estado) q = q.eq('estado', estado);
  const { data, count, error } = await q;
  if (error) throw error;
  return { registros: data ?? [], total: count ?? 0 };
}
