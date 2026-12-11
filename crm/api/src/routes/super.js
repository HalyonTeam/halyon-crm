// Super Admin (solo Halyon, por SUPER_ADMIN_UID o un mail verificado de SUPER_ADMIN_EMAILS): alta de empresas con su
// plantilla, cambios, suspensión, consumo, invitaciones, link de WhatsApp y
// entrada como soporte. Todo queda en la auditoría.
import { invalidateWsCache, requireSuperAdmin } from '../auth.js';
import { APP_URL, MARCA, SUPER_ADMIN_EMAILS } from '../config.js';
import { supabase } from '../db.js';
import { mailDelSistemaListo, mandarPlantilla } from '../lib/email.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { uuid, validar, z } from '../lib/validar.js';
import { auditar } from '../services/auditoria.js';
import { consumoIA, mesActual, olvidarCupo, TOPE_POR_DEFECTO, topeSegunConfig } from '../services/ia.js';
import { procesarTrabajos, reintentarTrabajo, resumenTrabajos } from '../services/trabajos.js';
import { borrarMediosDeEmpresa } from '../services/medios.js';
import { cambioDeRubro, IDS_PLANTILLAS, PLANTILLAS } from '../services/plantillas.js';
import { zernioConfig } from '../lib/zernio.js';
import { asignarCuentaZernio, cuentasZernioConEmpresa, quitarCuentaZernio } from '../services/zernio-cuentas.js';
import { renombrarPerfilDeEmpresa } from '../services/zernio-perfil.js';
import { cambiarDireccion, crearEmpresa, idDelAltaDelSuperAdmin } from '../services/empresas.js';
import { configConPlan, esEmpresaDelDueno, esquemaCanales, FUNCIONES_PLAN, PLAN_A_MEDIDA, planDelCatalogo, puedeVariosRubros } from '../services/planes.js';
import { alertasDe, cuentaParaSuper, cuentasPorEmpresa, estadoDe, fallidosPorEmpresa, ultimosMensajes } from '../services/super-cabina.js';
import { todas } from '../lib/consultas.js';
import { desconectarCanalesSinPlan, DIAS_PRUEBA, extenderPrueba, vencerPrueba } from '../services/prueba.js';
import { guardarConfig } from '../services/config-empresa.js';
import { linkParaContrasena } from './entrar.js';

const OFFSET_H = 3;
const inicioMes = (atras = 0) => {
  const a = new Date(Date.now() - OFFSET_H * 3_600_000);
  return new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() - atras, 1, OFFSET_H));
};

const CONSUMO_VACIO = { ia_usd: 0, ia_pedidos: 0, mensajes_recibidos: 0, mensajes_enviados: 0, mensajes_bot: 0, turnos: 0 };

/**
 * Consumo de varias empresas entre dos fechas, en una sola consulta (0070,
 * super_consumo_empresas): IA, mensajes recibidos, enviados, del agente y
 * turnos nuevos. Antes eran cinco consultas por empresa. Devuelve Map(id → consumo).
 */
async function consumoDeEmpresas(ids, desde, hasta = new Date()) {
  const por = new Map();
  if (!ids.length) return por;
  const { data, error } = await supabase.rpc('super_consumo_empresas', { p_ids: ids, p_desde: desde.toISOString(), p_hasta: hasta.toISOString() });
  if (error) console.error('[super] no se pudo leer el consumo:', error.message);
  for (const f of data ?? []) {
    por.set(f.workspace_id, {
      ia_usd: Math.round(Number(f.ia_usd) * 100) / 100,
      ia_pedidos: Number(f.ia_pedidos),
      mensajes_recibidos: Number(f.mensajes_recibidos),
      mensajes_enviados: Number(f.mensajes_enviados),
      mensajes_bot: Number(f.mensajes_bot),
      turnos: Number(f.turnos),
    });
  }
  return por;
}

/** Consumo de una empresa entre dos fechas. */
async function consumo(ws, desde, hasta = new Date()) {
  return (await consumoDeEmpresas([ws], desde, hasta)).get(ws) ?? { ...CONSUMO_VACIO };
}

const CAMPOS_EMPRESA =
  'id, name, commercial_name, slug, logo_url, brand_color, plantillas, ai_features_enabled, suspendida_at, suspendida_motivo, archivada_at, created_at, config';

function resumenEmpresa(w) {
  return {
    id: w.id,
    nombre: w.commercial_name || w.name,
    razon: w.name,
    slug: w.slug,
    logo_url: w.logo_url,
    color: w.brand_color,
    plantillas: w.plantillas ?? ['ventas'],
    // T1: turnos de a uno, clases o mesas (solo si da turnos)
    tipo_negocio: (w.plantillas ?? []).includes('turnos') ? (w.config?.turnos?.tipo ?? 'servicios') : null,
    ia: !!w.ai_features_enabled,
    suspendida_at: w.suspendida_at,
    suspendida_motivo: w.suspendida_motivo,
    archivada_at: w.archivada_at ?? null,
    creada_at: w.created_at,
    ciudad: w.config?.negocio?.ciudad ?? null,
    primer_ingreso: w.config?.primer_ingreso ?? null,
    // Tope de IA por mes: el propio o el de todas (IA_TOPE_USD_MES)
    tope_ia_usd: typeof w.config?.ia?.tope_usd_mes === 'number' ? w.config.ia.tope_usd_mes : null,
    tope_ia_por_defecto: TOPE_POR_DEFECTO(),
    ia_extra_usd_mes: topeSegunConfig(w.config).extra,
    plan: w.config?.plan ?? null,
    // B3: la empresa del dueño (plan "Dueño", sin topes por empresa)
    empresa_dueno: esEmpresaDelDueno(w.config),
    estado: estadoDe(w),
    prueba_hasta: w.config?.prueba?.hasta && !w.config?.prueba?.vencida_at ? w.config.prueba.hasta : null,
    prueba_vencida_at: w.config?.prueba?.vencida_at ?? null,
    registro: w.config?.registro ?? null,
    // Empresa de prueba en vivo (empresas-demo.mjs): se muestra con la etiqueta "Demo"
    demo: w.config?.demo === true,
    // CV-148: entró mientras la beta estaba abierta (plan Beta hoy, o ya pasó a Gratis al cerrarla).
    // Al contratar Inicial tiene el precio de la beta y un canal de regalo (se aplica solo, ver cobros.js).
    beta: w.config?.plan?.id === 'beta' || w.config?.beta?.fue === true,
  };
}

/** Resumen de canales para la lista: cuántas cuentas de cada canal y cuántas andan. */
function resumenCanales(cuentas) {
  const r = {};
  for (const c of cuentas) {
    if (c.canal === 'email') continue;
    r[c.canal] ??= { total: 0, conectadas: 0, con_problemas: 0 };
    r[c.canal].total++;
    if (c.estado === 'conectada') r[c.canal].conectadas++;
    if (['error', 'vencida'].includes(c.estado)) r[c.canal].con_problemas++;
  }
  return r;
}

// ─── Lista ─────────────────────────────────────────────────────────────────

export const handleEmpresas = async (_req, res, _params, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  // Las archivadas no aparecen, salvo que se pidan (?archivadas=1)
  let q = supabase.from('workspaces').select(CAMPOS_EMPRESA).order('created_at', { ascending: false });
  q = url?.searchParams.get('archivadas') === '1' ? q.not('archivada_at', 'is', null) : q.is('archivada_at', null);
  const { data, error } = await q;
  if (error) return supaErr(res, error);
  const desde = inicioMes();
  const ids = (data ?? []).map((w) => w.id);
  // Menos consultas: el equipo de todas en una sola consulta (05/10) y el consumo
  // del mes de todas juntas (0070); antes, cinco consultas por empresa
  const [cuentas, fallidos, { data: todoElEquipo }, consumos] = await Promise.all([
    ids.length ? cuentasPorEmpresa(ids) : new Map(),
    fallidosPorEmpresa(),
    ids.length ? todas(() => supabase.from('team_members').select('workspace_id, status, last_active_at').in('workspace_id', ids).is('deleted_at', null).order('id')) : { data: [] },
    consumoDeEmpresas(ids, desde),
  ]);
  const equipoDe = new Map();
  for (const m of todoElEquipo ?? []) equipoDe.set(m.workspace_id, [...(equipoDe.get(m.workspace_id) ?? []), m]);
  const empresas = (data ?? []).map((w) => {
    const equipo = equipoDe.get(w.id) ?? [];
    const mes = consumos.get(w.id) ?? { ...CONSUMO_VACIO };
    const activos = (equipo ?? []).filter((m) => m.status === 'activo');
    const ultima = activos.map((m) => m.last_active_at).filter(Boolean).sort().at(-1) ?? null;
    const invitaciones = (equipo ?? []).filter((m) => m.status === 'pendiente').length;
    const suyas = cuentas.get(w.id) ?? [];
    const alertas = alertasDe({ empresa: w, cuentas: suyas, mes, tope: topeSegunConfig(w.config).tope, invitaciones, fallidos: fallidos.get(w.id) ?? 0, ultimaActividad: ultima });
    // CV-71: el alta que todavía espera que Halyon la habilite (no cuenta como prueba en la lista)
    const altaEsperando = w.config?.alta?.estado === 'esperando';
    return { ...resumenEmpresa(w), alta_esperando: altaEsperando, usuarios: activos.length, invitaciones, ultima_actividad: ultima, mes, canales: resumenCanales(suyas), alertas };
  });
  json(res, 200, {
    ok: true,
    empresas,
    plantillas: IDS_PLANTILLAS.map((id) => ({ id, nombre: PLANTILLAS[id].nombre, descripcion: PLANTILLAS[id].descripcion })),
  });
};

// ─── Alta ──────────────────────────────────────────────────────────────────

const plantillas = z
  .array(z.enum(IDS_PLANTILLAS))
  .min(1)
  .max(3)
  .refine((ps) => !(ps.includes('ventas') && ps.includes('inmobiliaria')), { message: 'Inmobiliaria ya incluye ventas: elegí una de las dos' });

const TIPO = z.enum(['servicios', 'clases', 'gastronomia']);

const esquemaAlta = z.object({
  nombre: z.string().trim().min(2).max(120),
  plantillas,
  // T1 (Bloque 15): el tipo de negocio de turnos (de a uno, clases o mesas)
  tipo_negocio: TIPO.optional(),
  ciudad: z.string().trim().max(80).optional(),
  descripcion: z.string().trim().max(300).optional(),
  ia: z.boolean().optional(),
  dueno: z.object({ nombre: z.string().trim().min(1).max(120), email: z.string().trim().toLowerCase().email().max(200) }),
  /** Plan del catálogo (SA-5). Sin plan, la empresa no tiene límites hasta que se le asigne uno. */
  plan_id: z.string().trim().min(2).max(40).optional(),
  mandar_mail: z.boolean().optional(),
  /** Invitar igual aunque sea el mail del Super Admin (P7). */
  confirmar: z.boolean().optional(),
});

/**
 * ¿Es el mail del Super Admin? Invitarlo como dueño de una empresa suele ser
 * un error (pasó en la prueba de Maxi): se avisa y hay que confirmarlo.
 */
function mailDelSuperAdmin(email, user) {
  const e = String(email).toLowerCase();
  return e === String(user?.email ?? '').toLowerCase() || SUPER_ADMIN_EMAILS.includes(e);
}
const AVISO_MAIL_SUPER = {
  ok: false,
  code: 'mail_super_admin',
  error: 'Ese es tu mail de Super Admin: si lo invitás, vas a entrar a esa empresa con tu propia cuenta. Si fue sin querer, poné el mail de la persona.',
};

function textoInvitacion({ nombre, empresa, email }) {
  return `¡Hola ${nombre.split(' ')[0]}! Ya está listo el CRM de ${empresa}.\n\nEntrá a ${APP_URL}/login y tocá "Es la primera vez": escribís tu mail (${email}), te llega un link para crear tu contraseña y desde ahí entrás con tu mail y esa contraseña. Si ese mail es de Google, también podés tocar "Continuar con Google". La primera vez te guía para dejarlo a punto: logo, horarios, equipo y WhatsApp.\n\nCualquier cosa, escribinos.\n${MARCA.empresa}`;
}

async function invitar({ ws, empresa, nombre, email, rol = 'owner', mandarMail = false, user }) {
  const { data, error } = await supabase
    .from('team_members')
    .upsert(
      { workspace_id: ws, email, name: nombre, role: rol, roles: [rol], status: 'pendiente', invited_by: user.email ?? MARCA.nombreCorto, invited_at: new Date().toISOString(), deleted_at: null },
      { onConflict: 'workspace_id,email' },
    )
    .select('id, email, name, role, status')
    .single();
  if (error) throw error;
  const texto = textoInvitacion({ nombre, empresa, email });
  let mail = false;
  if (mandarMail && mailDelSistemaListo()) {
    const r = await mandarPlantilla('invitacion_equipo', { motivo: 'alta', nombre, empresa, rol, email, link: await linkParaContrasena(email, { invitacion: true }) }, { to: email });
    mail = r.ok;
  }
  return { miembro: data, texto, mail };
}

export const handleAlta = async (req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, esquemaAlta, await readBody(req));
  if (!d) return;
  if (mailDelSuperAdmin(d.dueno.email, user) && !d.confirmar) return json(res, 409, AVISO_MAIL_SUPER);
  const plan = d.plan_id ? await planDelCatalogo(d.plan_id) : null;
  if (d.plan_id && !plan) return json(res, 400, { ok: false, error: 'Ese plan no está en el catálogo' });
  if (d.plantillas.length > 1 && !puedeVariosRubros({ plan })) return json(res, 400, { ok: false, code: 'un_rubro', error: TEXTO_UN_RUBRO });
  const config = configConPlan(
    {
      negocio: { ...(d.descripcion ? { descripcion: d.descripcion } : {}), ...(d.ciudad ? { ciudad: d.ciudad } : {}) },
      primer_ingreso: 'pendiente',
      ...(d.plantillas.includes('turnos') ? { turnos: { tipo: d.tipo_negocio ?? 'servicios' } } : {}),
    },
    plan,
  );
  let w;
  try {
    // CV-49: un plan sin IA (Gratis) arranca sin IA, salvo que se pida explícito.
    // La primera empresa de una instalación nueva es la de quien la opera (ver idDelAltaDelSuperAdmin).
    w = await crearEmpresa({ nombre: d.nombre, plantillas: d.plantillas, config, ia: d.ia ?? plan?.funciones?.ia !== false, id: await idDelAltaDelSuperAdmin() });
  } catch (err) {
    return supaErr(res, err);
  }
  let invitacion;
  try {
    invitacion = await invitar({ ws: w.id, empresa: d.nombre, nombre: d.dueno.nombre, email: d.dueno.email, mandarMail: !!d.mandar_mail, user });
  } catch (err) {
    return supaErr(res, err);
  }
  await auditar({ user, workspaceId: w.id, accion: 'alta', detalle: { nombre: d.nombre, plantillas: d.plantillas, plan: plan?.id ?? null, dueno: d.dueno.email, mail: invitacion.mail }, req });
  json(res, 201, { ok: true, empresa: resumenEmpresa(w), invitacion: { texto: invitacion.texto, mail: invitacion.mail, email: d.dueno.email } });
};

// ─── Detalle y cambios ─────────────────────────────────────────────────────

export const handleEmpresa = async (_req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  const { data: w } = await supabase.from('workspaces').select(CAMPOS_EMPRESA).eq('id', id).maybeSingle();
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  const meses = [0, 1, 2].map((n) => ({ desde: inicioMes(n), hasta: n === 0 ? new Date() : inicioMes(n - 1) }));
  const [{ data: equipo }, { data: auditoria }, cuentasMap, fallidos, ...porMes] = await Promise.all([
    supabase.from('team_members').select('id, name, email, role, status, last_active_at, invited_at, accepted_at').eq('workspace_id', id).is('deleted_at', null).order('created_at'),
    supabase.from('auditoria').select('id, created_at, actor_email, accion, detalle').eq('workspace_id', id).order('created_at', { ascending: false }).limit(60),
    cuentasPorEmpresa([id]),
    fallidosPorEmpresa(),
    ...meses.map((m) => consumo(id, m.desde, m.hasta)),
  ]);
  const cuentas = cuentasMap.get(id) ?? [];
  const ult = await ultimosMensajes(id, cuentas);
  const activos = (equipo ?? []).filter((m) => m.status === 'activo');
  const ultima = activos.map((m) => m.last_active_at).filter(Boolean).sort().at(-1) ?? null;
  const invitaciones = (equipo ?? []).filter((m) => m.status === 'pendiente').length;
  json(res, 200, {
    ok: true,
    empresa: resumenEmpresa(w),
    equipo: equipo ?? [],
    canales: cuentas.map((c) => cuentaParaSuper(c, ult.get(c.id))),
    alertas: alertasDe({ empresa: w, cuentas, mes: porMes[0], tope: topeSegunConfig(w.config).tope, invitaciones, fallidos: fallidos.get(id) ?? 0, ultimaActividad: ultima }),
    ultima_actividad: ultima,
    consumo: meses.map((m, i) => ({ mes: m.desde.toISOString().slice(0, 7), ...porMes[i] })),
    auditoria: auditoria ?? [],
  });
};

/** CV-71: un rubro por cliente; para dos, el plan Personalizado (y paga los dos). */
const TEXTO_UN_RUBRO = 'Cada cliente tiene un solo rubro. Para sumarle otro, pasalo al plan Personalizado.';

/** CV-71: lo que se arma a medida en el plan Personalizado de una empresa. */
const esquemaAMedida = z
  .object({
    precio_usd: z.number().min(0).max(100_000).nullable().optional(),
    precio_ars: z.number().min(0).max(100_000_000).nullable().optional(),
    usuarios: z.number().int().min(1).max(500).nullable().optional(),
    cuentas_por_canal: z.number().int().min(0).max(50).nullable().optional(),
    canales: esquemaCanales.nullable().optional(),
    canal_extra_usd: z.number().min(0).max(1000).nullable().optional(),
    ia_usd_mes: z.number().min(0).max(5000).nullable().optional(),
    contactos_max: z.number().int().min(0).max(10_000_000).nullable().optional(),
    funciones: z.object(Object.fromEntries(FUNCIONES_PLAN.map((k) => [k, z.boolean()]))).partial().strict().optional(),
  })
  .strict();

const esquemaCambio = z
  .object({
    nombre: z.string().trim().min(2).max(120).optional(),
    // ON6: la dirección de su página (tudominio.com/<direccion>); no puede ser un nombre reservado
    direccion: z.string().trim().toLowerCase().min(1).max(50).optional(),
    plantillas: plantillas.optional(),
    // T1: solo Halyon cambia el tipo de negocio de turnos
    tipo_negocio: TIPO.optional(),
    ia: z.boolean().optional(),
    // USD por mes; null vuelve al tope de todas
    tope_ia_usd: z.number().min(0).max(5000).nullable().optional(),
    // Plan contratado (P10). La IA incluida pasa a ser el tope del mes.
    plan: z
      .object({
        nombre: z.string().trim().min(1).max(60),
        precio_ars: z.number().min(0).max(100_000_000).nullable().optional(),
        usuarios: z.number().int().min(1).max(500).nullable().optional(),
        ia_usd_mes: z.number().min(0).max(5000).nullable().optional(),
      })
      .nullable()
      .optional(),
    // IA extra solo para este mes (se suma al tope)
    ia_extra_usd_mes: z.number().min(0).max(5000).optional(),
    // Plan del catálogo (SA-5); null lo saca
    plan_id: z.string().trim().min(2).max(40).nullable().optional(),
    // CV-71: los valores del plan Personalizado de esta empresa (solo con ese plan)
    a_medida: esquemaAMedida.optional(),
    // Agregados de la empresa: personas y canales de más (cuentas: canales extra, de cualquier tipo)
    extras: z.object({ usuarios: z.number().int().min(0).max(500), cuentas: z.number().int().min(0).max(50), pos: z.boolean().optional() }).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['nombre'] });

/** El plan Personalizado de una empresa: la plantilla del catálogo + lo que ya tenía + lo que se manda. */
function planAMedida(plantilla, previo, cambios) {
  const base = { ...plantilla };
  for (const k of ['precio_usd', 'precio_ars', 'usuarios', 'cuentas_por_canal', 'canales', 'canal_extra_usd', 'ia_usd_mes', 'contactos_max']) {
    if (previo && previo[k] !== undefined) base[k] = previo[k];
    if (cambios && cambios[k] !== undefined) base[k] = cambios[k];
  }
  const funciones = { ...Object.fromEntries(FUNCIONES_PLAN.map((k) => [k, true])), ...(plantilla.funciones ?? {}), ...(previo?.funciones ?? {}), ...(cambios?.funciones ?? {}) };
  return { ...base, id: PLAN_A_MEDIDA, nombre: plantilla.nombre || 'Personalizado', funciones };
}

export const handleCambiar = async (req, res, { id }, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, esquemaCambio, await readBody(req));
  if (!d) return;
  const { data: antes } = await supabase.from('workspaces').select('id, commercial_name, slug, plantillas, ai_features_enabled, config').eq('id', id).maybeSingle();
  if (!antes) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  const cambio = { updated_at: new Date().toISOString() };
  let config = { ...(antes.config ?? {}) };
  if (d.plan !== undefined) {
    config.plan = d.plan ? { nombre: d.plan.nombre, precio_ars: d.plan.precio_ars ?? null, usuarios: d.plan.usuarios ?? null, ia_usd_mes: d.plan.ia_usd_mes ?? null } : null;
    // La IA incluida en el plan es el tope del mes (si no se pasa uno aparte)
    if (d.plan?.ia_usd_mes !== undefined && d.plan?.ia_usd_mes !== null && d.tope_ia_usd === undefined) config.ia = { ...(config.ia ?? {}), tope_usd_mes: d.plan.ia_usd_mes };
  }
  if (d.tope_ia_usd !== undefined) config.ia = { ...(config.ia ?? {}), tope_usd_mes: d.tope_ia_usd };
  if (d.ia_extra_usd_mes !== undefined) config.ia = { ...(config.ia ?? {}), extra: { mes: mesActual(), usd: d.ia_extra_usd_mes } };
  // CV-71: siempre hay un plan; "sacarlo" deja el Gratis
  if (d.plan_id === null) d.plan_id = 'prueba';
  if (d.plan_id !== undefined) {
    let plan = await planDelCatalogo(d.plan_id);
    if (!plan) return json(res, 400, { ok: false, error: 'Ese plan no está en el catálogo' });
    // El Personalizado arranca con lo que ya tenía la empresa (si venía de otro plan) y lo que se mande
    if (plan.id === PLAN_A_MEDIDA) plan = planAMedida(plan, config.plan ?? {}, d.a_medida);
    config = configConPlan(config, plan, d.extras);
  } else if (d.a_medida) {
    if (config.plan?.id !== PLAN_A_MEDIDA) return json(res, 400, { ok: false, error: 'Esto se arma solo con el plan Personalizado' });
    const plan = await planDelCatalogo(PLAN_A_MEDIDA);
    config = configConPlan(config, planAMedida(plan ?? { id: PLAN_A_MEDIDA, nombre: 'Personalizado' }, config.plan, d.a_medida), d.extras);
  } else if (d.extras && config.plan) {
    config.plan = { ...config.plan, extras: d.extras };
  }
  // CV-71: un rubro por cliente, salvo el Personalizado
  const rubros = d.plantillas ?? antes.plantillas ?? [];
  if ((d.plantillas || d.plan_id !== undefined) && rubros.length > 1 && !puedeVariosRubros(config)) {
    return json(res, 400, { ok: false, code: 'un_rubro', error: d.plantillas ? TEXTO_UN_RUBRO : 'Esta empresa tiene más de un rubro: solo puede tener el plan Personalizado. Dejale uno solo antes de cambiarle el plan.' });
  }
  if (d.tipo_negocio) config.turnos = { ...(config.turnos ?? {}), tipo: d.tipo_negocio };
  const cambiaConfig = d.tipo_negocio !== undefined || d.plan !== undefined || d.plan_id !== undefined || d.a_medida !== undefined || d.extras !== undefined || d.tope_ia_usd !== undefined || d.ia_extra_usd_mes !== undefined;
  if (cambiaConfig) olvidarCupo(id);
  if (d.nombre) cambio.commercial_name = d.nombre;
  if (d.direccion !== undefined) {
    // CV-68: la anterior sigue llevando a la nueva
    const r = await cambiarDireccion(id, d.direccion);
    if (r.error) return json(res, r.status, { ok: false, code: 'direccion', error: r.error });
  }
  // CV-49: al cambiar de plan, la IA sigue al plan (salvo que se pida explícito)
  if ((d.plan_id || d.a_medida) && d.ia === undefined && config.plan) cambio.ai_features_enabled = config.plan.funciones?.ia !== false;
  if (d.ia !== undefined) cambio.ai_features_enabled = d.ia;
  if (d.plantillas) Object.assign(cambio, cambioDeRubro(d.plantillas));
  const { error } = await supabase.from('workspaces').update(cambio).eq('id', id);
  if (error) return supaErr(res, error);
  // El perfil de Zernio se llama como la empresa (sin esperar)
  if (d.nombre) renombrarPerfilDeEmpresa(id);
  // El plan y el tope de IA se guardan por partes: no pisan lo que la empresa esté guardando a la vez
  if (cambiaConfig) {
    const { error: e2 } = await guardarConfig(id, antes.config, config);
    if (e2) return supaErr(res, e2);
  }
  // 05/10: si el plan nuevo no incluye canales (Gratis), se desconectan en Zernio (las charlas quedan para leer)
  if (d.plan_id !== undefined || d.a_medida || d.extras) await desconectarCanalesSinPlan(id, config).catch((err) => console.error('[super] desconectar canales', err.message));
  if (d.plantillas?.some((p) => PLANTILLAS[p].turnos)) {
    await supabase.from('tenant_modules').upsert({ workspace_id: id, module_key: 'appointments', enabled: true }, { onConflict: 'workspace_id,module_key' });
  }
  invalidateWsCache();
  await auditar({ user, workspaceId: id, accion: 'cambio', detalle: { antes: { nombre: antes.commercial_name, direccion: antes.slug, plantillas: antes.plantillas, tipo_negocio: antes.config?.turnos?.tipo ?? null, ia: antes.ai_features_enabled, tope_ia_usd: antes.config?.ia?.tope_usd_mes ?? null }, despues: d }, req });
  return handleEmpresa(req, res, { id }, url, user);
};

/**
 * POST /api/super/empresas/:id/prueba { accion: 'extender' | 'terminar', dias? }
 * Extiende la prueba de 7 días (o la vuelve a abrir) o la termina ahora (la
 * empresa pasa al plan gratis sin perder nada). Bloque 8.
 */
export const handlePrueba = async (req, res, { id }, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, z.object({ accion: z.enum(['extender', 'terminar']), dias: z.number().int().min(1).max(90).optional() }), await readBody(req));
  if (!d) return;
  const { data: w } = await supabase.from('workspaces').select('id, config').eq('id', id).maybeSingle();
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  if (d.accion === 'terminar') {
    if (!w.config?.prueba?.hasta || w.config.prueba.vencida_at) return json(res, 400, { ok: false, error: 'Esa empresa no está en prueba' });
    await vencerPrueba(w);
  } else {
    await extenderPrueba(w, d.dias ?? DIAS_PRUEBA);
  }
  olvidarCupo(id);
  invalidateWsCache();
  await auditar({ user, workspaceId: id, accion: 'prueba', detalle: { accion: d.accion, dias: d.dias ?? null }, req });
  return handleEmpresa(req, res, { id }, url, user);
};

export const handleSuspender = async (req, res, { id }, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, z.object({ motivo: z.string().trim().min(3).max(300) }), await readBody(req));
  if (!d) return;
  if (id === user.workspaceId) return json(res, 400, { ok: false, error: 'No podés suspender tu propia empresa' });
  const { data, error } = await supabase.from('workspaces').update({ suspendida_at: new Date().toISOString(), suspendida_motivo: d.motivo }).eq('id', id).select('id').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  invalidateWsCache();
  await auditar({ user, workspaceId: id, accion: 'suspension', detalle: { motivo: d.motivo }, req });
  return handleEmpresa(req, res, { id }, url, user);
};

/**
 * 09/10 (Maxi): revisar el onboarding en una empresa existente sin crear una
 * cuenta. Deja la empresa marcada y, la próxima vez que el Super Admin entra
 * como soporte, ve la ventana de primeros pasos (vista previa: no crea ni
 * cambia nada), los "Últimos pasos" de la empresa y la bienvenida a la beta.
 * El dueño de la empresa no ve nada distinto.
 */
export const handleRevisarOnboarding = async (req, res, { id }, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, z.object({ confirmo: z.literal(true) }), await readBody(req));
  if (!d) return;
  const { data: w, error } = await supabase.from('workspaces').select('id, config').eq('id', id).maybeSingle();
  if (error) return supaErr(res, error);
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  const config = { ...(w.config ?? {}), revisar_onboarding: { desde: new Date().toISOString(), por: user.email ?? user.uid } };
  const { error: e2 } = await guardarConfig(id, w.config, config);
  if (e2) return supaErr(res, e2);
  invalidateWsCache();
  await auditar({ user, workspaceId: id, accion: 'revisar_onboarding', req });
  return handleEmpresa(req, res, { id }, url, user);
};

/**
 * Termina la revisión del onboarding (la llama la app al cerrar la bienvenida
 * o al salir del soporte). CV-179: las llamadas a /api/super no viajan con la
 * empresa del soporte, así que la empresa llega en el cuerpo; antes se cortaba
 * acá y la marca quedaba puesta para siempre (el onboarding volvía a aparecer).
 */
export async function terminarRevisionOnboarding(id) {
  const { data: w, error } = await supabase.from('workspaces').select('id, config').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!w?.config?.revisar_onboarding) return;
  const config = { ...w.config };
  delete config.revisar_onboarding;
  const { error: e2 } = await guardarConfig(id, w.config, config);
  if (e2) throw e2;
  invalidateWsCache();
}

export const handleRevisionTerminada = async (req, res, _p, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, z.object({ id: uuid.optional() }), await readBody(req));
  if (!d) return;
  const id = d.id ?? (user.soporte ? user.workspaceId : null);
  if (!id) return json(res, 400, { ok: false, error: 'Falta la empresa' });
  try {
    await terminarRevisionOnboarding(id);
  } catch (e) {
    return supaErr(res, e);
  }
  return json(res, 200, { ok: true });
};

export const handleReactivar = async (req, res, { id }, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const { data, error } = await supabase.from('workspaces').update({ suspendida_at: null, suspendida_motivo: null }).eq('id', id).select('id').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  invalidateWsCache();
  await auditar({ user, workspaceId: id, accion: 'reactivacion', req });
  return handleEmpresa(req, res, { id }, url, user);
};

// ─── Archivar y eliminar (P8) ──────────────────────────────────────────────

/** POST /api/super/empresas/:id/archivar — fuera de la lista y sin acceso; se puede recuperar. */
export const handleArchivar = async (req, res, { id }, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, z.object({ motivo: z.string().trim().max(300).optional() }), await readBody(req));
  if (!d) return;
  if (id === user.workspaceId) return json(res, 400, { ok: false, error: 'No podés archivar tu propia empresa' });
  const ahora = new Date().toISOString();
  const { data, error } = await supabase
    .from('workspaces')
    .update({ archivada_at: ahora, suspendida_at: ahora, suspendida_motivo: d.motivo || 'Archivada' })
    .eq('id', id)
    .select('id')
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  invalidateWsCache();
  await auditar({ user, workspaceId: id, accion: 'archivo', detalle: { motivo: d.motivo ?? null }, req });
  return handleEmpresa(req, res, { id }, url, user);
};

/** POST /api/super/empresas/:id/desarchivar — vuelve a la lista y a andar. */
export const handleDesarchivar = async (req, res, { id }, url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const { data, error } = await supabase.from('workspaces').update({ archivada_at: null, suspendida_at: null, suspendida_motivo: null }).eq('id', id).select('id').maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  invalidateWsCache();
  await auditar({ user, workspaceId: id, accion: 'desarchivo', req });
  return handleEmpresa(req, res, { id }, url, user);
};

/**
 * DELETE /api/super/empresas/:id { confirmar_nombre } — borra la empresa y
 * todo lo suyo (datos, equipo y archivos). Solo si está archivada y
 * escribiendo su nombre, para que no pase por error.
 */
export const handleEliminar = async (req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, z.object({ confirmar_nombre: z.string().trim().min(1).max(200) }), await readBody(req));
  if (!d) return;
  if (id === user.workspaceId) return json(res, 400, { ok: false, error: 'No podés eliminar tu propia empresa' });
  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name, archivada_at').eq('id', id).maybeSingle();
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  if (!w.archivada_at) return json(res, 409, { ok: false, code: 'sin_archivar', error: 'Primero archivala. Eliminar es para las empresas archivadas.' });
  const nombres = [w.name, w.commercial_name].filter(Boolean).map((n) => n.trim().toLowerCase());
  if (!nombres.includes(d.confirmar_nombre.toLowerCase())) return json(res, 400, { ok: false, code: 'nombre_distinto', error: `Para confirmar, escribí el nombre tal cual: ${w.commercial_name || w.name}` });
  let archivos;
  try {
    archivos = await borrarMediosDeEmpresa(id);
  } catch (err) {
    console.error('[super eliminar] archivos:', err.message);
    return json(res, 502, { ok: false, error: 'No se pudieron borrar los archivos. No se tocó nada más: probá de nuevo.' });
  }
  const { error } = await supabase.rpc('halyon_eliminar_empresa', { p_ws: id });
  if (error) return supaErr(res, error);
  invalidateWsCache();
  await auditar({ user, workspaceId: null, accion: 'eliminacion', detalle: { empresa: w.commercial_name || w.name, id, archivos }, req });
  json(res, 200, { ok: true, archivos });
};

/** DELETE /api/super/empresas/:id/equipo/:miembro — saca a una persona (deja de entrar al instante). */
export const handleSacarDelEquipo = async (req, res, { id, miembro }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const { data, error } = await supabase
    .from('team_members')
    .update({ deleted_at: new Date().toISOString(), calendario_token: null })
    .eq('id', miembro)
    .eq('workspace_id', id)
    .is('deleted_at', null)
    .select('firebase_uid, email')
    .maybeSingle();
  if (error) return supaErr(res, error);
  if (!data) return json(res, 404, { ok: false, error: 'Esa persona no está en el equipo' });
  if (data.firebase_uid) invalidateWsCache(data.firebase_uid);
  await auditar({ user, workspaceId: id, accion: 'baja_miembro', detalle: { email: data.email }, req });
  json(res, 200, { ok: true });
};

const esquemaInvitar = z.object({
  nombre: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(200),
  rol: z.enum(['owner', 'admin', 'vendedor', 'operador', 'viewer']).optional(),
  mandar_mail: z.boolean().optional(),
  confirmar: z.boolean().optional(),
});

export const handleInvitar = async (req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, esquemaInvitar, await readBody(req));
  if (!d) return;
  if (mailDelSuperAdmin(d.email, user) && !d.confirmar) return json(res, 409, AVISO_MAIL_SUPER);
  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name').eq('id', id).maybeSingle();
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  try {
    const r = await invitar({ ws: id, empresa: w.commercial_name || w.name, nombre: d.nombre, email: d.email, rol: d.rol ?? 'owner', mandarMail: !!d.mandar_mail, user });
    await auditar({ user, workspaceId: id, accion: 'invitacion', detalle: { email: d.email, rol: d.rol ?? 'owner', mail: r.mail }, req });
    json(res, 201, { ok: true, invitacion: { texto: r.texto, mail: r.mail, email: d.email } });
  } catch (err) {
    supaErr(res, err);
  }
};

/** GET /api/super/zernio/cuentas — las cuentas conectadas en Zernio y a qué empresa están asignadas. */
export const handleCuentasZernio = async (_req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  if (!zernioConfig.hasApiKey) return json(res, 200, { ok: true, zernio: false, cuentas: [] });
  try {
    json(res, 200, { ok: true, zernio: true, simulado: zernioConfig.simulado, cuentas: await cuentasZernioConEmpresa() });
  } catch (err) {
    console.error('[super zernio]', err.message);
    json(res, 502, { ok: false, error: 'Zernio no respondió. Probá de nuevo en un rato.' });
  }
};

const esquemaCuentaZernio = z.object({ cuenta: z.string().trim().min(3).max(64).regex(/^[0-9A-Za-z_-]+$/), nombre: z.string().trim().min(1).max(60).optional(), mover: z.boolean().optional() });

/** POST /api/super/empresas/:id/zernio { cuenta, nombre?, mover? } — le asigna una cuenta que ya está en Zernio. */
export const handleAsignarCuentaZernio = async (req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const d = validar(res, esquemaCuentaZernio, await readBody(req));
  if (!d) return;
  const { data: w } = await supabase.from('workspaces').select('id').eq('id', id).maybeSingle();
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  try {
    const r = await asignarCuentaZernio({ workspaceId: id, cuentaId: d.cuenta, nombre: d.nombre ?? null, mover: !!d.mover });
    await auditar({ user, workspaceId: id, accion: 'zernio_cuenta', detalle: { cuenta: d.cuenta, mover: !!d.mover, mudada: !!r.mudada }, req });
    json(res, 200, { ok: true, ...r });
  } catch (err) {
    if (err.code === 'cuenta_ocupada') return json(res, 409, { ok: false, code: err.code, error: `${err.message} Si querés pasarla a esta, confirmá que la movés.` });
    if (err.code === 'no_existe') return json(res, 404, { ok: false, code: err.code, error: err.message });
    if (err.code === 'canal_no_soportado') return json(res, 400, { ok: false, code: err.code, error: err.message });
    console.error('[super zernio asignar]', err.message);
    json(res, 502, { ok: false, error: 'No se pudo asignar la cuenta. Probá de nuevo.' });
  }
};

/** DELETE /api/super/empresas/:id/zernio/:cuenta — la saca de la empresa (en Zernio sigue conectada). */
export const handleQuitarCuentaZernio = async (req, res, { id, cuenta }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  if (!uuid.safeParse(cuenta).success) return json(res, 404, { ok: false, error: 'Cuenta no encontrada' });
  const ok = await quitarCuentaZernio({ workspaceId: id, cuentaCanalId: cuenta });
  if (!ok) return json(res, 404, { ok: false, error: 'Cuenta no encontrada' });
  await auditar({ user, workspaceId: id, accion: 'zernio_cuenta_quitada', detalle: { cuenta_canal: cuenta }, req });
  json(res, 200, { ok: true });
};

/**
 * POST /api/super/empresas/:id/soporte — Halyon entra a la empresa como
 * soporte (B2): queda en la auditoría quién, a cuál y cuándo. Después la app
 * trabaja con X-Halyon-Soporte (la API lo vuelve a validar en cada pedido).
 */
export const handleSoporte = async (req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name').eq('id', id).maybeSingle();
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  const nombre = w.commercial_name || w.name;
  await auditar({ user, workspaceId: id, accion: 'soporte_entrada', detalle: { empresa: nombre }, req });
  json(res, 200, { ok: true, empresa: { id: w.id, nombre } });
};

/** POST /api/super/empresas/:id/soporte/salir — sale del modo soporte (queda en la auditoría). */
export const handleSoporteSalir = async (req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  if (!uuid.safeParse(id).success) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name').eq('id', id).maybeSingle();
  if (!w) return json(res, 404, { ok: false, error: 'Empresa no encontrada' });
  await auditar({ user, workspaceId: id, accion: 'soporte_salida', detalle: { empresa: w.commercial_name || w.name }, req });
  json(res, 200, { ok: true });
};

// ─── Métricas generales ────────────────────────────────────────────────────

export const handleMetricas = async (_req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  const desde = inicioMes().toISOString();
  const [empresas, usuarios, ia, mensajes, turnos, { data: ultimos }] = await Promise.all([
    supabase.from('workspaces').select('id, suspendida_at, plantillas'),
    supabase.from('team_members').select('id', { count: 'exact', head: true }).is('deleted_at', null).eq('status', 'activo'),
    consumoIA(null, desde).catch(() => ({ usd: 0, pedidos: 0 })),
    supabase.from('mensajes').select('id', { count: 'exact', head: true }).gte('created_at', desde),
    supabase.from('appointments').select('id', { count: 'exact', head: true }).is('deleted_at', null).gte('created_at', desde),
    supabase.from('auditoria').select('id, created_at, actor_email, accion, detalle, workspace:workspaces(id, name, commercial_name)').order('created_at', { ascending: false }).limit(20),
  ]);
  const lista = empresas.data ?? [];
  json(res, 200, {
    ok: true,
    empresas: { total: lista.length, activas: lista.filter((w) => !w.suspendida_at).length, por_plantilla: Object.fromEntries(IDS_PLANTILLAS.map((p) => [p, lista.filter((w) => (w.plantillas ?? []).includes(p)).length])) },
    usuarios_activos: usuarios.count ?? 0,
    mes: {
      ia_usd: Math.round(ia.usd * 100) / 100,
      mensajes: mensajes.count ?? 0,
      turnos: turnos.count ?? 0,
    },
    auditoria: ultimos ?? [],
  });
};

/** GET /api/super/trabajos — trabajos de fondo que se agotaron (y cuántos esperan). */
export const handleTrabajos = async (_req, res, _params, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  try {
    json(res, 200, { ok: true, ...(await resumenTrabajos()) });
  } catch (err) {
    console.error('[super trabajos]', err.message);
    json(res, 500, { ok: false, error: 'No se pudieron leer los trabajos' });
  }
};

/** POST /api/super/trabajos/:id/reintentar — vuelve a poner en la fila un trabajo fallido. */
export const handleReintentarTrabajo = async (_req, res, { id }, _url, user) => {
  if (!requireSuperAdmin(user, res)) return;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json(res, 400, { ok: false, error: 'Id inválido' });
  const ok = await reintentarTrabajo(id).catch(() => false);
  if (!ok) return json(res, 404, { ok: false, error: 'Ese trabajo no está fallido' });
  procesarTrabajos().catch(() => {});
  json(res, 200, { ok: true });
};

export const rutas = [
  ['GET', '/api/super/trabajos', handleTrabajos],
  ['POST', '/api/super/trabajos/:id/reintentar', handleReintentarTrabajo],
  ['GET', '/api/super/empresas', handleEmpresas],
  ['POST', '/api/super/empresas', handleAlta],
  ['GET', '/api/super/metricas', handleMetricas],
  ['GET', '/api/super/empresas/:id', handleEmpresa],
  ['PATCH', '/api/super/empresas/:id', handleCambiar],
  ['POST', '/api/super/empresas/:id/prueba', handlePrueba],
  ['POST', '/api/super/empresas/:id/suspender', handleSuspender],
  ['POST', '/api/super/empresas/:id/reactivar', handleReactivar],
  ['POST', '/api/super/empresas/:id/revisar-onboarding', handleRevisarOnboarding],
  ['POST', '/api/super/revisar-onboarding/listo', handleRevisionTerminada],
  ['POST', '/api/super/empresas/:id/archivar', handleArchivar],
  ['POST', '/api/super/empresas/:id/desarchivar', handleDesarchivar],
  ['DELETE', '/api/super/empresas/:id', handleEliminar],
  ['DELETE', '/api/super/empresas/:id/equipo/:miembro', handleSacarDelEquipo],
  ['POST', '/api/super/empresas/:id/invitar', handleInvitar],
  ['GET', '/api/super/zernio/cuentas', handleCuentasZernio],
  ['POST', '/api/super/empresas/:id/zernio', handleAsignarCuentaZernio],
  ['DELETE', '/api/super/empresas/:id/zernio/:cuenta', handleQuitarCuentaZernio],
  ['POST', '/api/super/empresas/:id/soporte', handleSoporte],
  ['POST', '/api/super/empresas/:id/soporte/salir', handleSoporteSalir],
];
