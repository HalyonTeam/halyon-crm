import { createHmac, randomBytes } from 'node:crypto';


// ─── OAuth state firmado (anti-CSRF + multi-tenant) ──────────────────────────
// El state que mandamos a Google/Meta es un payload firmado con HMAC para que
// el callback pueda verificar:
//   - que el flow fue iniciado desde este server (anti-CSRF)
//   - de qué workspace y módulo viene el pedido (multi-tenant)
//   - que no expiró (TTL 10 min)
// Si OAUTH_STATE_SECRET no está seteado, derivamos uno por instancia (en ese
// caso, los flows OAuth pendientes se invalidan al reiniciar el server).
export const OAUTH_STATE_SECRET = process.env.OAUTH_STATE_SECRET
  || (console.warn('[oauth] OAUTH_STATE_SECRET no seteado — usando secret efímero por instancia'),
      randomBytes(32).toString('hex'));

export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const b64urlDecode = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');


// proposito ('google', 'meta'): auditoría 14/10, un permiso firmado para conectar Google no sirve
// para el regreso de Meta (y al revés)
export function signOAuthState({ workspaceId, moduleKey, origin, uid = null, proposito = null }) {
  // Auditoría 05/10 (alto 6): también quién lo pidió, para que solo esa persona confirme la conexión
  const payload = { ws: workspaceId, m: moduleKey, ori: origin, ...(uid ? { u: uid } : {}), ...(proposito ? { p: proposito } : {}), n: randomBytes(8).toString('hex'), e: Date.now() + OAUTH_STATE_TTL_MS };
  const p = b64url(Buffer.from(JSON.stringify(payload), 'utf8'));
  const sig = b64url(createHmac('sha256', OAUTH_STATE_SECRET).update(p).digest());
  return `${p}.${sig}`;
}


export function verifyOAuthState(state, { proposito = null } = {}) {
  if (typeof state !== 'string' || !state.includes('.')) return null;
  const [p, sig] = state.split('.');
  if (!p || !sig) return null;
  const expected = b64url(createHmac('sha256', OAUTH_STATE_SECRET).update(p).digest());
  // Timing-safe compare (longitudes iguales antes de comparar)
  if (sig.length !== expected.length) return null;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) return null;
  let payload;
  try { payload = JSON.parse(b64urlDecode(p).toString('utf8')); }
  catch { return null; }
  if (!payload.ws || !payload.m || !payload.e) return null;
  if (Date.now() > payload.e) return null;
  if (proposito && payload.p !== proposito) return null;
  return { workspaceId: payload.ws, moduleKey: payload.m, origin: payload.ori, uid: payload.u ?? null };
}
