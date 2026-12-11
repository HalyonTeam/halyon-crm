// Al cliente nunca se le nombra el proveedor de canales (decisión vigente del
// CRM): ve "WhatsApp", "Instagram" o "el servicio de mensajes". Los textos
// fijos ya lo cumplen; esto cubre los que se arman en el momento (el motivo
// de un error que viene de afuera, un aviso con el mensaje de una falla).
// En Super Admin no se usa: ahí sí se ve todo.
const NOMBRES = /\b(?:zernio|kapso|evolution(?:\s?api)?|ycloud)\b/gi;

/** El mismo texto sin el nombre del proveedor. Lo que no es texto vuelve igual. */
export function sinProveedor(texto) {
  if (typeof texto !== 'string' || !texto) return texto;
  return texto
    .replace(/\s*\(proveedor [^)]*\)/gi, '')
    .replace(/\b(?:de|del|en|a|por|con)\s+(?:zernio|kapso|evolution(?:\s?api)?|ycloud)\b/gi, (m) => `${m.split(/\s+/)[0].replace(/^del$/i, 'de')} el servicio de mensajes`)
    .replace(NOMBRES, 'el servicio de mensajes')
    .replace(/\b(de|a) el servicio\b/gi, (_m, p) => `${p === 'de' || p === 'De' ? 'del' : 'al'} servicio`)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** ¿El texto nombra al proveedor? (para las pruebas) */
export const nombraAlProveedor = (texto) => typeof texto === 'string' && new RegExp(NOMBRES.source, 'i').test(texto);
