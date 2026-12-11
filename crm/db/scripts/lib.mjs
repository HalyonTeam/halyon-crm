// Helpers para hablar con la Management API de Supabase.
// Lee SUPABASE_ACCESS_TOKEN del entorno, o del .env.local o el .env de la raíz.
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, '../../..');

/**
 * Carga las variables de la raíz sin pisar las que ya existen: primero
 * .env.local (desarrollo) y después .env (el de la instalación con Docker),
 * así el script anda igual con o sin `node --env-file=.env`.
 */
export function loadRootEnv() {
  for (const nombre of ['.env.local', '.env']) {
    const file = resolve(ROOT, nombre);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!m || process.env[m[1]] !== undefined) continue;
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

// La base de producción de esta instalación (SUPABASE_PROD_REF en el .env de la raíz).
// Con ella, migrate/sql/restaurar piden backup y cuidado; sin ella, "prod" no anda.
loadRootEnv();
export const PROD_REF = process.env.SUPABASE_PROD_REF || null;

export async function api(path, init = {}) {
  loadRootEnv();
  // Desde el 30/09 la base de desarrollo vive en otra organización (otra cuenta de
  // Supabase), para que su uso no restrinja a producción: tiene su propio token.
  const devRef = process.env.SUPABASE_DEV_REF;
  const esDev = devRef && path.includes(`/projects/${devRef}`);
  const token = (esDev && process.env.SUPABASE_DEV_ACCESS_TOKEN) || process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error('Falta SUPABASE_ACCESS_TOKEN (en el .env de la raíz: supabase.com → Account → Access Tokens)');
  let res;
  for (let intento = 1; ; intento++) {
    try {
      res = await fetch(`https://api.supabase.com${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...(init.headers || {}),
        },
      });
      // 429/5xx: reintentar con espera
      if ((res.status === 429 || res.status >= 500) && intento < 4) {
        await new Promise((r) => setTimeout(r, 800 * intento));
        continue;
      }
      break;
    } catch (err) {
      // cortes de red momentáneos (ECONNRESET, etc.)
      if (intento >= 4) throw err;
      await new Promise((r) => setTimeout(r, 800 * intento));
    }
  }
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  if (!res.ok) {
    const msg = typeof body === 'string' ? body : (body.message || JSON.stringify(body));
    throw new Error(`Supabase ${res.status} en ${path}: ${msg}`);
  }
  return body;
}

// ─── Desarrollo sin token de la organización nueva ──────────────────────────
// Desde el 30/09 la base de desarrollo está en otra organización y, mientras no
// esté SUPABASE_DEV_ACCESS_TOKEN, la Management API responde 403. Para no
// frenar los scripts de desarrollo, con SUPABASE_DEV_DB_PASSWORD se va directo
// a Postgres por el pooler de Supabase (sesión). Solo desarrollo: producción
// sigue siempre por la Management API.
const POOLER_DEV = process.env.SUPABASE_DEV_POOLER_HOST || 'aws-0-sa-east-1.pooler.supabase.com';

function directoADev(ref) {
  loadRootEnv();
  return !!ref && ref === process.env.SUPABASE_DEV_REF && !process.env.SUPABASE_DEV_ACCESS_TOKEN && !!process.env.SUPABASE_DEV_DB_PASSWORD;
}

let _pg = null;
async function consultaDirecta(ref, query, { soloLectura = false } = {}) {
  if (!_pg) {
    // El cliente de Postgres vive en las herramientas de desarrollo (crm/dev)
    const requerir = createRequire(resolve(ROOT, 'crm/dev/package.json'));
    const pg = requerir('pg');
    // Como la Management API: fechas y números grandes como texto o número, no objetos
    for (const oid of [1082, 1114, 1184]) pg.types.setTypeParser(oid, (v) => v);
    pg.types.setTypeParser(20, (v) => Number(v));
    _pg = pg;
  }
  const cliente = new _pg.Client({ host: POOLER_DEV, port: 5432, user: `postgres.${ref}`, password: process.env.SUPABASE_DEV_DB_PASSWORD, database: 'postgres', ssl: { rejectUnauthorized: false } });
  await cliente.connect();
  try {
    if (soloLectura) {
      await cliente.query('begin read only');
      try {
        const r = await cliente.query(query);
        return filasDe(r);
      } finally {
        await cliente.query('rollback');
      }
    }
    return filasDe(await cliente.query(query));
  } finally {
    await cliente.end();
  }
}
/** Varias sentencias juntas devuelven una lista: como la Management API, las filas de la última. */
const filasDe = (r) => (Array.isArray(r) ? r.at(-1)?.rows ?? [] : r.rows);

/** Corre SQL en un proyecto y devuelve las filas. */
export async function sql(ref, query) {
  if (directoADev(ref)) return consultaDirecta(ref, query);
  return api(`/v1/projects/${ref}/database/query`, {
    method: 'POST',
    body: JSON.stringify({ query }),
  });
}

/** Solo lectura: por el endpoint de SOLO LECTURA de Supabase (no puede escribir aunque quiera). */
export async function leer(ref, query) {
  if (directoADev(ref)) return consultaDirecta(ref, query, { soloLectura: true });
  return api(`/v1/projects/${ref}/database/query/read-only`, { method: 'POST', body: JSON.stringify({ query }) });
}

/** La clave de servicio (para Storage). En desarrollo sin token, la del .env de la API. */
export async function claveServicio(ref) {
  if (directoADev(ref)) {
    const env = resolve(ROOT, 'crm/api/.env');
    const texto = existsSync(env) ? readFileSync(env, 'utf8') : '';
    const url = /^SUPABASE_URL=(.*)$/m.exec(texto)?.[1]?.trim().replace(/^['"]|['"]$/g, '') ?? '';
    const clave = /^SUPABASE_SERVICE_KEY=(.*)$/m.exec(texto)?.[1]?.trim().replace(/^['"]|['"]$/g, '');
    if (!url.includes(ref) || !clave) throw new Error('No hay clave de servicio de desarrollo en crm/api/.env');
    return clave;
  }
  const claves = await api(`/v1/projects/${ref}/api-keys?reveal=true`);
  const servicio = claves.find((k) => k.name === 'service_role')?.api_key;
  if (!servicio) throw new Error('No se pudo leer la clave de servicio');
  return servicio;
}
