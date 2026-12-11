// Auditoría de lo que hace Halyon (Super Admin) sobre las empresas.
import { supabase } from '../db.js';
import { ipDe } from '../lib/ip.js';

export async function auditar({ user, workspaceId, accion, detalle = {}, req = null }) {
  const { error } = await supabase.from('auditoria').insert({
    workspace_id: workspaceId ?? null,
    actor_uid: user?.uid ?? 'sistema',
    actor_email: user?.email ?? null,
    accion,
    detalle,
    ip: req ? ipDe(req) : null,
  });
  if (error) console.warn('[auditoría] no se pudo registrar:', error.message);
}
