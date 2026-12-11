import { rutasPublicas as publicasFeedback } from './routes/feedback-beta.js';
import { ROUTES } from './routes/index.js';
import http from 'node:http';
import { requireFirebaseAuth, requireFirebaseUser } from './auth.js';
import { auditar } from './services/auditoria.js';
import { accesoARuta, accesosDe, SECCIONES } from './services/accesos.js';
import { MAIL_SIN_CONFIRMAR, pideMailConfirmado } from './services/mail-verificado.js';
import { reglaDeSoporte, saleAfuera } from './services/soporte.js';
import { cuentaDePruebaDeCharla } from './services/charla-prueba.js';
// AU-55: el manejador que reintenta guardar los avisos que fallaron
import './services/avisos-reparar.js';
import { supabase } from './db.js';
import { conPersona } from './ia/contexto.js';
import { conEmpresa } from './lib/pais.js';
import { empresaPorDireccion } from './services/empresas.js';
import { applyCors, json, matchPath } from './lib/http.js';
import { handleGoogleCallback } from './routes/google.js';
import { handleZernioWebhook } from './routes/zernio.js';
import { handleConectarSimulado } from './routes/dev-zernio.js';
import { handleEnviadosSimulados } from './lib/push.js';
import { handleVistaMails } from './routes/dev-mails.js';
import { handleMcp } from './routes/mcp.js';
import { handleMetaCallback, handleMetaWebhook, handleMetaWebhookVerify } from './routes/meta.js';
import { handlePublicGetProject } from './routes/projects.js';
import { rutasPublicas as publicasTurnos } from './routes/turnos.js';
import { rutasPublicas as publicasPropiedades } from './routes/propiedades-pagina.js';
import { rutasPublicas as publicasFijas } from './routes/clases-fijas.js';
import { rutasPublicas as publicasCalendario } from './routes/calendario.js';
import { rutasPublicas as publicasEntrar } from './routes/entrar.js';
import { rutasPublicas as publicasProductos } from './routes/productos-ventas.js';
import { rutasPublicas as publicasSalon } from './routes/salon.js';
import { rutasPublicas as publicasPedidos } from './routes/pedidos.js';
import { rutasPublicas as publicasTienda } from './routes/tienda.js';
import { rutasPublicas as publicasPromos } from './routes/promociones.js';
import { rutasPublicas as publicasFidelidad } from './routes/fidelidad.js';
import { rutasPublicas as publicasRegistro, rutasSoloLogin as soloLoginRegistro } from './routes/registro.js';
import { rutasPublicas as publicasVistaPrevia } from './routes/vista-previa.js';
import { rutasDeLaCuenta } from './routes/cuenta.js';
import { avisarCambio, seccionDeRuta } from './services/tiempo-real.js';
import { contarPedido, limitesGenerales } from './lib/limite.js';
import { ipParaLimite } from './lib/ip.js';
import { esPlataforma, observarRespuesta } from './services/vigia.js';

/** Rutas sin login, con sus propios límites de pedidos. */
const PUBLICAS = [...publicasFeedback, ...publicasFijas, ...publicasTurnos, ...publicasPropiedades, ...publicasSalon, ...publicasPedidos, ...publicasTienda, ...publicasPromos, ...publicasFidelidad, ...publicasCalendario, ...publicasEntrar, ...publicasRegistro, ...publicasProductos, ...publicasVistaPrevia];

/** Rutas con login de Firebase pero sin exigir empresa (registro propio, Bloque 8). */
const SOLO_LOGIN = [...soloLoginRegistro];

/** 429 del limitador general (08/10): suave, con cuánto esperar. */
function demasiados(res) {
  res.motivoSeguridad = 'rafaga';
  res.setHeader('retry-after', '60');
  json(res, 429, { ok: false, code: 'demasiados_pedidos', error: 'Hiciste muchos pedidos seguidos. Esperá un minuto y probá de nuevo.' });
}


let saludBase = { ok: false, hasta: 0 };

const router = async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // CORS: pre-setear headers para que TODAS las responses (no solo preflight)
  // los lleven. setHeader sobrevive a res.writeHead() porque Node los merguea.
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Health — sin auth. Supabase no tira excepción cuando falla: devuelve
  // { error }, así que hay que mirarlo. Si la base no contesta en 5 s, está caída.
  if (req.method === 'GET' && url.pathname === '/health') {
    // 10/10: lo de la base se guarda 15 s (Docker pregunta cada 30 s y cualquiera puede pedir /health)
    if (!(saludBase.hasta > Date.now())) {
      const ok = await Promise.race([
        supabase.from('workspaces').select('id').limit(1).then(({ error }) => !error, () => false),
        new Promise((r) => setTimeout(() => r(false), 5000).unref()),
      ]);
      saludBase = { ok, hasta: Date.now() + 15_000 };
    }
    const base = saludBase.ok;
    json(res, base ? 200 : 503, { ok: base, service: 'halyon-crm-api', database: base });
    return;
  }

  // Zernio (canales): firma HMAC X-Zernio-Signature verificada dentro del handler
  if (req.method === 'POST' && url.pathname === '/webhooks/zernio') {
    await handleZernioWebhook(req, res);
    return;
  }

  // Local: la ventana de conexión del Zernio simulado (404 si no es simulado)
  if (url.pathname === '/dev/zernio/conectar' && (req.method === 'GET' || req.method === 'POST')) {
    await handleConectarSimulado(req, res, url);
    return;
  }

  // Local: los avisos push "mandados" en modo simulado (404 si no es simulado)
  if (req.method === 'GET' && url.pathname === '/dev/push/enviados') {
    handleEnviadosSimulados(req, res, url);
    return;
  }

  // Local: los mails "mandados" en modo simulado y la vista de las plantillas (404 si no es simulado)
  if (req.method === 'GET' && (url.pathname === '/dev/mails' || url.pathname.startsWith('/dev/mails/'))) {
    handleVistaMails(req, res, url);
    return;
  }

  // Google OAuth callback — sin Firebase auth (Google redirige al browser
  // del usuario). El parámetro `state` valida que el flow se inició acá.
  if (req.method === 'GET' && url.pathname === '/api/integrations/google/callback') {
    await handleGoogleCallback(req, res, {}, url);
    return;
  }

  // Meta OAuth callback — mismo principio que Google.
  if (req.method === 'GET' && url.pathname === '/api/integrations/meta/callback') {
    await handleMetaCallback(req, res, {}, url);
    return;
  }

  // Webhook Meta — GET para verificación inicial, POST para mensajes.
  // Auth: HMAC X-Hub-Signature-256 verificado dentro del handler.
  if (url.pathname === '/webhooks/meta') {
    if (req.method === 'GET')  return handleMetaWebhookVerify(req, res, {}, url);
    if (req.method === 'POST') return handleMetaWebhook(req, res);
  }

  // MCP de Halyon, de solo lectura (CV-74): su propia clave (HALYON_MCP_TOKEN); sin ella, 404
  if (url.pathname === '/mcp') {
    await handleMcp(req, res);
    return;
  }

  const limites = limitesGenerales();

  // Páginas públicas (sacar turno, ver o cancelar un turno)
  for (const [method, pattern, handler] of PUBLICAS) {
    if (req.method !== method) continue;
    const params = matchPath(pattern, url.pathname);
    if (params === null) continue;
    // Auditoría 08/12 (pista 1): la búsqueda de abajo corre antes del límite propio de cada
    // página, así que lleva el suyo: el tope general por IP, contado aparte del de la app con
    // login. Sin él, una IP con direcciones inventadas hacía trabajar a la base sin tope.
    if (params.empresa && limites.prendido && !contarPedido(`ip-pub:${ipParaLimite(req)}`, limites.porIp)) return demasiados(res);
    // 14/10: la hora de la empresa de la página (las de un link con token la fijan al encontrarla)
    const empresa = params.empresa ? await empresaPorDireccion(params.empresa, 'id, config').catch(() => null) : null;
    await conEmpresa(empresa, () => handler(req, res, params, url));
    return;
  }

  // Share link público de proyecto (Maxi 2026-05-21)
  if (req.method === 'GET' && url.pathname.startsWith('/api/public/projects/')) {
    const token = url.pathname.slice('/api/public/projects/'.length);
    await handlePublicGetProject(req, res, { token }, url);
    return;
  }

  // 08/10 (detección de abuso): de acá para abajo es la API con login. Cada
  // respuesta pasa por la vigía (solo metadatos; avisa al Super Admin) y hay
  // un límite general suave por IP y por cuenta. Los webhooks, las páginas
  // públicas y la salud ya respondieron arriba: no cuentan acá (las páginas
  // públicas con la dirección de la empresa cuentan aparte, arriba).
  if (url.pathname.startsWith('/api/')) {
    res.on('finish', () => {
      observarRespuesta(req, res, url).catch((err) => console.warn('[vigía]', err.message));
    });
    if (limites.prendido && !contarPedido(`ip:${ipParaLimite(req)}`, limites.porIp)) return demasiados(res);
  }

  // Mi cuenta → Seguridad (login nuevo): con login, sin empresa y sin exigir
  // el dispositivo de confianza (son las rutas que sirven para conseguirlo;
  // las que cambian la seguridad lo revisan adentro)
  for (const [method, pattern, handler] of rutasDeLaCuenta) {
    if (req.method !== method) continue;
    const params = matchPath(pattern, url.pathname);
    if (params === null) continue;
    const persona = await requireFirebaseUser(req, res, { dosPasos: false });
    if (!persona) return;
    res.usuarioSeguridad = persona;
    if (limites.prendido && !esPlataforma(persona) && !contarPedido(`cuenta:${persona.uid}`, limites.porCuenta)) return demasiados(res);
    await handler(req, res, params, url, persona);
    return;
  }

  // Con login pero sin empresa todavía: "Completá tu registro" (Bloque 8)
  for (const [method, pattern, handler] of SOLO_LOGIN) {
    if (req.method !== method) continue;
    const params = matchPath(pattern, url.pathname);
    if (params === null) continue;
    const persona = await requireFirebaseUser(req, res);
    if (!persona) return;
    res.usuarioSeguridad = persona;
    if (limites.prendido && !esPlataforma(persona) && !contarPedido(`cuenta:${persona.uid}`, limites.porCuenta)) return demasiados(res);
    await handler(req, res, params, url, persona);
    return;
  }

  // Resto de rutas: auth con Firebase ID token (Bearer)
  const user = await requireFirebaseAuth(req, res);
  if (!user) return;
  res.usuarioSeguridad = user;
  // Límite general por cuenta (el Super Admin y el soporte no lo tienen)
  if (limites.prendido && !esPlataforma(user) && !contarPedido(`cuenta:${user.uid}`, limites.porCuenta)) return demasiados(res);

  // El Super Admin sin empresa propia (B2) solo usa Super Admin; al resto
  // de la app entra como soporte, eligiendo la empresa.
  if (user.superSinEmpresa && !url.pathname.startsWith('/api/super/') && !url.pathname.startsWith('/api/soporte/')) {
    json(res, 403, { ok: false, code: 'solo_super', error: 'No sos parte de ninguna empresa: entrá desde Super Admin → Empresas → Entrar como soporte.' });
    return;
  }
  // Soporte de Halyon sin empresa propia (CV-19): solo el panel de soporte;
  // a las empresas entra eligiendo una ahí ("Entrar como soporte")
  if (user.soporteSinEmpresa && !url.pathname.startsWith('/api/soporte/')) {
    json(res, 403, { ok: false, code: 'solo_soporte', error: 'No sos parte de ninguna empresa: entrá desde el panel de soporte → Entrar.' });
    return;
  }

  for (const [method, pattern, handler] of ROUTES) {
    if (req.method !== method) continue;
    const params = matchPath(pattern, url.pathname);
    if (params === null) continue;
    res.rutaSeguridad = pattern;
    res.paramsSeguridad = params;
    if (user.soporte) {
      // Modo soporte (B2): lo que sale afuera pide confirmar y lo de cada persona no se usa
      let regla = reglaDeSoporte(user, method, pattern);
      // En una charla de una cuenta de prueba (empresas demo) no sale nada afuera: no hace falta confirmar
      if (regla?.body?.code === 'soporte_confirmar' && params.id && pattern.startsWith('/api/conversaciones/:id/') && (await cuentaDePruebaDeCharla(user.workspaceId, params.id))) regla = null;
      if (regla) {
        json(res, regla.status, regla.body);
        return;
      }
      // Todo lo que Halyon cambia entrando como soporte queda registrado, a su nombre
      if (method !== 'GET') {
        auditar({
          user,
          workspaceId: user.workspaceId,
          accion: 'soporte_cambio',
          detalle: {
            metodo: method,
            ruta: url.pathname,
            // En una demo, Halyon actúa como el dueño: queda dicho en la auditoría
            ...(user.soporteDemo ? { como_dueno_demo: true, miembro: user.memberId } : {}),
            ...(saleAfuera(method, pattern) ? { sale_afuera: true, confirmado: user.soporteDemo ? !!user.soporteConfirmado : true } : {}),
          },
          req,
        });
      }
    }
    // Roles por sección (FB-G4): el rol de la persona tiene que poder ver (GET) o editar esa sección
    const acceso = await accesoARuta(user, pattern, method);
    if (!acceso.ok) {
      res.motivoSeguridad = 'sin_permiso';
      json(res, 403, {
        ok: false,
        code: 'sin_acceso',
        error: acceso.nivel === 'ver' ? `Tu rol puede ver ${SECCIONES[acceso.seccion].nombre}, pero no cambiar nada.` : `Tu rol no tiene acceso a ${SECCIONES[acceso.seccion].nombre}.`,
      });
      return;
    }
    // CV-108: con el mail todavía sin confirmar no se conectan canales, no se invita gente ni se paga
    if (pideMailConfirmado(user, method, pattern)) {
      json(res, 403, MAIL_SIN_CONFIRMAR);
      return;
    }
    // Auditoría 05/10 (alto 3): quien no puede cambiar Turnos no recibe los links con que el cliente cancela
    if (!['owner', 'admin'].includes(user.role) && (await accesosDe(user)).turnos !== 'editar') res.sinLinksDeGestion = true;
    // Capa de IA (B6): el gasto de IA de este pedido queda anotado a nombre de esta persona
    // 14/10: y la hora y el país de su empresa (lib/pais.js)
    await conEmpresa(user.workspaceId ?? null, () => conPersona(user, () => handler(req, res, params, url, user)));
    // CV-30: lo que cambió alguien desde la app se avisa al instante a los demás de su empresa
    if (method !== 'GET' && res.statusCode < 400) avisarCambio(user.workspaceId, seccionDeRuta(pattern));
    return;
  }

  json(res, 404, { ok: false, error: 'Ruta no encontrada' });
};


// ─── Servidor ─────────────────────────────────────────────────────────────────

/** Crea el servidor HTTP sin escuchar (los tests lo levantan en un puerto libre). */
export function createServer() {
  return http.createServer((req, res) => {
    router(req, res).catch((error) => {
      const status = error.status || 500;
      // Sin códigos de links públicos ni ids largos en el registro
      console.error('[error]', req.method, req.url?.split('?')[0].replace(/[A-Za-z0-9_-]{20,}/g, '…'), status, error.message);
      if (res.headersSent) return;
      // A la app le llega el motivo solo si es un error de ella (4xx); lo interno no sale.
      json(res, status, { ok: false, error: status < 500 ? error.message : 'Error interno. Probá de nuevo en un momento.' });
    });
  });
}
