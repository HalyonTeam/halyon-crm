// Avisos en la app (y por mail si hay casilla configurada).
import { randomUUID } from 'node:crypto';
import { supabase } from '../db.js';
import { APP_URL, MARCA, SUPER_ADMIN_EMAILS, SUPER_ADMIN_UID, WORKSPACE_ID } from '../config.js';
import { mailDelSistemaListo, mandarPlantilla } from '../lib/email.js';
import { sinProveedor } from '../lib/sin-proveedor.js';
import { enviarAviso, puedeVerAviso, tipoDeAviso } from './avisos-push.js';
import { avisarCambio } from './tiempo-real.js';

/**
 * Crea un aviso. `para` = id de team_members o null (todo el equipo).
 * Si `mail` es true y es algo urgente para resolver (MAIL_URGENTE), además se
 * manda por mail a los vendedores/dueños activos. Lo demás (turnos, reservas,
 * charlas) queda en la campanita y en el celular (decisión de Maxi, 03/10).
 * También sale como aviso push al celular y la compu (A5.2), a quien pueda
 * verlo. `responsable`: de quién es lo avisado (la charla asignada, la
 * tarea), para no avisarle a quien ve solo lo suyo. `urgente`: se entrega ya.
 */
export async function avisar({ workspaceId, para = null, tipo, titulo: tituloCrudo, cuerpo: cuerpoCrudo = null, link = null, mail = false, responsable = null, ficha = null, urgente = false, interno = false, plantillaMail = null, datosMail = null, etiqueta = null }) {
  // A una empresa cliente nunca se le nombra el proveedor (interno: los avisos para Halyon, que sí lo ven)
  const titulo = interno ? tituloCrudo : sinProveedor(tituloCrudo);
  const cuerpo = interno ? cuerpoCrudo : sinProveedor(cuerpoCrudo);
  // responsable (AU-05): de quién es lo avisado, para que la campana no se lo muestre a quien ve solo lo suyo
  const nueva = { workspace_id: workspaceId, para, tipo, titulo, cuerpo, link, responsable: responsable ?? para ?? null };
  // Auditoría 14/10: el profesional del turno (con "solo lo suyo", no le llega a sus compañeros)
  if (ficha) nueva.staff_member_id = ficha;
  const { data: fila, error } = await supabase.from('notificaciones').insert(nueva).select('id').maybeSingle();
  if (error) {
    console.warn('[avisos] no se pudo crear, queda para reintentar:', error.message);
    // AU-55: a la cola de trabajos (se importa acá para no armar un ciclo con trabajos.js)
    import('./trabajos.js')
      .then(({ encolar }) => encolar({ tipo: 'guardar_aviso', clave: `aviso:${randomUUID()}`, workspaceId, datos: { fila: nueva }, maxIntentos: 6 }))
      .catch((err) => console.error('[avisos] tampoco se pudo dejar para reintentar:', err.message));
  }
  const { tipo: tipoPush, seccion } = tipoDeAviso(tipo);
  // CV-30: la campana (y la sección del aviso) se actualizan al instante
  avisarCambio(workspaceId, 'avisos');
  if (['turno', 'turno_cambio', 'reserva'].includes(tipo) || String(tipo).startsWith('turno')) avisarCambio(workspaceId, 'turnos');
  // etiqueta: en el celular, un aviso con la misma etiqueta reemplaza al anterior (por ejemplo, el de los comentarios)
  enviarAviso({ workspaceId, tipo: tipoPush, seccion, clave: `aviso:${fila?.id ?? `${tipo}:${Date.now()}`}`, titulo, cuerpo, link, para, responsable: responsable ?? para, ficha, urgente: urgente || tipoPush === 'charla' || tipoPush === 'canal', ...(etiqueta ? { etiqueta } : {}) });
  if (!mail || !mandaMail(tipo) || !mailDelSistemaListo()) return;
  let q = supabase
    .from('team_members')
    .select('id, email, role, rol_personalizado')
    .eq('workspace_id', workspaceId)
    .eq('status', 'activo')
    .is('deleted_at', null)
    .in('role', ['owner', 'admin', 'vendedor']);
  if (para) q = q.eq('id', para);
  const [{ data }, { data: w }] = await Promise.all([q, supabase.from('workspaces').select('config').eq('id', workspaceId).maybeSingle()]);
  // El mail sigue la misma regla que el aviso: nadie recibe lo de una sección que su rol no ve
  const evento = { tipo: tipoPush, seccion, responsable: responsable ?? para, ficha };
  for (const m of (data ?? []).filter((x) => puedeVerAviso(x, w?.config ?? {}, evento))) {
    const { id, datos } = mailDelAviso({ tipo, titulo, cuerpo, link, plantillaMail, datosMail });
    mandarPlantilla(id, datos, { to: m.email }).then((r) => !r.ok && console.warn('[avisos] mail falló:', r.error));
  }
}

/**
 * Lo único que sale por mail: lo que corta el servicio y hay que resolver ya
 * (un canal desconectado, el plan o la prueba por vencer, la IA sin cupo, el
 * backup). Cuida además el cupo de 100 mails por día de Resend.
 */
// 'seguridad' (08/10): intentos sospechosos contra la API, solo al Super Admin; la vigía decide cuáles van por mail (alta confianza, con cupo)
// 'ticket' (CV-171): el ticket nuevo le llega por mail a Halyon y la respuesta, a quien lo abrió
const MAIL_URGENTE = new Set(['whatsapp', 'canal', 'plan', 'ia_cupo_100', 'backup', 'alta', 'canal_sin_empresa', 'seguridad', 'ticket']);
export const mandaMail = (tipo) => MAIL_URGENTE.has(tipo);

/** Tipos de aviso que son importantes (el mail lo dice en el asunto). */
const IMPORTANTES = new Set(['whatsapp', 'canal', 'ia_cupo_100', 'backup', 'canal_sin_empresa', 'seguridad']);

/**
 * Qué plantilla lleva el mail de un aviso (ON3): la que pide quien avisa
 * (por ejemplo, fin_prueba), la de plan para los avisos de plan y de IA, y
 * la de aviso para el resto.
 */
export function mailDelAviso({ tipo, titulo, cuerpo = null, link = null, plantillaMail = null, datosMail = null }) {
  const url = link ? `${APP_URL}${link}` : `${APP_URL}/crm/hoy`;
  if (plantillaMail) return { id: plantillaMail, datos: { link: url, ...(datosMail ?? {}) } };
  if (tipo === 'plan' || String(tipo).startsWith('ia_cupo')) return { id: 'aviso_plan', datos: { titulo, cuerpo, link: url } };
  return { id: 'aviso', datos: { titulo, cuerpo, link: url, importante: IMPORTANTES.has(tipo) } };
}

/**
 * CV-78: los mails del Super Admin. Sus mails de SUPER_ADMIN_EMAILS; si no hay,
 * el de su usuario de Firebase (SUPER_ADMIN_UID). Nunca el equipo de Halyon:
 * en producción el Super Admin no es parte de Halyon Team y antes sus avisos
 * le llegaban por mail a todo ese equipo. `buscarMail` reemplaza a Firebase en las pruebas.
 */
export async function mailsDelSuperAdmin({ emails = SUPER_ADMIN_EMAILS, uid = SUPER_ADMIN_UID, buscarMail = mailDeFirebase } = {}) {
  if (emails.length) return [...emails];
  if (!uid) return [];
  try {
    const mail = await buscarMail(uid);
    return mail ? [String(mail).toLowerCase()] : [];
  } catch (err) {
    console.warn('[avisos] no se encontró el mail del Super Admin:', err.message);
    return [];
  }
}

async function mailDeFirebase(uid) {
  const [{ getApps }, { getAuth }] = await Promise.all([import('firebase-admin/app'), import('firebase-admin/auth')]);
  if (!getApps().length) return null;
  return (await getAuth().getUser(uid)).email ?? null;
}

/** CV-78: le manda un mail del sistema solo al Super Admin (a sus mails). Devuelve a quiénes salió. */
export async function mailAlSuperAdmin(plantilla, datos) {
  if (!mailDelSistemaListo()) return [];
  const para = await mailsDelSuperAdmin();
  if (!para.length) console.warn('[avisos] sin mail del Super Admin (SUPER_ADMIN_EMAILS): no salió el mail');
  for (const to of para) {
    const r = await mandarPlantilla(plantilla, datos, { to });
    if (!r.ok) console.warn('[avisos] mail al Super Admin falló:', r.error);
  }
  return para;
}

const NOTA_SUPER_ADMIN = `Te llega porque sos Super Admin de ${MARCA.nombre}.`;

/**
 * A8: los tipos de aviso que son del Super Admin y no del negocio. Se guardan
 * en notificaciones de la empresa de Halyon (WORKSPACE_ID) solo para tener la
 * fila (el "ya avisé" y la historia), pero la campana de ningún negocio los
 * muestra: van a Super Admin → Inicio, "Para hacer hoy".
 */
export const TIPOS_SUPER_ADMIN = ['alta', 'ia_tope_general', 'ia_imagenes_alarma', 'backup', 'trabajo_fallido', 'canal_sin_empresa', 'cobros', 'seguridad', 'ticket'];

/** Los que Inicio ya muestra con su dato vivo (las altas que esperan y las tareas de fondo que fallaron): no se repiten. */
const YA_EN_INICIO = new Set(['alta', 'trabajo_fallido']);

/**
 * Aviso para el Super Admin (A8): queda en su bandeja (Super Admin → Inicio),
 * no en la campana de Halyon Team. El mail (CV-78), solo a él (sus mails o el
 * de su usuario), nunca a todo el equipo de Halyon; y el aviso al celular,
 * solo si está en el equipo de Halyon. `unaVezDesde` (fecha ISO): si ya hay un
 * aviso de ese tipo desde esa fecha, no se repite (el tope general, una vez
 * por mes, aunque la API se reinicie). Devuelve true si avisó.
 */
export async function avisarAlSuperAdmin({ tipo, titulo, cuerpo = null, link = null, mail = true, unaVezDesde = null }) {
  if (unaVezDesde) {
    const { count, error } = await supabase.from('notificaciones').select('id', { count: 'exact', head: true }).eq('workspace_id', WORKSPACE_ID).eq('tipo', tipo).gte('created_at', unaVezDesde);
    if (error) throw new Error(error.message);
    if (count) return false;
  }
  const filtros = [SUPER_ADMIN_UID ? `firebase_uid.eq.${SUPER_ADMIN_UID}` : null, ...SUPER_ADMIN_EMAILS.map((e) => `email.eq.${e}`)].filter(Boolean);
  let para = null;
  if (filtros.length) {
    const { data } = await supabase.from('team_members').select('id').eq('workspace_id', WORKSPACE_ID).is('deleted_at', null).or(filtros.join(',')).limit(1).maybeSingle();
    para = data?.id ?? null;
  }
  const { data: fila, error } = await supabase.from('notificaciones').insert({ workspace_id: WORKSPACE_ID, para, responsable: para, tipo, titulo, cuerpo, link }).select('id').maybeSingle();
  if (error) console.warn('[avisos] no se pudo guardar el aviso del Super Admin:', error.message);
  if (para) enviarAviso({ workspaceId: WORKSPACE_ID, tipo: 'sistema', clave: `aviso:${fila?.id ?? `${tipo}:${Date.now()}`}`, titulo, cuerpo, link, para, responsable: para });
  if (mail && mandaMail(tipo)) {
    const { id, datos } = mailDelAviso({ tipo, titulo, cuerpo, link });
    await mailAlSuperAdmin(id, id === 'aviso' ? { ...datos, nota: NOTA_SUPER_ADMIN } : datos);
  }
  return true;
}

/**
 * A8: la bandeja del Super Admin (Super Admin → Inicio). Los avisos de los
 * últimos `dias` días, agrupados por tipo y título (el más nuevo y cuántas
 * veces llegó), sin los que Inicio ya muestra con su dato vivo.
 */
export async function avisosDelSuperAdmin({ dias = 7 } = {}) {
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
  const tipos = TIPOS_SUPER_ADMIN.filter((t) => !YA_EN_INICIO.has(t));
  const { data, error } = await supabase
    .from('notificaciones')
    .select('id, tipo, titulo, cuerpo, link, created_at')
    .eq('workspace_id', WORKSPACE_ID)
    .in('tipo', tipos)
    .gte('created_at', desde)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  const grupos = new Map();
  for (const a of data ?? []) {
    const clave = `${a.tipo}\u0000${a.titulo}`;
    const g = grupos.get(clave);
    if (g) g.veces += 1;
    else grupos.set(clave, { ...a, veces: 1 });
  }
  return [...grupos.values()];
}
