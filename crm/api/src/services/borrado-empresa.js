// CV-159 (11/10, decisiones de Maxi): el dueño borra su empresa para siempre.
// - Se pide escribiendo el nombre de la empresa (confirmación fuerte).
// - Con un plan pago vivo (sin la baja programada) no se puede: primero lo da
//   de baja desde Mi cuenta → Plan.
// - Queda programado a 30 días: la empresa sigue andando, le llega un mail al
//   dueño y en la app hay un cartel para cancelarlo. Cumplido el plazo, se
//   borra todo (datos, equipo y archivos) con la misma eliminación que usa el
//   Super Admin, y queda anotado en la auditoría.
import { formateador } from '../lib/hora.js';
import { APP_URL } from '../config.js';
import { supabase } from '../db.js';
import { mailDelSistemaListo, mandarPlantilla } from '../lib/email.js';
import { auditar } from './auditoria.js';
import { guardarConfig } from './config-empresa.js';
import { borrarMediosDeEmpresa } from './medios.js';

export const DIAS_PARA_ARREPENTIRSE = 30;

export class BorradoRechazado extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** Lo que la app necesita saber: si está programado (y para cuándo). */
export function estadoBorrado(w) {
  const b = w?.config?.borrado;
  return b?.borrar_desde ? { pedido_at: b.pedido_at, borrar_desde: b.borrar_desde, por: b.por ?? null } : null;
}

const fechaLarga = (iso) => formateador('es-AR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));

/** El dueño pide borrar la empresa. Devuelve el estado nuevo. */
export async function pedirBorrado({ user, confirmarNombre, req = null, ahora = new Date() }) {
  // Halyon entrando como soporte tiene permisos de dueño, pero borrar la empresa lo decide solo el dueño de verdad
  if (user.soporte) throw new BorradoRechazado('soporte', 'Desde soporte no se puede borrar la empresa: lo pide su dueño.', 403);
  const ws = user.workspaceId;
  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name, config').eq('id', ws).maybeSingle();
  if (!w) throw new BorradoRechazado('no_existe', 'Empresa no encontrada', 404);
  const nombres = [w.name, w.commercial_name].filter(Boolean).map((n) => n.trim().toLowerCase());
  if (!nombres.includes(String(confirmarNombre ?? '').trim().toLowerCase())) {
    throw new BorradoRechazado('nombre_distinto', `Para confirmar, escribí el nombre de la empresa tal cual: ${w.commercial_name || w.name}`);
  }
  const borrarDesde = new Date(ahora.getTime() + DIAS_PARA_ARREPENTIRSE * 86_400_000).toISOString();
  const config = { ...(w.config ?? {}), borrado: { pedido_at: ahora.toISOString(), borrar_desde: borrarDesde, por: user.email ?? null, por_uid: user.uid ?? null } };
  const { error } = await guardarConfig(ws, w.config, config);
  if (error) throw error;
  await auditar({ user, workspaceId: ws, accion: 'borrado_pedido', detalle: { empresa: w.commercial_name || w.name, borrar_desde: borrarDesde }, req });
  if (user.email && mailDelSistemaListo()) {
    const r = await mandarPlantilla('borrado_programado', { nombre: user.memberName, empresa: w.commercial_name || w.name, fecha: fechaLarga(borrarDesde), dias: DIAS_PARA_ARREPENTIRSE, link: `${APP_URL}/crm/ajustes?seccion=empresa` }, { to: user.email });
    if (!r.ok) console.warn('[borrado] no salió el mail:', r.error);
  }
  return estadoBorrado({ config });
}

/** El dueño se arrepiente: la empresa sigue como estaba. */
export async function cancelarBorrado({ user, req = null }) {
  const ws = user.workspaceId;
  const { data: w } = await supabase.from('workspaces').select('id, name, commercial_name, config').eq('id', ws).maybeSingle();
  if (!w) throw new BorradoRechazado('no_existe', 'Empresa no encontrada', 404);
  if (!estadoBorrado(w)) return null;
  const { borrado: _fuera, ...resto } = w.config ?? {};
  const { error } = await guardarConfig(ws, w.config, resto);
  if (error) throw error;
  await auditar({ user, workspaceId: ws, accion: 'borrado_cancelado', detalle: { empresa: w.commercial_name || w.name }, req });
  return null;
}

/** Una pasada: borra las empresas cuyo plazo ya venció. */
export async function revisarBorrados(ahora = new Date()) {
  const { data, error } = await supabase.from('workspaces').select('id, name, commercial_name, config').not('config->borrado->>borrar_desde', 'is', null).lte('config->borrado->>borrar_desde', ahora.toISOString());
  if (error) throw error;
  let borradas = 0;
  for (const w of data ?? []) {
    try {
      // Como el Super Admin: primero archivada (la base solo elimina empresas archivadas), después los archivos y todo lo demás
      const { error: ea } = await supabase.from('workspaces').update({ archivada_at: ahora.toISOString() }).eq('id', w.id).is('archivada_at', null);
      if (ea) throw ea;
      const archivos = await borrarMediosDeEmpresa(w.id);
      const { error: e } = await supabase.rpc('halyon_eliminar_empresa', { p_ws: w.id });
      if (e) throw e;
      borradas++;
      await auditar({ user: null, workspaceId: null, accion: 'eliminacion', detalle: { empresa: w.commercial_name || w.name, id: w.id, archivos, pedido_por: w.config?.borrado?.por ?? null, motivo: 'pedido del dueño' } });
    } catch (err) {
      console.error('[borrado]', w.id, err.message);
    }
  }
  return { borradas };
}

/** Cada hora (RECORDATORIOS=off lo apaga, con el resto). */
export function empezarBorrados(cadaMs = 3_600_000) {
  const pasada = () => revisarBorrados().catch((e) => console.error('[borrado]', e.message));
  return setInterval(pasada, cadaMs).unref();
}
