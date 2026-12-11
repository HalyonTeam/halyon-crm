// Super Admin prolijo (Bloque 1 de la etapa 4): Resumen con la salud del
// sistema (SA-1, SA-9), catálogo de planes (SA-5), solicitudes paginadas con
// acciones de a varias (SA-6), actividad filtrable (SA-7) y todas las cuentas
// de canal con su salud y el webhook (SA-8). Solo el Super Admin.
import { requireSuperAdmin } from '../auth.js';
import { APP_URL, MARCA } from '../config.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { uuid, validar, z } from '../lib/validar.js';
import { listarWebhooks, zernioConfig } from '../lib/zernio.js';
import { auditar } from '../services/auditoria.js';
import { cambiarProveedorDeTexto, consumoIA, estadoDeLasIAs, olvidarCupo } from '../services/ia.js';
import { esquemaCanales, FUNCIONES_PLAN, incluyeDe, listarPlanes, planDelCatalogo, propagarPlan } from '../services/planes.js';
import { IDS_PLANTILLAS } from '../services/plantillas.js';
import { habilitarAlta, listarRegistros } from '../services/registro.js';
import { cerrarLaBeta, cupoBeta, DIAS_PRUEBA } from '../services/prueba.js';
import { mailDelSistemaListo, mandarPlantilla } from '../lib/email.js';
import { avisosDelSuperAdmin } from '../services/notificaciones.js';
import { alertasDe, cuentaParaSuper, cuentasPorEmpresa, fallidosPorEmpresa } from '../services/super-cabina.js';
import { estadoDeSalud, saludDe } from '../services/salud-canal.js';
import { clientesVivos, personasDe, seriesInicio } from '../services/super-numeros.js';
import { resumenTrabajos } from '../services/trabajos.js';
import { estadoDelBackup } from '../services/vigilar-backup.js';
import { cuentasZernioConEmpresa } from '../services/zernio-cuentas.js';

const OFFSET_H = 3;
const inicioMes = () => {
  const a = new Date(Date.now() - OFFSET_H * 3_600_000);
  return new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1, OFFSET_H));
};
const nombreDe = (w) => (w ? w.commercial_name || w.name : null);

// ─── Resumen y salud del sistema (SA-1, SA-9) ──────────────────────────────

/** Lo último que llegó de afuera: un mensaje recibido o un aviso del proveedor. */
async function ultimoWebhook() {
  const [{ data: msj }, { data: ev }] = await Promise.all([
    supabase.from('mensajes').select('created_at').eq('direction', 'inbound').order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('trabajos').select('created_at').in('tipo', ['zernio_evento', 'zernio_mensaje']).order('created_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  return [msj?.created_at, ev?.created_at].filter(Boolean).sort().at(-1) ?? null;
}

/** Último mensaje recibido y enviado por cuenta, de una sola vez (para la salud de cada cuenta). */
async function ultimosPorCuenta() {
  const ultimo = async (dir) => {
    const { data } = await supabase.rpc('halyon_ultimos_mensajes_por_cuenta', { p_direccion: dir }).then(
      (r) => r,
      () => ({ data: null }),
    );
    return new Map((data ?? []).map((r) => [`${r.workspace_id}|${r.clave}`, r.ultimo]));
  };
  const [rec, env] = await Promise.all([ultimo('inbound'), ultimo('outbound')]);
  return { rec, env };
}

export const handleResumen = async (_req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const desde = inicioMes().toISOString();
  const [empresas, ia, mensajes, turnos, trabajos, webhook, backup, cuentas, fallidos, solicitudes, registros, avisos] = await Promise.all([
    supabase.from('workspaces').select('id, name, commercial_name, suspendida_at, archivada_at, plantillas, config, created_at'),
    consumoIA(null, desde).catch(() => ({ usd: 0, pedidos: 0 })),
    supabase.from('mensajes').select('id', { count: 'exact', head: true }).gte('created_at', desde),
    supabase.from('appointments').select('id', { count: 'exact', head: true }).is('deleted_at', null).gte('created_at', desde),
    resumenTrabajos().catch(() => null),
    ultimoWebhook().catch(() => null),
    estadoDelBackup().catch(() => ({ estado: 'desconocido' })),
    cuentasPorEmpresa().catch(() => new Map()),
    fallidosPorEmpresa().catch(() => new Map()),
    supabase.from('pending_signups').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    supabase.from('registros').select('id', { count: 'exact', head: true }).eq('estado', 'pendiente').gte('created_at', new Date(Date.now() - 14 * 86_400_000).toISOString()),
    avisosDelSuperAdmin().catch(() => []),
  ]);
  // CV-71: las altas que esperan que las habiliten (lo primero que hay que hacer hoy)
  const altas = (empresas.data ?? [])
    .filter((w) => !w.archivada_at && w.config?.alta?.estado === 'esperando')
    .map((w) => ({ id: w.id, nombre: nombreDe(w), pedida_at: w.config?.alta?.pedida_at ?? w.created_at }))
    .sort((a, b) => String(a.pedida_at).localeCompare(String(b.pedida_at)));
  const lista = (empresas.data ?? []).filter((w) => !w.archivada_at);
  // Pruebas de 7 días en curso (Bloque 8) y las que vencen en los próximos 3 días
  const ahora = Date.now();
  // Las altas que todavía esperan que las habiliten no cuentan como prueba en curso (CV-71)
  const enPrueba = lista.filter((w) => w.config?.alta?.estado !== 'esperando' && w.config?.prueba?.hasta && !w.config.prueba.vencida_at && new Date(w.config.prueba.hasta) > ahora);
  // Empresas con algo roto (cuenta caída, trabajos fallidos): se ven primero
  const conProblemas = lista
    .map((w) => ({ w, alertas: alertasDe({ empresa: w, cuentas: cuentas.get(w.id) ?? [], fallidos: fallidos.get(w.id) ?? 0 }).filter((a) => a.nivel === 'problema') }))
    .filter((x) => x.alertas.length)
    .map(({ w, alertas }) => ({ id: w.id, nombre: nombreDe(w), alertas }));
  const todasLasCuentas = [...cuentas.values()].flat().filter((c) => c.canal !== 'email');
  // A23: el estado de cada cuenta con la misma regla que Canales (la de la empresa y la del Super Admin)
  const { rec } = await ultimosPorCuenta().catch(() => ({ rec: new Map() }));
  const estados = todasLasCuentas.map((c) => estadoDeSalud(c, saludDe(c, { ultimo_recibido: rec.get(`${c.workspace_id}|${c.clave}`) ?? null })));
  // S1: los clientes vivos y sus personas, con la misma cuenta que la tarjeta del mes y Pipo (sin Halyon ni las demo)
  const vivos = clientesVivos(empresas.data ?? []);
  const personas = await personasDe(vivos.map((w) => w.id)).catch(() => 0);
  json(res, 200, {
    ok: true,
    empresas: {
      total: lista.length,
      activas: lista.filter((w) => !w.suspendida_at).length,
      suspendidas: lista.filter((w) => w.suspendida_at).length,
      por_plantilla: Object.fromEntries(IDS_PLANTILLAS.map((p) => [p, lista.filter((w) => (w.plantillas ?? []).includes(p)).length])),
      con_problemas: conProblemas,
    },
    // S1: "9 clientes (1 en prueba)": sin la de Halyon ni las demo
    clientes: { activos: vivos.length, en_prueba: vivos.filter((w) => enPrueba.includes(w)).length },
    usuarios_activos: personas,
    solicitudes_pendientes: solicitudes.count ?? 0,
    altas_esperando: altas,
    // A8: su bandeja (tope general de la IA, backup, cuentas sin empresa…), agrupada
    avisos: avisos.map(({ tipo, titulo, cuerpo, link, created_at, veces }) => ({ tipo, titulo, cuerpo, link, created_at, veces })),
    registros_pendientes: registros.count ?? 0,
    pruebas: {
      activas: enPrueba.length,
      por_vencer: enPrueba.filter((w) => new Date(w.config.prueba.hasta) - ahora <= 3 * 86_400_000).length,
      empresas: enPrueba
        .map((w) => ({ id: w.id, nombre: nombreDe(w), hasta: w.config.prueba.hasta }))
        .sort((a, b) => a.hasta.localeCompare(b.hasta))
        .slice(0, 10),
    },
    mes: { ia_usd: Math.round(ia.usd * 100) / 100, mensajes: mensajes.count ?? 0, turnos: turnos.count ?? 0 },
    salud: {
      trabajos: trabajos ? { pendientes: trabajos.pendientes, fallidos: trabajos.fallidos.length } : null,
      ultimo_webhook: webhook,
      backup: backup ?? { estado: 'desconocido' },
      cuentas: {
        total: todasLasCuentas.length,
        conectadas: estados.filter((e) => e === 'conectada').length,
        para_revisar: estados.filter((e) => e === 'revisar').length,
        con_problemas: estados.filter((e) => e === 'problema').length,
      },
      zernio: { configurado: zernioConfig.hasApiKey, simulado: !!zernioConfig.simulado },
    },
  });
};

/** GET /api/super/series?meses=6 (CV-71): los gráficos de Inicio, por mes. */
export const handleSeries = async (_req, res, _params, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const meses = Math.min(12, Math.max(3, Number(url?.searchParams.get('meses')) || 6));
  try {
    json(res, 200, { ok: true, ...(await seriesInicio({ meses })) });
  } catch (err) {
    supaErr(res, err);
  }
};

// ─── Catálogo de planes (SA-5) ──────────────────────────────────────────────

export const handlePlanes = async (_req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  try {
    const [planes, { data: ws }] = await Promise.all([listarPlanes(), supabase.from('workspaces').select('config').is('archivada_at', null)]);
    const usos = new Map();
    for (const w of ws ?? []) {
      const id = w.config?.plan?.id;
      if (id) usos.set(id, (usos.get(id) ?? 0) + 1);
    }
    json(res, 200, { ok: true, planes: planes.map((p) => ({ ...p, empresas: usos.get(p.id) ?? 0 })), beta_cupo: cupoBeta() });
  } catch (err) {
    supaErr(res, err);
  }
};

const numONull = (max) => z.number().min(0).max(max).nullable();
const esquemaPlan = z.object({
  nombre: z.string().trim().min(2).max(40),
  descripcion: z.string().trim().max(300).optional(),
  precio_ars: numONull(100_000_000).optional(),
  precio_usd: numONull(100_000).optional(),
  usuarios: z.number().int().min(1).max(500).nullable().optional(),
  cuentas_por_canal: z.number().int().min(0).max(50).nullable().optional(),
  // 05/10: canales por tipo y en total, y lo que sale uno de más
  canales: esquemaCanales.nullable().optional(),
  canal_extra_usd: numONull(1000).optional(),
  // CV-193: lo que sale sumar el POS (si el plan no lo trae)
  pos_extra_usd: numONull(1000).optional(),
  ia_usd_mes: numONull(5000).optional(),
  // CV-71: el tope de contactos cargados a mano y un interruptor por función
  contactos_max: z.number().int().min(0).max(10_000_000).nullable().optional(),
  funciones: z.object(Object.fromEntries(FUNCIONES_PLAN.map((k) => [k, z.boolean()]))).partial().strict().optional(),
  // "Qué incluye" se arma solo (incluyeDe); se acepta por compatibilidad y se ignora
  incluye: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
  agregados: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
  orden: z.number().int().min(0).max(1000).optional(),
  activo: z.boolean().optional(),
});

const slugPlan = (t) =>
  String(t)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

export const handleCrearPlan = async (req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, esquemaPlan, await readBody(req));
  if (!d) return;
  const id = slugPlan(d.nombre);
  if (id.length < 2) return json(res, 400, { ok: false, error: 'Poné un nombre con letras' });
  const { data, error } = await supabase.from('planes').insert({ id, ...d, incluye: incluyeDe(d) }).select('*').single();
  if (error) {
    if (error.code === '23505') return json(res, 409, { ok: false, error: 'Ya hay un plan con ese nombre' });
    return supaErr(res, error);
  }
  await auditar({ user, workspaceId: null, accion: 'plan_nuevo', detalle: { plan: id }, req });
  json(res, 201, { ok: true, plan: data });
};

export const handleCambiarPlan = async (req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, esquemaPlan.partial(), await readBody(req));
  if (!d) return;
  const antes = await planDelCatalogo(id).catch(() => null);
  if (!antes) return json(res, 404, { ok: false, error: 'Plan no encontrado' });
  // CV-71: las funciones se suman a las que ya tenía y "qué incluye" se vuelve a armar
  const funciones = d.funciones ? { ...(antes.funciones ?? {}), ...d.funciones } : undefined;
  const nuevo = { ...antes, ...d, ...(funciones ? { funciones } : {}) };
  const cambio = { ...d, ...(funciones ? { funciones } : {}), incluye: incluyeDe(nuevo), updated_at: new Date().toISOString() };
  const { data, error } = await supabase.from('planes').update(cambio).eq('id', id).select('*').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Plan no encontrado' });
  // Las empresas con este plan toman los límites nuevos
  const [plan] = (await listarPlanes()).filter((p) => p.id === id);
  const empresas = await propagarPlan(plan);
  await auditar({ user, workspaceId: null, accion: 'plan_cambio', detalle: { plan: id, cambios: d, empresas }, req });
  json(res, 200, { ok: true, plan, empresas });
};

/**
 * POST /api/super/planes/beta/cerrar { confirmar: true } — 06/10: todas las
 * empresas del plan Beta pasan a Gratis (marcadas por haber estado en la beta)
 * y la beta se apaga: las altas nuevas vuelven a la prueba de 14 días.
 */
export const handleCerrarBeta = async (req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, z.object({ confirmar: z.literal(true) }), await readBody(req));
  if (!d) return;
  try {
    const empresas = await cerrarLaBeta();
    for (const e of empresas) olvidarCupo(e.id);
    await auditar({ user, workspaceId: null, accion: 'beta_cerrada', detalle: { empresas: empresas.map((e) => e.id) }, req });
    json(res, 200, { ok: true, empresas });
  } catch (err) {
    if (err.status) return json(res, err.status, { ok: false, error: err.message });
    supaErr(res, err);
  }
};

// ─── Solicitudes (SA-6) ─────────────────────────────────────────────────────

const POR_PAGINA = 25;

export const handleSolicitudes = async (_req, res, _params, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const pagina = Math.max(1, Number(url.searchParams.get('pagina')) || 1);
  const estado = ['pending', 'rejected', 'approved'].includes(url.searchParams.get('estado')) ? url.searchParams.get('estado') : 'pending';
  const buscar = (url.searchParams.get('q') || '').trim().slice(0, 80);
  let q = supabase
    .from('pending_signups')
    .select('id, firebase_uid, email, display_name, status, attempts, attempted_at, last_attempt_at, decided_at', { count: 'exact' })
    .eq('status', estado)
    .order('last_attempt_at', { ascending: false })
    .range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1);
  if (buscar) q = q.or(`email.ilike.%${buscar.replace(/[%,()]/g, '')}%,display_name.ilike.%${buscar.replace(/[%,()]/g, '')}%`);
  const { data, count, error } = await q;
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, solicitudes: data ?? [], total: count ?? 0, pagina, por_pagina: POR_PAGINA });
};

const esquemaAcciones = z.discriminatedUnion('accion', [
  z.object({ accion: z.literal('rechazar'), ids: z.array(uuid).min(1).max(200) }),
  z.object({ accion: z.literal('ignorar'), ids: z.array(uuid).min(1).max(200) }),
  z.object({ accion: z.literal('aprobar'), ids: z.array(uuid).min(1).max(50), empresa_id: uuid, rol: z.enum(['owner', 'admin', 'vendedor', 'operador', 'viewer']) }),
]);

/**
 * POST /api/super/solicitudes/acciones — de a varias:
 *  - rechazar: no vuelve a aparecer aunque intente de nuevo;
 *  - ignorar: se borra; si vuelve a intentar, aparece otra vez;
 *  - aprobar: queda invitada en la empresa elegida (entra con su mail).
 */
export const handleAccionesSolicitudes = async (req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, esquemaAcciones, await readBody(req));
  if (!d) return;
  const ahora = new Date().toISOString();
  if (d.accion === 'ignorar') {
    const { data, error } = await supabase.from('pending_signups').delete().in('id', d.ids).select('id');
    if (error) return supaErr(res, error);
    await auditar({ user, workspaceId: null, accion: 'solicitudes', detalle: { accion: 'ignorar', cantidad: data.length }, req });
    return json(res, 200, { ok: true, hechas: data.length });
  }
  if (d.accion === 'rechazar') {
    const { data, error } = await supabase.from('pending_signups').update({ status: 'rejected', decided_at: ahora }).in('id', d.ids).eq('status', 'pending').select('id');
    if (error) return supaErr(res, error);
    await auditar({ user, workspaceId: null, accion: 'solicitudes', detalle: { accion: 'rechazar', cantidad: data.length }, req });
    return json(res, 200, { ok: true, hechas: data.length });
  }
  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name').eq('id', d.empresa_id).maybeSingle();
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  const { data: sols, error } = await supabase.from('pending_signups').select('id, email, display_name').in('id', d.ids).eq('status', 'pending');
  if (error) return supaErr(res, error);
  const sinMail = sols.filter((s) => !s.email);
  const conMail = sols.filter((s) => s.email);
  // Quien ya está en el equipo queda como está: aprobar no le cambia el rol ni lo deja "pendiente"
  const { data: yaEstan } = await supabase.from('team_members').select('email').eq('workspace_id', w.id).is('deleted_at', null).neq('status', 'inactivo').in('email', conMail.map((s) => s.email.toLowerCase()));
  const adentro = new Set((yaEstan ?? []).map((m) => m.email.toLowerCase()));
  for (const s of conMail.filter((x) => !adentro.has(x.email.toLowerCase()))) {
    const { error: e2 } = await supabase.from('team_members').upsert(
      { workspace_id: w.id, email: s.email.toLowerCase(), name: s.display_name || s.email, role: d.rol, roles: [d.rol], status: 'pendiente', invited_by: user.email ?? MARCA.nombreCorto, invited_at: ahora, deleted_at: null },
      { onConflict: 'workspace_id,email' },
    );
    if (e2) return supaErr(res, e2);
  }
  if (conMail.length) await supabase.from('pending_signups').update({ status: 'approved', decided_at: ahora }).in('id', conMail.map((s) => s.id));
  await auditar({ user, workspaceId: w.id, accion: 'solicitudes', detalle: { accion: 'aprobar', cantidad: conMail.length, rol: d.rol }, req });
  json(res, 200, { ok: true, hechas: conMail.length, sin_mail: sinMail.length, empresa: nombreDe(w) });
};

/** POST /api/super/solicitudes/limpiar { dias } — borra las rechazadas y las que esperan hace más de N días. */
export const handleLimpiarSolicitudes = async (req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, z.object({ dias: z.number().int().min(1).max(365) }), await readBody(req));
  if (!d) return;
  const antes = new Date(Date.now() - d.dias * 86_400_000).toISOString();
  // CV-149: también los registros del alta nueva que nunca se terminaron (más de 14 días: el link ya no sirve)
  const hace14 = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const [a, b, c] = await Promise.all([
    supabase.from('pending_signups').delete().eq('status', 'rejected').select('id'),
    supabase.from('pending_signups').delete().eq('status', 'pending').lt('last_attempt_at', antes).select('id'),
    supabase.from('registros').delete().eq('estado', 'pendiente').lt('created_at', hace14).select('id'),
  ]);
  if (a.error || b.error || c.error) return supaErr(res, a.error || b.error || c.error);
  const borradas = (a.data?.length ?? 0) + (b.data?.length ?? 0) + (c.data?.length ?? 0);
  await auditar({ user, workspaceId: null, accion: 'solicitudes', detalle: { accion: 'limpiar', dias: d.dias, cantidad: borradas }, req });
  json(res, 200, { ok: true, borradas });
};

/** CV-149: DELETE /api/super/registros/:id — borra un registro sin terminar (por ejemplo, uno de prueba). Los completos no se tocan. */
export const handleBorrarRegistro = async (req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  if (!uuid.safeParse(id).success) return json(res, 400, { ok: false, error: 'Registro inválido' });
  const { data, error } = await supabase.from('registros').delete().eq('id', id).eq('estado', 'pendiente').select('email').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Ese registro ya no está o ya se completó' });
  await auditar({ user, workspaceId: null, accion: 'registro_borrado', detalle: { email: data.email }, req });
  json(res, 200, { ok: true });
};

// ─── Actividad (SA-7) ───────────────────────────────────────────────────────

/** Tipos de movimiento, para filtrar sin conocer cada acción. */
export const TIPOS_ACTIVIDAD = {
  empresas: ['alta', 'cambio', 'suspension', 'reactivacion', 'archivo', 'desarchivo', 'eliminacion'],
  soporte: ['soporte_entrada', 'soporte_cambio', 'soporte_salida'],
  equipo: ['invitacion', 'baja_miembro', 'solicitudes', 'registro', 'registro_borrado'],
  canales: ['zernio_cuenta', 'zernio_cuenta_quitada'],
  planes: ['plan_nuevo', 'plan_cambio', 'prueba', 'beta_cerrada'],
};

export const handleActividad = async (_req, res, _params, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const pagina = Math.max(1, Number(url.searchParams.get('pagina')) || 1);
  const empresa = url.searchParams.get('empresa');
  const tipo = url.searchParams.get('tipo');
  let q = supabase
    .from('auditoria')
    .select('id, created_at, actor_email, accion, detalle, workspace:workspaces(id, name, commercial_name)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((pagina - 1) * 50, pagina * 50 - 1);
  if (empresa && uuid.safeParse(empresa).success) q = q.eq('workspace_id', empresa);
  if (tipo && TIPOS_ACTIVIDAD[tipo]) q = q.in('accion', TIPOS_ACTIVIDAD[tipo]);
  const { data, count, error } = await q;
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, actividad: data ?? [], total: count ?? 0, pagina, por_pagina: 50 });
};

// ─── Canales de todas las empresas (SA-8) ───────────────────────────────────

export const handleCanalesGlobal = async (_req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const [cuentasMap, { data: ws }] = await Promise.all([cuentasPorEmpresa(), supabase.from('workspaces').select('id, name, commercial_name')]);
  const empresas = new Map((ws ?? []).map((w) => [w.id, nombreDe(w)]));
  const ids = [...cuentasMap.values()].flat().filter((c) => c.canal !== 'email');
  const { rec, env } = await ultimosPorCuenta();
  const cuentas = ids.map((c) => ({
    ...cuentaParaSuper(c, { ultimo_recibido: rec.get(`${c.workspace_id}|${c.clave}`) ?? null, ultimo_enviado: env.get(`${c.workspace_id}|${c.clave}`) ?? null }),
    empresa: { id: c.workspace_id, nombre: empresas.get(c.workspace_id) ?? '—' },
  }));
  let zernio = { configurado: zernioConfig.hasApiKey, simulado: !!zernioConfig.simulado, libres: [], webhooks: [], error: null };
  if (zernioConfig.hasApiKey) {
    try {
      const [todas, webhooks] = await Promise.all([cuentasZernioConEmpresa(), listarWebhooks()]);
      zernio.libres = todas.filter((a) => !a.empresa);
      zernio.webhooks = webhooks.map((w) => ({ nombre: w.name, url: w.url, activo: w.isActive !== false, eventos: (w.events ?? []).length }));
    } catch (err) {
      console.error('[super canales]', err.message);
      zernio.error = 'Zernio no respondió';
    }
  }
  json(res, 200, { ok: true, cuentas, zernio, ultimo_webhook: await ultimoWebhook().catch(() => null) });
};

/** GET /api/super/registros?estado=pendiente|completado&pagina= — altas por cuenta propia (Bloque 8). */
export const handleRegistros = async (_req, res, _params, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const pagina = Math.max(1, Number(url.searchParams.get('pagina')) || 1);
  const estado = ['pendiente', 'completado'].includes(url.searchParams.get('estado')) ? url.searchParams.get('estado') : null;
  const { registros, total } = await listarRegistros({ estado, pagina, porPagina: POR_PAGINA });
  json(res, 200, { ok: true, registros, total, pagina, por_pagina: POR_PAGINA });
};

/** GET /api/super/altas (CV-68, modo beta): las empresas que se anotaron y esperan que las habiliten. */
export const handleAltas = async (_req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const { data, error } = await supabase
    .from('workspaces')
    .select('id, name, commercial_name, slug, plantillas, created_at, config')
    .eq('config->alta->>estado', 'esperando')
    .is('archivada_at', null)
    .order('created_at', { ascending: true })
    .limit(100);
  if (error) return supaErr(res, error);
  const ids = (data ?? []).map((w) => w.id);
  const { data: duenos } = ids.length ? await supabase.from('team_members').select('workspace_id, name, email, telefono').in('workspace_id', ids).eq('role', 'owner').is('deleted_at', null) : { data: [] };
  const porEmpresa = new Map((duenos ?? []).map((d) => [d.workspace_id, d]));
  json(res, 200, {
    ok: true,
    altas: (data ?? []).map((w) => ({
      id: w.id,
      nombre: w.commercial_name || w.name,
      direccion: w.slug,
      plantillas: w.plantillas,
      tipo_negocio: w.config?.turnos?.tipo ?? null,
      pedida_at: w.config?.alta?.pedida_at ?? w.created_at,
      plan_elegido: w.config?.registro?.plan_elegido ?? null,
      respuestas: w.config?.registro?.respuestas ?? {},
      dueno: porEmpresa.get(w.id) ?? null,
    })),
  });
};

/** POST /api/super/altas/:id/habilitar (CV-68): la habilita, arranca su prueba y le avisa por mail. */
export const handleHabilitarAlta = async (_req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const r = await habilitarAlta(id, user.email ?? user.uid);
  if (!r) return json(res, 409, { ok: false, error: 'Esa empresa no estaba esperando que la habiliten.' });
  await auditar({ user, workspaceId: id, accion: 'alta_habilitada', detalle: { nombre: r.nombre, prueba_hasta: r.prueba_hasta } });
  if (r.dueno?.email && mailDelSistemaListo()) {
    mandarPlantilla('bienvenida', { nombre: r.dueno.name, negocio: r.nombre, diasPrueba: DIAS_PRUEBA, link: `${APP_URL}/crm/hoy` }, { to: r.dueno.email }).then((x) => !x.ok && console.warn('[altas] mail falló:', x.error));
  }
  json(res, 200, { ok: true, empresa: { id: r.id, nombre: r.nombre, prueba_hasta: r.prueba_hasta } });
};

/** GET /api/super/ia (CV-217): qué IA contesta primero y cuáles tienen su clave (nunca las claves). */
const handleIA = async (_req, res, _p, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  try {
    json(res, 200, { ok: true, ...(await estadoDeLasIAs()) });
  } catch (err) {
    supaErr(res, err);
  }
};

/** PUT /api/super/ia { principal } — cambia la IA principal; la otra queda de respaldo. */
const handleCambiarIA = async (req, res, _p, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, z.object({ principal: z.enum(['openai', 'anthropic']) }).strict(), await readBody(req));
  if (!d) return;
  const antes = await estadoDeLasIAs();
  if (!antes[d.principal].conectada) {
    return json(res, 409, { ok: false, code: 'ia_sin_clave', error: d.principal === 'anthropic' ? 'Claude todavía no tiene su clave en el servidor (ANTHROPIC_API_KEY).' : 'OpenAI no tiene su clave en el servidor (OPENAI_API_KEY).' });
  }
  try {
    await cambiarProveedorDeTexto(d.principal, user);
    await auditar({ user, workspaceId: null, accion: 'ia_principal', detalle: { antes: antes.principal, ahora: d.principal }, req });
    json(res, 200, { ok: true, ...(await estadoDeLasIAs()) });
  } catch (err) {
    supaErr(res, err);
  }
};

export const rutas = [
  ['GET', '/api/super/ia', handleIA],
  ['PUT', '/api/super/ia', handleCambiarIA],
  ['GET', '/api/super/altas', handleAltas],
  ['POST', '/api/super/altas/:id/habilitar', handleHabilitarAlta],
  ['GET', '/api/super/resumen', handleResumen],
  ['GET', '/api/super/series', handleSeries],
  ['GET', '/api/super/registros', handleRegistros],
  ['DELETE', '/api/super/registros/:id', handleBorrarRegistro],
  ['GET', '/api/super/planes', handlePlanes],
  ['POST', '/api/super/planes', handleCrearPlan],
  ['PATCH', '/api/super/planes/:id', handleCambiarPlan],
  ['POST', '/api/super/planes/beta/cerrar', handleCerrarBeta],
  ['GET', '/api/super/solicitudes', handleSolicitudes],
  ['POST', '/api/super/solicitudes/acciones', handleAccionesSolicitudes],
  ['POST', '/api/super/solicitudes/limpiar', handleLimpiarSolicitudes],
  ['GET', '/api/super/actividad', handleActividad],
  ['GET', '/api/super/canales', handleCanalesGlobal],
];
