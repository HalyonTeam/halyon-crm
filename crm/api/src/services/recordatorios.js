// Recordatorios: unos minutos antes de que venza una tarea o empiece una
// reunión, avisa en la campana a quien corresponde (y por mail si hay
// casilla). Corre cada minuto dentro de la API; cada aviso sale una sola vez.
import { conEmpresa } from '../lib/pais.js';
import { formateador } from '../lib/hora.js';
import { supabase } from '../db.js';
import { avisar } from './notificaciones.js';
import { perfilDe } from './plantillas.js';
import { recordarTurnos } from './recordatorio-turnos.js';
import { marcarVinoSolos } from './vino-solo.js';

const ANTES_TAREA_MIN = 15;
const ANTES_REUNION_MIN = 15;
const hhmm = (d) => formateador('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d));

/**
 * El recordatorio de una reunión o visita (I3/I4): "Visita a las 11:00: …",
 * con la propiedad, quién va y el Meet. Le llega a quien va; si nadie está
 * elegido, a quien lleva la oportunidad (auditoría 08/12/2026: así no le llega
 * a quien ve "solo lo suyo" una reunión de una oportunidad ajena); si tampoco
 * hay, a todos (como en la Agenda).
 */
export function avisoDeReunion(r, palabra = 'reunión') {
  const Cita = palabra.charAt(0).toUpperCase() + palabra.slice(1);
  const p = r.propiedad;
  const lugar = p ? [p.name, p.rubro_data?.direccion && !p.name?.includes(p.rubro_data.direccion) ? p.rubro_data.direccion : null].filter(Boolean).join(', ') : null;
  const cuerpo = [lugar ? `${palabra === 'visita' ? 'Propiedad' : 'Proyecto'}: ${lugar}` : null, r.responsable?.name ? `Va: ${r.responsable.name}` : null, r.meet_url ? 'Tiene link de Meet' : null].filter(Boolean).join(' · ');
  const quien = r.responsable_id ?? r.lead?.assigned_to ?? null;
  return {
    para: quien,
    responsable: quien,
    tipo: 'reunion',
    titulo: `${Cita} a las ${hhmm(r.inicio)}: ${r.titulo}`,
    cuerpo: cuerpo || null,
    link: '/crm/agenda',
  };
}

export async function recordar(ahora = new Date()) {
  const hastaTarea = new Date(ahora.getTime() + ANTES_TAREA_MIN * 60_000).toISOString();
  const hastaReunion = new Date(ahora.getTime() + ANTES_REUNION_MIN * 60_000).toISOString();
  const desde = new Date(ahora.getTime() - 60 * 60_000).toISOString(); // no avisar cosas muy viejas

  const [{ data: tareas }, { data: reuniones }] = await Promise.all([
    supabase
      .from('tasks')
      .select('id, workspace_id, title, due_date, assigned_to, contact_id')
      .is('deleted_at', null)
      .is('recordada_at', null)
      .neq('status', 'hecho')
      .gte('due_date', desde)
      .lte('due_date', hastaTarea)
      .limit(200),
    supabase
      .from('reuniones')
      // I3/I4: con la propiedad y quién va (el recordatorio le llega a esa persona)
      .select('id, workspace_id, titulo, inicio, meet_url, creada_por, responsable_id, lead_id, lead:leads(assigned_to), propiedad:projects(name, rubro_data), responsable:team_members!reuniones_responsable_id_fkey(name)')
      .is('deleted_at', null)
      .is('recordada_at', null)
      .eq('estado', 'agendada')
      .gte('inicio', desde)
      .lte('inicio', hastaReunion)
      .limit(200),
  ]);

  let avisos = 0;
  for (const t of tareas ?? []) {
    // Se marca primero: si hay dos procesos, solo uno la toma
    const { data: tomada } = await supabase.from('tasks').update({ recordada_at: ahora.toISOString() }).eq('id', t.id).is('recordada_at', null).select('id').maybeSingle();
    if (!tomada) continue;
    // 14/10: la hora en la zona de su empresa
    await conEmpresa(t.workspace_id, () => avisar({ workspaceId: t.workspace_id, para: t.assigned_to, tipo: 'tarea', titulo: `Tarea para las ${hhmm(t.due_date)}: ${t.title}`, link: '/crm/tareas' }));
    avisos++;
  }
  // La palabra del rubro ("Visita" en la inmobiliaria), una consulta por empresa
  const empresas = [...new Set((reuniones ?? []).map((r) => r.workspace_id))];
  const { data: ws } = empresas.length ? await supabase.from('workspaces').select('id, plantillas, config').in('id', empresas) : { data: [] };
  const palabra = new Map((ws ?? []).map((w) => [w.id, perfilDe(w).textos.reunion ?? 'reunión']));
  for (const r of reuniones ?? []) {
    const { data: tomada } = await supabase.from('reuniones').update({ recordada_at: ahora.toISOString() }).eq('id', r.id).is('recordada_at', null).select('id').maybeSingle();
    if (!tomada) continue;
    await conEmpresa(r.workspace_id, () => avisar({ workspaceId: r.workspace_id, ...avisoDeReunion(r, palabra.get(r.workspace_id)) }));
    avisos++;
  }
  return avisos;
}

export function empezarRecordatorios(cadaMs = 60_000) {
  const vuelta = () => {
    recordar().catch((e) => console.warn('[recordatorios]', e.message));
    recordarTurnos().catch((e) => console.warn('[recordatorio turnos]', e.message));
    // "Vino" automático (T5, Bloque 15): cada 15 minutos, solo en las empresas que lo prendieron
    if (new Date().getMinutes() % 15 === 0) marcarVinoSolos().catch((e) => console.warn('[vino solo]', e.message));
    // El registro de avisos enviados (para no repetirlos) se guarda 30 días
    if (new Date().getMinutes() === 0) {
      supabase.from('avisos_enviados').delete().lt('created_at', new Date(Date.now() - 30 * 864e5).toISOString()).then(({ error }) => error && console.warn('[avisos enviados]', error.message));
      // 05/10: los trabajos terminados tampoco se guardan para siempre (los fallidos quedan para revisar)
      supabase.from('trabajos').delete().eq('estado', 'hecho').lt('updated_at', new Date(Date.now() - 30 * 864e5).toISOString()).then(({ error }) => error && console.warn('[trabajos viejos]', error.message));
    }
  };
  vuelta();
  return setInterval(vuelta, cadaMs);
}
