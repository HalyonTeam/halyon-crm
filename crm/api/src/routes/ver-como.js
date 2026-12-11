// ─── CV-223 · "Ver como": la empresa de pruebas de Halyon ────────────────────
// Maxi revisa cualquier rubro y cualquier función sin entrar como soporte ni
// armar una demo para cada cosa. Desde Halyon Team (plan Dueño) crea UNA
// empresa de pruebas suya ("Halyon Team · Pruebas"); ahí elige el rubro
// (comercio, ventas, inmobiliaria, turnos, clases, restaurante), prende o
// apaga las funciones y puede mirar cómo se ve con cada plan. Halyon Team, su
// WhatsApp y su agente no se tocan nunca: todo pasa en la de pruebas
// (config.pruebas.es), que arranca sin canales.
import { invalidateWsCache, lugaresDe, requireRole, wsId } from '../auth.js';
import { validar, z } from '../lib/validar.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { supabase } from '../db.js';
import { crearEmpresa } from '../services/empresas.js';
import { guardarConfig } from '../services/config-empresa.js';
import { cambioDeRubro, embudoInicial } from '../services/plantillas.js';
import { configConPlan, esEmpresaDelDueno, PLAN_DUENO, planDelCatalogo } from '../services/planes.js';
import { configPedidos } from '../services/pedidos.js';

/** Los rubros que se pueden mirar, con lo que viene prendido al elegirlos (como en el alta). */
export const RUBROS_PRUEBA = {
  comercio: { nombre: 'Comercio', plantillas: ['ventas'], proyectos: false, pedidos: true },
  ventas: { nombre: 'Ventas y proyectos', plantillas: ['ventas'], proyectos: true, pedidos: false },
  inmobiliaria: { nombre: 'Inmobiliaria', plantillas: ['inmobiliaria'], proyectos: true, pedidos: false },
  turnos: { nombre: 'Turnos', plantillas: ['turnos'], tipo: 'servicios', pedidos: false },
  clases: { nombre: 'Clases', plantillas: ['turnos'], tipo: 'clases', pedidos: false },
  restaurante: { nombre: 'Restaurante', plantillas: ['turnos'], tipo: 'gastronomia', pedidos: true, mesas: true },
};
const IDS_RUBRO = Object.keys(RUBROS_PRUEBA);

/** Los planes con los que se puede mirar (el Dueño trae todo). */
export const PLANES_PRUEBA = [PLAN_DUENO, 'prueba', 'inicial', 'negocio', 'pro']; // 'prueba' es el Gratis

const FUNCIONES = ['pedidos', 'tienda', 'pos', 'cocina', 'fidelidad', 'proyectos'];

const esPruebas = (config) => config?.pruebas?.es === true;

/** Lo prendido de la empresa de pruebas, como lo muestra la pantalla. */
function estadoDe(w) {
  const cfg = w.config ?? {};
  const p = configPedidos(w);
  return {
    rubro: IDS_RUBRO.includes(cfg.pruebas?.rubro) ? cfg.pruebas.rubro : null,
    plan: cfg.plan?.id ?? null,
    funciones: {
      pedidos: p.usar,
      tienda: p.web,
      pos: p.caja,
      cocina: p.cocina,
      fidelidad: cfg.fidelidad?.activa === true,
      proyectos: cfg.proyectos?.usar !== false,
    },
  };
}

/** La empresa de pruebas de la persona (si ya la tiene), entre las suyas como dueña. */
async function pruebasDe(user) {
  const lugares = await lugaresDe(user.uid, user.email || null, user.email_verified === true);
  const ids = [...new Set(lugares.filter((m) => m.role === 'owner' && m.status !== 'inactivo').map((m) => m.workspace_id))];
  if (!ids.length) return null;
  const { data } = await supabase.from('workspaces').select('id, name, commercial_name').in('id', ids).filter('config->pruebas->>es', 'eq', 'true').is('archivada_at', null).limit(1);
  const w = data?.[0];
  return w ? { id: w.id, nombre: w.commercial_name || w.name } : null;
}

async function empresa(ws) {
  const { data } = await supabase.from('workspaces').select('id, name, commercial_name, plantillas, logo_url, brand_color, ai_features_enabled, config').eq('id', ws).maybeSingle();
  return data;
}

/**
 * GET /api/ver-como — en Halyon Team: si ya está la empresa de pruebas; en la
 * de pruebas: el rubro, las funciones y el plan con que se está mirando.
 */
export const handleVerComo = async (_req, res, _p, _u, user) => {
  if (user.soporte || !requireRole(user, res, ['owner'])) {
    if (user.soporte) json(res, 403, { ok: false, error: 'Como soporte no se usa' });
    return;
  }
  const w = await empresa(wsId(user));
  if (!w) return json(res, 404, { ok: false, error: 'No encontramos tu empresa' });
  if (esPruebas(w.config)) {
    // Para "Volver a Halyon Team": la empresa desde la que se creó
    const desde = w.config.creada_desde ? await empresa(w.config.creada_desde) : null;
    return json(res, 200, { ok: true, disponible: true, es_pruebas: true, ...estadoDe(w), volver_a: desde ? { id: desde.id, nombre: desde.commercial_name || desde.name } : null });
  }
  if (!esEmpresaDelDueno(w.config)) return json(res, 200, { ok: true, disponible: false });
  json(res, 200, { ok: true, disponible: true, es_pruebas: false, empresa_pruebas: await pruebasDe(user) });
};

/**
 * POST /api/ver-como/empresa — desde Halyon Team (plan Dueño), crea la
 * empresa de pruebas (una sola por persona; si ya está, la devuelve).
 */
export const handleCrearPruebas = async (_req, res, _p, _u, user) => {
  if (user.soporte || user.empresaDemo || !requireRole(user, res, ['owner'])) {
    if (user.soporte || user.empresaDemo) json(res, 403, { ok: false, error: 'Desde acá no se crea la empresa de pruebas' });
    return;
  }
  const actual = await empresa(wsId(user));
  if (!actual || !esEmpresaDelDueno(actual.config)) return json(res, 403, { ok: false, error: 'Solo desde la empresa con el plan Dueño' });
  const ya = await pruebasDe(user);
  if (ya) return json(res, 200, { ok: true, empresa: ya });
  const { data: yo } = await supabase.from('team_members').select('email, name').eq('id', user.memberId).maybeSingle();
  if (!yo) return json(res, 404, { ok: false, error: 'No encontramos tu usuario' });
  try {
    const w = await crearEmpresa({
      nombre: `${actual.commercial_name || actual.name} · Pruebas`,
      plantillas: RUBROS_PRUEBA.comercio.plantillas,
      ia: actual.ai_features_enabled ?? true,
      logo_url: actual.logo_url ?? null,
      brand_color: actual.brand_color ?? null,
      config: {
        // Sin el primer ingreso: es para revisar, no para arrancar un negocio
        primer_ingreso: 'hecho',
        plan: actual.config.plan,
        ...(actual.config?.ia ? { ia: actual.config.ia } : {}),
        pruebas: { es: true, rubro: 'comercio' },
        pedidos: { usar: true },
        proyectos: { usar: false },
        creada_desde: actual.id,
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
    json(res, 201, { ok: true, empresa: { id: w.id, nombre: w.commercial_name || w.name } });
  } catch (err) {
    supaErr(res, err);
  }
};

const esquema = z
  .object({
    rubro: z.enum(IDS_RUBRO).optional(),
    funciones: z.object(Object.fromEntries(FUNCIONES.map((f) => [f, z.boolean().optional()]))).optional(),
    plan: z.enum(PLANES_PRUEBA).optional(),
  })
  .refine((d) => d.rubro || d.plan || (d.funciones && Object.keys(d.funciones).length), { message: 'Nada para cambiar' });

/** Cómo queda la configuración al elegir un rubro (lo que viene prendido, como en el alta). */
export function conRubro(cfg, id) {
  const r = RUBROS_PRUEBA[id];
  const nueva = { ...cfg, pruebas: { ...(cfg.pruebas ?? {}), es: true, rubro: id } };
  if (r.tipo) nueva.turnos = { ...(cfg.turnos ?? {}), tipo: r.tipo };
  // El embudo vuelve al del rubro (el de ventas no sirve para una inmobiliaria)
  const { etapas: _viejas, ...embudo } = cfg.embudo ?? {};
  const etapas = embudoInicial(r.plantillas);
  nueva.embudo = etapas ? { ...embudo, etapas } : embudo;
  nueva.proyectos = { ...(cfg.proyectos ?? {}), usar: r.proyectos !== false };
  nueva.pedidos = { ...(cfg.pedidos ?? {}), usar: r.pedidos === true };
  if (r.mesas) nueva.pedidos = { ...nueva.pedidos, caja: true, cocina: true, entrega: { ...(cfg.pedidos?.entrega ?? {}), retiro: true, mesa: true, envio: true } };
  return nueva;
}

/** Cómo queda la configuración al prender o apagar funciones. */
export function conFunciones(cfg, f) {
  const nueva = { ...cfg, pedidos: { ...(cfg.pedidos ?? {}) } };
  if (f.pedidos !== undefined) nueva.pedidos.usar = f.pedidos;
  if (f.tienda !== undefined) nueva.pedidos.web = f.tienda;
  if (f.pos !== undefined) nueva.pedidos.caja = f.pos;
  if (f.cocina !== undefined) nueva.pedidos.cocina = f.cocina;
  // La tienda, el POS y la cocina son de Pedidos: prenderlos prende Pedidos
  if (f.tienda || f.pos || f.cocina) nueva.pedidos.usar = true;
  if (f.fidelidad !== undefined) nueva.fidelidad = { ...(cfg.fidelidad ?? {}), activa: f.fidelidad };
  if (f.proyectos !== undefined) nueva.proyectos = { ...(cfg.proyectos ?? {}), usar: f.proyectos };
  return nueva;
}

/**
 * PUT /api/ver-como { rubro?, funciones?, plan? } — solo en la empresa de
 * pruebas y por su dueño. Cambia al instante; nada de esto toca Halyon Team.
 */
export const handleGuardarVerComo = async (req, res, _p, _u, user) => {
  if (user.soporte || !requireRole(user, res, ['owner'])) {
    if (user.soporte) json(res, 403, { ok: false, error: 'Como soporte no se usa' });
    return;
  }
  const d = validar(res, esquema, await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  const w = await empresa(ws);
  if (!w) return json(res, 404, { ok: false, error: 'No encontramos tu empresa' });
  if (!esPruebas(w.config)) return json(res, 403, { ok: false, code: 'no_pruebas', error: 'Esto se usa solo en la empresa de pruebas' });
  let cfg = { ...(w.config ?? {}) };
  if (d.rubro) cfg = conRubro(cfg, d.rubro);
  if (d.funciones) cfg = conFunciones(cfg, d.funciones);
  if (d.plan) {
    const plan = await planDelCatalogo(d.plan);
    if (!plan) return json(res, 400, { ok: false, error: 'Ese plan no está en el catálogo' });
    cfg = configConPlan(cfg, plan, null);
  }
  if (d.rubro) {
    const { error } = await supabase.from('workspaces').update(cambioDeRubro(RUBROS_PRUEBA[d.rubro].plantillas)).eq('id', ws);
    if (error) return supaErr(res, error);
  }
  const { data, error } = await guardarConfig(ws, w.config, cfg);
  if (error) return supaErr(res, error);
  invalidateWsCache();
  json(res, 200, { ok: true, ...estadoDe({ ...w, config: data }) });
};

export const rutas = [
  ['GET', '/api/ver-como', handleVerComo],
  ['POST', '/api/ver-como/empresa', handleCrearPruebas],
  ['PUT', '/api/ver-como', handleGuardarVerComo],
];
