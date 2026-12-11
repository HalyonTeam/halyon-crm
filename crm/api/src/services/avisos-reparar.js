// AU-55: si guardar un aviso falla (la base no respondió), queda en la cola de
// trabajos y se reintenta, así la campana no se queda sin la reserva o el
// turno nuevo. Vive aparte de notificaciones.js para no armar un ciclo con
// trabajos.js (que ya usa los avisos).
import { supabase } from '../db.js';
import { avisarCambio } from './tiempo-real.js';
import { registrarManejador } from './trabajos.js';

registrarManejador('guardar_aviso', async (tr) => {
  const fila = tr.datos?.fila;
  if (!fila?.workspace_id) return;
  const { error } = await supabase.from('notificaciones').insert(fila);
  if (error) throw new Error(`No se pudo guardar el aviso: ${error.message}`);
  avisarCambio(fila.workspace_id, 'avisos');
});
