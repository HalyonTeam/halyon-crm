// Helpers de tests de la API.
// Los tests corren contra el proyecto Supabase de DESARROLLO (crm/api/.env) y
// usan tokens del emulador de Firebase fabricados acá (sin firma: la API los
// acepta solo porque FIREBASE_AUTH_EMULATOR_HOST está seteado, nunca en producción).
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { limpiarBasuraDePruebas } from '../src/lib/basura-pruebas.js';

if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error('Los tests necesitan FIREBASE_AUTH_EMULATOR_HOST (ver crm/api/.env)');
}
if (process.env.SUPABASE_PROD_REF && (process.env.SUPABASE_URL || '').includes(process.env.SUPABASE_PROD_REF)) {
  throw new Error('Los tests no corren contra la base de producción');
}

const PROJECT = process.env.FIREBASE_PROJECT_ID || 'demo-halyon';

// El límite de IA por persona y por minuto (B6) es para la gente: las pruebas hacen
// muchos pedidos seguidos con la misma persona. La prueba del límite pone el suyo.
process.env.IA_LIMITE_POR_MINUTO ??= '1000';
// Lo mismo con el límite general de la API (08/10): todas las pruebas salen de
// la misma IP y hacen cientos de pedidos. La prueba del límite pone el suyo.
process.env.API_LIMITE_IP_MIN ??= '1000000';
process.env.API_LIMITE_CUENTA_MIN ??= '1000000';
// Las pruebas nunca consultan a Google (ubicación de las propiedades): ni gasto ni dependencia de la red
process.env.GOOGLE_MAPS_KEY = '';

export const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false },
});

/** Token de emulador para un usuario (uid + mail verificado). */
export function tokenFor(uid, email = `${uid}@test.halyon`, extra = {}) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT,
    auth_time: now,
    user_id: uid,
    sub: uid,
    iat: now,
    exp: now + 3600,
    email,
    email_verified: true,
    firebase: { identities: {}, sign_in_provider: 'password' },
    ...extra,
  })}.`;
}

let _server;
let _base;
/** Levanta la API en un puerto libre (una vez por archivo de test). */
export async function startApi() {
  if (_base) return _base;
  const { createServer } = await import('../src/app.js');
  _server = createServer();
  await new Promise((r) => _server.listen(0, '127.0.0.1', r));
  _base = `http://127.0.0.1:${_server.address().port}`;
  return _base;
}
export async function stopApi() {
  if (_server) await new Promise((r) => _server.close(r));
  _server = undefined;
  _base = undefined;
}

const EMU = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
const _emuUsers = new Set();
/** Crea el usuario en el emulador (firebase-admin verifica que exista). */
export async function ensureEmulatorUser(uid, email, { emailVerified = true } = {}) {
  const key = `${uid}|${email}|${emailVerified}`;
  if (_emuUsers.has(key)) return;
  const res = await fetch(`${EMU}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts`, {
    method: 'POST',
    headers: { authorization: 'Bearer owner', 'content-type': 'application/json' },
    body: JSON.stringify({ localId: uid, email, emailVerified, password: 'halyon-dev' }),
  });
  if (!res.ok) {
    const t = await res.text();
    if (!/DUPLICATE|EXISTS/.test(t)) throw new Error(`Emulador: ${t}`);
  }
  _emuUsers.add(key);
}

/** fetch contra la API con el token de un usuario. Devuelve { status, body }. */
export async function call(method, path, { as, body, headers = {} } = {}) {
  const base = await startApi();
  if (as && typeof as === 'object') await ensureEmulatorUser(as.uid, as.email || `${as.uid}@test.halyon`);
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(as ? { authorization: `Bearer ${typeof as === 'string' ? as : tokenFor(as.uid, as.email || `${as.uid}@test.halyon`)}` } : {}),
      ...headers,
    },
    // Un archivo (Buffer) viaja tal cual; antes se mandaba como texto JSON y la foto de prueba no era una foto
    body: body === undefined ? undefined : typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: res.status, body: parsed, headers: res.headers };
}

const _created = [];
/**
 * Crea una empresa de prueba con sus usuarios.
 * members: [{ role: 'owner' | 'admin' | 'vendedor' | 'viewer' }]
 * Devuelve { id, users: [{ uid, email, role, memberId }] }.
 */
export async function createWorkspace({ name = 'Test', members = [{ role: 'owner' }], extra = {} } = {}) {
  const id = randomUUID();
  const slug = `test-${id.slice(0, 8)}`;
  // Bloque 15: los feriados cierran. Para que las pruebas no dependan del
  // calendario, las empresas de turnos de prueba abren todos, salvo que la
  // prueba diga otra cosa (feriados_abiertos propio).
  if ((extra.plantillas ?? []).includes('turnos') && extra.config?.turnos?.feriados_abiertos === undefined) {
    const { FERIADOS_AR } = await import('../src/services/feriados.js');
    extra = { ...extra, config: { ...(extra.config ?? {}), turnos: { ...(extra.config?.turnos ?? {}), feriados_abiertos: FERIADOS_AR.map((f) => f.fecha) } } };
  }
  const { error } = await db.from('workspaces').insert({ id, name: `${name} ${slug}`, slug, ...extra });
  if (error) throw error;
  _created.push(id);
  const users = [];
  for (const m of members) {
    const uid = `test-${randomUUID().slice(0, 12)}`;
    const email = `${uid}@test.halyon`;
    const { data, error: e2 } = await db
      .from('team_members')
      .insert({ workspace_id: id, email, name: m.name || m.role, role: m.role, status: 'activo', firebase_uid: uid })
      .select('id')
      .single();
    if (e2) throw e2;
    users.push({ uid, email, role: m.role, memberId: data.id });
  }
  await db.from('tenant_modules').insert({ workspace_id: id, module_key: 'sales', enabled: true });
  return { id, slug, users };
}

/** Borra todo lo creado por los tests (las tablas con RESTRICT primero). */
export async function cleanup() {
  const ids = _created.splice(0);
  // Solicitudes y movimientos de usuarios de prueba (SA-10): no quedan en la base
  await limpiarBasuraDePruebas(db);
  if (!ids.length) return;
  for (const t of ['tasks', 'projects', 'reuniones', 'mensajes', 'conversaciones', 'leads', 'contacts']) {
    await db.from(t).delete().in('workspace_id', ids);
  }
  // Archivos subidos por los tests al bucket de desarrollo
  for (const id of ids) {
    const rutas = [];
    const { data: carpetas } = await db.storage.from('medios').list(id, { limit: 1000 });
    for (const c of carpetas ?? []) {
      const { data: archivos } = await db.storage.from('medios').list(`${id}/${c.name}`, { limit: 1000 });
      for (const a of archivos ?? []) rutas.push(`${id}/${c.name}/${a.name}`);
    }
    if (rutas.length) await db.storage.from('medios').remove(rutas);
  }
  await db.from('workspaces').delete().in('id', ids);
}
