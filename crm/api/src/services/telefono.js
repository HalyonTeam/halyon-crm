// El mismo teléfono escrito de maneras distintas (AU-35, Bloque 16 bis).
//
// WhatsApp manda siempre +549 + característica + número (+5492494123456). En
// la página de reservas o a mano se escribe de mil formas: "2494 12-3456",
// "02494 15 123456", "+54 2494 123456" (sin el 9), "549…". Antes la entrada
// de WhatsApp comparaba igual a igual y terminaba en otro contacto; la
// reserva de la web comparaba los últimos 10 dígitos (que también confunde
// números de otros países).
//
// Acá hay una sola forma de comparar: para Argentina, el número nacional de
// 10 dígitos (característica + número, sin 0, sin 15 y sin el 9 de celular);
// para otros países, todos los dígitos con su código. Nunca se une por un
// parecido parcial.
import { supabase } from '../db.js';
import { prefijoActual } from '../lib/pais.js';

const digitos = (t) => String(t ?? '').replace(/\D/g, '');

/**
 * La clave para comparar teléfonos, o null si no alcanza para saber.
 * "AR:2494123456" para Argentina; "+<dígitos>" para otros países.
 */
export function claveDeTelefono(v) {
  const t = String(v ?? '').trim();
  if (!t || /^(ig|fb|bsuid):/i.test(t)) return null;
  let d = digitos(t);
  if (d.length < 8) return null;
  const internacional = t.startsWith('+') || t.startsWith('00');
  if (t.startsWith('00')) d = d.slice(2);
  // 14/10: un número local de una empresa de otro país es de ese país (antes se tomaba como argentino)
  const prefijo = prefijoActual();
  if (!internacional && prefijo !== '54') {
    if (d.startsWith(prefijo) && d.length > prefijo.length + 7) return `+${d}`;
    return `+${prefijo}${d.replace(/^0+/, '')}`;
  }
  if (internacional || (d.startsWith('54') && d.length >= 12)) {
    if (!d.startsWith('54')) return `+${d}`;
    d = d.slice(2);
    // 9 de celular (WhatsApp lo manda siempre)
    if (d.length === 11 && d.startsWith('9')) d = d.slice(1);
  } else if (d.startsWith('0')) {
    d = d.slice(1);
  }
  // "15" después de la característica (2, 3 o 4 dígitos): 11 15 5555 1234 → 11 5555 1234
  if (d.length === 12) {
    for (const largo of [2, 3, 4]) {
      if (d.slice(largo, largo + 2) === '15') {
        d = d.slice(0, largo) + d.slice(largo + 2);
        break;
      }
    }
  }
  if (d.length !== 10) return internacional ? `+54${d}` : null;
  return `AR:${d}`;
}

/** ¿Son el mismo teléfono? (sin parecidos parciales) */
export function mismoTelefono(a, b) {
  const ka = claveDeTelefono(a);
  return !!ka && ka === claveDeTelefono(b);
}

/**
 * El contacto de la empresa con ese teléfono, aunque esté escrito distinto.
 * Busca por los últimos 6 dígitos (rápido, en la base) y confirma con la
 * clave completa (así no se mezclan números de otros países). Si hay varios,
 * el más viejo (el primero que se cargó).
 */
// Auditoría 14/10: un teléfono que el cliente solo DIJO en un chat (telefono_dicho)
// no reconoce a nadie: si no, cualquiera decía el WhatsApp de otra persona y se
// quedaba con sus charlas y turnos. Solo el equipo (conDichos) lo ve, para no
// cargar dos veces el mismo contacto.
export async function contactoConTelefono(ws, telefono, campos = 'id', { conDichos = false } = {}) {
  const clave = claveDeTelefono(telefono);
  if (!ws || !clave) return null;
  // Termina con los mismos 6 dígitos (el número más corto, sin la característica
  // ni el 15), con espacios o guiones en el medio ("2494 15-123456" también)
  const cola = `${digitos(telefono).slice(-6).split('').join('\\D*')}\\D*$`;
  const sel = campos.split(',').map((c) => c.trim()).includes('phone') ? campos : `${campos}, phone`;
  let q = supabase
    .from('contacts')
    .select(sel)
    .eq('workspace_id', ws)
    .is('deleted_at', null)
    .filter('phone', 'match', cola);
  if (!conDichos) q = q.eq('telefono_dicho', false);
  const { data, error } = await q.order('created_at', { ascending: true }).limit(50);
  if (error) throw new Error(`No se pudo buscar el contacto: ${error.message}`);
  return (data ?? []).find((c) => claveDeTelefono(c.phone) === clave) ?? null;
}
