// ─── Cuentas de Zernio: que el CRM refleje lo que pasa allá ─────────────────
// Dos cosas para que una cuenta conectada por Zernio se porte como una
// conexión real, sin nada atado a un número en particular:
//
// 1. sincronizarCuentasZernio(): compara las cuentas del CRM con las que hay
//    en Zernio. Si una se desconectó allá (desde el panel de Zernio o desde
//    Meta), acá queda desconectada; si Zernio la marca inactiva, "hay que
//    reconectar"; si volvió, conectada otra vez. Cubre los avisos que no
//    llegan (API apagada, webhook caído o en local sin dirección pública).
// 2. asegurarWebhookDeZernio(): registra (o corrige) el webhook de esta API en
//    la cuenta de Zernio, con los eventos y el secreto de siempre. Solo con
//    una dirección pública https (en producción, API_PUBLIC_URL).
import { canalesConectables, nombreCanal } from '../canales/catalogo.js';
import { randomUUID } from 'node:crypto';
import { API_PUBLIC_URL } from '../config.js';
import { supabase } from '../db.js';
import { actualizarWebhook, crearWebhook, listarTodasLasCuentas, listarWebhooks } from '../lib/zernio.js';
import { avisar, avisarAlSuperAdmin } from './notificaciones.js';
import { llevarCuentaAlPerfil } from './zernio-perfil.js';

export const EVENTOS_WEBHOOK = [
  'message.received',
  'message.sent',
  'message.delivered',
  'message.read',
  'message.failed',
  'reaction.received',
  'comment.received',
  'account.connected',
  'account.disconnected',
  // Meta aprobó, rechazó o pausó una plantilla de WhatsApp
  'whatsapp.template.status_updated',
  // CV-92: Meta le cambió la categoría (por ejemplo, de aviso a promoción: cambia lo que cuesta)
  'whatsapp.template.category_updated',
];

const LINK_CANALES = '/crm/ajustes?seccion=canales';

const perfilDeCuenta = (a) => (typeof a?.profileId === 'object' ? a.profileId?._id : a?.profileId) ?? null;

/** Lo que se ve de la cuenta (número o usuario) según lo que dice Zernio. */
function datosDe(a, canal, previos = {}) {
  return {
    ...previos,
    numero: canal === 'whatsapp' ? a.username ?? previos.numero ?? null : previos.numero ?? null,
    usuario: canal !== 'whatsapp' ? a.username ?? previos.usuario ?? null : previos.usuario ?? null,
    nombre_visible: a.displayName ?? previos.nombre_visible ?? null,
  };
}

/**
 * Pone al día el estado de las cuentas de Zernio de todas las empresas.
 * Si Zernio no responde, no toca nada (mejor un estado viejo que desconectar
 * todo por una falla de red).
 */
export async function sincronizarCuentasZernio({ soloEmpresas = null } = {}) {
  const enZernio = new Map((await listarTodasLasCuentas()).map((a) => [a._id, a]));
  let q = supabase
    .from('cuentas_canal')
    .select('id, workspace_id, canal, nombre, estado, datos, proveedor_cuenta_id, proveedor_perfil_id')
    .eq('proveedor', 'zernio')
    .not('proveedor_cuenta_id', 'is', null)
    .neq('estado', 'desconectada');
  if (soloEmpresas) q = q.in('workspace_id', soloEmpresas);
  const { data: filas, error } = await q;
  if (error) throw error;
  // 05/10: si Zernio de golpe no trae casi ninguna de las que el CRM tiene
  // conectadas (lista vacía o cortada), es más probable una falla de Zernio que
  // que todas las empresas se hayan desconectado: no se toca nada y se avisa a Halyon.
  const faltan = (filas ?? []).filter((f) => !enZernio.has(f.proveedor_cuenta_id)).length;
  if (filas?.length >= 2 && faltan > filas.length / 2) {
    console.error(`[zernio] faltan ${faltan} de ${filas.length} cuentas en la lista de Zernio: no se desconecta nada`);
    // Aviso solo para el Super Admin (puede nombrar al proveedor)
    await avisarAlSuperAdmin({ tipo: 'canal_sin_empresa', titulo: 'Zernio no devolvió las cuentas', cuerpo: `En la revisión faltaban ${faltan} de ${filas.length} cuentas conectadas. No se desconectó nada: revisá Zernio.`, link: '/super/empresas', unaVezDesde: new Date(Date.now() - 6 * 3_600_000).toISOString() }).catch(() => {});
    return { revisadas: filas.length, desconectadas: 0, vencidas: 0, reconectadas: 0, dudosa: true };
  }
  const cambios = { desconectadas: 0, vencidas: 0, reconectadas: 0 };
  const ahora = new Date().toISOString();
  for (const f of filas ?? []) {
    const a = enZernio.get(f.proveedor_cuenta_id);
    // El perfil anotado tiene que ser el de verdad (se pudo mover o borrar desde el panel de Zernio)
    const perfil = a ? perfilDeCuenta(a) : null;
    if (perfil && perfil !== f.proveedor_perfil_id) await supabase.from('cuentas_canal').update({ proveedor_perfil_id: perfil }).eq('id', f.id);
    if (!a) {
      await supabase
        .from('cuentas_canal')
        .update({ estado: 'desconectada', desconectada_at: ahora, datos: { ...(f.datos ?? {}), ultimo_error: 'Se desconectó desde Meta o desde la app' } })
        .eq('id', f.id)
        .eq('estado', f.estado);
      await avisar({ workspaceId: f.workspace_id, tipo: 'whatsapp', titulo: `${f.nombre} se desconectó`, cuerpo: 'Ya no entran ni salen mensajes por ahí. Si fue sin querer, conectala de nuevo en Configuración → Canales.', link: LINK_CANALES, mail: true });
      cambios.desconectadas++;
    } else if (a.isActive === false) {
      if (f.estado === 'conectada') {
        await supabase
          .from('cuentas_canal')
          .update({ estado: 'vencida', datos: { ...datosDe(a, f.canal, f.datos ?? {}), ultimo_error: 'La conexión venció: hay que reconectar' } })
          .eq('id', f.id);
        await avisar({ workspaceId: f.workspace_id, tipo: 'whatsapp', titulo: `${f.nombre} se cortó`, cuerpo: 'No entran ni salen mensajes por ahí. Volvé a conectarla en Configuración → Canales.', link: LINK_CANALES, mail: true });
        cambios.vencidas++;
      }
    } else if (f.estado !== 'conectada') {
      await supabase
        .from('cuentas_canal')
        .update({ estado: 'conectada', conectada_at: ahora, desconectada_at: null, datos: { ...datosDe(a, f.canal, f.datos ?? {}), ultimo_error: null } })
        .eq('id', f.id);
      cambios.reconectadas++;
    }
  }
  return { revisadas: filas?.length ?? 0, ...cambios };
}

/**
 * El webhook de esta API en Zernio: lo crea si no está y, si está, le deja la
 * dirección, los eventos y el secreto de ahora (y lo vuelve a prender si
 * Zernio lo había apagado). Devuelve null si no hay dirección pública.
 */
export async function asegurarWebhookDeZernio({ base = process.env.ZERNIO_WEBHOOK_URL || API_PUBLIC_URL, secreto = process.env.ZERNIO_WEBHOOK_SECRET } = {}) {
  const limpia = String(base || '').replace(/\/$/, '');
  if (!/^https:\/\//.test(limpia) || /\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(limpia)) return null;
  if (!secreto) throw new Error('Falta ZERNIO_WEBHOOK_SECRET');
  const url = `${limpia}/webhooks/zernio`;
  const nombre = `halyon-crm ${new URL(limpia).host}`.slice(0, 50);
  const lista = await listarWebhooks();
  const ya = lista.find((w) => w.url === url) ?? lista.find((w) => w.name === nombre);
  if (ya) {
    await actualizarWebhook(ya._id, { url, eventos: EVENTOS_WEBHOOK, secreto });
    return { id: ya._id, url, creado: false };
  }
  const nuevo = await crearWebhook({ nombre, url, eventos: EVENTOS_WEBHOOK, secreto });
  return { id: nuevo?._id ?? null, url, creado: true };
}

/** Al arrancar la API (solo con Zernio real): webhook y estado, y el estado cada 10 minutos. */
export function empezarCuentasZernio({ cadaMs = Number(process.env.ZERNIO_SYNC_MS || 600_000) } = {}) {
  asegurarWebhookDeZernio()
    .then((r) => console.log(r ? `[zernio] webhook ${r.creado ? 'registrado' : 'al día'}: ${r.url}` : '[zernio] webhook sin registrar: la API no tiene dirección pública (API_PUBLIC_URL o ZERNIO_WEBHOOK_URL)'))
    .catch((err) => console.error('[zernio] webhook:', err.message));
  const correr = () =>
    sincronizarCuentasZernio()
      .then((r) => {
        if (r.desconectadas || r.vencidas || r.reconectadas) console.log('[zernio] cuentas al día:', JSON.stringify(r));
      })
      .catch((err) => console.error('[zernio] estado de cuentas:', err.message));
  correr();
  return setInterval(correr, cadaMs);
}



/** Las cuentas de Zernio y a qué empresa está asignada cada una (Super Admin). */
export async function cuentasZernioConEmpresa() {
  const [cuentas, { data: filas, error }] = await Promise.all([
    listarTodasLasCuentas(),
    supabase
      .from('cuentas_canal')
      .select('id, workspace_id, nombre, estado, proveedor_cuenta_id')
      .eq('proveedor', 'zernio')
      .not('proveedor_cuenta_id', 'is', null)
      .neq('estado', 'desconectada'),
  ]);
  if (error) throw error;
  const ids = [...new Set((filas ?? []).map((f) => f.workspace_id))];
  const { data: empresas } = ids.length ? await supabase.from('workspaces').select('id, name, commercial_name').in('id', ids) : { data: [] };
  const nombreDe = new Map((empresas ?? []).map((w) => [w.id, w.commercial_name || w.name]));
  const porCuenta = new Map((filas ?? []).map((f) => [f.proveedor_cuenta_id, { id: f.workspace_id, nombre: nombreDe.get(f.workspace_id) ?? '—', cuenta_canal_id: f.id, nombre_cuenta: f.nombre, estado: f.estado }]));
  return cuentas.map((a) => ({
    id: a._id,
    plataforma: a.platform,
    usuario: a.username ?? null,
    nombre_visible: a.displayName ?? null,
    activa: a.isActive !== false,
    empresa: porCuenta.get(a._id) ?? null,
  }));
}

/**
 * Asigna a una empresa una cuenta que ya está conectada en Zernio (por
 * ejemplo, conectada desde el panel de Zernio). Si la cuenta está en otra empresa, hace falta `mover`.
 */
export async function asignarCuentaZernio({ workspaceId, cuentaId, nombre = null, mover = false }) {
  const a = (await listarTodasLasCuentas()).find((x) => x._id === cuentaId);
  if (!a) throw Object.assign(new Error('Esa cuenta no está en Zernio'), { code: 'no_existe' });
  const canal = a.platform;
  if (!canalesConectables().includes(canal)) throw Object.assign(new Error(`El CRM todavía no usa cuentas de ${canal}`), { code: 'canal_no_soportado' });
  const { data: ya } = await supabase
    .from('cuentas_canal')
    .select('id, workspace_id')
    .eq('proveedor', 'zernio')
    .eq('proveedor_cuenta_id', cuentaId)
    .neq('estado', 'desconectada')
    .maybeSingle();
  if (ya?.workspace_id === workspaceId) return { id: ya.id, ya: true };
  if (ya && !mover) {
    const { data: w } = await supabase.from('workspaces').select('name, commercial_name').eq('id', ya.workspace_id).maybeSingle();
    throw Object.assign(new Error(`Esa cuenta está en ${w?.commercial_name || w?.name || 'otra empresa'}.`), { code: 'cuenta_ocupada' });
  }
  const ahora = new Date().toISOString();
  if (ya) await supabase.from('cuentas_canal').update({ estado: 'desconectada', desconectada_at: ahora, datos: { ultimo_error: 'Se pasó a otra empresa' } }).eq('id', ya.id);

  // La cuenta pasa al perfil de la empresa (sigue conectada, con el mismo id)
  let perfil = perfilDeCuenta(a);
  try {
    perfil = await llevarCuentaAlPerfil(workspaceId, a._id, perfil);
  } catch (err) {
    console.warn('[zernio] no se pudo pasar la cuenta al perfil de la empresa', a._id, err.message);
  }
  const fila = {
    proveedor: 'zernio',
    proveedor_perfil_id: perfil,
    proveedor_cuenta_id: a._id,
    estado: a.isActive === false ? 'vencida' : 'conectada',
    conectada_at: ahora,
    desconectada_at: null,
  };
  const id = randomUUID();
  const { error } = await supabase
    .from('cuentas_canal')
    .insert({ id, workspace_id: workspaceId, canal, nombre: nombre || nombreCanal(canal), clave: `cuenta:${id}`, ...fila, datos: datosDe(a, canal) });
  if (error) throw error;
  return { id, nueva: true };
}

/** Saca una cuenta de Zernio de la empresa sin desconectarla en Zernio (Super Admin). */
export async function quitarCuentaZernio({ workspaceId, cuentaCanalId }) {
  const { data, error } = await supabase
    .from('cuentas_canal')
    .update({ estado: 'desconectada', desconectada_at: new Date().toISOString() })
    .eq('id', cuentaCanalId)
    .eq('workspace_id', workspaceId)
    .eq('proveedor', 'zernio')
    .neq('estado', 'desconectada')
    .select('id')
    .maybeSingle();
  if (error) throw error;
  return !!data;
}
