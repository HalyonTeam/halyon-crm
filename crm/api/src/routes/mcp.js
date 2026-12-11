// MCP de Halyon, de solo lectura (CV-74): para preguntarle a Claude (Claude
// Code, Claude Desktop) cómo viene Halyon con las mismas consultas que Pipo
// del Super Admin (super-consultas.js). Ver docs/mcp-halyon.md.
//
// Protocolo MCP por Streamable HTTP en modo sin estado, hecho a mano (sin
// dependencias): JSON-RPC 2.0 por POST /mcp, respuestas application/json.
// Métodos: initialize, notifications/initialized (y cualquier notificación),
// ping, tools/list y tools/call. GET y DELETE: 405 (no hay canal de eventos
// ni sesiones).
//
// Seguridad:
//  - Apagado si no está HALYON_MCP_TOKEN: responde 404 como cualquier ruta.
//  - Authorization: Bearer <HALYON_MCP_TOKEN>, comparado en tiempo constante.
//  - Límite de pedidos por IP (y de intentos con clave mala) y por clave.
//  - Un navegador de otro sitio no puede usarlo (se revisa el Origin).
//  - Cada consulta queda en la auditoría (sin la clave).
import { createHash, timingSafeEqual } from 'node:crypto';
import { APP_URL, MARCA, origenPermitido } from '../config.js';
import { readRawBody } from '../lib/http.js';
import { ipParaLimite } from '../lib/ip.js';
import { dentroDelLimite } from '../lib/limite.js';
import { auditar } from '../services/auditoria.js';
import { ConsultaInvalida, ejecutarHerramientaSuper, HERRAMIENTAS_SUPER, HerramientaDesconocida } from '../services/super-consultas.js';

export const VERSIONES_MCP = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const VERSION_POR_DEFECTO = '2025-06-18';
const MINUTO = 60_000;
const DIA = 86_400_000;
/** Lo que puede preguntar: por IP y por clave (Claude hace varias consultas por pregunta). */
export const LIMITES_MCP = { porIpMinuto: 120, fallosPorIp10Min: 10, porClaveMinuto: 120, porClaveDia: 5000 };
// Además de la app, los orígenes de Claude (si algún día llega desde el navegador)
const ORIGENES_CLAUDE = ['https://claude.ai', 'https://claude.com'];

const INSTRUCCIONES =
  `${MARCA.nombre} (solo lectura): cómo viene ${MARCA.nombre} como negocio. Empresas clientes, personas usándolo, problemas, altas esperando, gasto de IA y salud del sistema. Las demo y la de ${MARCA.nombre} no cuentan como clientes. No hay datos de los clientes de cada empresa (ni mensajes, ni contactos, ni teléfonos). Contestá en castellano rioplatense y con números concretos; para ver una empresa en el panel: ` +
  `${APP_URL}/super/empresas/<id>.`;

const responder = (res, status, cuerpo, extra = {}) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...extra });
  res.end(cuerpo == null ? '' : JSON.stringify(cuerpo));
};
const errorRpc = (id, code, message, data) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } });
const resultado = (id, result) => ({ jsonrpc: '2.0', id, result });

/** ¿La clave del pedido es la de HALYON_MCP_TOKEN? En tiempo constante (se comparan los hash). */
export function claveValida(encabezado, clave = process.env.HALYON_MCP_TOKEN) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(encabezado ?? '').trim());
  if (!m || !clave) return false;
  const h = (t) => createHash('sha256').update(t).digest();
  return timingSafeEqual(h(m[1]), h(clave));
}

/** Las herramientas tal como las ve el cliente MCP. Todas de solo lectura. */
export const herramientasMcp = () =>
  HERRAMIENTAS_SUPER.map((h) => ({
    name: h.nombre,
    title: h.titulo,
    description: h.descripcion,
    inputSchema: h.esquema,
    annotations: { title: h.titulo, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }));

/** Lo que se anota en la auditoría de los argumentos: corto y sin nada raro. */
const argsParaAuditar = (a) => Object.fromEntries(Object.entries(a && typeof a === 'object' ? a : {}).slice(0, 5).map(([k, v]) => [String(k).slice(0, 30), typeof v === 'string' ? v.slice(0, 80) : typeof v === 'boolean' || typeof v === 'number' ? v : '…']));

const ACTOR = { uid: 'mcp', email: null };

async function atender(msg, req) {
  // Una respuesta del cliente (este servidor no le pide nada): se acepta sin contestar
  if (msg && typeof msg === 'object' && !Array.isArray(msg) && msg.jsonrpc === '2.0' && msg.method === undefined && ('result' in msg || 'error' in msg)) return null;
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return errorRpc(msg?.id, -32600, 'Pedido JSON-RPC inválido');
  }
  const { id, method, params } = msg;
  // Notificación (sin id): no lleva respuesta
  if (id === undefined || id === null) return null;
  switch (method) {
    case 'initialize': {
      const pedida = params?.protocolVersion;
      const version = VERSIONES_MCP.includes(pedida) ? pedida : VERSION_POR_DEFECTO;
      await auditar({ user: ACTOR, workspaceId: null, accion: 'mcp_conexion', detalle: { cliente: String(params?.clientInfo?.name ?? '').slice(0, 60) || null, version }, req });
      return resultado(id, {
        protocolVersion: version,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'halyon', title: `${MARCA.nombre} (solo lectura)`, version: '1.0.0' },
        instructions: INSTRUCCIONES,
      });
    }
    case 'ping':
      return resultado(id, {});
    case 'tools/list':
      return resultado(id, { tools: herramientasMcp() });
    case 'tools/call': {
      const nombre = params?.name;
      const args = params?.arguments ?? {};
      const t0 = Date.now();
      if (typeof nombre !== 'string' || !HERRAMIENTAS_SUPER.some((h) => h.nombre === nombre)) {
        await auditar({ user: ACTOR, workspaceId: null, accion: 'mcp_consulta', detalle: { herramienta: String(nombre ?? '').slice(0, 60), ok: false, motivo: 'herramienta_desconocida' }, req });
        return errorRpc(id, -32602, `Herramienta desconocida: ${String(nombre ?? '').slice(0, 60)}`);
      }
      try {
        const datos = await ejecutarHerramientaSuper(nombre, args);
        await auditar({ user: ACTOR, workspaceId: null, accion: 'mcp_consulta', detalle: { herramienta: nombre, argumentos: argsParaAuditar(args), ok: true, ms: Date.now() - t0 }, req });
        return resultado(id, { content: [{ type: 'text', text: JSON.stringify(datos, null, 1) }], structuredContent: datos, isError: false });
      } catch (err) {
        const deLaConsulta = err instanceof ConsultaInvalida || err instanceof HerramientaDesconocida;
        if (!deLaConsulta) console.error('[mcp]', nombre, err.message);
        await auditar({ user: ACTOR, workspaceId: null, accion: 'mcp_consulta', detalle: { herramienta: nombre, argumentos: argsParaAuditar(args), ok: false, ms: Date.now() - t0 }, req });
        // El error va como resultado de la herramienta (así Claude lo lee y corrige)
        return resultado(id, { content: [{ type: 'text', text: deLaConsulta ? err.message : 'No se pudo leer ahora. Probá de nuevo en un momento.' }], isError: true });
      }
    }
    default:
      return errorRpc(id, -32601, `Método no disponible: ${method.slice(0, 60)}`);
  }
}

/** /mcp: el punto de entrada (sin login de Firebase; con su propia clave). */
export async function handleMcp(req, res) {
  // Apagado mientras no haya clave configurada: como si no existiera
  if (!process.env.HALYON_MCP_TOKEN) return responder(res, 404, { ok: false, error: 'Ruta no encontrada' });
  const ip = ipParaLimite(req);
  if (!dentroDelLimite(`mcp:ip:${ip}`, LIMITES_MCP.porIpMinuto, MINUTO)) return responder(res, 429, errorRpc(null, -32000, 'Demasiados pedidos. Esperá un minuto.'), { 'retry-after': '60' });
  // Un navegador de otro sitio no entra (protección contra DNS rebinding)
  const origen = req.headers.origin;
  if (origen && !origenPermitido(origen) && !ORIGENES_CLAUDE.includes(String(origen).replace(/\/$/, ''))) return responder(res, 403, errorRpc(null, -32000, 'Origen no permitido'));
  if (!claveValida(req.headers.authorization)) {
    // Los intentos con clave mala se cuentan aparte: 10 cada 10 minutos por IP
    if (!dentroDelLimite(`mcp:fallo:${ip}`, LIMITES_MCP.fallosPorIp10Min, 10 * MINUTO)) return responder(res, 429, errorRpc(null, -32000, 'Demasiados intentos. Esperá unos minutos.'), { 'retry-after': '600' });
    return responder(res, 401, errorRpc(null, -32001, 'Falta la clave o no es válida'), { 'www-authenticate': 'Bearer realm="halyon-mcp"' });
  }
  if (req.method !== 'POST') return responder(res, 405, errorRpc(null, -32000, 'Este servidor MCP no tiene canal de eventos ni sesiones: usá POST.'), { allow: 'POST' });
  if (!dentroDelLimite('mcp:clave:min', LIMITES_MCP.porClaveMinuto, MINUTO) || !dentroDelLimite('mcp:clave:dia', LIMITES_MCP.porClaveDia, DIA)) {
    return responder(res, 429, errorRpc(null, -32000, 'Demasiadas consultas. Esperá un rato.'), { 'retry-after': '60' });
  }
  const version = req.headers['mcp-protocol-version'];
  if (version && !VERSIONES_MCP.includes(String(version))) return responder(res, 400, errorRpc(null, -32600, `Versión de MCP no soportada: ${String(version).slice(0, 20)}`));

  let crudo;
  try {
    crudo = await readRawBody(req, { limite: 100_000 });
  } catch (err) {
    return responder(res, err.status === 413 ? 413 : 400, errorRpc(null, -32700, err.status === 413 ? 'El pedido es demasiado grande' : 'No se pudo leer el pedido'));
  }
  let msg;
  try {
    msg = JSON.parse(crudo);
  } catch {
    return responder(res, 400, errorRpc(null, -32700, 'JSON inválido'));
  }
  // Varios mensajes juntos (versiones viejas del protocolo): de a uno, como mucho 20
  if (Array.isArray(msg)) {
    if (!msg.length || msg.length > 20) return responder(res, 400, errorRpc(null, -32600, 'Pedido JSON-RPC inválido'));
    const respuestas = [];
    for (const m of msg) {
      const r = await atender(m, req);
      if (r) respuestas.push(r);
    }
    return respuestas.length ? responder(res, 200, respuestas) : responder(res, 202, null);
  }
  const r = await atender(msg, req);
  // Notificaciones y respuestas del cliente: 202 sin cuerpo
  if (!r) return responder(res, 202, null);
  responder(res, 200, r);
}
