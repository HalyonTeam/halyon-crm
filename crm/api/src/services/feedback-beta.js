import { supabase } from '../db.js';

// CV-102: ajuste global existente (0063), sin migración ni datos de clientes.
let cache = null;
let pendiente = null;
let version = 0;

export async function feedbackBetaActivo() {
  if (cache && cache.hasta > Date.now()) return cache.activo;
  if (pendiente) return pendiente;
  const revision = version;
  pendiente = (async () => {
    const { data, error } = await supabase.from('halyon_ajustes').select('valor').eq('clave', 'feedback_beta').maybeSingle();
    if (error) throw error;
    // Sin la fila (instalación nueva): apagado; se prende desde Super Admin
    const activo = data ? data.valor?.activo === true : false;
    // Una lectura anterior no pisa un cambio recién guardado por Super Admin.
    if (revision === version) cache = { activo, hasta: Date.now() + 30_000 };
    return revision === version ? activo : cache.activo;
  })().finally(() => { pendiente = null; });
  return pendiente;
}

export async function guardarFeedbackBeta(activo, user) {
  const { error } = await supabase.from('halyon_ajustes').upsert({
    clave: 'feedback_beta', valor: { activo }, cambiado_por: user.uid,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'clave' });
  if (error) throw error;
  version += 1;
  cache = { activo, hasta: Date.now() + 30_000 };
}
