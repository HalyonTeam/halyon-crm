// Escribir como el cliente en una cuenta de PRUEBA (empresas demo).
//
// Para que Maxi pruebe el CRM en vivo (Pipo, la detección de datos, los
// avisos y el agente) sin un teléfono de verdad: en una charla de una cuenta de
// prueba (canales/prueba.js), el Super Admin o el modo soporte escribe como si
// fuera el cliente. El mensaje entra por el MISMO camino que uno real de
// WhatsApp: se guarda como entrante (la charla la arma la base), se encola un
// trabajo y lo sigue services/mensaje-entrante.js (contacto, aviso, reserva y
// bot), igual que el webhook de Zernio.
//
// Reglas (las valida la API, no la pantalla):
//  - solo en cuentas de prueba: nunca se pueden meter mensajes falsos en una
//    cuenta real;
//  - solo el Super Admin o el modo soporte (Super Admin o equipo de soporte,
//    CV-19) y, en las empresas demo, su dueño y sus administradores: un
//    usuario común de una empresa real no puede, aunque sea el dueño.
import { randomBytes, randomUUID } from 'node:crypto';
import { canalDe } from '../canales/catalogo.js';
import { esCuentaDePrueba } from '../canales/prueba.js';
import { esSuperAdmin } from '../config.js';
import { supabase } from '../db.js';
import { seguirMensaje } from './mensaje-entrante.js';
import { contactoConTelefono } from './telefono.js';
import { encolar, procesarTrabajos, registrarManejador } from './trabajos.js';

export { esCuentaDePrueba };

/**
 * ¿Puede escribir como el cliente? Halyon (Super Admin o modo soporte, que
 * incluye al equipo de soporte, CV-19) y, en una empresa DEMO, cualquier
 * persona de su equipo (05/10: en una reunión Maxi entra como la asesora y
 * también habla como el cliente): las cuentas de prueba no mandan nada afuera.
 * En una empresa real, un usuario común nunca (aunque sea el dueño).
 */
export const puedeProbar = (user) => !!user && (user.soporte === true || esSuperAdmin(user) || user.empresaDemo === true);

/** Las cuentas de prueba de la empresa. */
export async function cuentasDePrueba(ws) {
  const { data, error } = await supabase.from('cuentas_canal').select('id, canal, nombre, clave, proveedor, datos, estado').eq('workspace_id', ws).eq('proveedor', 'simulado').neq('estado', 'desconectada').order('created_at');
  if (error) throw new Error(error.message);
  return (data ?? []).filter(esCuentaDePrueba);
}

/** La cuenta de prueba con esa clave (la de una charla), o null si es una cuenta real. */
export async function cuentaDePruebaPorClave(ws, clave) {
  if (!ws || !clave) return null;
  const { data: cuenta } = await supabase.from('cuentas_canal').select('id, canal, nombre, clave, proveedor, datos, estado').eq('workspace_id', ws).eq('clave', clave).eq('proveedor', 'simulado').maybeSingle();
  return esCuentaDePrueba(cuenta) ? cuenta : null;
}

/** La cuenta de prueba de una charla (o null si la charla es de una cuenta real). */
export async function cuentaDePruebaDeCharla(ws, conversacionId) {
  if (!ws || !/^[0-9a-f-]{36}$/i.test(String(conversacionId ?? ''))) return null;
  const { data: conv } = await supabase.from('conversaciones').select('id, cuenta, canal, contacto_ref, contact_id').eq('id', conversacionId).eq('workspace_id', ws).maybeSingle();
  if (!conv) return null;
  const cuenta = await cuentaDePruebaPorClave(ws, conv.cuenta);
  return cuenta ? { conv, cuenta } : null;
}

/** Un cliente inventado para una charla nueva: referencia (teléfono o ig:id) y nombre. */
export function clienteInventado(canal, nombre = null) {
  const n = randomBytes(3).readUIntBE(0, 3) % 100000;
  const ref = canalDe(canal)?.prefijo ? `${canalDe(canal).prefijo}prueba-${randomUUID().slice(0, 8)}` : `+54911000${String(n).padStart(5, '0')}`;
  return { ref, nombre: nombre?.trim() || NOMBRES[n % NOMBRES.length] };
}
const NOMBRES = ['Sofía Prueba', 'Martín Prueba', 'Lucía Prueba', 'Julián Prueba', 'Valentina Prueba', 'Tomás Prueba'];

/** Procesamientos en curso (las pruebas esperan a que terminen). */
const enCurso = new Set();
export function esperarCharlasDePrueba() {
  return Promise.allSettled([...enCurso]);
}

/**
 * Un mensaje del "cliente" en una cuenta de prueba. Se guarda como entrante y
 * sigue el camino de un mensaje real (trabajo de fondo → mensaje-entrante).
 * Devuelve el mensaje guardado.
 */
export async function entrarComoCliente({ ws, cuenta, contactoRef, perfil = null, texto }) {
  if (!esCuentaDePrueba(cuenta)) throw Object.assign(new Error('Solo en cuentas de prueba'), { status: 403, code: 'no_es_de_prueba' });
  // El contacto, como lo busca la entrada de Zernio: por su id en la red o por el teléfono
  const red = canalDe(cuenta.canal)?.campoContacto ?? null;
  const contacto = red
    ? (await supabase.from('contacts').select('id').eq('workspace_id', ws).is('deleted_at', null).eq(`custom_fields->>${red}`, contactoRef.slice(3)).limit(1).maybeSingle()).data
    : await contactoConTelefono(ws, contactoRef).catch(() => null);
  const ahora = new Date().toISOString();
  const { data: m, error } = await supabase
    .from('mensajes')
    .insert({
      workspace_id: ws,
      channel: cuenta.canal,
      direction: 'inbound',
      waba_phone: cuenta.clave,
      contact_phone: contactoRef,
      contact_id: contacto?.id ?? null,
      external_id: `prueba-cliente-${randomUUID()}`,
      type: 'text',
      body: texto,
      status: 'received',
      sent_at: ahora,
      // perfil: el nombre que "trae" el mensaje (como el perfil de WhatsApp)
      raw: { prueba: true, perfil },
    })
    .select('id, conversacion_id, channel, direction, type, body, status, sent_at, created_at, external_id')
    .single();
  if (error) throw Object.assign(new Error(`No se pudo guardar el mensaje: ${error.message}`), { detalle: error });
  await encolar({
    tipo: 'prueba_mensaje',
    clave: `mensaje:${m.id}`,
    workspaceId: ws,
    grupo: m.conversacion_id ? `conv:${m.conversacion_id}` : null,
    datos: { mensaje_id: m.id, historial: false, perfil, usuario: null, standby: false },
  });
  const trabajo = procesarTrabajos().catch((err) => console.error('[prueba] trabajos:', err.message));
  enCurso.add(trabajo);
  trabajo.finally(() => enCurso.delete(trabajo));
  return m;
}

// El mismo seguimiento que un mensaje de Zernio o Kapso (sin archivo para bajar)
registrarManejador('prueba_mensaje', (t, ctx) => seguirMensaje(t, ctx, async () => {}));
