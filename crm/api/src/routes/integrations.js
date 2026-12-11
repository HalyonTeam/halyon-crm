import { requireRole, wsId, wsModule } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';


// ─── Integraciones (Gemini / Anthropic / etc.) ───────────────────────────────

/**
 * Datos de una integración que puede ver el navegador. Lista blanca: Google e
 * Instagram guardan sus tokens en config y el mail su contraseña en api_key,
 * así que nunca se devuelve config entera.
 */
const CONFIG_VISIBLE = [
  'model', 'email', 'scope', 'connected_at_ms', 'expires_at_ms',
  'page_name', 'ig_username', 'profile_picture_url',
  'user', 'imap_host', 'imap_port', 'smtp_host', 'smtp_port',
];

export function integracionSegura({ api_key, config, ...rest }) {
  const visible = {};
  for (const k of CONFIG_VISIBLE) if (config?.[k] !== undefined) visible[k] = config[k];
  return {
    id: rest.id,
    provider: rest.provider,
    status: rest.status,
    last_error: rest.last_error ?? null,
    last_used_at: rest.last_used_at ?? null,
    created_at: rest.created_at,
    updated_at: rest.updated_at,
    config: visible,
    has_key: !!api_key,
    // Los últimos 4 solo de las claves de IA (para mostrarla tapada: ••••AbCd)
    api_key_last4: PROVEEDORES_IA.has(rest.provider) && api_key?.length >= 12 ? api_key.slice(-4) : null,
  };
}

/** Lista las integraciones del workspace sin claves, tokens ni contraseñas. */
export const handleGetIntegrations = async (_req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const { data, error } = await supabase
    .from('integrations')
    .select('id, provider, status, config, last_error, last_used_at, created_at, updated_at, api_key')
    .eq('workspace_id', wsId(user))
    .eq('module_key', wsModule(user));

  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, integrations: (data ?? []).map(integracionSegura) });
};


/**
 * Crea o actualiza la integración para un provider. Body: { api_key, config? }
 * Si solo se manda config, la key existente se mantiene.
 */
export const handleUpsertIntegration = async (req, res, { provider }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const body = await readBody(req);

  // Buscar existente en el módulo actual
  const { data: existing } = await supabase
    .from('integrations')
    .select('id, api_key')
    .eq('workspace_id', wsId(user))
    .eq('module_key', wsModule(user))
    .eq('provider', provider)
    .maybeSingle();

  const payload = {
    workspace_id: wsId(user),
    module_key:   wsModule(user),
    provider,
    api_key: body.api_key !== undefined
      ? String(body.api_key).trim() // limpiar whitespace que pueda quedar al pegar
      : existing?.api_key ?? null,
    config:  body.config ?? {},
    status:  'connected',
    last_error: null,
  };

  let result;
  if (existing) {
    result = await supabase
      .from('integrations')
      .update(payload)
      .eq('id', existing.id)
      .select('id, provider, status, config, last_used_at, api_key')
      .maybeSingle();
  } else {
    result = await supabase
      .from('integrations')
      .insert(payload)
      .select('id, provider, status, config, last_used_at, api_key')
      .single();
  }

  if (result.error) return supaErr(res, result.error);
  json(res, 200, { ok: true, integration: integracionSegura(result.data) });
};


/**
 * Borra la integración (api_key incluida).
 */
export const handleDeleteIntegration = async (_req, res, { provider }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const { error } = await supabase
    .from('integrations')
    .delete()
    .eq('workspace_id', wsId(user))
    .eq('module_key', wsModule(user))
    .eq('provider', provider);
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true });
};


/**
 * Lista los modelos disponibles del provider, usando la key guardada.
 * Útil para que el usuario elija qué modelo quiere usar en auto-respuestas.
 */
export const handleListProviderModels = async (_req, res, { provider }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const { data: existing } = await supabase
    .from('integrations')
    .select('api_key')
    .eq('workspace_id', wsId(user))
    .eq('module_key', wsModule(user))
    .eq('provider', provider)
    .maybeSingle();

  const apiKey = existing?.api_key;
  if (!apiKey) {
    return json(res, 400, { ok: false, error: 'Esta integración no está configurada todavía' });
  }

  if (provider === 'gemini') {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
        { signal: AbortSignal.timeout(20_000) },
      );
      const text = await r.text();
      if (!r.ok) {
        let humanMsg = `Error ${r.status}`;
        try { humanMsg = JSON.parse(text)?.error?.message || humanMsg; } catch {}
        return json(res, 200, { ok: false, error: humanMsg });
      }
      const data = JSON.parse(text);

      // Filtrar solo los que sirven para generateContent (chat/auto-reply)
      // y armar shape simple
      const models = (data.models ?? [])
        .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
        .map((m) => ({
          id:               m.name?.replace(/^models\//, '') || m.name,
          displayName:      m.displayName || m.name,
          description:      m.description || '',
          inputTokenLimit:  m.inputTokenLimit ?? null,
          outputTokenLimit: m.outputTokenLimit ?? null,
        }))
        // Ordenar: los "flash" primero (más baratos/rápidos), después por nombre
        .sort((a, b) => {
          const aFlash = a.id.includes('flash');
          const bFlash = b.id.includes('flash');
          if (aFlash !== bFlash) return aFlash ? -1 : 1;
          return a.id.localeCompare(b.id);
        });

      return json(res, 200, { ok: true, models });
    } catch (err) {
      return json(res, 500, { ok: false, error: `Error al listar modelos: ${err.message}` });
    }
  }

  if (provider === 'anthropic') {
    try {
      const r = await fetch('https://api.anthropic.com/v1/models', {
        signal: AbortSignal.timeout(20_000),
        headers: {
          'x-api-key':         apiKey,
          'anthropic-version': '2023-06-01',
        },
      });
      const text = await r.text();
      if (!r.ok) {
        let humanMsg = `Error ${r.status}`;
        try { humanMsg = JSON.parse(text)?.error?.message || humanMsg; } catch {}
        return json(res, 200, { ok: false, error: humanMsg });
      }
      const data = JSON.parse(text);
      const models = (data.data ?? [])
        .filter((m) => /^claude-/i.test(m.id))
        .map((m) => ({
          id:          m.id,
          displayName: m.display_name || m.id,
          description: '',
        }))
        // Ordenar: haiku primero (más baratos), sonnet medio, opus al final
        .sort((a, b) => {
          const rank = (id) => (id.includes('haiku') ? 0 : id.includes('sonnet') ? 1 : id.includes('opus') ? 2 : 3);
          const ra = rank(a.id), rb = rank(b.id);
          if (ra !== rb) return ra - rb;
          return b.id.localeCompare(a.id); // dentro del mismo tier, los más nuevos primero
        });

      return json(res, 200, { ok: true, models });
    } catch (err) {
      return json(res, 500, { ok: false, error: `Error al listar modelos de Anthropic: ${err.message}` });
    }
  }

  if (provider === 'openai') {
    try {
      const r = await fetch('https://api.openai.com/v1/models', {
        signal: AbortSignal.timeout(20_000),
        headers: { 'Authorization': `Bearer ${apiKey}` },
      });
      const text = await r.text();
      if (!r.ok) {
        let humanMsg = `Error ${r.status}`;
        try { humanMsg = JSON.parse(text)?.error?.message || humanMsg; } catch {}
        return json(res, 200, { ok: false, error: humanMsg });
      }
      const data = JSON.parse(text);
      // Filtrar solo modelos de chat (gpt-*) y excluir embeddings, audio, images
      const models = (data.data ?? [])
        .filter((m) => /^gpt-/i.test(m.id))
        .filter((m) => !/-(embedding|audio|tts|whisper|image|moderation|search|preview-instruct)/i.test(m.id))
        .map((m) => ({
          id:          m.id,
          displayName: m.id,
          description: '',
        }))
        // Mini/nano primero (más baratos), después los grandes
        .sort((a, b) => {
          const rank = (id) => (id.includes('nano') ? 0 : id.includes('mini') ? 1 : 2);
          const ra = rank(a.id), rb = rank(b.id);
          if (ra !== rb) return ra - rb;
          return b.id.localeCompare(a.id);
        });

      return json(res, 200, { ok: true, models });
    } catch (err) {
      return json(res, 500, { ok: false, error: `Error al listar modelos de OpenAI: ${err.message}` });
    }
  }

  return json(res, 400, { ok: false, error: `Provider "${provider}" no soporta listar modelos todavía` });
};


/**
 * Test de conectividad — manda una request mínima al provider para verificar
 * que la key sea válida. Por ahora soporta Gemini.
 *
 * Body: { api_key } (opcional — si no se manda, usa la guardada)
 */
export const handleTestIntegration = async (req, res, { provider }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const body = await readBody(req);

  let apiKey = body.api_key;
  if (!apiKey) {
    const { data: existing } = await supabase
      .from('integrations')
      .select('api_key')
      .eq('workspace_id', wsId(user))
      .eq('module_key', wsModule(user))
      .eq('provider', provider)
      .maybeSingle();
    apiKey = existing?.api_key;
  }

  if (!apiKey) {
    return json(res, 400, { ok: false, error: 'No hay API key para probar (mandá una o configurá la integración primero)' });
  }

  if (provider === 'gemini') {
    // Trim espacios — Maxi (o cualquiera) puede pegarla con whitespace
    const cleanKey = String(apiKey).trim();
    if (!cleanKey.startsWith('AIza')) {
      return json(res, 200, {
        ok: false,
        error: 'Las keys de Gemini empiezan con "AIza...". Verificá que pegaste la API key correcta (no el ID del proyecto ni el OAuth client).',
      });
    }

    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`,
        { method: 'GET', signal: AbortSignal.timeout(20_000) },
      );
      const text = await r.text();
      if (!r.ok) {
        // Parsear el error de Google para mostrar mensaje útil
        let humanMsg = `Gemini devolvió ${r.status}`;
        try {
          const parsed = JSON.parse(text);
          humanMsg = parsed?.error?.message || humanMsg;
        } catch { /* texto plano */ }
        return json(res, 200, {
          ok: false,
          error: humanMsg,
          status: r.status,
        });
      }
      const data = JSON.parse(text);
      const modelCount = (data.models ?? []).length;
      return json(res, 200, {
        ok: true,
        provider: 'gemini',
        models_available: modelCount,
        message: `Key válida. ${modelCount} modelos disponibles.`,
      });
    } catch (err) {
      return json(res, 200, { ok: false, error: `Error de red al contactar Gemini: ${err.message}` });
    }
  }

  if (provider === 'anthropic') {
    const cleanKey = String(apiKey).trim();
    if (!cleanKey.startsWith('sk-ant-')) {
      return json(res, 200, {
        ok: false,
        error: 'Las keys de Anthropic empiezan con "sk-ant-". Verificá que pegaste la API key correcta.',
      });
    }
    try {
      const r = await fetch('https://api.anthropic.com/v1/models', {
        signal: AbortSignal.timeout(20_000),
        headers: {
          'x-api-key':         cleanKey,
          'anthropic-version': '2023-06-01',
        },
      });
      const text = await r.text();
      if (!r.ok) {
        let humanMsg = `Anthropic devolvió ${r.status}`;
        try { humanMsg = JSON.parse(text)?.error?.message || humanMsg; } catch {}
        return json(res, 200, { ok: false, error: humanMsg, status: r.status });
      }
      const data = JSON.parse(text);
      const modelCount = (data.data ?? []).filter((m) => /^claude-/i.test(m.id)).length;
      return json(res, 200, {
        ok: true,
        provider: 'anthropic',
        models_available: modelCount,
        message: `Key válida. ${modelCount} modelos Claude disponibles.`,
      });
    } catch (err) {
      return json(res, 200, { ok: false, error: `Error de red al contactar Anthropic: ${err.message}` });
    }
  }

  if (provider === 'openai') {
    const cleanKey = String(apiKey).trim();
    if (!cleanKey.startsWith('sk-')) {
      return json(res, 200, {
        ok: false,
        error: 'Las keys de OpenAI empiezan con "sk-". Verificá que pegaste la API key correcta.',
      });
    }
    try {
      const r = await fetch('https://api.openai.com/v1/models', {
        signal: AbortSignal.timeout(20_000),
        headers: { 'Authorization': `Bearer ${cleanKey}` },
      });
      const text = await r.text();
      if (!r.ok) {
        let humanMsg = `OpenAI devolvió ${r.status}`;
        try { humanMsg = JSON.parse(text)?.error?.message || humanMsg; } catch {}
        return json(res, 200, { ok: false, error: humanMsg, status: r.status });
      }
      const data = JSON.parse(text);
      const modelCount = (data.data ?? []).filter((m) => /^gpt-/i.test(m.id)).length;
      return json(res, 200, {
        ok: true,
        provider: 'openai',
        models_available: modelCount,
        message: `Key válida. ${modelCount} modelos GPT disponibles.`,
      });
    } catch (err) {
      return json(res, 200, { ok: false, error: `Error de red al contactar OpenAI: ${err.message}` });
    }
  }

  return json(res, 400, { ok: false, error: `Provider "${provider}" no soportado para test todavía` });
};


/** La ruta genérica es solo para las claves de los proveedores de IA. */
const PROVEEDORES_IA = new Set(['openai', 'anthropic', 'gemini']);
const soloIA = (handler) => (req, res, params, url, user) =>
  PROVEEDORES_IA.has(params.provider) ? handler(req, res, params, url, user) : json(res, 404, { ok: false, error: 'Ruta no encontrada' });

export const rutas = [
  ['GET', '/api/integrations', handleGetIntegrations],
  ['PUT', '/api/integrations/:provider', soloIA(handleUpsertIntegration)],
  ['DELETE', '/api/integrations/:provider', soloIA(handleDeleteIntegration)],
  ['POST', '/api/integrations/:provider/test', soloIA(handleTestIntegration)],
  ['GET', '/api/integrations/:provider/models', soloIA(handleListProviderModels)],
];
