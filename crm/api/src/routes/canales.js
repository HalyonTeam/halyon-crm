// ─── Canales: las cuentas conectadas de la empresa ──────────────────────────
// Configuración → Canales (docs/crm-plan-zernio.md, 3.4). Cada WhatsApp,
// Instagram o Facebook es una fila de cuentas_canal. Las nuevas se conectan
// por Zernio: todas en el perfil de la empresa (services/zernio-perfil.js),
// la ventana oficial de Meta (o de Instagram) y a la vuelta se confirma cuál
// quedó conectada. El cliente nunca
// ve Zernio ni sus claves.
import { randomUUID } from 'node:crypto';
import { requireRole, wsId } from '../auth.js';
import { APP_URL } from '../config.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { uuid, validar, z } from '../lib/validar.js';
import { desconectarCuenta, linkDeConexionPara, listarCuentas, zernioConfig } from '../lib/zernio.js';
import { perfilDeEmpresa } from '../services/zernio-perfil.js';
import { pedirBasicasAlConectar } from '../services/plantillas-whatsapp.js';
import { cabeOtroCanal, limitesDe, lugarParaOtraCuenta, noIncluido, textoCanalesDelPlan, textoCanalLleno, textoPlanLleno, TIPOS_CANAL } from '../services/planes.js';
import { ultimosMensajes } from '../services/super-cabina.js';
import { admite, canalesConectables, nombreCanal } from '../canales/catalogo.js';
import { sinProveedor } from '../lib/sin-proveedor.js';
import { botEfectivo, nombreTarea, nombreTema } from '../services/bot-numero.js';
import { perfilDe } from '../services/plantillas.js';
import { saludDe } from '../services/salud-canal.js';

const NOMBRE = new Proxy({}, { get: (_, id) => nombreCanal(id) });

/** A dónde vuelve la persona después de la ventana oficial (con ?cuenta=<id>). */
const VUELTA = {
  canales: (id) => `/crm/ajustes?seccion=canales&cuenta=${id}`,
  'primer-ingreso': (id) => `/crm/hoy?primer_ingreso=whatsapp&cuenta=${id}`,
};

// A23: la regla de salud vive en services/salud-canal.js (también la usa el Super Admin)
export { saludDe };

/** Lo que ve la app de cada cuenta (sin ids del proveedor ni datos internos). */
function presentar(c, ult = null) {
  const d = c.datos ?? {};
  return {
    id: c.id,
    canal: c.canal,
    nombre: c.nombre,
    clave: c.clave,
    // A la app no le llega qué proveedor conecta la cuenta: solo lo que se puede hacer con ella
    se_reconecta: c.proveedor === 'zernio',
    se_desconecta: c.proveedor === 'zernio',
    de_ejemplo: c.proveedor === 'simulado',
    estado: c.estado,
    detalle: d.numero || (d.usuario ? `@${String(d.usuario).replace(/^@/, '')}` : null) || d.nombre_visible || (c.canal === 'email' ? c.clave : null),
    ultimo_error: c.estado === 'conectada' ? null : sinProveedor(d.ultimo_error ?? null),
    conectada_at: c.conectada_at,
    modo: c.canal === 'whatsapp' ? d.modo ?? null : null,
    ...(ult ? { salud: saludDe(c, ult) } : {}),
  };
}

/** Lo que el plan deja conectar: el texto para la pantalla y si entra otra cuenta de cada canal. */
function planCanales(config, cuentas) {
  const lim = limitesDe(config);
  if (!lim.canales) return { plan_canales: null, lugar: null };
  const usadas = Object.fromEntries(TIPOS_CANAL.map((t) => [t, cuentas.filter((c) => c.canal === t && ['conectada', 'vencida', 'error'].includes(c.estado)).length]));
  const extra = lim.canales_extra ? ` + ${lim.canales_extra} ${lim.canales_extra === 1 ? 'canal extra' : 'canales extra'}` : '';
  return {
    plan_canales: `${textoCanalesDelPlan(lim.canales)}${extra}`,
    lugar: Object.fromEntries(
      TIPOS_CANAL.map((t) => {
        const hay = cabeOtroCanal({ usadas, topes: lim.canales, extras: lim.canales_extra, canal: t });
        return [t, { hay, texto: hay ? null : textoCanalLleno({ topes: lim.canales, usadas, canal: t, extraUsd: lim.canal_extra_usd }) }];
      }),
    ),
  };
}

/** GET /api/canales — las cuentas de la empresa (las usa también la bandeja para filtrar). */
export const handleListarCanales = async (_req, res, _params, _url, user) => {
  const { data, error } = await supabase
    .from('cuentas_canal')
    .select('*')
    .eq('workspace_id', wsId(user))
    .neq('estado', 'desconectada')
    .order('created_at', { ascending: true });
  if (error) return supaErr(res, error);
  const ws = wsId(user);
  const [ult, { data: w }, { data: cfg }] = await Promise.all([
    ultimosMensajes(ws, data ?? []),
    supabase.from('workspaces').select('config, plantillas').eq('id', ws).maybeSingle(),
    supabase.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', ws).eq('module_key', 'sales').maybeSingle(),
  ]);
  // Bloque 16 bis: qué bot atiende cada número (sus tareas) y los temas que puede haber en Chats
  const perfil = perfilDe(w ?? {});
  const temas = new Set();
  const cuentas = (data ?? []).map((c) => {
    if (!admite(c.canal, 'bot')) return presentar(c, ult.get(c.id) ?? {});
    const efectivo = botEfectivo(perfil, c.bot);
    const prendido = cfg?.auto_reply_per_waba?.[c.clave] === true;
    if (prendido) efectivo.tareas.forEach((t) => temas.add(t));
    return { ...presentar(c, ult.get(c.id) ?? {}), bot: prendido, bot_tareas: efectivo.tareas.map((t) => nombreTarea(perfil, t)) };
  });
  json(res, 200, {
    ok: true,
    cuentas,
    temas: ['turnos', 'ventas', 'atencion'].filter((t) => temas.has(t)).map((id) => ({ id, nombre: nombreTema(perfil, id) })),
    // Si la conexión de canales está prendida en este servidor (sin decir con qué proveedor)
    conexion_lista: zernioConfig.hasApiKey,
    puede_conectar: ['owner', 'admin'].includes(user.role),
    // Cuántas cuentas de cada canal incluye el plan (null = sin límite)
    cuentas_por_canal: limitesDe(w?.config).cuentas_por_canal,
    // 05/10: los canales del plan (por tipo y en total, con los extra) y si entra otra de cada uno
    ...planCanales(w?.config, data ?? []),
  });
};

/**
 * POST /api/canales/conectar { canal, nombre?, cuenta? } — arma la cuenta
 * "conectando" con su perfil de Zernio y devuelve el link de la ventana
 * oficial. Con `cuenta` reconecta esa misma (vencida o con error) sin crear
 * otra.
 */
export const handleConectarCanal = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(
    res,
    z.object({ canal: z.string().refine((c) => canalesConectables().includes(c), { message: 'Ese canal no se conecta por acá' }), nombre: z.string().trim().min(1).max(60).optional(), cuenta: uuid.optional(), volver: z.enum(Object.keys(VUELTA)).optional(),
      // WhatsApp: seguir usando la app WhatsApp Business (con QR) o solo por el CRM
      modo: z.enum(['coexistencia', 'solo_crm']).optional(),
    }),
    await readBody(req),
  );
  if (!datos) return;
  const ws = wsId(user);
  // CV-49: el plan Gratis no incluye Facebook (WhatsApp e Instagram sí)
  if (datos.canal === 'facebook' && (await noIncluido(res, json, ws, 'facebook'))) return;
  if (!zernioConfig.hasApiKey) return json(res, 503, { ok: false, error: 'La conexión de canales no está configurada en el servidor.' });
  try {
    // Reconectar una que ya existe, o reusar la que quedó a medio conectar del
    // mismo canal (no se apilan)
    const { data: previa } = datos.cuenta
      ? await supabase.from('cuentas_canal').select('*').eq('id', datos.cuenta).eq('workspace_id', ws).eq('canal', datos.canal).eq('proveedor', 'zernio').neq('estado', 'desconectada').maybeSingle()
      : await supabase
          .from('cuentas_canal')
          .select('*')
          .eq('workspace_id', ws)
          .eq('canal', datos.canal)
          .eq('proveedor', 'zernio')
          .eq('estado', 'conectando')
          .is('proveedor_cuenta_id', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
    if (datos.cuenta && !previa) return json(res, 404, { ok: false, error: 'Cuenta no encontrada' });
    // Todas las cuentas de la empresa van a su único perfil de Zernio
    const perfil = await perfilDeEmpresa(ws);
    let cuenta = previa;
    if (!cuenta) {
      // El plan dice cuántas cuentas de cada canal entran (SA-5)
      const lugar = await lugarParaOtraCuenta(ws, datos.canal);
      if (!lugar.hay) {
        return json(res, 402, {
          ok: false,
          code: 'plan_sin_lugar',
          error: lugar.texto ?? textoPlanLleno({ maximo: lugar.maximo, que: 'cuenta', canal: NOMBRE[datos.canal] }),
        });
      }
      const id = randomUUID();
      const { data, error } = await supabase
        .from('cuentas_canal')
        .insert({ id, workspace_id: ws, canal: datos.canal, nombre: datos.nombre || NOMBRE[datos.canal], clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_perfil_id: perfil, estado: 'conectando', datos: datos.modo ? { modo: datos.modo } : {} })
        .select('*')
        .single();
      if (error) return supaErr(res, error);
      cuenta = data;
    } else if ((datos.nombre && datos.nombre !== cuenta.nombre) || (datos.modo && datos.modo !== cuenta.datos?.modo) || (!cuenta.proveedor_cuenta_id && cuenta.proveedor_perfil_id !== perfil)) {
      // La que quedó a medio conectar con un perfil viejo (o borrado) pasa al de la empresa
      const cambio = {
        nombre: datos.nombre || cuenta.nombre,
        datos: { ...(cuenta.datos ?? {}), ...(datos.modo ? { modo: datos.modo } : {}) },
        ...(!cuenta.proveedor_cuenta_id ? { proveedor_perfil_id: perfil } : {}),
      };
      await supabase.from('cuentas_canal').update(cambio).eq('id', cuenta.id);
      Object.assign(cuenta, cambio);
    }
    const url = await linkDeConexionPara({
      plataforma: datos.canal,
      perfilId: cuenta.proveedor_perfil_id,
      redirectUrl: `${APP_URL}${VUELTA[datos.volver ?? 'canales'](cuenta.id)}`,
      soloApi: datos.canal === 'whatsapp' && (datos.modo ?? cuenta.datos?.modo) === 'solo_crm',
      coexistencia: datos.canal === 'whatsapp' && (datos.modo ?? cuenta.datos?.modo) === 'coexistencia',
    });
    if (!url) return json(res, 502, { ok: false, error: 'No se pudo abrir la conexión. Probá de nuevo en un rato.' });
    json(res, 200, { ok: true, cuenta: presentar(cuenta), url });
  } catch (err) {
    console.error('[canales] conectar', err.message);
    json(res, 502, { ok: false, error: 'No se pudo abrir la conexión. Probá de nuevo en un rato.' });
  }
};

/**
 * POST /api/canales/:id/confirmar — a la vuelta de la ventana oficial: se le
 * pregunta a Zernio qué cuenta quedó conectada en el perfil. (Si el aviso
 * account.connected llega antes, esto ya la encuentra conectada.)
 */
export const handleConfirmarCanal = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const ws = wsId(user);
  // La cuenta que avisó Zernio a la vuelta (?accountId=…), si vino
  const pedida = String((await readBody(req).catch(() => null))?.cuenta_proveedor ?? '').trim() || null;
  const { data: cuenta } = await supabase.from('cuentas_canal').select('*').eq('id', id).eq('workspace_id', ws).maybeSingle();
  if (!cuenta) return json(res, 404, { ok: false, error: 'Cuenta no encontrada' });
  if (cuenta.proveedor !== 'zernio') return json(res, 400, { ok: false, error: 'Esta cuenta no se conecta por acá' });
  if (cuenta.estado === 'conectada') return json(res, 200, { ok: true, cuenta: presentar(cuenta) });
  try {
    // El perfil es de toda la empresa: puede tener otras cuentas del mismo canal
    // (otro WhatsApp). Se toma la que avisó Zernio o una que ninguna fila use.
    const cuentas = await listarCuentas({ perfilId: cuenta.proveedor_perfil_id, plataforma: cuenta.canal });
    const { data: usadas } = await supabase.from('cuentas_canal').select('proveedor_cuenta_id').eq('proveedor', 'zernio').neq('estado', 'desconectada').neq('id', cuenta.id).not('proveedor_cuenta_id', 'is', null);
    const ocupadas = new Set((usadas ?? []).map((u) => u.proveedor_cuenta_id));
    const libres = cuentas.filter((x) => !ocupadas.has(x._id ?? x.accountId));
    const a = (pedida && libres.find((x) => (x._id ?? x.accountId) === pedida)) ?? libres.find((x) => x.isActive !== false) ?? libres[0];
    if (!a) return json(res, 409, { ok: false, code: 'sin_terminar', error: 'Todavía no se terminó de conectar. Si cerraste la ventana, tocá "Conectar" de nuevo.' });
    const { data, error } = await supabase
      .from('cuentas_canal')
      .update({
        proveedor_cuenta_id: a._id ?? a.accountId,
        estado: 'conectada',
        conectada_at: new Date().toISOString(),
        desconectada_at: null,
        datos: {
          ...(cuenta.datos ?? {}),
          numero: cuenta.canal === 'whatsapp' ? a.username ?? null : null,
          usuario: cuenta.canal !== 'whatsapp' ? a.username ?? null : null,
          nombre_visible: a.displayName ?? null,
          ultimo_error: null,
        },
      })
      .eq('id', cuenta.id)
      .select('*')
      .single();
    if (error) {
      if (error.code === '23505') return json(res, 409, { ok: false, error: 'Esa cuenta ya está conectada en otra empresa.' });
      return supaErr(res, error);
    }
    json(res, 200, { ok: true, cuenta: presentar(data) });
    // Un WhatsApp recién conectado: se piden solas las plantillas de su rubro (sin hacer esperar)
    if (data.canal === 'whatsapp') pedirBasicasAlConectar(ws, data.id);
  } catch (err) {
    console.error('[canales] confirmar', err.message);
    json(res, 502, { ok: false, error: 'No pudimos confirmar la conexión. Probá de nuevo en un rato.' });
  }
};

/** PATCH /api/canales/:id { nombre } — el nombre que ve el equipo ("WhatsApp Ventas"). */
export const handleCambiarCanal = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, z.object({ nombre: z.string().trim().min(1).max(60) }), await readBody(req));
  if (!datos) return;
  const { data, error } = await supabase.from('cuentas_canal').update({ nombre: datos.nombre }).eq('id', id).eq('workspace_id', wsId(user)).select('*').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Cuenta no encontrada' });
  json(res, 200, { ok: true, cuenta: presentar(data) });
};

/** DELETE /api/canales/:id — desconecta la cuenta (las charlas quedan). */
export const handleDesconectarCanal = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const ws = wsId(user);
  const { data: cuenta } = await supabase.from('cuentas_canal').select('*').eq('id', id).eq('workspace_id', ws).maybeSingle();
  if (!cuenta || cuenta.estado === 'desconectada') return json(res, 404, { ok: false, error: 'Cuenta no encontrada' });
  try {
    if (cuenta.proveedor === 'zernio') {
      if (cuenta.proveedor_cuenta_id) await desconectarCuenta(cuenta.proveedor_cuenta_id).catch((err) => {
        if (err.status !== 404) throw err;
      });
      await supabase.from('cuentas_canal').update({ estado: 'desconectada', desconectada_at: new Date().toISOString() }).eq('id', cuenta.id);
    } else {
      return json(res, 400, { ok: false, error: 'Esta cuenta se desconecta desde Configuración → Conexiones' });
    }
    json(res, 200, { ok: true });
  } catch (err) {
    console.error('[canales] desconectar', err.message);
    json(res, 502, { ok: false, error: 'No se pudo desconectar. Probá de nuevo en un rato.' });
  }
};

export const rutas = [
  ['GET', '/api/canales', handleListarCanales],
  ['POST', '/api/canales/conectar', handleConectarCanal],
  ['POST', '/api/canales/:id/confirmar', handleConfirmarCanal],
  ['PATCH', '/api/canales/:id', handleCambiarCanal],
  ['DELETE', '/api/canales/:id', handleDesconectarCanal],
];
