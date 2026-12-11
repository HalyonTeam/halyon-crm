// "Vino" automático (T5, Bloque 15), apagado por defecto: si el negocio lo
// prende (Configurar turnos → Reglas), los turnos confirmados que ya
// terminaron hace más de 2 horas y nadie marcó como "no vino" pasan solos a
// "vino". Eso suma el sello o los puntos de la tarjeta y le avisa al cliente,
// igual que si lo hubiera marcado una persona. Solo mira los últimos 3 días:
// no toca el historial viejo.
import { supabase } from '../db.js';
import { registrarActividad } from './actividad.js';
import { sumarVisita } from './fidelidad.js';
import { perfilDe } from './plantillas.js';
import { configTurnos } from './turnos.js';

const HORA_MS = 3_600_000;

/** Pasa a "vino" los turnos que corresponden. Devuelve cuántos marcó. */
export async function marcarVinoSolos(ahora = new Date(), { workspaceId = null } = {}) {
  let q = supabase.from('workspaces').select('id, name, commercial_name, slug, logo_url, brand_color, config, plantillas, suspendida_at').eq('config->turnos->>auto_vino', 'true').is('suspendida_at', null);
  if (workspaceId) q = q.eq('id', workspaceId);
  const { data: empresas, error } = await q.limit(500);
  if (error) throw new Error(error.message);
  let marcados = 0;
  for (const w of empresas ?? []) {
    if (!perfilDe(w).turnos || !configTurnos(w).autoVino) continue;
    const { data: turnos } = await supabase
      .from('appointments')
      .select('id, contact_id, start_at')
      .eq('workspace_id', w.id)
      .eq('status', 'confirmed')
      .is('deleted_at', null)
      .lt('end_at', new Date(ahora.getTime() - 2 * HORA_MS).toISOString())
      .gt('end_at', new Date(ahora.getTime() - 72 * HORA_MS).toISOString())
      .limit(200);
    for (const t of turnos ?? []) {
      // Solo si sigue confirmado (nadie lo tocó mientras tanto)
      const { data: ok } = await supabase.from('appointments').update({ status: 'completed', updated_at: new Date().toISOString() }).eq('id', t.id).eq('status', 'confirmed').select('id').maybeSingle();
      if (!ok) continue;
      marcados++;
      await registrarActividad({ workspaceId: w.id, contactId: t.contact_id, tipo: 'turno_estado', detalle: { id: t.id, estado: 'vino', inicio: t.start_at, origen: 'automatico' } }).catch(() => {});
      await sumarVisita({ w, contactId: t.contact_id, turnoId: t.id });
    }
  }
  return marcados;
}
