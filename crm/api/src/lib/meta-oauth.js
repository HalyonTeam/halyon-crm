/**
 * Meta OAuth (Facebook Login para conectar Instagram Business).
 *
 * Flow:
 *   1. Build URL con scopes (pages + instagram_*)
 *   2. Callback: code → short-lived token → long-lived token
 *   3. /me/accounts → lista pages del usuario
 *   4. /{page_id}?fields=instagram_business_account → IG account vinculada
 *   5. Page access token (que ya es long-lived si origen es long-lived user token)
 *   6. Suscribir page al app (webhook subscriptions)
 *   7. Persistir en `integrations` con provider='instagram'
 *
 * Storage en integrations.config:
 *   {
 *     user_access_token, expires_at_ms,
 *     page_id, page_name, page_access_token,
 *     ig_user_id, ig_username,
 *     connected_at_ms
 *   }
 *
 * Refresh: page tokens de larga duración duran 60 días. Para renovar
 * automático: cron que llama refreshLongLivedToken antes de expirar.
 */

const API_BASE = 'https://graph.facebook.com/v21.0';

// Scopes actualizados según API v21+ — Meta renombró los de Instagram con
// prefijo "_business_" (los viejos `instagram_basic`, `instagram_manage_*`
// están deprecados desde fines de 2025).
const SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_metadata',
  'pages_messaging',
  'instagram_business_basic',
  'instagram_business_manage_messages',
  'instagram_business_manage_comments',
  'business_management',
];

// ─── Config ─────────────────────────────────────────────────────────────────

export function metaConfigStatus() {
  const ok = Boolean(
    process.env.META_APP_ID &&
    process.env.META_APP_SECRET &&
    process.env.META_OAUTH_REDIRECT_URI,
  );
  return {
    configured:   ok,
    app_id:       process.env.META_APP_ID || null,
    redirect_uri: process.env.META_OAUTH_REDIRECT_URI || null,
  };
}

function getCredentials() {
  const appId       = process.env.META_APP_ID;
  const appSecret   = process.env.META_APP_SECRET;
  const redirectUri = process.env.META_OAUTH_REDIRECT_URI;
  if (!appId || !appSecret || !redirectUri) {
    throw new Error('Meta OAuth no configurado — faltan META_APP_ID/SECRET/REDIRECT_URI');
  }
  return { appId, appSecret, redirectUri };
}

// ─── Flow ───────────────────────────────────────────────────────────────────

/**
 * Construye la URL del Facebook Login dialog.
 */
export function buildAuthUrl(state) {
  const { appId, redirectUri } = getCredentials();
  const params = new URLSearchParams({
    client_id:    appId,
    redirect_uri: redirectUri,
    state,
    scope:        SCOPES.join(','),
    response_type: 'code',
  });
  return `https://www.facebook.com/v21.0/dialog/oauth?${params}`;
}

/**
 * Intercambia el code por short-lived user access token, luego lo extiende
 * a long-lived (60 días). Devuelve {accessToken, expiresIn}.
 */
export async function exchangeCodeForUserToken(code) {
  const { appId, appSecret, redirectUri } = getCredentials();

  // Short-lived
  const shortUrl = new URL(`${API_BASE}/oauth/access_token`);
  shortUrl.searchParams.set('client_id',     appId);
  shortUrl.searchParams.set('client_secret', appSecret);
  shortUrl.searchParams.set('redirect_uri',  redirectUri);
  shortUrl.searchParams.set('code',          code);
  const shortRes = await fetch(shortUrl, { signal: AbortSignal.timeout(20_000) });
  const shortData = await shortRes.json();
  if (!shortRes.ok) {
    throw new Error(`exchange code: ${shortData?.error?.message || shortRes.status}`);
  }

  // Long-lived
  const longUrl = new URL(`${API_BASE}/oauth/access_token`);
  longUrl.searchParams.set('grant_type',        'fb_exchange_token');
  longUrl.searchParams.set('client_id',         appId);
  longUrl.searchParams.set('client_secret',     appSecret);
  longUrl.searchParams.set('fb_exchange_token', shortData.access_token);
  const longRes = await fetch(longUrl, { signal: AbortSignal.timeout(20_000) });
  const longData = await longRes.json();
  if (!longRes.ok) {
    throw new Error(`extend token: ${longData?.error?.message || longRes.status}`);
  }

  return {
    accessToken: longData.access_token,
    expiresIn:   longData.expires_in ?? 60 * 24 * 3600, // default ~60 días
  };
}

/**
 * Lista las páginas del usuario (con token).
 * Devuelve [{id, name, access_token, ...}].
 */
export async function listPages(userAccessToken) {
  const r = await fetch(
    `${API_BASE}/me/accounts?fields=id,name,access_token,instagram_business_account&access_token=${encodeURIComponent(userAccessToken)}`,
    { signal: AbortSignal.timeout(20_000) },
  );
  const data = await r.json();
  if (!r.ok) {
    throw new Error(`list pages: ${data?.error?.message || r.status}`);
  }
  return data.data ?? [];
}

/**
 * Para una page, levanta info de la cuenta IG vinculada (si la tiene).
 */
export async function getInstagramAccount(pageId, pageAccessToken) {
  const r = await fetch(
    `${API_BASE}/${pageId}?fields=instagram_business_account{id,username,profile_picture_url}&access_token=${encodeURIComponent(pageAccessToken)}`,
    { signal: AbortSignal.timeout(20_000) },
  );
  const data = await r.json();
  if (!r.ok) {
    throw new Error(`ig account: ${data?.error?.message || r.status}`);
  }
  return data.instagram_business_account ?? null;
}

/**
 * Suscribe la page al app (necesario para recibir webhooks de la page + IG).
 */
export async function subscribePageToApp(pageId, pageAccessToken) {
  const params = new URLSearchParams({
    subscribed_fields: 'messages,messaging_postbacks,feed',
    access_token:      pageAccessToken,
  });
  const r = await fetch(`${API_BASE}/${pageId}/subscribed_apps`, {
    method: 'POST',
    signal: AbortSignal.timeout(20_000),
    body:   params,
  });
  const data = await r.json();
  if (!r.ok) {
    throw new Error(`subscribe page: ${data?.error?.message || r.status}`);
  }
  return data;
}

// ─── Persistencia ───────────────────────────────────────────────────────────

export async function saveIntegration(supabase, workspaceId, args) {
  const moduleKey = args.moduleKey ?? 'sales';
  const config = {
    user_access_token:  args.userAccessToken,
    expires_at_ms:      args.expiresAtMs,
    page_id:            args.pageId,
    page_name:          args.pageName,
    page_access_token:  args.pageAccessToken,
    ig_user_id:         args.igUserId,
    ig_username:        args.igUsername,
    profile_picture_url: args.profilePictureUrl,
    connected_at_ms:    Date.now(),
  };

  const { error } = await supabase
    .from('integrations')
    .upsert(
      {
        workspace_id: workspaceId,
        module_key:   moduleKey,
        provider:     'instagram',
        api_key:      args.pageAccessToken,
        config,
      },
      { onConflict: 'workspace_id,module_key,provider' },
    );

  if (error) throw new Error(`No se pudo guardar integración Meta: ${error.message}`);
}

export async function getIntegration(supabase, workspaceId, moduleKey = 'sales') {
  const { data, error } = await supabase
    .from('integrations')
    .select('config')
    .eq('workspace_id', workspaceId)
    .eq('module_key', moduleKey)
    .eq('provider', 'instagram')
    .maybeSingle();

  if (error)        return { ok: false, error: error.message };
  if (!data)        return { ok: false, error: 'not_connected' };
  if (!data.config?.page_access_token) return { ok: false, error: 'invalid_state' };
  return { ok: true, config: data.config };
}

export async function disconnect(supabase, workspaceId, moduleKey = 'sales') {
  const integ = await getIntegration(supabase, workspaceId, moduleKey);
  if (integ.ok) {
    try {
      await fetch(
        `${API_BASE}/${integ.config.page_id}/subscribed_apps?access_token=${encodeURIComponent(integ.config.page_access_token)}`,
        { method: 'DELETE', signal: AbortSignal.timeout(20_000) },
      );
    } catch { /* ignoramos */ }
  }

  await supabase
    .from('integrations')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('module_key', moduleKey)
    .eq('provider', 'instagram');
}
