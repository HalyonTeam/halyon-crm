// ─── El estado de las plantillas de WhatsApp, al día y con aviso ────────────
// Meta revisa cada plantilla (de minutos a horas). Antes el estado cambiaba
// solo al abrir la pantalla y nadie se enteraba si la aprobaban o la
// rechazaban. Ahora:
//  - Zernio avisa (webhook whatsapp.template.status_updated) y se anota;
//  - cada 15 minutos se revisan las cuentas con alguna "en revisión" (por si
//    el aviso no llega, y para Kapso, que no avisa);
//  - al abrir la pantalla también se anota lo que se ve.
// Lo último que se supo de cada plantilla queda en cuentas_canal.datos.plantillas
// ({ nombre: { estado, motivo } }). Cuando una pasa a aprobada, rechazada,
// pausada o deshabilitada, se le avisa a la empresa en la campana, en simple.
import { supabase } from '../db.js';
import { plantillasDe } from '../canales/index.js';
import { avisar } from './notificaciones.js';

export const ESTADOS = { APPROVED: 'aprobada', PENDING: 'en_revision', IN_APPEAL: 'en_revision', REJECTED: 'rechazada', PAUSED: 'pausada', DISABLED: 'deshabilitada', LIMIT_EXCEEDED: 'rechazada', PENDING_DELETION: 'borrada' };
export const estadoDe = (status) => ESTADOS[String(status ?? '').toUpperCase()] ?? String(status ?? '').toLowerCase();

/** Los motivos de rechazo de Meta, en simple. */
const MOTIVOS = {
  INVALID_FORMAT: 'El formato no es válido: revisá los datos que cambian ({{1}}, {{2}}…) y sus ejemplos.',
  TAG_CONTENT_MISMATCH: 'El texto no corresponde al tipo elegido: probá pedirla como promoción.',
  PROMOTIONAL: 'Meta la vio como promoción: pedila como promoción.',
  INCORRECT_CATEGORY: 'El tipo elegido no corresponde al texto: probá con el otro (aviso o promoción).',
  ABUSIVE_CONTENT: 'Meta la consideró inapropiada.',
  SCAM: 'Meta la consideró engañosa.',
};
export function motivoEnSimple(motivo) {
  if (!motivo || motivo === 'NONE') return null;
  return MOTIVOS[String(motivo).toUpperCase()] ?? `Meta dijo: ${String(motivo).slice(0, 200)}`;
}

const AVISAN = new Set(['aprobada', 'rechazada', 'pausada', 'deshabilitada']);
const LINK = '/crm/ajustes?seccion=canales';

let catalogo = null;
/** El título en simple de una plantilla ("Recordatorio de turno"), si es del catálogo. */
async function tituloDe(nombre) {
  catalogo ??= (await import('./plantillas-whatsapp.js')).CATALOGO;
  const p = catalogo.find((x) => x.nombre === nombre);
  if (p) return { titulo: p.titulo, sola: /^Sale sola/.test(p.para_que ?? '') };
  const t = String(nombre).replace(/_\d+$/, '').replace(/_/g, ' ').trim();
  return { titulo: t.charAt(0).toUpperCase() + t.slice(1), sola: false };
}

async function avisarCambio(cuenta, nombre, estado, motivo) {
  const { titulo, sola } = await tituloDe(nombre);
  const de = cuenta.nombre && cuenta.nombre !== 'WhatsApp' ? ` (${cuenta.nombre})` : '';
  const textos = {
    aprobada: { t: `Meta aprobó la plantilla "${titulo}"${de}`, c: sola ? 'Ya sale sola cuando hace falta, también pasadas las 24 horas.' : 'Ya la podés usar en Chats, con "Elegir plantilla", cuando pasaron las 24 horas.' },
    rechazada: { t: `Meta rechazó la plantilla "${titulo}"${de}`, c: `${motivoEnSimple(motivo) ?? 'No dio el motivo.'} Corregila y pedila de nuevo en Configuración → Canales → Plantillas de WhatsApp.` },
    pausada: { t: `Meta pausó la plantilla "${titulo}"${de}`, c: 'Muchos clientes la marcaron como no deseada. Por un tiempo no sale: revisá el texto.' },
    deshabilitada: { t: `Meta deshabilitó la plantilla "${titulo}"${de}`, c: 'Ya no se puede usar. Pedí una nueva con otro texto.' },
  };
  const x = textos[estado];
  if (x) await avisar({ workspaceId: cuenta.workspace_id, tipo: 'whatsapp', titulo: x.t, cuerpo: x.c, link: LINK });
}

/**
 * Anota el estado de varias plantillas de una cuenta y avisa los cambios.
 * lista: [{ nombre, status (de Meta) | estado, motivo }]. avisarNuevas: si una
 * que no se conocía ya viene aprobada o rechazada, ¿se avisa? (sí cuando lo
 * dice Zernio en el momento; no en la primera revisión, que solo toma nota).
 * Devuelve cuántas cambiaron.
 */
export async function anotarPlantillas(cuentaId, lista, { avisarNuevas = false } = {}) {
  if (!lista?.length) return 0;
  const { data: cuenta } = await supabase.from('cuentas_canal').select('id, workspace_id, nombre, datos').eq('id', cuentaId).maybeSingle();
  if (!cuenta) return 0;
  const antes = cuenta.datos?.plantillas ?? {};
  const despues = { ...antes };
  const avisos = [];
  for (const p of lista) {
    if (!p?.nombre) continue;
    const estado = p.estado ?? estadoDe(p.status);
    const motivo = p.motivo && p.motivo !== 'NONE' ? String(p.motivo) : null;
    const previo = antes[p.nombre]?.estado;
    if (previo === estado && (antes[p.nombre]?.motivo ?? null) === motivo) continue;
    despues[p.nombre] = { estado, motivo };
    if (AVISAN.has(estado) && previo !== estado && (previo !== undefined || avisarNuevas)) avisos.push([p.nombre, estado, motivo]);
  }
  const cambios = Object.keys(despues).filter((k) => JSON.stringify(despues[k]) !== JSON.stringify(antes[k])).length;
  if (!cambios) return 0;
  // Sobre lo que hay ahora en la base: otros datos de la cuenta no se pisan
  const { data: fresca } = await supabase.from('cuentas_canal').select('datos').eq('id', cuentaId).maybeSingle();
  await supabase
    .from('cuentas_canal')
    .update({ datos: { ...(fresca?.datos ?? {}), plantillas: { ...(fresca?.datos?.plantillas ?? {}), ...despues } } })
    .eq('id', cuentaId);
  for (const [nombre, estado, motivo] of avisos) await avisarCambio(cuenta, nombre, estado, motivo).catch((err) => console.warn('[plantillas] aviso:', err.message));
  return cambios;
}

// Auditoría del 05/10 (operativos): Halyon pide y manda las plantillas en
// es_AR. Si la cuenta tiene otra con el mismo nombre en otro idioma (creada
// fuera de Halyon), su estado no se mezcla con el de la nuestra.
const IDIOMA_HALYON = 'es_AR';
const deOtroIdioma = (idioma) => !!idioma && idioma !== IDIOMA_HALYON;

/** De cada nombre, la de es_AR (o la única que haya). */
export function unaPorNombre(lista) {
  const por = new Map();
  for (const m of lista ?? []) {
    if (!m?.name) continue;
    const ya = por.get(m.name);
    if (!ya || (deOtroIdioma(ya.language) && !deOtroIdioma(m.language))) por.set(m.name, m);
  }
  return [...por.values()];
}

/** Aviso de Zernio: una plantilla cambió de estado en Meta. */
export async function plantillaCambioEnZernio(ev) {
  const accountId = ev.account?.accountId || ev.account?.id;
  const t = ev.template ?? {};
  if (!accountId || !t.name || deOtroIdioma(t.language)) return;
  const { data: cuenta } = await supabase.from('cuentas_canal').select('id').eq('proveedor', 'zernio').eq('proveedor_cuenta_id', accountId).neq('estado', 'desconectada').maybeSingle();
  if (!cuenta) return;
  await anotarPlantillas(cuenta.id, [{ nombre: t.name, status: t.status, motivo: t.reason }], { avisarNuevas: true });
}

/**
 * CV-92: Meta le cambió la categoría a una plantilla. Si un aviso pasa a
 * promoción, cambia lo que cuesta (la promoción se cobra siempre): se avisa en
 * la campana, un día antes ("scheduled") y cuando se aplica.
 */
export async function plantillaCategoriaEnZernio(ev) {
  const accountId = ev.account?.accountId || ev.account?.id;
  const t = ev.template ?? {};
  if (!accountId || !t.name || !t.category) return;
  const { data: cuenta } = await supabase.from('cuentas_canal').select('id, workspace_id, nombre').eq('proveedor', 'zernio').eq('proveedor_cuenta_id', accountId).neq('estado', 'desconectada').maybeSingle();
  if (!cuenta) return;
  const { titulo } = await tituloDe(t.name);
  const de = cuenta.nombre && cuenta.nombre !== 'WhatsApp' ? ` (${cuenta.nombre})` : '';
  const nombreCat = { UTILITY: 'aviso', MARKETING: 'promoción', AUTHENTICATION: 'código' };
  const a = nombreCat[t.category] ?? t.category;
  const antes = nombreCat[t.previousCategory] ?? null;
  const promo = t.category === 'MARKETING';
  const cuando = t.changeType === 'scheduled' ? 'va a pasar' : 'pasó';
  await avisar({
    workspaceId: cuenta.workspace_id,
    tipo: 'whatsapp',
    titulo: `Meta ${cuando} la plantilla "${titulo}"${de} a ${a}`,
    cuerpo: promo
      ? `Desde ${t.changeType === 'scheduled' ? 'mañana' : 'ahora'}, cada mensaje con esta plantilla se cobra como promoción${antes ? ` (antes era ${antes})` : ''}. Si querés que siga siendo un aviso, sacale lo promocional (ofertas, descuentos) y pedila de nuevo.`
      : `Cambia lo que cuesta mandarla${antes ? ` (antes era ${antes})` : ''}.`,
    link: LINK,
  });
}

/** Revisa una cuenta en Meta y anota (lo usa la revisión periódica y la pantalla). */
export async function revisarPlantillasDe(cuenta, { lista = null } = {}) {
  const enMeta = lista ?? (await plantillasDe(cuenta, { todas: true }));
  return anotarPlantillas(cuenta.id, unaPorNombre(enMeta).map((m) => ({ nombre: m.name, status: m.status, motivo: m.rejected_reason ?? m.reason ?? null })));
}

/**
 * Revisión periódica: las cuentas de WhatsApp conectadas que tienen alguna
 * plantilla en revisión. Si una cuenta falla, sigue con las demás.
 */
export async function revisarPlantillasEnRevision() {
  // Solo las que tienen plantillas anotadas (las demás no tienen nada en revisión)
  const { data: cuentas } = await supabase
    .from('cuentas_canal')
    .select('id, workspace_id, nombre, clave, canal, estado, proveedor, proveedor_cuenta_id, proveedor_perfil_id, datos')
    .eq('canal', 'whatsapp')
    .eq('estado', 'conectada')
    .eq('proveedor', 'zernio')
    .not('datos->plantillas', 'is', null);
  let revisadas = 0;
  for (const c of cuentas ?? []) {
    const pendientes = Object.values(c.datos?.plantillas ?? {}).some((p) => p.estado === 'en_revision');
    if (!pendientes) continue;
    try {
      await revisarPlantillasDe(c);
      revisadas++;
    } catch (err) {
      console.warn('[plantillas] revisión', c.id, err.message);
    }
  }
  return revisadas;
}

export function empezarRevisionPlantillas({ cadaMs = Number(process.env.PLANTILLAS_REVISION_MS || 15 * 60_000) } = {}) {
  const correr = () => revisarPlantillasEnRevision().catch((err) => console.error('[plantillas] revisión:', err.message));
  return setInterval(correr, cadaMs);
}
