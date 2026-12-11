// Avisos al cliente por WhatsApp (Bloque 15): confirmar un turno o una
// reserva (T15), avisar un cambio o una cancelación (T15) y contarle que sumó
// un sello o un punto (T5).
//
// Regla de Meta: dentro de las 24 h de su último mensaje se le escribe con
// texto libre; pasadas las 24 h, solo con una plantilla aprobada. Si no hay
// ninguna de las dos cosas, no se manda nada y se explica por qué (la
// pantalla ofrece copiar el mensaje o abrir WhatsApp).
//
// Todo sale por la capa de canales (el proveedor que tenga la cuenta). En
// local y en las pruebas, Zernio está simulado: no sale nada de verdad.
import { PAISES, paisDe } from '../lib/pais.js';
import { formateador } from '../lib/hora.js';
import { enviarPlantilla, enviarTexto, plantillasDe, whatsappPrincipal, cuentaDe } from '../canales/index.js';
import { supabase } from '../db.js';
import { guardarEnviado } from './entrada-comun.js';
const VENTANA_MS = 24 * 60 * 60 * 1000;

const dfDia = formateador('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
const dfHora = formateador('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

/** "el jueves 2 de octubre a las 10:00". */
export const cuandoTexto = (iso) => `el ${dfDia.format(new Date(iso)).replace(',', '')} a las ${dfHora.format(new Date(iso))}`;

const primerNombre = (n) => String(n || '').trim().split(/\s+/)[0] || '';
const soloDigitos = (t) => String(t ?? '').replace(/\D/g, '');

/**
 * El WhatsApp del negocio para que el cliente le escriba (T15): el número de
 * la cuenta conectada o, si no hay, el que puso en su página. Devuelve
 * { numero, link } con el mensaje ya escrito, o null.
 */
export async function whatsappParaReservar(w, { texto }) {
  let numero = null;
  try {
    const cuenta = await whatsappPrincipal(w.id);
    if (cuenta?.estado === 'conectada' && cuenta.datos?.numero) numero = soloDigitos(cuenta.datos.numero);
  } catch {
    /* sin cuenta: se prueba con el de la página */
  }
  if (!numero || numero.length < 8) {
    const pagina = soloDigitos(w.config?.pagina?.whatsapp);
    // 14/10: con el código del país de la empresa (en Argentina, 549)
    const prefijo = PAISES[paisDe(w)].prefijo;
    numero = pagina.length >= 8 ? (pagina.startsWith(prefijo) ? pagina : prefijo === '54' ? `549${pagina}` : `${prefijo}${pagina.replace(/^0+/, '')}`) : null;
  }
  if (!numero) return null;
  return { numero, texto, link: `https://wa.me/${numero}?text=${encodeURIComponent(texto)}` };
}

// ─── Textos ────────────────────────────────────────────────────────────────

/** Qué es, en palabras del cliente: "tu turno de Corte", "tu lugar en Yoga", "tu reserva para 4". */
export function queEs({ tipo, servicio = null, personas = null, clase = false }) {
  if (tipo === 'reserva') return `tu reserva para ${personas ?? 2} ${Number(personas) === 1 ? 'persona' : 'personas'}`;
  if (clase) return `tu lugar en ${servicio ?? 'la clase'}`;
  return `tu turno${servicio ? ` de ${servicio}` : ''}`;
}

export function textoConfirmacion({ nombre, negocio, que, inicio, link = null }) {
  const hola = primerNombre(nombre) ? `¡Hola ${primerNombre(nombre)}!` : '¡Hola!';
  return `${hola} Quedó confirmado ${que} ${cuandoTexto(inicio)} en ${negocio}. Si necesitás cambiar algo, avisanos por acá.${link ? ` También lo podés ver o cancelar desde ${link}` : ''}`;
}

export function textoCambio({ nombre, negocio, que, inicio, link = null }) {
  const hola = primerNombre(nombre) ? `Hola ${primerNombre(nombre)}` : 'Hola';
  return `${hola}, te escribimos de ${negocio}: cambiamos ${que}, ahora es ${cuandoTexto(inicio)}. Si no te queda bien, respondé este mensaje y lo vemos.${link ? ` Detalle: ${link}` : ''}`;
}

export function textoCancelacion({ nombre, negocio, que, inicio, motivo = null, reservar = null }) {
  const hola = primerNombre(nombre) ? `Hola ${primerNombre(nombre)}` : 'Hola';
  return `${hola}, te escribimos de ${negocio}: se canceló ${que} ${cuandoTexto(inicio)}.${motivo ? ` ${motivo.replace(/\.$/, '')}.` : ''} ${reservar ? `Si querés otro día, elegilo acá: ${reservar}` : 'Si querés otro día, respondé este mensaje.'}`;
}

export function textoSello({ nombre, negocio, sumo, unidad, saldo, meta, premio, link }) {
  const listo = saldo >= meta;
  const gracias = primerNombre(nombre) ? `¡Gracias por venir, ${primerNombre(nombre)}!` : '¡Gracias por venir!';
  return `${gracias} Sumaste ${sumo} ${unidad} en tu tarjeta de ${negocio}: ${listo ? `¡ya tenés tu premio! (${premio})` : `tenés ${saldo} de ${meta}`}. Mirala acá: ${link}`;
}

// ─── Envío ─────────────────────────────────────────────────────────────────

/**
 * La charla de WhatsApp más reciente de ese cliente (por contacto o por
 * teléfono), con si la ventana de 24 h está abierta.
 */
export async function charlaDelCliente(ws, { contactId = null, telefono = null }) {
  const digitos = soloDigitos(telefono);
  let q = supabase.from('conversaciones').select('id, workspace_id, canal, cuenta, contacto_ref, contact_id, externa_id, ultimo_entrante_at').eq('workspace_id', ws).eq('canal', 'whatsapp');
  if (contactId && digitos.length >= 8) q = q.or(`contact_id.eq.${contactId},contacto_ref.ilike.%${digitos.slice(-10)}`);
  else if (contactId) q = q.eq('contact_id', contactId);
  else if (digitos.length >= 8) q = q.ilike('contacto_ref', `%${digitos.slice(-10)}`);
  else return null;
  const { data } = await q.order('ultimo_entrante_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
  if (!data) return null;
  const abierta = !!data.ultimo_entrante_at && Date.now() - new Date(data.ultimo_entrante_at).getTime() < VENTANA_MS;
  return { ...data, abierta };
}

/** ¿Esa plantilla está aprobada en la cuenta? */
export async function plantillaAprobada(cuenta, nombre) {
  try {
    const lista = await plantillasDe(cuenta);
    return lista.some((p) => p.name === nombre && String(p.status).toUpperCase() === 'APPROVED');
  } catch {
    return false;
  }
}

/** De varias plantillas posibles, la primera aprobada en el WhatsApp principal (o la última, para explicar por qué no salió). */
async function primeraAprobada(ws, opciones) {
  const validas = opciones.filter(Boolean);
  if (validas.length < 2) return validas[0] ?? null;
  const cuenta = await whatsappPrincipal(ws).catch(() => null);
  if (cuenta) for (const p of validas) if (await plantillaAprobada(cuenta, p.nombre)) return p;
  return validas[validas.length - 1];
}

const POR_QUE = {
  sin_telefono: 'No tiene un teléfono cargado.',
  sin_whatsapp: 'Tu WhatsApp no está conectado al CRM.',
  fuera_24h: 'Pasaron más de 24 horas desde su último mensaje y WhatsApp solo deja escribirle con una plantilla aprobada (todavía no tenés una para esto).',
  error: 'WhatsApp no aceptó el mensaje. Probá de nuevo en un rato.',
};

/**
 * Le escribe al cliente. texto: el mensaje libre (dentro de 24 h).
 * plantilla: { nombre, parametros } de respaldo para fuera de las 24 h.
 * Devuelve { enviado: 'texto' | 'plantilla' | false, motivo?, explicacion?, texto, conversacion_id? }.
 */
// idempotencia (AU-22): clave estable de este aviso ("reserva:<id>:confirmacion"):
// si se reintenta, WhatsApp no lo manda dos veces.
export async function avisarAlCliente({ ws, contactId = null, telefono = null, texto, plantilla = null, detalle = {}, idempotencia = null }) {
  // CV-67: una lista de plantillas = la primera aprobada (la del rubro y, si no está, la general)
  if (Array.isArray(plantilla)) plantilla = await primeraAprobada(ws, plantilla);
  if (!contactId && soloDigitos(telefono).length < 8) return { enviado: false, motivo: 'sin_telefono', explicacion: POR_QUE.sin_telefono, texto };
  const charla = await charlaDelCliente(ws, { contactId, telefono });
  try {
    if (charla?.abierta) {
      const cuenta = await cuentaDe(ws, charla.cuenta);
      if (cuenta) {
        const r = await enviarTexto({ cuenta, telefono: charla.contacto_ref, externa: charla.externa_id ?? null, conversacionId: charla.id }, { texto, idempotencia });
        await guardar({ ws, cuenta: charla.cuenta, telefono: charla.contacto_ref, contactId: contactId ?? charla.contact_id, tipo: 'text', texto, r, detalle });
        return { enviado: 'texto', texto, conversacion_id: charla.id };
      }
    }
    // Fuera de las 24 h (o sin charla): plantilla aprobada, si hay
    const cuenta = charla ? ((await cuentaDe(ws, charla.cuenta)) ?? (await whatsappPrincipal(ws))) : await whatsappPrincipal(ws);
    if (!cuenta || cuenta.estado !== 'conectada') return { enviado: false, motivo: 'sin_whatsapp', explicacion: POR_QUE.sin_whatsapp, texto };
    const tel = charla?.contacto_ref ?? (telefono ? `+${soloDigitos(telefono)}` : null);
    if (!tel) return { enviado: false, motivo: 'sin_telefono', explicacion: POR_QUE.sin_telefono, texto };
    if (plantilla && (await plantillaAprobada(cuenta, plantilla.nombre))) {
      const r = await enviarPlantilla({ cuenta, telefono: tel, externa: charla?.externa_id ?? null, conversacionId: charla?.id ?? null }, { nombre: plantilla.nombre, idioma: 'es_AR', parametros: plantilla.parametros, idempotencia: idempotencia ? `${idempotencia}:plantilla` : null });
      await guardar({ ws, cuenta: cuenta.clave, telefono: tel, contactId: contactId ?? charla?.contact_id ?? null, tipo: 'template', texto, r, detalle: { ...detalle, plantilla: plantilla.nombre } });
      return { enviado: 'plantilla', texto, conversacion_id: charla?.id ?? null };
    }
    return { enviado: false, motivo: 'fuera_24h', explicacion: POR_QUE.fuera_24h, texto };
  } catch (err) {
    console.warn('[aviso-cliente] no salió:', err.message);
    return { enviado: false, motivo: 'error', explicacion: err.code === 'cuenta_no_conectada' ? err.message : POR_QUE.error, texto };
  }
}

async function guardar({ ws, cuenta, telefono, contactId, tipo, texto, r, detalle }) {
  await guardarEnviado(
    {
      workspace_id: ws,
      channel: 'whatsapp',
      direction: 'outbound',
      waba_phone: cuenta,
      contact_phone: telefono,
      contact_id: contactId,
      external_id: r?.externalId ?? null,
      type: tipo,
      body: texto,
      status: 'sent',
      sent_by: 'sistema',
      sent_at: new Date().toISOString(),
      raw: { ...(r?.raw ?? {}), aviso: detalle },
    },
    'id',
  ).catch((err) => console.error('[aviso-cliente] no se pudo guardar el mensaje:', err.message));
}
