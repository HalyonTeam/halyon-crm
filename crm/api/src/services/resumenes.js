// CV-160 (11/10): los mails programados de cada persona (Mi cuenta →
// Notificaciones). Se prenden de a uno y se apagan cuando quieren:
//   - el resumen del día, a la hora que elija: tareas vencidas y de hoy,
//     reuniones y turnos de hoy, y las charlas que esperan respuesta;
//   - el resumen de la semana, el día y la hora que elija.
// Cada uno sale con lo que esa persona ve en Hoy (respeta su rol y sus
// accesos) y sin plata. Si no hay nada para contar, el diario no sale.
// Lo que ya salió queda anotado en team_members.avisos (ultimo), así no se
// repite aunque la API se reinicie.
import { conEmpresa } from '../lib/pais.js';
import { diaDeLaSemana, diaLocal, formateador, horaLocal } from '../lib/hora.js';
import { APP_URL } from '../config.js';
import { supabase } from '../db.js';
import { mailDelSistemaListo, mandarPlantilla } from '../lib/email.js';
import { calcularHoy, recortarHoy, sinPlata } from '../routes/hoy.js';
import { accesosDe } from './accesos.js';

/** Hoy en la zona de la empresa (14/10; antes, Argentina fija): fecha (AAAA-MM-DD), hora (HH:MM) y día de la semana (0 = domingo). */
export function ahoraAR(ahora = new Date()) {
  const dia = diaLocal(ahora);
  return { dia, hora: horaLocal(ahora), semana: diaDeLaSemana(dia) };
}

/** ¿Le toca el diario? Prendido, ya pasó su hora y hoy todavía no salió. */
export function tocaDiario(pref, ar) {
  return !!pref?.activo && (pref.hora ?? '08:00') <= ar.hora && pref.ultimo !== ar.dia;
}

/** ¿Le toca el semanal? Prendido, es su día, ya pasó su hora y esta semana todavía no salió. */
export function tocaSemanal(pref, ar) {
  return !!pref?.activo && (pref.dia ?? 1) === ar.semana && (pref.hora ?? '08:00') <= ar.hora && pref.ultimo !== ar.dia;
}

/** La persona como la ve la API (para usar Hoy con sus permisos). */
function personaDe(m, w) {
  return { uid: m.firebase_uid, email: m.email, workspaceId: m.workspace_id, memberId: m.id, memberName: m.name || m.email, role: m.role || 'viewer', rolPersonalizado: m.rol_personalizado ?? null, plantillas: w?.plantillas ?? ['ventas'] };
}

const hora = (iso) => formateador('es-AR', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Lo que va en el resumen del día (o null si no hay nada para contar). */
export function contenidoDelDia(h) {
  const vencidas = h.tareas?.vencidas ?? [];
  const hoy = h.tareas?.hoy ?? [];
  const reuniones = h.reuniones ?? [];
  const turnos = h.turnos?.hoy ?? [];
  const esperan = h.esperan ?? [];
  const filas = [];
  if (esperan.length) filas.push(`${esperan.length === 1 ? '1 charla espera' : `${esperan.length} charlas esperan`} tu respuesta.`);
  if (vencidas.length) filas.push(`${vencidas.length === 1 ? '1 tarea quedó vencida' : `${vencidas.length} tareas quedaron vencidas`}: ${vencidas.slice(0, 3).map((t) => t.title).join(', ')}${vencidas.length > 3 ? '…' : ''}.`);
  if (hoy.length) filas.push(`${hoy.length === 1 ? '1 tarea para hoy' : `${hoy.length} tareas para hoy`}: ${hoy.slice(0, 3).map((t) => t.title).join(', ')}${hoy.length > 3 ? '…' : ''}.`);
  if (reuniones.length) filas.push(`${reuniones.length === 1 ? '1 reunión' : `${reuniones.length} reuniones`} hoy: ${reuniones.slice(0, 3).map((r) => `${hora(r.inicio)} ${r.titulo ?? ''}`.trim()).join(', ')}.`);
  if (turnos.length) filas.push(`${turnos.length === 1 ? '1 turno' : `${turnos.length} turnos`} hoy${turnos[0]?.start_at ? `, el primero a las ${hora(turnos[0].start_at)}` : ''}.`);
  return filas.length ? filas : null;
}

/** Lo que va en el resumen de la semana. */
export function contenidoDeLaSemana(h) {
  const n = h.numeros ?? {};
  const filas = [
    `${n.charlas_semana ?? 0} ${n.charlas_semana === 1 ? 'charla nueva' : 'charlas nuevas'} en los últimos 7 días.`,
    h.perfil?.ventas ? `${n.abiertas ?? 0} ${n.abiertas === 1 ? 'oportunidad abierta' : 'oportunidades abiertas'} y ${n.ganadas_mes ?? 0} ganadas en el mes.` : null,
    n.reuniones_semana ? `${n.reuniones_semana} ${n.reuniones_semana === 1 ? 'reunión agendada' : 'reuniones agendadas'} en la semana.` : null,
    (h.tareas?.vencidas ?? []).length ? `${h.tareas.vencidas.length} ${h.tareas.vencidas.length === 1 ? 'tarea vencida' : 'tareas vencidas'} para poner al día.` : null,
  ].filter(Boolean);
  return filas;
}

async function anotar(m, clave, dia) {
  const avisos = { ...(m.avisos ?? {}), [clave]: { ...(m.avisos?.[clave] ?? {}), ultimo: dia } };
  await supabase.from('team_members').update({ avisos }).eq('id', m.id).eq('workspace_id', m.workspace_id);
}

/** Una pasada: manda los diarios y semanales que tocan ahora. */
export async function revisarResumenes(ahora = new Date()) {
  if (!mailDelSistemaListo()) return { diarios: 0, semanales: 0 };
  const { data: personas, error } = await supabase
    .from('team_members')
    .select('id, workspace_id, email, name, role, rol_personalizado, firebase_uid, avisos')
    .eq('status', 'activo')
    .is('deleted_at', null)
    .or('avisos->mail_diario->>activo.eq.true,avisos->mail_semanal->>activo.eq.true');
  if (error) throw error;
  let diarios = 0;
  let semanales = 0;
  const empresas = new Map();
  for (const m of personas ?? []) {
    // 14/10: "ya es su hora" y "hoy" en la zona de su empresa (antes, la de Argentina para todas)
    await conEmpresa(m.workspace_id, async () => {
    const ar = ahoraAR(ahora);
    const diario = tocaDiario(m.avisos?.mail_diario, ar);
    const semanal = tocaSemanal(m.avisos?.mail_semanal, ar);
    if (!m.email || (!diario && !semanal)) return;
    try {
      if (!empresas.has(m.workspace_id)) {
        const { data: w } = await supabase.from('workspaces').select('id, commercial_name, name, plantillas, suspendida_at').eq('id', m.workspace_id).maybeSingle();
        empresas.set(m.workspace_id, w);
      }
      const w = empresas.get(m.workspace_id);
      if (!w || w.suspendida_at) return;
      const persona = personaDe(m, w);
      const h = sinPlata(recortarHoy(await calcularHoy(w.id, persona), await accesosDe(persona)));
      const empresa = w.commercial_name || w.name;
      if (diario) {
        const filas = contenidoDelDia(h);
        // Sin nada para contar no se manda, pero se anota (así no se revisa todo el día)
        if (filas) {
          const r = await mandarPlantilla('resumen_diario', { nombre: m.name, empresa, filas, link: `${APP_URL}/crm/hoy` }, { to: m.email });
          if (r.ok) diarios++;
        }
        await anotar(m, 'mail_diario', ar.dia);
      }
      if (semanal) {
        const r = await mandarPlantilla('resumen_semanal', { nombre: m.name, empresa, filas: contenidoDeLaSemana(h), link: `${APP_URL}/crm/reportes` }, { to: m.email });
        if (r.ok) semanales++;
        await anotar({ ...m, avisos: { ...(m.avisos ?? {}), mail_diario: diario ? { ...(m.avisos?.mail_diario ?? {}), ultimo: ar.dia } : m.avisos?.mail_diario } }, 'mail_semanal', ar.dia);
      }
    } catch (e) {
      console.error('[resúmenes]', m.id, e.message);
    }
    });
  }
  return { diarios, semanales };
}

/** Cada 10 minutos (RECORDATORIOS=off lo apaga, con el resto). */
export function empezarResumenes(cadaMs = 10 * 60_000) {
  const pasada = () => revisarResumenes().catch((e) => console.error('[resúmenes]', e.message));
  return setInterval(pasada, cadaMs).unref();
}
