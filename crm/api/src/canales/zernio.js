// Proveedor Zernio (lib/zernio.js) detrás de la capa de canales. Zernio manda
// por conversación: se guarda su id en conversaciones.externa_id; si falta
// (una charla que venía de Kapso), se busca por el teléfono.
import { buscarConversacion, crearPlantillaWhatsapp, listarPlantillasWhatsapp, mandarArchivo, mandarEnConversacion, mandarPlantilla, marcarLeida, reaccionarMensaje } from '../lib/zernio.js';

const cuentaId = (d) => d.cuenta.proveedor_cuenta_id;
const salida = (r, extra = {}) => ({
  externalId: r?.messageId ?? null,
  externa: r?.conversationId ?? null,
  raw: { zernio: r, ...extra, simulado: !!r?.simulado },
});

async function conversacion(d) {
  if (d.externa) return d.externa;
  const id = await buscarConversacion({ accountId: cuentaId(d), telefono: d.telefono });
  if (!id) {
    throw Object.assign(new Error('Todavía no hay charla con este número en el WhatsApp nuevo: mandale una plantilla para empezar.'), { code: 'sin_conversacion', status: 409 });
  }
  return id;
}

// AU-22: `idempotencia` es una clave estable del envío (por ejemplo, la
// respuesta del agente a un mensaje). Si se reintenta con la misma clave, Zernio
// no lo vuelve a mandar: devuelve el mismo resultado.
export async function enviarTexto(d, { texto, respondeA, idempotencia = null }) {
  const conv = await conversacion(d);
  const r = await mandarEnConversacion(conv, { accountId: cuentaId(d), message: texto, ...(respondeA ? { replyTo: respondeA } : {}) }, { idempotencia });
  return salida({ ...r, conversationId: r.conversationId ?? conv });
}

export async function enviarArchivo(d, { buffer, mime, nombre, tipo, pie, voz, idempotencia = null }) {
  const conv = await conversacion(d);
  const r = await mandarArchivo(conv, { accountId: cuentaId(d), buffer, mime, nombre, tipo: tipo === 'document' ? 'file' : tipo, pie, voz, idempotencia });
  return salida({ ...r, conversationId: r.conversationId ?? conv }, { voz });
}

export async function enviarPlantilla(d, { nombre, idioma, parametros, idempotencia = null }) {
  const r = await mandarPlantilla({ accountId: cuentaId(d), telefono: d.telefono, nombre, idioma, parametros, idempotencia });
  return salida(r, { template: { name: nombre, language: idioma, parametros } });
}

/** CV-184: reacción a un mensaje (emoji null la saca). */
export async function reaccionar(d, { externalId, emoji }) {
  const conv = await conversacion(d);
  await reaccionarMensaje(conv, externalId, { accountId: cuentaId(d), emoji });
  return { externa: conv };
}

export async function marcarLeido(d) {
  if (d.externa) await marcarLeida(d.externa, { accountId: cuentaId(d) });
}

/** Plantillas de WhatsApp de esta cuenta (cada número tiene su cuenta de WhatsApp Business). */
export async function listarPlantillas(cuenta, { todas = false } = {}) {
  return listarPlantillasWhatsapp({ accountId: cuenta.proveedor_cuenta_id, todas });
}

export async function crearPlantilla(cuenta, datos) {
  return crearPlantillaWhatsapp({ accountId: cuenta.proveedor_cuenta_id, ...datos });
}
