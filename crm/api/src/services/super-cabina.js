// Super Admin como cabina del SaaS (SA-2, PR-12): el estado de cada empresa,
// sus canales con su salud y las alertas que merecen atención. Las alertas
// salen de una función pura (alertasDe) para poder probarlas sin base.
import { saludDe } from './salud-canal.js';
import { nombreCanal } from '../canales/catalogo.js';
import { supabase } from '../db.js';

const DIA = 86_400_000;
const NOMBRE_CANAL = new Proxy({}, { get: (_, id) => nombreCanal(id) });

/** activa · prueba · suspendida · archivada */
export function estadoDe(w, ahora = new Date()) {
  if (w.archivada_at) return 'archivada';
  if (w.suspendida_at) return 'suspendida';
  // En prueba = la prueba de 14 días corre todavía. El plan Gratis se llama 'prueba' por dentro,
  // pero no es una prueba (CV-71): esas empresas están activas con el plan Gratis.
  const p = w.config?.prueba;
  if (p?.hasta && !p.vencida_at && new Date(p.hasta) > ahora && w.config?.alta?.estado !== 'esperando') return 'prueba';
  return 'activa';
}

/**
 * Alertas de una empresa. nivel: 'problema' (algo anda mal: hay que actuar)
 * o 'atencion' (conviene mirarlo). "Con problemas" en la lista = alguna de nivel problema.
 */
export function alertasDe({ empresa, cuentas = [], mes = null, tope = null, invitaciones = 0, fallidos = 0, ultimaActividad = null, ahora = new Date() }) {
  const a = [];
  if (empresa.archivada_at || empresa.suspendida_at) return a;
  for (const c of cuentas) {
    const canal = NOMBRE_CANAL[c.canal] ?? c.canal;
    if (c.estado === 'error') a.push({ tipo: 'cuenta_caida', nivel: 'problema', texto: `${c.nombre || canal}: con problemas${c.datos?.ultimo_error ? ` (${c.datos.ultimo_error})` : ''}` });
    else if (c.estado === 'vencida') a.push({ tipo: 'cuenta_caida', nivel: 'problema', texto: `${c.nombre || canal}: hay que reconectar` });
    else if (c.estado === 'conectando' && c.created_at && ahora - new Date(c.created_at) > DIA) a.push({ tipo: 'cuenta_sin_terminar', nivel: 'atencion', texto: `${c.nombre || canal}: no se terminó de conectar` });
  }
  if (fallidos > 0) a.push({ tipo: 'trabajos_fallidos', nivel: 'problema', texto: `${fallidos} ${fallidos === 1 ? 'tarea de fondo falló' : 'tareas de fondo fallaron'}` });
  if (mes && typeof tope === 'number' && tope > 0) {
    if (mes.ia_usd >= tope) a.push({ tipo: 'ia_agotada', nivel: 'problema', texto: 'Se terminó la IA del mes' });
    else if (mes.ia_usd >= tope * 0.8) a.push({ tipo: 'ia_casi', nivel: 'atencion', texto: `IA al ${Math.round((mes.ia_usd / tope) * 100)} % del mes` });
  }
  const conectadas = cuentas.filter((c) => c.estado === 'conectada' && c.canal !== 'email');
  const creada = empresa.created_at ? new Date(empresa.created_at) : ahora;
  if (!conectadas.length && ahora - creada > 3 * DIA) a.push({ tipo: 'sin_canales', nivel: 'atencion', texto: 'No tiene ningún canal conectado' });
  if (empresa.config?.primer_ingreso === 'pendiente' && ahora - creada > 3 * DIA) a.push({ tipo: 'primer_ingreso', nivel: 'atencion', texto: 'Todavía no hizo el primer ingreso' });
  if (invitaciones > 0) a.push({ tipo: 'invitaciones', nivel: 'atencion', texto: `${invitaciones} ${invitaciones === 1 ? 'invitación sin aceptar' : 'invitaciones sin aceptar'}` });
  if (ultimaActividad && ahora - new Date(ultimaActividad) > 14 * DIA) a.push({ tipo: 'sin_uso', nivel: 'atencion', texto: 'Hace más de 2 semanas que nadie entra' });
  return a;
}

/** Cuentas de canal de varias empresas de una vez (sin las desconectadas). */
export async function cuentasPorEmpresa(ids = null) {
  let q = supabase.from('cuentas_canal').select('id, workspace_id, canal, nombre, clave, proveedor, proveedor_cuenta_id, estado, datos, conectada_at, created_at').neq('estado', 'desconectada').order('created_at');
  if (ids) q = q.in('workspace_id', ids);
  const { data, error } = await q;
  if (error) throw error;
  const por = new Map();
  for (const c of data ?? []) {
    if (!por.has(c.workspace_id)) por.set(c.workspace_id, []);
    por.get(c.workspace_id).push(c);
  }
  return por;
}

/** Trabajos de fondo fallidos por empresa. */
export async function fallidosPorEmpresa() {
  const { data } = await supabase.from('trabajos').select('workspace_id').eq('estado', 'fallido').not('workspace_id', 'is', null);
  const por = new Map();
  for (const t of data ?? []) por.set(t.workspace_id, (por.get(t.workspace_id) ?? 0) + 1);
  return por;
}

/** Último mensaje recibido y enviado de cada cuenta (por su clave). */
export async function ultimosMensajes(workspaceId, cuentas) {
  const salida = new Map();
  await Promise.all(
    cuentas
      .filter((c) => c.canal !== 'email')
      .map(async (c) => {
        const ultimo = (dir) =>
          supabase.from('mensajes').select('created_at').eq('workspace_id', workspaceId).eq('waba_phone', c.clave).eq('direction', dir).order('created_at', { ascending: false }).limit(1).maybeSingle();
        const [{ data: rec }, { data: env }] = await Promise.all([ultimo('inbound'), ultimo('outbound')]);
        salida.set(c.id, { ultimo_recibido: rec?.created_at ?? null, ultimo_enviado: env?.created_at ?? null });
      }),
  );
  return salida;
}

/** Lo que ve el Super Admin de una cuenta: sin claves ni ids internos del proveedor. */
export function cuentaParaSuper(c, ult = null) {
  const d = c.datos ?? {};
  return {
    id: c.id,
    canal: c.canal,
    nombre: c.nombre,
    proveedor: c.proveedor,
    estado: c.estado,
    detalle: d.numero || (d.usuario ? `@${String(d.usuario).replace(/^@/, '')}` : null) || d.nombre_visible || null,
    ultimo_error: c.estado === 'conectada' ? null : d.ultimo_error ?? null,
    conectada_at: c.conectada_at,
    ultimo_recibido: ult?.ultimo_recibido ?? null,
    ultimo_enviado: ult?.ultimo_enviado ?? null,
    // A23: la misma salud que ve la empresa en Canales
    salud: ult ? saludDe(c, ult) : null,
  };
}
