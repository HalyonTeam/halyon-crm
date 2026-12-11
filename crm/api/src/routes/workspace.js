import { invalidateWsCache, lugaresDe, requireRole, wsId } from '../auth.js';
import { fotosDelEquipo } from './team.js';
import { validar, z } from '../lib/validar.js';
import { crearEmpresa } from '../services/empresas.js';
import { configConPlan, esEmpresaDelDueno, FUNCIONES_PLAN, limitesDe, planDelCatalogo, planIncluye } from '../services/planes.js';
import { guardarConfig } from '../services/config-empresa.js';
import { esSuperAdmin, MARCA } from '../config.js';
import { IDS_PLANTILLAS, perfilDe } from '../services/plantillas.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { cupoDelMes, topeSegunConfig } from '../services/ia.js';
import { resumenUso } from '../ia/uso.js';
import { estadoCreditos } from '../ia/creditos.js';
import { misPermisos, veElEquipo } from '../services/permisos.js';
import { accesosDe, rolPersonalizadoDe } from '../services/accesos.js';
import { betaAbierta, estadoPrueba, PLAN_BETA, PLAN_GRATIS } from '../services/prueba.js';
import { rolDePlataforma } from '../services/soporte-halyon.js';
import { veBienvenidaBeta } from '../services/bienvenida-beta.js';
import { monedaDeLaEmpresa } from '../lib/monedas.js';
import { configPedidos } from '../services/pedidos.js';
import { BorradoRechazado, cancelarBorrado, estadoBorrado, pedirBorrado } from '../services/borrado-empresa.js';
import { entranSolas, usaEmbudo } from '../services/embudo-entrada.js';


// ─── Workspace ───────────────────────────────────────────────────────────────

// CV-219 (Maxi, 12/10 noche): cada empresa elige qué secciones van en el menú
// y cuáles en la barra de abajo del celular. Se guardan las ocultas (así una
// sección nueva aparece sola) y la barra (null: la de siempre según el rubro).
const SECCIONES_MENU = ['conversaciones', 'correo', 'embudo', 'turnos', 'fidelidad', 'contactos', 'agenda', 'tareas', 'pedidos', 'pos', 'cocina', 'proyectos', 'productos', 'reportes'];
const ID_MENU = z.enum(SECCIONES_MENU);

export function menuDe(config) {
  const m = config?.menu;
  return {
    ocultos: Array.isArray(m?.ocultos) ? m.ocultos.filter((x) => SECCIONES_MENU.includes(x)) : [],
    barra: Array.isArray(m?.barra) ? m.barra.filter((x) => SECCIONES_MENU.includes(x)).slice(0, 2) : null,
    elegido: !!m,
  };
}

/** PUT /api/workspace/menu { ocultos, barra } — dueños y administradores. */
export const handleGuardarMenu = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, z.object({ ocultos: z.array(ID_MENU).max(SECCIONES_MENU.length), barra: z.array(ID_MENU).max(2).nullable() }), await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  const { data: w, error } = await supabase.from('workspaces').select('config').eq('id', ws).single();
  if (error) return supaErr(res, error);
  const menu = { ocultos: [...new Set(d.ocultos)], barra: d.barra ? [...new Set(d.barra)].filter((x) => !d.ocultos.includes(x)) : null };
  const { error: e2 } = await guardarConfig(ws, w.config, { ...(w.config ?? {}), menu });
  if (e2) return supaErr(res, e2);
  json(res, 200, { ok: true, menu: menuDe({ menu }) });
};


/**
 * GET /api/workspace — info del workspace actual (nombre, primary_module, etc).
 */
export const handleGetWorkspace = async (_req, res, _params, _url, user) => {
  const { data, error } = await supabase
    .from('workspaces')
    .select('id, name, slug, primary_module, commercial_name, logo_url, brand_color, sales_enabled, appointments_enabled, reservations_enabled, products_enabled, ai_features_enabled, business_type, plantillas, config')
    .eq('id', wsId(user))
    .maybeSingle();
  if (error) return supaErr(res, error);
  // De la configuración sale solo lo que la app necesita para mostrarse según
  // el rubro (el prompt del agente y el resto quedan en el servidor).
  if (data) {
    const perfil = perfilDe(data);
    data.plantillas = perfil.plantillas;
    data.plantilla_principal = perfil.principal;
    data.embudo = perfil.embudo;
    // CV-175: un solo embudo; si cada consulta nueva entra sola
    data.embudo_auto = { activo: entranSolas(data.config) };
    // CV-191: si usa el Embudo (con Pedidos viene apagado)
    data.embudo_usar = usaEmbudo(data.config);
    data.proyectos = perfil.proyectos;
    // CV-170: Pedidos (si lo usa y cómo entrega y cobra)
    data.pedidos = configPedidos(data);
    data.textos = perfil.textos;
    data.cita = perfil.bot.cita;
    data.negocio = perfil.negocio;
    // CV-162: la moneda de la empresa (la que eligió o la de su país): con la que arrancan precios y montos
    data.moneda = monedaDeLaEmpresa(data);
    // CV-159: si el dueño pidió borrar la empresa, para cuándo (la app muestra el cartel para cancelarlo)
    data.borrado = estadoBorrado(data);
    // Turnos y reservas (Bloque 12): qué tipo de negocio es y si tiene la tarjeta de fidelidad prendida
    data.tipo_negocio = perfil.turnos ? perfil.tipoNegocio : null;
    data.fidelidad = perfil.turnos ? data.config?.fidelidad?.activa === true : false;
    data.primer_ingreso = data.config?.primer_ingreso ?? null;
    // CV-219: el menú que eligió el dueño (qué secciones se ocultan y cuáles van en la barra del celular)
    // y qué incluye el plan (lo que no incluye, el menú lo muestra como "no está en tu plan")
    data.menu = menuDe(data.config);
    data.plan_incluye = Object.fromEntries(FUNCIONES_PLAN.map((f) => [f, planIncluye(data.config, f)]));
    // 09/10: el Super Admin, entrando como soporte, revisa el onboarding de esta empresa (Super Admin → la empresa)
    // CV-179: la marca vence a las 2 horas, por si la revisión quedó a medias (antes volvía para siempre)
    const revision = data.config?.revisar_onboarding;
    data.revisar_onboarding = !!(revision && user.soporte && Date.now() - Date.parse(revision.desde ?? 0) < 2 * 60 * 60 * 1000);
    // 05/10: empresa demo para mostrar a clientes (la app ofrece la presentación en el menú de la persona)
    data.demo = data.config?.demo === true;
    // CV-223: "Ver como" para el dueño: en la empresa de pruebas (cambia rubro, funciones y plan) o en la del plan Dueño (lleva a la de pruebas)
    data.ver_como = user.role !== 'owner' || user.soporte ? null : data.config?.pruebas?.es === true ? 'pruebas' : esEmpresaDelDueno(data.config) ? 'dueno' : null;
    // A10 (04/10): Correo va en el menú solo si hay una casilla conectada (o charlas de mail de antes)
    const [{ count: casillas }, { count: mails }] = await Promise.all([
      supabase.from('integrations').select('id', { count: 'exact', head: true }).eq('workspace_id', data.id).eq('provider', 'email-imap'),
      supabase.from('conversaciones').select('id', { count: 'exact', head: true }).eq('workspace_id', data.id).eq('canal', 'email').limit(1),
    ]);
    data.correo = (casillas ?? 0) > 0 || (mails ?? 0) > 0;
    // 05/10: sin chats en el plan (Gratis), Chats va en el menú solo si quedaron charlas de antes para leer
    data.plan_chats = planIncluye(data.config, 'chats');
    if (data.plan_chats) data.chats = true;
    else {
      const { count: charlas } = await supabase.from('conversaciones').select('id', { count: 'exact', head: true }).eq('workspace_id', data.id).neq('canal', 'email').limit(1);
      data.chats = (charlas ?? 0) > 0;
    }
    // La prueba de 7 días (Bloque 8): solo dueños y administradores ven hasta cuándo
    data.prueba = ['owner', 'admin'].includes(user.role) ? estadoPrueba(data.config) : null;
    // 06/10: en la beta (plan Beta) la app muestra el aviso de que está todo abierto mientras dure
    data.en_beta = ['owner', 'admin'].includes(user.role) && data.config?.plan?.id === 'beta';
    // CV-108: la bienvenida a la beta (una vez por persona) y si falta confirmar el mail
    data.bienvenida_beta = await veBienvenidaBeta(user, data.config).catch(() => false);
    data.mail_sin_confirmar = user.email_verified !== true && !user.soporte;
    delete data.config;
  }
  // Sprint 10 — flag is_super_admin para que el frontend muestre el link al panel super
  const isSuperAdmin = esSuperAdmin(user);
  // CV-19: si es del equipo de soporte de Halyon, la app le muestra "Panel de soporte"
  const plataforma = isSuperAdmin ? null : await rolDePlataforma(user).catch(() => null);
  // Por su lugar en el equipo (memberId): así también el dueño demo cuando Halyon prueba una demo como soporte
  let consultaMe = supabase.from('team_members').select('id, name, email, role, telefono, rol_personalizado').eq('workspace_id', wsId(user)).is('deleted_at', null);
  consultaMe = user.memberId ? consultaMe.eq('id', user.memberId) : consultaMe.eq('firebase_uid', user.uid);
  const { data: me } = await consultaMe.maybeSingle();
  // Qué puede ver la persona según lo que eligió el dueño (P49)
  const [permisos, accesos, { data: cfg }, veEquipo] = await Promise.all([
    misPermisos(user),
    accesosDe(user),
    supabase.from('workspaces').select('config').eq('id', wsId(user)).maybeSingle(),
    veElEquipo(user),
  ]);
  // El nombre del rol propio, si tiene uno (FB-G4)
  const rolPropio = me?.rol_personalizado ? rolPersonalizadoDe(cfg?.config, me.rol_personalizado) : null;
  json(res, 200, {
    ok: true,
    workspace: data,
    is_super_admin: isSuperAdmin,
    soporte_halyon: plataforma?.rol === 'soporte' ? { solo_demos: plataforma.soloDemos } : null,
    soporte: !!user.soporte,
    // Empresa demo: Halyon está como su dueño (lo personal funciona completo)
    soporte_demo: !!user.soporteDemo,
    role: user.role,
    me: me ? { ...me, rol_nombre: rolPropio?.nombre ?? null, avatar_url: me.id ? ((await fotosDelEquipo(wsId(user)))[me.id] ?? null) : null } : null,
    permisos,
    // Qué ve la persona en cada sección: no | ver | editar
    accesos,
    // A1: si le llega lo de todo el equipo (el botón "Todo el equipo" de Tareas, Agenda y Hoy)
    ve_equipo: veEquipo,
  });
};


// ─── Turnos: servicios, equipo y turnos ──────────────────────



// ─── Sprint 11 — Resources & Reservations ─────────────────────────────────────

export const requireReservationsModule = async (res, user) => {
  // Chequeamos workspaces.reservations_enabled directamente.
  const { data } = await supabase
    .from('workspaces')
    .select('reservations_enabled')
    .eq('id', wsId(user))
    .maybeSingle();
  if (!data?.reservations_enabled) {
    json(res, 403, { ok: false, error: 'Módulo de reservas no activado. Activalo en Settings.' });
    return false;
  }
  return true;
};


/**
 * GET /api/me/empresas — las empresas de la persona, con su rol en cada una
 * (P5). También acepta las invitaciones pendientes a su mail.
 */
export const handleMisEmpresas = async (_req, res, _params, _url, user) => {
  const lugares = await lugaresDe(user.uid, user.email || null, user.email_verified === true);
  const activos = lugares.filter((m) => m.status !== 'inactivo');
  const ids = [...new Set(activos.map((m) => m.workspace_id))];
  const { data, error } = ids.length
    ? await supabase.from('workspaces').select('id, name, commercial_name, logo_url, brand_color, suspendida_at').in('id', ids)
    : { data: [], error: null };
  if (error) return supaErr(res, error);
  const porId = new Map((data ?? []).map((w) => [w.id, w]));
  json(res, 200, {
    ok: true,
    actual: wsId(user),
    empresas: activos
      .filter((m) => porId.has(m.workspace_id))
      .map((m) => {
        const w = porId.get(m.workspace_id);
        return { id: w.id, nombre: w.commercial_name || w.name, logo_url: w.logo_url, color: w.brand_color, rol: m.role, suspendida: !!w.suspendida_at };
      }),
  });
};

/**
 * POST /api/me/empresas { nombre, plantillas? } — un dueño suma otra empresa
 * (FB-G2), por ejemplo "Peluquería 2". Arranca con el logo y el color de la
 * actual, el mismo rubro (si no se elige otro) y el mismo plan, y con la
 * persona como dueña; su equipo es aparte. Después hace su primer ingreso.
 */
export const handleCrearEmpresa = async (req, res, _params, _url, user) => {
  if (user.soporte || !requireRole(user, res, ['owner'])) {
    if (user.soporte) json(res, 403, { ok: false, error: 'Como soporte no se crean empresas' });
    return;
  }
  // Auditoría 05/10 (alto 5): desde una empresa demo no se crean empresas reales (heredaban el plan del demo)
  if (user.empresaDemo) return json(res, 403, { ok: false, code: 'demo', error: 'Desde una empresa demo no se crean empresas.' });
  const d = validar(
    res,
    z.object({
      nombre: z.string().trim().min(2).max(120),
      plantillas: z.array(z.enum(IDS_PLANTILLAS)).min(1).max(3).optional(),
    }),
    await readBody(req),
  );
  if (!d) return;
  const lugares = await lugaresDe(user.uid, user.email || null, user.email_verified === true);
  if (lugares.filter((m) => m.role === 'owner' && m.status !== 'inactivo').length >= 10) return json(res, 400, { ok: false, error: `Como mucho 10 empresas por persona. Si necesitás más, escribinos a ${MARCA.soporte}.` });
  const [{ data: actual }, { data: yo }] = await Promise.all([
    supabase.from('workspaces').select('plantillas, logo_url, brand_color, ai_features_enabled, config').eq('id', wsId(user)).maybeSingle(),
    supabase.from('team_members').select('email, name').eq('id', user.memberId).maybeSingle(),
  ]);
  if (!actual || !yo) return json(res, 404, { ok: false, error: 'No encontramos tu empresa' });
  // Si la actual está en la prueba de 7 días, la nueva vence el mismo día: si no,
  // se quedaría con el plan de la prueba para siempre (nadie la haría vencer).
  const prueba = actual.config?.prueba;
  const enPrueba = prueba?.hasta && !prueba.vencida_at;
  // Auditoría 14/10: el plan es de cada empresa y sigue a su propia suscripción.
  // Antes se copiaba el plan pago (con sus extras y la IA comprada del mes) y las
  // copias lo conservaban aunque se cancelara. Ahora la nueva arranca como una
  // alta nueva: en la beta (si la actual está en la beta y sigue abierta) o en Gratis.
  // Solo se copia un plan que otra cosa hace terminar: la prueba (vence el mismo día) y la beta
  // mientras está abierta (al cerrarla, todas las que tienen "beta" pasan a Gratis).
  let planInicial;
  let iaPrendida = actual.ai_features_enabled ?? true;
  if (enPrueba) {
    const tope = actual.config?.ia?.tope_usd_mes;
    planInicial = { plan: actual.config.plan, ...(typeof tope === 'number' ? { ia: { tope_usd_mes: tope } } : {}), prueba: { ...prueba, avisos: {}, vencida_at: null } };
  } else {
    const enBeta = actual.config?.plan?.id === PLAN_BETA && (await betaAbierta().catch(() => false));
    const base = await planDelCatalogo(enBeta ? PLAN_BETA : PLAN_GRATIS);
    // Verificación final: sin el plan en el catálogo no se arma (un plan vacío no limita nada)
    if (!base) return json(res, 503, { ok: false, error: 'No pudimos armar el plan de la empresa nueva. Probá de nuevo en un rato.' });
    planInicial = configConPlan({}, base, { usuarios: 0, cuentas: 0 });
    iaPrendida = base.funciones?.ia !== false;
  }
  try {
    const w = await crearEmpresa({
      nombre: d.nombre,
      plantillas: d.plantillas ?? actual.plantillas ?? ['ventas'],
      ia: iaPrendida,
      logo_url: actual.logo_url ?? null,
      brand_color: actual.brand_color ?? null,
      config: {
        primer_ingreso: 'pendiente',
        ...planInicial,
        creada_desde: wsId(user),
      },
    });
    const { error } = await supabase.from('team_members').insert({
      workspace_id: w.id,
      email: yo.email,
      name: yo.name,
      role: 'owner',
      roles: ['owner'],
      status: 'activo',
      firebase_uid: user.uid,
      accepted_at: new Date().toISOString(),
    });
    if (error) throw error;
    invalidateWsCache(user.uid);
    json(res, 201, { ok: true, empresa: { id: w.id, nombre: w.commercial_name } });
  } catch (err) {
    supaErr(res, err);
  }
};

/** Personas que ocupan lugar en el plan: activas o con invitación pendiente. */
export async function personasDelPlan(ws) {
  const { count } = await supabase.from('team_members').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('deleted_at', null).neq('status', 'inactivo');
  return count ?? 0;
}

/**
 * GET /api/me/plan — el plan de la empresa (P22): nombre, personas usadas e
 * incluidas y la IA del mes (gastado y tope, con lo que se amplió).
 */
export const handleMiPlan = async (_req, res, _params, _url, user) => {
  // El plan y lo que cuesta es cosa del dueño: el equipo no lo ve (P48)
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const ws = wsId(user);
  const { data: w, error } = await supabase.from('workspaces').select('config, ai_features_enabled').eq('id', ws).maybeSingle();
  if (error) return supaErr(res, error);
  const plan = w?.config?.plan ?? null;
  const [usados, cupo] = await Promise.all([personasDelPlan(ws), cupoDelMes(ws).catch(() => null)]);
  const { extra } = topeSegunConfig(w?.config);
  json(res, 200, {
    ok: true,
    plan,
    prueba: estadoPrueba(w?.config),
    prueba_vencida: !!w?.config?.prueba?.vencida_at,
    usuarios: { usados, incluidos: limitesDe(w?.config).usuarios },
    cuentas_por_canal: limitesDe(w?.config).cuentas_por_canal,
    // Maxi (06/10): la empresa no ve dólares de IA (ni el dueño); solo el medidor. Los dólares, en Super Admin
    ia: { prendida: !!w?.ai_features_enabled, gastado_usd: null, tope_usd: null, extra_usd: esSuperAdmin(user) ? extra : 0, ...resumenUso({ prendida: !!w?.ai_features_enabled, gastado: cupo?.gastado ?? null, tope: cupo?.tope ?? null }) },
  });
};

/**
 * GET /api/me/uso-ia — la barra de uso de la IA (IA1) para cualquiera del
 * equipo: qué porcentaje del cupo del mes se usó y qué pasa al llegar al
 * tope. Los dólares van solo a dueños y administradores.
 */
export const handleUsoIA = async (_req, res, _params, _url, user) => {
  const ws = wsId(user);
  const { data: w, error } = await supabase.from('workspaces').select('config, ai_features_enabled').eq('id', ws).maybeSingle();
  if (error) return supaErr(res, error);
  // Maxi (06/10): los dólares de IA no van a la empresa, ni a dueños; solo al Super Admin
  const gestion = esSuperAdmin(user);
  const [cupo, creditos] = await Promise.all([w?.ai_features_enabled ? cupoDelMes(ws).catch(() => null) : null, estadoCreditos(ws, w?.config).catch(() => null)]);
  const { extra } = topeSegunConfig(w?.config);
  json(res, 200, { ok: true, ...resumenUso({ prendida: !!w?.ai_features_enabled, gastado: cupo?.gastado ?? null, tope: cupo?.tope ?? null, extra, gestion, creditos }) });
};

/** POST /api/empresa/borrado { confirmar_nombre } — CV-159: el dueño pide borrar la empresa (en 30 días). */
export const handlePedirBorrado = async (req, res, _p, _u, user) => {
  if (!requireRole(user, res, ['owner'])) return;
  const d = validar(res, z.object({ confirmar_nombre: z.string().trim().min(1).max(200) }), await readBody(req));
  if (!d) return;
  try {
    const borrado = await pedirBorrado({ user, confirmarNombre: d.confirmar_nombre, req });
    invalidateWsCache();
    json(res, 200, { ok: true, borrado });
  } catch (err) {
    if (err instanceof BorradoRechazado) return json(res, err.status, { ok: false, code: err.code, error: err.message });
    supaErr(res, err);
  }
};

/** DELETE /api/empresa/borrado — CV-159: el dueño se arrepiente. */
export const handleCancelarBorrado = async (req, res, _p, _u, user) => {
  if (!requireRole(user, res, ['owner'])) return;
  try {
    await cancelarBorrado({ user, req });
    invalidateWsCache();
    json(res, 200, { ok: true, borrado: null });
  } catch (err) {
    if (err instanceof BorradoRechazado) return json(res, err.status, { ok: false, code: err.code, error: err.message });
    supaErr(res, err);
  }
};

export const rutas = [
  ['GET', '/api/workspace', handleGetWorkspace],
  ['PUT', '/api/workspace/menu', handleGuardarMenu],
  ['POST', '/api/empresa/borrado', handlePedirBorrado],
  ['DELETE', '/api/empresa/borrado', handleCancelarBorrado],
  ['GET', '/api/me/empresas', handleMisEmpresas],
  ['POST', '/api/me/empresas', handleCrearEmpresa],
  ['GET', '/api/me/plan', handleMiPlan],
  ['GET', '/api/me/uso-ia', handleUsoIA],
];
