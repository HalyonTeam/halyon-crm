// ─── Zernio: webhook de canales ─────────────────────────────────────────────
// Un solo endpoint para todas las empresas (docs.zernio.com/webhooks). Cada
// evento trae la cuenta (account.accountId), que se busca en cuentas_canal.
// Igual que con Kapso: primero se guarda (mensaje + trabajo) y recién después
// se responde 200; si la base falla, 500 y Zernio lo reintenta.
import { canalDe } from '../canales/catalogo.js';
import { PRODUCCION } from '../config.js';
import { supabase } from '../db.js';
import { json, readRawBody } from '../lib/http.js';
import { verificarFirma, zernioConfig } from '../lib/zernio.js';
import { seguirMensaje } from '../services/mensaje-entrante.js';
import { avisar, avisarAlSuperAdmin } from '../services/notificaciones.js';
import { plantillaCambioEnZernio, plantillaCategoriaEnZernio } from '../services/plantillas-estado.js';
import { pedirBasicasAlConectar } from '../services/plantillas-whatsapp.js';
import { encolar, procesarTrabajos, registrarManejador } from '../services/trabajos.js';
import { bajarArchivoZernio, estadoDesdeZernio, guardarComentarioZernio, guardarMensajeZernio, reaccionDesdeZernio } from '../services/zernio-entrada.js';

const ES_MENSAJE = new Set(['message.received', 'message.sent']);

/** Procesamientos en curso (los tests esperan a que terminen). */
const enCurso = new Set();
export function esperarWebhooksZernio() {
  return Promise.allSettled([...enCurso]);
}

/** POST /webhooks/zernio */
export const handleZernioWebhook = async (req, res) => {
  const crudo = await readRawBody(req);
  if (zernioConfig.hasWebhookSecret) {
    const v = verificarFirma(req.headers['x-zernio-signature'] || req.headers['x-late-signature'] || '', crudo);
    if (!v.valid) {
      console.warn('[zernio webhook] firma inválida:', v.reason);
      return json(res, 401, { ok: false, error: 'Firma inválida' });
    }
  } else if (PRODUCCION) {
    console.error('[zernio webhook] falta ZERNIO_WEBHOOK_SECRET: se rechaza');
    return json(res, 401, { ok: false, error: 'Webhook sin configurar' });
  }

  let ev;
  try {
    ev = crudo ? JSON.parse(crudo) : {};
  } catch {
    return json(res, 400, { ok: false, error: 'JSON inválido' });
  }
  if (ev.event === 'webhook.test') return json(res, 200, { ok: true, prueba: true });
  // Auditoría 05/10 (riesgo 2): primero el id que viene firmado en el cuerpo (el encabezado no va en la firma)
  const idEvento = ev.id || req.headers['x-zernio-event-id'];

  try {
    if (ES_MENSAJE.has(ev.event)) {
      const g = await guardarMensajeZernio(ev, { archivoDespues: true });
      if (g) {
        await encolar({
          tipo: 'zernio_mensaje',
          clave: `mensaje:${g.mensaje.id}`,
          workspaceId: g.workspaceId,
          // AU-25: los mensajes de una misma charla, de a uno y en orden
          grupo: g.conversacionId ? `conv:${g.conversacionId}` : null,
          datos: { mensaje_id: g.mensaje.id, historial: g.historial, perfil: g.perfil, usuario: g.usuario ?? null, standby: g.standby },
        });
      }
    } else if (ev.event === 'comment.received') {
      // Comentarios de Instagram y Facebook: se guardan antes de responder "recibido"
      await guardarComentarioZernio(ev);
    } else if (ev.event && idEvento) {
      await encolar({ tipo: 'zernio_evento', clave: `zernio:${idEvento}`, datos: { evento: ev } });
    }
  } catch (err) {
    console.error('[zernio webhook] no se pudo guardar; Zernio lo reintenta:', err.message);
    return json(res, 500, { ok: false, error: 'No se pudo guardar' });
  }
  json(res, 200, { ok: true });

  const trabajo = procesarTrabajos().catch((err) => console.error('[zernio webhook] trabajos:', err.message));
  enCurso.add(trabajo);
  trabajo.finally(() => enCurso.delete(trabajo));
};

registrarManejador('zernio_mensaje', (t, ctx) => seguirMensaje(t, ctx, bajarArchivoZernio));
registrarManejador('zernio_evento', (t) => procesarEvento(t.datos.evento ?? {}));

async function procesarEvento(ev) {
  switch (ev.event) {
    case 'message.delivered':
    case 'message.read':
    case 'message.failed':
      return estadoDesdeZernio(ev);
    case 'reaction.received':
      return reaccionDesdeZernio(ev);
    case 'account.connected':
      return cuentaConectada(ev.account ?? {});
    case 'account.disconnected':
      return cuentaCortada(ev.account ?? {});
    case 'whatsapp.template.status_updated':
      return plantillaCambioEnZernio(ev);
    case 'whatsapp.template.category_updated':
      return plantillaCategoriaEnZernio(ev);
    default:
      if (ev.event) console.log('[zernio webhook] evento sin manejar:', ev.event);
  }
}

/**
 * Se conectó una cuenta en un perfil. La empresa la había pedido desde
 * Canales (fila "conectando" con ese perfil): queda conectada. Si nadie la
 * pidió (se conectó desde el panel de Zernio), se avisa a Halyon.
 */
async function cuentaConectada(a) {
  if (!a.accountId || !a.profileId) return;
  const canal = a.platform === 'whatsapp' ? 'whatsapp' : a.platform;
  const { data: filas } = await supabase
    .from('cuentas_canal')
    .select('id, workspace_id, datos, proveedor_cuenta_id')
    .eq('proveedor', 'zernio')
    .eq('proveedor_perfil_id', a.profileId)
    .eq('canal', canal)
    .neq('estado', 'desconectada');
  const fila = (filas ?? []).find((f) => f.proveedor_cuenta_id === a.accountId) ?? (filas ?? []).find((f) => !f.proveedor_cuenta_id) ?? null;
  if (!fila) {
    await avisarAlSuperAdmin({
      tipo: 'canal_sin_empresa',
      titulo: 'Cuenta conectada en Zernio sin empresa',
      cuerpo: `${a.displayName || a.username || a.accountId} (${a.platform}) se conectó en Zernio, pero ninguna empresa la estaba esperando. Asignala en Super Admin → la empresa → Canales de Zernio.`,
      link: '/super/empresas',
    });
    return;
  }
  await supabase
    .from('cuentas_canal')
    .update({
      proveedor_cuenta_id: a.accountId,
      estado: 'conectada',
      conectada_at: new Date().toISOString(),
      desconectada_at: null,
      datos: {
        ...(fila.datos ?? {}),
        ...(canal === 'whatsapp' ? { numero: a.username ?? null } : { usuario: a.username ?? null }),
        nombre_visible: a.displayName ?? null,
        ultimo_error: null,
      },
    })
    .eq('id', fila.id);
  const red = canalDe(canal)?.nombre ?? 'La cuenta';
  await avisar({ workspaceId: fila.workspace_id, tipo: 'whatsapp', titulo: `${red} conectado`, cuerpo: `${a.username ?? 'La cuenta'} ya recibe y manda mensajes desde Chats.`, link: '/crm/chats' });
  // Un WhatsApp recién conectado: se piden solas las plantillas de su rubro
  if (canal === 'whatsapp' && fila.proveedor_cuenta_id !== a.accountId) await pedirBasicasAlConectar(fila.workspace_id, fila.id);
}

/** Se cortó una cuenta: si fue sin querer (token vencido) hay que reconectar. */
async function cuentaCortada(a) {
  if (!a.accountId) return;
  const { data: fila } = await supabase
    .from('cuentas_canal')
    .select('id, workspace_id, nombre, datos')
    .eq('proveedor', 'zernio')
    .eq('proveedor_cuenta_id', a.accountId)
    .neq('estado', 'desconectada')
    .maybeSingle();
  if (!fila) return;
  const aproposito = a.disconnectionType === 'intentional';
  await supabase
    .from('cuentas_canal')
    .update({
      estado: aproposito ? 'desconectada' : 'vencida',
      desconectada_at: aproposito ? new Date().toISOString() : null,
      datos: { ...(fila.datos ?? {}), ultimo_error: a.reason ?? null },
    })
    .eq('id', fila.id);
  if (!aproposito) {
    await avisar({
      workspaceId: fila.workspace_id,
      tipo: 'whatsapp',
      titulo: `${fila.nombre} se cortó`,
      cuerpo: `No entran ni salen mensajes por ahí${a.reason ? ` (${a.reason})` : ''}. Volvé a conectarlo en Configuración → Canales.`,
      link: '/crm/ajustes?seccion=canales',
      mail: true,
    });
  }
}
