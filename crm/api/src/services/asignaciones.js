// Avisos al asignar (tanda 16, "Asignaciones, para todas las empresas"):
// cuando a una persona le pasan una tarea, una oportunidad o un proyecto, se
// entera por la campana y el celular (como las charlas: "te pasó la charla
// con…"), con el link directo. Solo a quien lo recibe: si alguien se lo
// asigna a sí mismo, no hay aviso. La fila guarda quién se lo asignó y cuándo
// (assigned_by, assigned_at, 0068) para que Hoy le muestre "Te asignaron".
import { formateador } from '../lib/hora.js';
import { avisar } from './notificaciones.js';
import { supabase } from '../db.js';

const QUE = {
  tarea: { tipo: 'tarea_asignada', palabra: 'tarea', link: (id) => `/crm/tareas?tarea=${id}` },
  oportunidad: { tipo: 'oportunidad_asignada', palabra: 'oportunidad', link: (id) => `/crm/embudo?oportunidad=${id}` },
  proyecto: { tipo: 'proyecto_asignado', palabra: 'proyecto', link: (id) => `/crm/proyectos?proyecto=${id}` },
};

/** Los tipos de la campana que son asignaciones (Hoy y las pruebas los usan). */
export const TIPOS_ASIGNACION = Object.values(QUE).map((q) => q.tipo);

/** "la consulta", "el proyecto", "la propiedad": el artículo de la palabra del rubro. */
export function conArticulo(palabra) {
  const p = String(palabra || '').trim().toLowerCase();
  return `${/(a|ión|dad)$/.test(p) ? 'la' : 'el'} ${p}`;
}

const recortar = (t, max = 80) => {
  const s = String(t ?? '').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/**
 * Lo que se guarda en la fila al asignar: quién se la asignó y cuándo. Si se
 * la asignó la misma persona (o no queda de nadie), assigned_by queda vacío:
 * no es algo que "le pasaron".
 */
export function marcaDeAsignacion(para, user, ahora = new Date()) {
  if (!para) return { assigned_by: null, assigned_at: null };
  return { assigned_by: para === user?.memberId ? null : (user?.memberId ?? null), assigned_at: ahora.toISOString() };
}

/** ¿Hay que avisar? Solo si cambió de persona y no se la asignó a sí misma. */
export function correspondeAvisar({ para, antes = null, user }) {
  return !!para && para !== antes && para !== user?.memberId;
}

/**
 * Le avisa a quien recibe la asignación. que: 'tarea' | 'oportunidad' |
 * 'proyecto'. palabra: cómo le dice el rubro ("consulta", "propiedad").
 * Nunca corta lo que lo llamó: si falla, se anota y sigue.
 */
export async function avisarAsignacion({ ws, que, id, titulo, para, antes = null, user, cuerpo = null, palabra = null }) {
  const def = QUE[que];
  if (!def || !correspondeAvisar({ para, antes, user })) return false;
  try {
    // Solo a alguien activo del equipo (una invitación pendiente todavía no ve nada)
    const { data: m } = await supabase.from('team_members').select('id').eq('id', para).eq('workspace_id', ws).eq('status', 'activo').is('deleted_at', null).maybeSingle();
    if (!m) return false;
    const quien = user?.memberName || 'Alguien del equipo';
    await avisar({
      workspaceId: ws,
      para,
      responsable: para,
      tipo: def.tipo,
      titulo: `${quien} te asignó ${conArticulo(palabra || def.palabra)} "${recortar(titulo) || 'sin título'}"`,
      cuerpo,
      link: def.link(id),
    });
    return true;
  } catch (err) {
    console.warn('[asignaciones] no se pudo avisar:', err.message);
    return false;
  }
}

/** "Vence hoy 18:00", "Venció el 3/10": la línea de abajo del aviso de una tarea. */
export function cuandoVence(dueDate, ahora = new Date()) {
  if (!dueDate) return null;
  const d = new Date(dueDate);
  if (Number.isNaN(d.getTime())) return null;
  const dia = (x) => formateador('en-CA', {}).format(x);
  const hora = formateador('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  const corta = formateador('es-AR', { day: 'numeric', month: 'numeric' }).format(d);
  const conHora = hora === '00:00' ? '' : ` ${hora}`;
  if (d < ahora) return `Venció el ${corta}${conHora}`;
  if (dia(d) === dia(ahora)) return `Vence hoy${conHora}`;
  if (dia(d) === dia(new Date(ahora.getTime() + 86_400_000))) return `Vence mañana${conHora}`;
  return `Vence el ${corta}${conHora}`;
}
