// CV-108 · La bienvenida a la beta (pedido de Maxi del 08/10, PENDIENTES §5).
//
// Una ventana que el dueño ve UNA sola vez (por persona, por su mail), la
// primera vez que entra con todo listo, mientras la beta esté abierta. Sale
// solo si se cumplen todas:
//  - es el dueño de la empresa y no entra Halyon como soporte;
//  - la empresa tiene el plan Beta y la beta sigue abierta (el plan Beta activo);
//  - el botón de feedback de la beta está prendido (la ventana lo menciona);
//  - no es una empresa demo;
//  - esa persona no la vio todavía (tabla carteles_vistos, migración 0067).
import { supabase } from '../db.js';
import { betaAbierta, PLAN_BETA } from './prueba.js';
import { feedbackBetaActivo } from './feedback-beta.js';

export const CARTEL_BIENVENIDA_BETA = 'bienvenida_beta';

const mailDe = (user) => (user?.email ? String(user.email).toLowerCase() : null);

/** ¿Ya vio este cartel? */
export async function yaLoVio(email, cartel) {
  if (!email) return true;
  const { data, error } = await supabase.from('carteles_vistos').select('visto_at').eq('email', email).eq('cartel', cartel).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** ¿A esta persona le toca ver la bienvenida a la beta? `config`: la de su empresa. */
export async function veBienvenidaBeta(user, config) {
  if (!user || user.soporte || user.role !== 'owner') return false;
  if (config?.demo === true || config?.plan?.id !== PLAN_BETA) return false;
  const email = mailDe(user);
  if (!email) return false;
  const [abierta, feedback, vista] = await Promise.all([betaAbierta(), feedbackBetaActivo(), yaLoVio(email, CARTEL_BIENVENIDA_BETA)]);
  return abierta && feedback && !vista;
}

/** La marca como vista (una sola vez: si ya estaba, no cambia la fecha). */
export async function marcarVisto(user, cartel = CARTEL_BIENVENIDA_BETA) {
  const email = mailDe(user);
  if (!email) return false;
  const { error } = await supabase.from('carteles_vistos').upsert({ email, cartel }, { onConflict: 'email,cartel', ignoreDuplicates: true });
  if (error) throw error;
  return true;
}
