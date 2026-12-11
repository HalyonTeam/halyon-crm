/**
 * Google OAuth 2.0 — gestiona el flow para conectar la cuenta de Google
 * de un workspace y persiste tokens en la tabla `integrations` con
 * provider='google'. Cubre Calendar + Gmail + userinfo en un solo consent.
 *
 * Diseño:
 *   - buildAuthUrl(state)             → URL del consent screen
 *   - exchangeCodeForTokens(code)     → intercambia code → tokens, devuelve email
 *   - getAccessToken(supabase, ws)    → token vigente (refresca si expiró)
 *   - disconnect(supabase, ws)        → revoca + borra de la tabla
 *   - googleConfigStatus()            → estado de env vars (para health-check)
 *
 * Storage en `integrations.config`:
 *   {
 *     access_token, refresh_token, expiry_date, scope, email,
 *     connected_at_ms
 *   }
 * Los dos tokens (y api_key, copia del refresh_token) van cifrados con
 * CLAVE_CIFRADO si está cargada (lib/cifrado.js).
 */

import { OAuth2Client } from 'google-auth-library';
import { cifrar, cifradoListo, cifrarCampos, descifrarCampos, estaCifrado, faltaCifrar } from './cifrado.js';

// Riesgo 1 (auditoría 05/10): los tokens se guardan cifrados (lib/cifrado.js,
// con CLAVE_CIFRADO). Afuera de este archivo siempre se ven descifrados, y
// nunca salen hacia la app (google.js devuelve solo el mail y el alcance).
const TOKENS = ['access_token', 'refresh_token'];
const guardable = (config) => cifrarCampos(config, TOKENS);

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/userinfo.email',
  'openid',
];

// ─── Config ─────────────────────────────────────────────────────────────────

export function googleConfigStatus() {
  const ok = Boolean(
    process.env.GOOGLE_OAUTH_CLIENT_ID &&
    process.env.GOOGLE_OAUTH_CLIENT_SECRET &&
    process.env.GOOGLE_OAUTH_REDIRECT_URI,
  );
  return {
    configured:    ok,
    client_id:     process.env.GOOGLE_OAUTH_CLIENT_ID || null,
    redirect_uri:  process.env.GOOGLE_OAUTH_REDIRECT_URI || null,
  };
}

function getOAuthClient() {
  const clientId     = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const redirectUri  = process.env.GOOGLE_OAUTH_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error('Google OAuth no configurado — faltan env vars GOOGLE_OAUTH_*');
  }

  return new OAuth2Client({ clientId, clientSecret, redirectUri });
}

// ─── Flow ───────────────────────────────────────────────────────────────────

/**
 * Construye la URL del consent screen.
 * El `state` se usa para round-trip seguro (workspace_id, user_id, etc.).
 */
export function buildAuthUrl(state) {
  const client = getOAuthClient();
  return client.generateAuthUrl({
    access_type:    'offline',   // necesario para recibir refresh_token
    prompt:         'consent',    // forzar consent para garantizar refresh_token
    scope:          SCOPES,
    include_granted_scopes: true,
    state,
  });
}

/**
 * Intercambia el `code` que Google redirige al callback por tokens.
 * Devuelve {tokens, email} listo para guardar en `integrations`.
 */
export async function exchangeCodeForTokens(code) {
  const client = getOAuthClient();
  const { tokens } = await client.getToken(code);

  // Obtener el email del usuario que autorizó
  client.setCredentials(tokens);
  const tokenInfo = await client.getTokenInfo(tokens.access_token);
  const email = tokenInfo.email;

  return { tokens, email };
}

// ─── Persistencia ───────────────────────────────────────────────────────────

/**
 * Guarda los tokens en la tabla `integrations`. Upsert por (workspace_id, 'google').
 */
export async function saveGoogleIntegration(supabase, workspaceId, args) {
  const { tokens, email, moduleKey = 'sales' } = args;
  const config = {
    access_token:    tokens.access_token,
    refresh_token:   tokens.refresh_token,
    expiry_date:     tokens.expiry_date,
    scope:           tokens.scope,
    token_type:      tokens.token_type,
    email,
    connected_at_ms: Date.now(),
  };

  const { error } = await supabase
    .from('integrations')
    .upsert(
      {
        workspace_id: workspaceId,
        module_key:   moduleKey,
        provider:     'google',
        api_key:      cifrar(tokens.refresh_token), // por consistencia con otras filas
        config:       guardable(config),
      },
      { onConflict: 'workspace_id,module_key,provider' },
    );

  if (error) throw new Error(`No se pudo guardar integración Google: ${error.message}`);
}

/**
 * Qué pasó con Google, para decirle a la persona qué hacer (Bloque 17):
 *  - 'no_autorizada': la app de Halyon todavía no está verificada por Google
 *    o esa cuenta no está autorizada (access_denied, unauthorized_client…).
 *  - 'vencida': Google cortó la conexión (mientras la app está en prueba, a
 *    los 7 días) o se quitó el permiso desde la cuenta (invalid_grant).
 *  - 'otro': cualquier otra cosa.
 */
export function clasificarErrorGoogle(err) {
  const t = String(err?.response?.data?.error ?? err?.message ?? err ?? '').toLowerCase();
  if (/invalid_grant|expired or revoked|token has been expired|vencida/.test(t)) return 'vencida';
  if (/access_denied|unauthorized_client|org_internal|admin_policy_enforced|not.*verified|no verificada|disallowed_useragent|no_autorizada/.test(t)) return 'no_autorizada';
  return 'otro';
}

/** Solo pruebas: reemplaza el pedido de un token nuevo a Google. */
export const _pruebasGoogle = { refrescar: null };

/**
 * Lee la integración actual (scope-eada por módulo).
 * @returns {Promise<{ok:true, config:object}|{ok:false, error:string}>}
 */
export async function getGoogleIntegration(supabase, workspaceId, moduleKey = 'sales') {
  const { data, error } = await supabase
    .from('integrations')
    .select('config, api_key')
    .eq('workspace_id', workspaceId)
    .eq('module_key', moduleKey)
    .eq('provider', 'google')
    .maybeSingle();

  if (error)        return { ok: false, error: error.message };
  if (!data)        return { ok: false, error: 'not_connected' };
  if (!data.config?.refresh_token) return { ok: false, error: 'invalid_state' };
  // Google cortó la conexión: hay que volver a conectar (Bloque 17)
  if (data.config.vencida) return { ok: false, error: 'vencida', vencida_at: data.config.vencida_at ?? null };
  let config;
  try {
    config = descifrarCampos(data.config, TOKENS);
  } catch (err) {
    // Clave de cifrado equivocada o faltante: la conexión no se puede usar, pero la API sigue
    console.error(`[google] ${workspaceId}: ${err.message}`);
    return { ok: false, error: 'clave_cifrado' };
  }
  // Lo guardado antes del cifrado se cifra la primera vez que se usa (si hay clave)
  if (cifradoListo() && (faltaCifrar(data.config, TOKENS) || (data.api_key && !estaCifrado(data.api_key)))) {
    await cifrarGuardado(supabase, workspaceId, moduleKey, data.config, config).catch((err) => console.warn('[google] no se pudo cifrar lo guardado:', err.message));
  }
  return { ok: true, config };
}

/** Vuelve a guardar los tokens de una conexión vieja, ahora cifrados (solo si nadie los cambió mientras tanto). */
async function cifrarGuardado(supabase, workspaceId, moduleKey, original, config) {
  let q = supabase
    .from('integrations')
    .update({ config: guardable(config), api_key: cifrar(config.refresh_token) })
    .eq('workspace_id', workspaceId)
    .eq('module_key', moduleKey)
    .eq('provider', 'google')
    .eq('config->>refresh_token', original.refresh_token);
  if (original.access_token) q = q.eq('config->>access_token', original.access_token);
  const { error } = await q;
  if (error) throw new Error(error.message);
}

/**
 * Devuelve un access_token vigente. Si expiró, lo refresca y persiste.
 */
export async function getAccessToken(supabase, workspaceId, moduleKey = 'sales') {
  const integration = await getGoogleIntegration(supabase, workspaceId, moduleKey);
  if (!integration.ok) {
    throw new Error(`Google no conectado: ${integration.error}`);
  }

  const cfg = integration.config;
  const now = Date.now();
  const safetyMargin = 60_000; // refrescamos 1min antes para evitar carrera

  if (cfg.expiry_date && cfg.expiry_date - safetyMargin > now) {
    return cfg.access_token;
  }

  // Refresh
  let credentials;
  try {
    if (_pruebasGoogle.refrescar) credentials = await _pruebasGoogle.refrescar(cfg);
    else {
      const client = getOAuthClient();
      client.setCredentials({ refresh_token: cfg.refresh_token });
      ({ credentials } = await client.refreshAccessToken());
    }
  } catch (err) {
    // Google cortó la conexión (a los 7 días mientras la app está en prueba, o
    // porque se quitó el permiso): queda anotado para decirlo claro en la pantalla
    if (clasificarErrorGoogle(err) === 'vencida') {
      await supabase
        .from('integrations')
        .update({ config: guardable({ ...cfg, vencida: true, vencida_at: new Date().toISOString() }) })
        .eq('workspace_id', workspaceId)
        .eq('module_key', moduleKey)
        .eq('provider', 'google');
      throw new Error('Google no conectado: vencida');
    }
    throw err;
  }

  // Guardar nuevos tokens (sin perder refresh_token previo si Google no lo devuelve)
  const newConfig = {
    ...cfg,
    access_token: credentials.access_token,
    expiry_date:  credentials.expiry_date,
    scope:        credentials.scope ?? cfg.scope,
    token_type:   credentials.token_type ?? cfg.token_type,
    refresh_token: credentials.refresh_token ?? cfg.refresh_token,
  };

  await supabase
    .from('integrations')
    .update({ config: guardable(newConfig), api_key: cifrar(newConfig.refresh_token) })
    .eq('workspace_id', workspaceId)
    .eq('module_key', moduleKey)
    .eq('provider', 'google');

  return credentials.access_token;
}

/**
 * Desconecta — revoca tokens en Google y borra la fila.
 */
export async function disconnect(supabase, workspaceId, moduleKey = 'sales') {
  const integration = await getGoogleIntegration(supabase, workspaceId, moduleKey);

  // Revocar (best effort — si falla igual borramos)
  if (integration.ok && integration.config.refresh_token) {
    try {
      const client = getOAuthClient();
      await client.revokeToken(integration.config.refresh_token);
    } catch (_err) {
      // ignoramos
    }
  }

  await supabase
    .from('integrations')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('module_key', moduleKey)
    .eq('provider', 'google');
}
