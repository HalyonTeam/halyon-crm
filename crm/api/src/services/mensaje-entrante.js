// Lo que sigue a un mensaje de WhatsApp ya guardado, venga de Kapso o de
// Zernio: su archivo, el contacto y el agente. Cada paso se anota al terminar,
// así un reintento no repite lo que ya salió bien (y el agente nunca contesta dos
// veces el mismo mensaje). Corre como trabajo de fondo (services/trabajos.js).
import { supabase } from '../db.js';
import { atenderConBot } from './bot.js';
import { avisarMensajeNuevo } from './avisos-push.js';
import { asegurarContacto } from './entrada-comun.js';
import { entrarAlEmbudo } from './embudo-entrada.js';
import { unirConReserva } from './reserva-whatsapp.js';

/**
 * t.datos: { mensaje_id, historial, perfil, usuario?, standby? }. bajarArchivo(m): la
 * forma de bajar el archivo según el proveedor.
 */
export async function seguirMensaje(t, { marcarPaso }, bajarArchivo) {
  const { data: m, error } = await supabase
    .from('mensajes')
    .select('id, workspace_id, conversacion_id, direction, type, body, media_path, contact_phone, raw, created_at')
    .eq('id', t.datos.mensaje_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!m) return; // se borró: no hay nada que hacer
  const pasos = t.datos.pasos ?? {};
  if (!pasos.archivo) {
    await bajarArchivo(m);
    await marcarPaso('archivo');
  }
  // Lo importado del historial no es una consulta nueva: no despierta al agente
  if (m.direction !== 'inbound' || t.datos.historial) return;
  if (!pasos.contacto) {
    await asegurarContacto({ workspaceId: m.workspace_id, conversacionId: m.conversacion_id, contactoRef: m.contact_phone, perfil: t.datos.perfil, usuario: t.datos.usuario ?? null });
    await marcarPaso('contacto');
  }
  // CV-175: una consulta nueva entra sola al embudo (si la empresa lo tiene prendido)
  if (!pasos.embudo) {
    await entrarAlEmbudo(m);
    await marcarPaso('embudo');
  }
  // Aviso al celular y la compu (A5.2): una sola vez por mensaje
  if (!pasos.aviso) {
    await avisarMensajeNuevo(m.id, t.datos.perfil ?? null);
    await marcarPaso('aviso');
  }
  // T15 (Bloque 15): el WhatsApp que manda quien reservó en la página trae su
  // código. Se une el turno con la charla y se le confirma solo; el agente no
  // contesta encima ese mismo mensaje.
  if (!pasos.reserva) {
    // AU-26: si falla (la base no guardó), el trabajo se reintenta más tarde;
    // no se sigue como si la reserva hubiera quedado unida. El aviso al
    // cliente lleva su clave, así el reintento no lo repite (AU-22).
    const r = await unirConReserva(m);
    await marcarPaso('reserva', r?.confirmo ? 'confirmo' : 'hecho');
    if (r?.confirmo) return marcarPaso('bot', 'hecho');
  } else if (pasos.reserva === 'confirmo') return;
  // Meta Business Agent ya está contestando (Zernio lo avisa): el agente no se mete
  if (t.datos.standby) return;
  if (pasos.bot === 'hecho') return;
  if (pasos.bot === 'en_curso' || pasos.bot === 'reintentar') {
    // Se cortó a mitad de camino: si el agente ya contestó después de este mensaje, no se repite
    const { count } = await supabase.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', m.conversacion_id).eq('sent_by', 'bot').gt('created_at', m.created_at);
    if (count) return marcarPaso('bot', 'hecho');
  }
  await marcarPaso('bot', 'en_curso');
  // AU-22: lo que ya se hizo o se decidió en un intento anterior no se repite
  // (ni una reserva ni la respuesta: sale con la misma clave y WhatsApp la manda una vez)
  const acciones = { ...(pasos.bot_acciones ?? {}) };
  const recuperar = {
    decision: pasos.bot_decision ?? null,
    acciones,
    anotarAccion: async (clave, resultado) => {
      acciones[clave] = resultado;
      await marcarPaso('bot_acciones', { ...acciones });
    },
    anotarDecision: (d) => marcarPaso('bot_decision', d),
  };
  const r = await atenderConBot({ workspaceId: m.workspace_id, conversacionId: m.conversacion_id, mensajeId: m.id, recuperar });
  // Fallas pasajeras (la IA o WhatsApp no respondieron): se reintenta más tarde
  if (r?.motivo === 'error_ia' || r?.motivo === 'error_envio' || r?.motivo === 'cupo_desconocido') {
    await marcarPaso('bot', 'reintentar');
    throw new Error(`El agente no pudo responder (${r.motivo})`);
  }
  await marcarPaso('bot', 'hecho');
}
