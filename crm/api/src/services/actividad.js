import { MARCA } from '../config.js';
import { supabase } from '../db.js';

/**
 * Registra algo que pasó con un contacto u oportunidad (historial de la ficha
 * y base de los reportes del embudo). Nunca corta el flujo si falla.
 *
 * tipos: 'etapa' { de, a } · 'semaforo' { de, a } · 'nota' { id } · 'tarea' { id, titulo, hecha }
 *        'reunion' { id, titulo, inicio } · 'bot' { resumen } · 'contacto_creado' · 'oportunidad_creada'
 */
export async function registrarActividad({ workspaceId, contactId = null, leadId = null, tipo, detalle = {}, user = null }) {
  const { error } = await supabase.from('actividad').insert({
    workspace_id: workspaceId,
    contact_id: contactId,
    lead_id: leadId,
    tipo,
    detalle,
    autor_id: user?.memberId ?? null,
    autor_nombre: user?.memberName ?? (user ? null : MARCA.nombreCorto),
  });
  if (error) console.warn('[actividad] no se pudo registrar:', error.message);
}
