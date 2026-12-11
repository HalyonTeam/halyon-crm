import { createHash } from 'node:crypto';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { APP_URL, esSuperAdmin, MARCA, SUPER_ADMIN_EMAILS, SUPER_ADMIN_UID, WORKSPACE_ID } from './config.js';
import { mailDelSistemaListo } from './lib/email.js';
import { supabase } from './db.js';
import { json } from './lib/http.js';
import { olvidarSeguridad, revisarDosPasos } from './services/dos-pasos.js';
import { puedeEntrarA, rolDePlataforma } from './services/soporte-halyon.js';
import { cerrarCanalesDe } from './services/tiempo-real.js';
import { neutralizarAlEntrar } from './lib/cuenta-sin-verificar.js';


// ─── Firebase Admin (verifica los ID tokens del frontend) ────────────────────

export const FIREBASE_SERVICE_ACCOUNT_JSON = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '';

export const FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';
if (FIREBASE_AUTH_EMULATOR_HOST && process.env.NODE_ENV === 'production') {
  // El emulador acepta tokens sin firma: jamás en producción.
  console.error('[auth] FIREBASE_AUTH_EMULATOR_HOST no se puede usar con NODE_ENV=production');
  process.exit(1);
}
if (FIREBASE_AUTH_EMULATOR_HOST) {
  // Login de desarrollo: Firebase Auth Emulator (tokens locales, sin Google real).
  initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID || 'demo-halyon' });
  console.log('[auth] Usando Firebase Auth Emulator en', FIREBASE_AUTH_EMULATOR_HOST);
} else if (FIREBASE_SERVICE_ACCOUNT_JSON) {
  try {
    const credentials = JSON.parse(FIREBASE_SERVICE_ACCOUNT_JSON);
    initializeApp({ credential: cert(credentials) });
    console.log('[auth] Firebase Admin inicializado para project:', credentials.project_id);
  } catch (err) {
    console.error('[auth] FIREBASE_SERVICE_ACCOUNT_JSON inválido:', err.message);
  }
} else {
  console.warn('[auth] FIREBASE_SERVICE_ACCOUNT_JSON no seteado — todas las requests con Bearer fallarán');
}



/** Mail a medias para los logs: "ma***@gmail.com". */
export const ocultarMail = (e) => (e ? String(e).replace(/^(.{0,2})[^@]*(@.*)$/, '$1***$2') : 'sin mail');

// Cache en memoria: "uid|empresa pedida" → { workspaceId, role, primaryModule, expiresAt }
export const _wsCache = new Map();

const UUID_EMPRESA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAMPOS_MIEMBRO = 'id, workspace_id, role, status, name, email, created_at, rol_personalizado';

/**
 * Acepta las invitaciones pendientes con el mail (verificado) de la persona y
 * la vincula en cada empresa. Una persona puede estar en varias (P5): una
 * invitación nueva se suma a las que ya tenía.
 */
export async function acceptInvitationByEmail(uid, email) {
  if (!email) return [];
  const { data: invitaciones } = await supabase
    .from('team_members')
    .select('id')
    .eq('email', email.toLowerCase())
    .is('firebase_uid', null)
    .is('deleted_at', null)
    .neq('status', 'inactivo')
    .order('invited_at', { ascending: true })
    .limit(20);
  if (!invitaciones?.length) return [];
  const { data: vinculadas, error } = await supabase
    .from('team_members')
    .update({ firebase_uid: uid, status: 'activo', accepted_at: new Date().toISOString() })
    .in('id', invitaciones.map((i) => i.id))
    .is('firebase_uid', null)
    .select(CAMPOS_MIEMBRO);
  if (error) return [];
  for (const m of vinculadas ?? []) console.log(`[auth] invitación aceptada: ${ocultarMail(email)} → workspace ${m.workspace_id}`);
  // Auditoría 05/10 (alto 2): con lugares nuevos, el segundo factor se vuelve a calcular (no vale el del minuto anterior)
  if (vinculadas?.length) olvidarSeguridad(email);
  return vinculadas ?? [];
}

/**
 * CV-146: una persona que ya tenía cuenta y la vuelven a invitar (por ejemplo,
 * la sacaron y la invitan otra vez) queda con su cuenta unida pero "pendiente",
 * y acceptInvitationByEmail no la ve (busca las que no tienen cuenta). Si entra
 * con esa misma cuenta, la invitación queda aceptada.
 */
export async function activarReinvitaciones(uid) {
  if (!uid) return [];
  const { data, error } = await supabase
    .from('team_members')
    .update({ status: 'activo', accepted_at: new Date().toISOString() })
    .eq('firebase_uid', uid)
    .eq('status', 'pendiente')
    .is('deleted_at', null)
    .select('id, workspace_id');
  if (error) return [];
  for (const m of data ?? []) console.log(`[auth] invitación aceptada de nuevo → workspace ${m.workspace_id}`);
  return data ?? [];
}

/**
 * Todos los lugares de la persona en equipos (activos o no), aceptando antes
 * las invitaciones pendientes. El Super Admin también se encuentra por su mail.
 */
/**
 * Cuentas unidas por mail (login nuevo, 30/09): si la persona entra con otra
 * cuenta de Firebase pero con el MISMO mail verificado (por ejemplo, antes
 * entraba con el link y la cuenta se volvió a crear, o Firebase la separó), es
 * la misma persona del equipo: sus lugares pasan a la cuenta nueva (queda
 * guardado el uid nuevo) en vez de quedar sin empresa o duplicarse.
 */
export async function unirPorMail(uid, email) {
  if (!uid || !email) return [];
  const { data: ajenos } = await supabase
    .from('team_members')
    .select('id, firebase_uid')
    .eq('email', String(email).toLowerCase())
    .not('firebase_uid', 'is', null)
    .neq('firebase_uid', uid)
    .is('deleted_at', null)
    .limit(50);
  if (!ajenos?.length) return [];
  const { data: unidos, error } = await supabase
    .from('team_members')
    .update({ firebase_uid: uid })
    .in('id', ajenos.map((m) => m.id))
    .select('id, workspace_id');
  if (error) {
    console.warn('[auth] no se pudo unir la cuenta por mail:', error.message);
    return [];
  }
  for (const viejo of new Set(ajenos.map((m) => m.firebase_uid))) invalidateWsCache(viejo);
  console.log(`[auth] ${ocultarMail(email)}: ${unidos?.length ?? 0} lugar(es) pasaron a su cuenta nueva`);
  return unidos ?? [];
}

export async function lugaresDe(uid, email = null, emailVerified = false) {
  if (emailVerified) {
    await acceptInvitationByEmail(uid, email);
    await unirPorMail(uid, email);
  }
  await activarReinvitaciones(uid);
  const { data: propios } = await supabase
    .from('team_members')
    .select(CAMPOS_MIEMBRO)
    .eq('firebase_uid', uid)
    .is('deleted_at', null)
    .order('created_at', { ascending: true });
  let lugares = propios ?? [];
  // El Super Admin entra aunque sea con otra cuenta (otro medio de login con
  // su mismo mail verificado): se usa su lugar en el equipo, buscado por mail.
  if (!lugares.length && esSuperAdmin({ uid, email, email_verified: emailVerified })) {
    const { data } = await supabase
      .from('team_members')
      .select(CAMPOS_MIEMBRO)
      .eq('email', String(email).toLowerCase())
      .is('deleted_at', null)
      .order('created_at', { ascending: true });
    lugares = data ?? [];
  }
  return lugares;
}

/**
 * La empresa con la que trabaja la persona en este pedido. `pedida` viene del
 * encabezado X-Halyon-Empresa (la que eligió en la app); si no viene, la
 * primera. Si pide una de la que no es parte, se rechaza (P5).
 */
export async function resolveWorkspace(uid, email = null, emailVerified = false, pedida = null) {
  const now = Date.now();
  const clave = `${uid}|${pedida ?? ''}`;
  const cached = _wsCache.get(clave);
  if (cached && cached.expiresAt > now) return cached;

  if (pedida && !UUID_EMPRESA.test(pedida)) throw new Error('empresa_no_permitida');
  const lugares = await lugaresDe(uid, email, emailVerified);
  const superAdmin = esSuperAdmin({ uid, email, email_verified: emailVerified });

  // S01: NO fallback silencioso a admin del WORKSPACE_ID env. Si el uid
  // de Firebase no está registrado en team_members (o está inactivo), se
  // rechaza el acceso. Esto previene que cualquier cuenta de Google que
  // pase el login de Firebase entre como admin al workspace de producción.
  if (!lugares.length) {
    throw new Error('user_not_registered');
  }
  const activos = lugares.filter((m) => m.status !== 'inactivo');
  const member = pedida ? lugares.find((m) => m.workspace_id === pedida) : (activos[0] ?? lugares[0]);
  if (!member) throw new Error('empresa_no_permitida');
  if (member.status === 'inactivo') {
    throw new Error('user_inactive');
  }

  const workspaceId = member.workspace_id;

  // Cargar primary_module y flags de licenciamiento del workspace para no consultarlo en cada request
  const { data: ws } = await supabase
    .from('workspaces')
    .select('primary_module, sales_enabled, appointments_enabled, reservations_enabled, ai_features_enabled, plantillas, suspendida_at, demo:config->demo, alta:config->alta')
    .eq('id', workspaceId)
    .maybeSingle();

  if (ws?.suspendida_at && !superAdmin) {
    throw new Error('workspace_suspended');
  }
  // CV-68 (modo beta): la empresa se anotó y espera que Halyon la habilite
  if (ws?.alta?.estado === 'esperando' && !superAdmin) {
    throw new Error('alta_esperando');
  }

  const result = {
    workspaceId,
    memberId: member.id,
    memberName: member.name || member.email,
    plantillas: ws?.plantillas ?? ['ventas'],
    role: member.role || 'viewer',
    // Rol propio con nombre (FB-G4): sus accesos por sección salen de la config de la empresa
    rolPersonalizado: member.rol_personalizado ?? null,
    primaryModule: ws?.primary_module ?? 'sales',
    salesEnabled: ws?.sales_enabled ?? true,
    appointmentsEnabled: ws?.appointments_enabled ?? false,
    reservationsEnabled: ws?.reservations_enabled ?? false,
    aiFeaturesEnabled: ws?.ai_features_enabled ?? false,
    demo: ws?.demo === true,
    expiresAt: now + 5 * 60 * 1000,
  };
  _wsCache.set(clave, result);
  return result;
}


// Auditoría del 03/10 (punto 3): además de la firma y el vencimiento, se revisa
// que la sesión no esté revocada (cambio de contraseña, "cerrar sesión en todos
// lados", cuenta deshabilitada). Firebase lo dice en tokensValidAfterTime: un
// token emitido antes de esa hora ya no vale. Para no pedírselo a Firebase en
// cada pedido, se guarda 5 minutos por persona.
const REVISAR_REVOCACION_MS = 5 * 60_000;
const _revocacion = new Map(); // uid → { desde (segundos), deshabilitada, vence }

// ─── Cerrar sesión también en el servidor (pedido de Maxi, 10/10) ───────────
// El pase de Firebase vale hasta una hora aunque la persona salga: al cerrar
// sesión, la app avisa y su huella queda anotada como cerrada hasta que vence
// (en memoria, y en la base para que sobreviva a un reinicio de la API).
const _cerradas = new Map(); // huella del pase → vence (ms)
const huellaDe = (token) => createHash('sha256').update(String(token)).digest('hex');
let _cargaCerradas = null;
function cargarCerradas() {
  _cargaCerradas ??= supabase
    .from('sesiones_cerradas')
    .select('huella, vence')
    .gt('vence', new Date().toISOString())
    .limit(10_000)
    .then(({ data, error }) => {
      if (error) console.warn('[auth] sesiones cerradas:', error.message);
      for (const f of data ?? []) _cerradas.set(f.huella, Date.parse(f.vence));
    })
    .catch(() => {});
  return _cargaCerradas;
}

/** Anota el pase como cerrado hasta que vence (exp en segundos, del token verificado). */
export async function cerrarPase(token, exp) {
  const vence = (Number(exp) || Math.floor(Date.now() / 1000) + 3600) * 1000;
  if (vence <= Date.now()) return;
  const huella = huellaDe(token);
  _cerradas.set(huella, vence);
  if (_cerradas.size > 20_000) for (const [h, v] of _cerradas) if (v <= Date.now()) _cerradas.delete(h);
  const { error } = await supabase.from('sesiones_cerradas').upsert({ huella, vence: new Date(vence).toISOString() }, { onConflict: 'huella' });
  if (error) console.warn('[auth] no se pudo guardar la sesión cerrada:', error.message);
  // De paso, lo viejo se borra (no hace falta guardar pases vencidos)
  supabase.from('sesiones_cerradas').delete().lt('vence', new Date().toISOString()).then(() => {}, () => {});
}

export async function verificarToken(token) {
  await cargarCerradas();
  const cerrada = _cerradas.get(huellaDe(token));
  if (cerrada && cerrada > Date.now()) throw new Error('la sesión se cerró');
  const decoded = await getAuth().verifyIdToken(token);
  let c = _revocacion.get(decoded.uid);
  if (!c || c.vence <= Date.now()) {
    const u = await getAuth().getUser(decoded.uid);
    c = { desde: u.tokensValidAfterTime ? Math.floor(Date.parse(u.tokensValidAfterTime) / 1000) : 0, deshabilitada: !!u.disabled, vence: Date.now() + REVISAR_REVOCACION_MS };
    if (_revocacion.size > 5000) _revocacion.clear();
    _revocacion.set(decoded.uid, c);
  }
  if (c.deshabilitada) throw new Error('la cuenta está deshabilitada');
  if (decoded.auth_time < c.desde) throw new Error('la sesión fue revocada');
  // 14/10: una cuenta marcada que ya tiene el mail confirmado: se anula la contraseña vieja y entra de nuevo
  if (await neutralizarAlEntrar(decoded)) {
    _revocacion.delete(decoded.uid);
    throw new Error('la sesión fue revocada');
  }
  return decoded;
}

/** Olvida lo guardado de una persona (tras revocar sus sesiones, se revisa de nuevo ya). */
export const olvidarRevocacion = (uid) => (uid ? _revocacion.delete(uid) : _revocacion.clear());

/** Invalida el cache de un uid, en todas sus empresas (ej: tras sacarlo de un equipo). */
export function invalidateWsCache(uid) {
  if (!uid) return _wsCache.clear();
  for (const k of _wsCache.keys()) if (k.startsWith(`${uid}|`)) _wsCache.delete(k);
  // B5: su canal al instante se cierra ya; al reconectar vuelve a pasar por acá
  cerrarCanalesDe(uid);
}


/**
 * Solo el login de Firebase, sin exigir empresa (Bloque 8): para "Completá tu
 * registro" de quien entró y todavía no tiene ninguna. Devuelve el token
 * decodificado (uid, email, email_verified, name) o null (ya respondió).
 */
export const requireFirebaseUser = async (req, res, { dosPasos = true } = {}) => {
  const match = /^Bearer\s+(.+)$/i.exec(req.headers['authorization'] || '');
  if (!match) {
    json(res, 401, { ok: false, error: 'Falta Authorization Bearer' });
    return null;
  }
  if (!getApps().length) {
    json(res, 503, { ok: false, error: 'Firebase Admin no inicializado en el servidor' });
    return null;
  }
  let decoded;
  try {
    decoded = await verificarToken(match[1]);
  } catch (err) {
    console.warn('[auth] verifyIdToken falló:', err.message);
    json(res, 401, { ok: false, error: 'Token inválido o expirado' });
    return null;
  }
  // Dos pasos (login nuevo): quien los tiene prendidos entra solo desde un dispositivo de confianza
  if (dosPasos && !(await pasaDosPasos(decoded, req, res))) return null;
  return decoded;
};

/** true si pasa la verificación en dos pasos; si no, ya respondió 403 `dos_pasos_requerido`. */
async function pasaDosPasos(decoded, req, res) {
  try {
    const bloqueo = await revisarDosPasos(decoded, req);
    if (!bloqueo) return true;
    json(res, 403, bloqueo);
    return false;
  } catch (err) {
    // Si no se puede revisar, no se deja pasar (mejor un reintento que una puerta abierta)
    console.warn('[auth] no se pudo revisar los dos pasos:', err.message);
    json(res, 503, { ok: false, error: 'No pudimos revisar tu acceso. Probá de nuevo en un momento.' });
    return false;
  }
}

// Auth con Firebase ID token (para el admin del navegador)
export const requireFirebaseAuth = async (req, res) => {
  const header = req.headers['authorization'] || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    json(res, 401, { ok: false, error: 'Falta Authorization Bearer' });
    return null;
  }
  if (!getApps().length) {
    json(res, 503, { ok: false, error: 'Firebase Admin no inicializado en el servidor' });
    return null;
  }
  let decoded;
  try {
    decoded = await verificarToken(match[1]);
  } catch (err) {
    console.warn('[auth] verifyIdToken falló:', err.message);
    json(res, 401, { ok: false, error: 'Token inválido o expirado' });
    return null;
  }

  // Dos pasos (login nuevo, 30/09): antes que nada, también para el Super Admin y el soporte
  if (!(await pasaDosPasos(decoded, req, res))) return null;

  // Modo soporte (B2): el Super Admin trabaja dentro de otra empresa con
  // permisos de dueño, aunque no sea parte de ella. El encabezado solo nunca
  // alcanza: el token tiene que ser válido (arriba) y de un Super Admin real.
  // No es miembro (no aparece en Equipo, no recibe avisos, no queda asignado
  // ni suma personas al plan) y lo que cambie queda en la auditoría (app.js).
  // CV-19: además del Super Admin, las personas "Soporte de Halyon" (tabla
  // soporte_halyon, por su uid o su mail verificado). Con "Solo demos", solo
  // a las empresas demo: lo revisa la API en CADA pedido, así sacarle el rol
  // o forzar otra empresa desde el navegador no sirve.
  const soporte = req.headers['x-halyon-soporte'];
  if (soporte) {
    let plataforma;
    try {
      plataforma = await rolDePlataforma(decoded);
    } catch (err) {
      console.warn('[auth] no se pudo revisar el soporte:', err.message);
      json(res, 503, { ok: false, error: 'No pudimos revisar tu acceso. Probá de nuevo en un momento.' });
      return null;
    }
    if (!plataforma) {
      console.warn(`[auth] ${ocultarMail(decoded.email)} pidió entrar como soporte sin ser del equipo de ${MARCA.nombreCorto}`);
      marcarIntento(res, 'soporte', decoded, String(soporte));
      json(res, 403, { ok: false, code: 'soporte_no_permitido', error: `Solo el equipo de ${MARCA.nombreCorto} puede entrar como soporte` });
      return null;
    }
    const destino = await empresaParaSoporte(String(soporte));
    if (!destino) {
      json(res, 404, { ok: false, error: 'Esa empresa no existe' });
      return null;
    }
    if (!puedeEntrarA(plataforma, destino)) {
      console.warn(`[auth] ${ocultarMail(decoded.email)} (soporte solo demos) quiso entrar a una empresa real`);
      marcarIntento(res, 'soporte', decoded, destino.id);
      json(res, 403, { ok: false, code: 'soporte_solo_demos', error: 'Como soporte podés entrar solo a las empresas demo.' });
      return null;
    }
    // Empresa demo (empresas-demo.mjs, config.demo = true, lo mira la API y no
    // el navegador): Halyon la prueba como si fuera el cliente que la compró,
    // actuando como su dueño demo. Lo personal (nombre, avisos, calendario,
    // Pipo) se guarda en esa persona. En una empresa real sigue todo igual.
    const dueno = destino.demo === true ? await duenoDeDemo(destino.id) : null;
    return {
      ...decoded,
      workspaceId: destino.id,
      memberId: dueno?.id ?? null,
      memberName: dueno ? dueno.name || dueno.email : `Soporte ${MARCA.nombreCorto}`,
      ...(dueno ? { soporteDemo: true } : {}),
      plantillas: destino.plantillas ?? ['ventas'],
      role: 'owner',
      rolPersonalizado: null,
      soporte: true,
      // Quién entró: el Super Admin o una persona del equipo de soporte (CV-19)
      plataforma: plataforma.rol,
      empresaDemo: destino.demo === true,
      soporteEmpresa: destino.commercial_name || destino.name,
      // "Sí, mandalo igual": la app lo manda solo después de que la persona confirma
      soporteConfirmado: req.headers['x-halyon-soporte-confirmado'] === '1',
      primaryModule: destino.primary_module ?? 'sales',
      salesEnabled: destino.sales_enabled ?? true,
      appointmentsEnabled: destino.appointments_enabled ?? false,
      reservationsEnabled: destino.reservations_enabled ?? false,
      aiFeaturesEnabled: destino.ai_features_enabled ?? false,
    };
  }

  try {
    let ws;
    try {
      const pedida = typeof req.headers['x-halyon-empresa'] === 'string' && req.headers['x-halyon-empresa'] ? req.headers['x-halyon-empresa'] : null;
      ws = await resolveWorkspace(decoded.uid, decoded.email || null, decoded.email_verified === true, pedida);
    } catch (err) {
      // El Super Admin sin empresa propia (B2): entra igual, pero solo a
      // Super Admin (app.js corta el resto) y a las empresas como soporte.
      if (err.message === 'user_not_registered' && esSuperAdmin(decoded)) {
        return { ...decoded, workspaceId: null, memberId: null, memberName: decoded.name || decoded.email || 'Super Admin', role: null, plantillas: [], superSinEmpresa: true };
      }
      // Soporte de Halyon sin empresa propia (CV-19): solo el panel de soporte
      if (err.message === 'user_not_registered' && (await rolDePlataforma(decoded))?.rol === 'soporte') {
        return { ...decoded, workspaceId: null, memberId: null, memberName: decoded.name || decoded.email || 'Soporte', role: null, plantillas: [], soporteSinEmpresa: true, plataforma: 'soporte' };
      }
      if (err.message === 'user_not_registered') {
        console.warn(`[auth] uid ${decoded.uid} (${ocultarMail(decoded.email)}) no está en team_members — acceso denegado`);
        // Registrar pending signup (best-effort) y notificar al owner.
        recordPendingSignup({
          uid:         decoded.uid,
          email:       decoded.email || null,
          displayName: decoded.name || null,
        }).catch((e) => console.warn('[auth] recordPendingSignup falló:', e.message));
        json(res, 403, {
          ok: false,
          code: 'user_not_registered',
          error: 'Tu cuenta no está registrada en ningún workspace. Pedile al owner que te invite.',
        });
        return null;
      }
      if (err.message === 'empresa_no_permitida') {
        marcarIntento(res, 'empresa_ajena', decoded, req.headers['x-halyon-empresa']);
        json(res, 403, { ok: false, code: 'empresa_no_permitida', error: 'No sos parte de esa empresa. Elegí otra.' });
        return null;
      }
      if (err.message === 'alta_esperando') {
        json(res, 403, {
          ok: false,
          code: 'alta_esperando',
          error: 'Recibimos tu alta. Estamos en beta y habilitamos cada cuenta a mano: te avisamos por mail apenas esté lista.',
        });
        return null;
      }
      if (err.message === 'workspace_suspended') {
        json(res, 403, {
          ok: false,
          code: 'workspace_suspended',
          error: `El acceso de tu empresa está suspendido. Escribinos a ${MARCA.soporte} para reactivarlo.`,
        });
        return null;
      }
      if (err.message === 'user_inactive') {
        json(res, 403, {
          ok: false,
          code: 'user_inactive',
          error: 'Tu cuenta fue desactivada. Contactá al owner del workspace.',
        });
        return null;
      }
      throw err;
    }
    // Actualizar last_active_at en background (no bloquea). Throttle a 1/min por uid.
    bumpLastActive(decoded.uid, ws.workspaceId);

    return {
      ...decoded,
      workspaceId: ws.workspaceId,
      memberId: ws.memberId,
      memberName: ws.memberName,
      plantillas: ws.plantillas,
      role: ws.role,
      rolPersonalizado: ws.rolPersonalizado ?? null,
      primaryModule: ws.primaryModule,
      salesEnabled: ws.salesEnabled,
      appointmentsEnabled: ws.appointmentsEnabled,
      reservationsEnabled: ws.reservationsEnabled,
      aiFeaturesEnabled: ws.aiFeaturesEnabled,
      // Empresa demo (config.demo): su dueño y sus administradores pueden escribir como el cliente en las cuentas de prueba
      empresaDemo: ws.demo === true,
    };
  } catch (err) {
    console.warn('[auth] no se pudo resolver la empresa:', err.message);
    json(res, 503, { ok: false, error: 'No pudimos revisar tu acceso. Probá de nuevo en un momento.' });
    return null;
  }
};


/**
 * Detección de abuso (08/10): deja dicho en la respuesta que fue un intento
 * fuera de permisos, quién lo hizo y qué empresa pidió. La vigía
 * (services/vigia.js) lo anota al terminar la respuesta; nada del pedido en sí.
 */
function marcarIntento(res, motivo, decoded, empresaPedida = null) {
  res.motivoSeguridad = motivo;
  res.actorSeguridad = { uid: decoded.uid, email: decoded.email || null, workspaceId: null };
  res.empresaPedida = typeof empresaPedida === 'string' ? empresaPedida.slice(0, 36) : null;
}

async function empresaParaSoporte(id) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await supabase
    .from('workspaces')
    .select('id, name, commercial_name, plantillas, primary_module, sales_enabled, appointments_enabled, reservations_enabled, ai_features_enabled, archivada_at, demo:config->demo')
    .eq('id', id)
    .maybeSingle();
  return data;
}

/** Cache: empresa demo → su dueño (id, name, email), 5 minutos. */
const _duenosDemo = new Map();

/**
 * El dueño de una empresa demo (la invitación pendiente que deja
 * empresas-demo.mjs): se activa la primera vez que Halyon entra a probarla,
 * así cuenta como una persona real del equipo. Null si no tiene.
 */
export async function duenoDeDemo(workspaceId) {
  const cache = _duenosDemo.get(workspaceId);
  if (cache && cache.vence > Date.now()) return cache.dueno;
  const { data } = await supabase
    .from('team_members')
    .select('id, name, email, status')
    .eq('workspace_id', workspaceId)
    .eq('role', 'owner')
    .neq('status', 'inactivo')
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (data?.status === 'pendiente') {
    await supabase.from('team_members').update({ status: 'activo', accepted_at: new Date().toISOString() }).eq('id', data.id).eq('status', 'pendiente');
  }
  const dueno = data ? { id: data.id, name: data.name, email: data.email } : null;
  _duenosDemo.set(workspaceId, { dueno, vence: Date.now() + 5 * 60_000 });
  return dueno;
}


// Throttle de last_active_at: máximo 1 update por minuto por uid.
export const _lastActiveCache = new Map(); // uid → timestamp ms

export function bumpLastActive(uid, workspaceId) {
  const now = Date.now();
  const prev = _lastActiveCache.get(uid) || 0;
  if (now - prev < 60_000) return;
  _lastActiveCache.set(uid, now);
  supabase
    .from('team_members')
    .update({ last_active_at: new Date().toISOString() })
    .eq('firebase_uid', uid)
    .eq('workspace_id', workspaceId)
    .then(({ error }) => { if (error) console.warn('[team] bumpLastActive falló:', error.message); });
}


/**
 * S.2 — Registra un intento de login de un UID sin team_members:
 *  - upsert en pending_signups (incrementa attempts si ya existía): queda en
 *    Super Admin → Pedidos y se borra solo cuando completa el alta;
 *  - CV-78: el mail, según el registro (ver `avisoPorEntrarSinEmpresa`).
 *    Nunca al dueño de la empresa por defecto (Halyon Team): antes le llegaba
 *    "X pidió entrar" por cada persona que se estaba dando de alta.
 *
 * Las filas van a WORKSPACE_ID (la columna no admite vacío); el Super Admin
 * las ve todas.
 */
export const _signupEmailThrottle = new Map(); // uid → timestamp ms del último mail
const _signupEnCurso = new Set(); // uid: la app pide varias cosas a la vez y antes salían varios mails

/**
 * CV-78: qué aviso corresponde cuando alguien entra sin empresa.
 *  - Registro abierto o en modo beta (REGISTRO_PROPIO): entrar sin empresa es
 *    un paso normal del alta (con mail o con Google): la app le muestra los
 *    pasos del alta. Ningún mail: los del alta salen al pedirla.
 *  - Registro cerrado: es un pedido de acceso de verdad: un mail solo al Super
 *    Admin (nunca al equipo de Halyon), una vez por hora y por persona.
 */
export const avisoPorEntrarSinEmpresa = ({ registroAbierto }) => (registroAbierto ? 'ninguno' : 'super_admin');

/** `abierto`: solo pruebas (si no, se mira el registro: services/registro.js). */
export async function recordPendingSignup({ uid, email, displayName }, { abierto = null } = {}) {
  const workspaceId = WORKSPACE_ID;
  if (!workspaceId || _signupEnCurso.has(uid)) return;
  _signupEnCurso.add(uid);
  try {
    await registrarPedidoDeAcceso({ uid, email, displayName, workspaceId, abierto });
  } finally {
    _signupEnCurso.delete(uid);
  }
}

async function registrarPedidoDeAcceso({ uid, email, displayName, workspaceId, abierto }) {
  // Upsert: si ya existe (workspace, uid), suma attempt y actualiza last_attempt_at.
  const { data: existing } = await supabase
    .from('pending_signups')
    .select('id, status, attempts')
    .eq('workspace_id', workspaceId)
    .eq('firebase_uid', uid)
    .maybeSingle();

  let isNew = false;
  if (existing) {
    // Si fue rechazado, no creamos ruido nuevo (queda registrado).
    if (existing.status === 'rejected') return;
    await supabase
      .from('pending_signups')
      .update({
        last_attempt_at: new Date().toISOString(),
        attempts: (existing.attempts || 1) + 1,
        email: email || undefined,
        display_name: displayName || undefined,
      })
      .eq('id', existing.id)
      .eq('workspace_id', workspaceId);
  } else {
    isNew = true;
    await supabase.from('pending_signups').insert({
      workspace_id:  workspaceId,
      firebase_uid:  uid,
      email,
      display_name:  displayName,
      status:        'pending',
    });
  }

  // CV-78: en medio del alta no sale ningún mail
  const registroAbierto = abierto ?? (await import('./services/registro.js')).registroAbierto();
  if (avisoPorEntrarSinEmpresa({ registroAbierto }) === 'ninguno') return;

  // Mail al Super Admin: solo si es nuevo, o si pasó más de 1h desde el último aviso.
  const now = Date.now();
  const prev = _signupEmailThrottle.get(uid) || 0;
  if (!isNew && now - prev < 60 * 60 * 1000) return;
  _signupEmailThrottle.set(uid, now);
  if (!mailDelSistemaListo()) return;

  const who = displayName ? `${displayName} (${email || 'sin mail'})` : (email || 'una cuenta sin mail');
  const { mailAlSuperAdmin } = await import('./services/notificaciones.js');
  await mailAlSuperAdmin('aviso', {
    titulo: `${email || 'Alguien'} pidió entrar`,
    cuerpo: `${who} entró a ${MARCA.nombre} sin tener empresa (el registro está cerrado). Está en Super Admin → Pedidos: sumalo a una empresa o rechazalo.`,
    link: `${APP_URL}/super/pedidos?ver=solicitudes`,
    nota: `Te llega porque sos Super Admin de ${MARCA.nombre}.`,
  });
}


// workspace del request (usuario auth) con fallback al env var
export const wsId = u => u?.workspaceId ?? WORKSPACE_ID;

// Módulo actual del workspace (qué dashboard/integraciones/IA usar)
export const wsModule = u => u?.primaryModule ?? 'sales';


// Chequea que el usuario tenga uno de los roles requeridos. Devuelve true si OK,
// si no, escribe 403 en res y devuelve false (cortar el handler con `return`).
export const requireRole = (user, res, roles) => {
  if (!roles.includes(user?.role)) {
    res.motivoSeguridad = 'sin_permiso';
    json(res, 403, { ok: false, error: 'No tenés permisos para esta acción' });
    return false;
  }
  return true;
};


/** Usuarios de solo lectura no escriben. */
export const puedeEscribir = (user, res) => {
  if (user?.role === 'viewer') {
    res.motivoSeguridad = 'sin_permiso';
    json(res, 403, { ok: false, error: 'Tu usuario es de solo lectura' });
    return false;
  }
  return true;
};

export const requireSuperAdmin = (user, res) => {
  if (!SUPER_ADMIN_UID && !SUPER_ADMIN_EMAILS.length) {
    json(res, 503, { ok: false, error: 'Super admin no configurado en el servidor' });
    return false;
  }
  if (!esSuperAdmin(user)) {
    json(res, 403, { ok: false, error: 'Acceso restringido al super admin' });
    return false;
  }
  return true;
};
