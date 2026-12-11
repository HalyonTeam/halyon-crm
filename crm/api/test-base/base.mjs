// Base de datos descartable para las pruebas de CI (SA-14): Postgres en
// memoria (PGlite, sin Docker ni claves) con todas las migraciones del CRM.
// Imita lo mínimo de Supabase que usan las migraciones (roles, auth, storage).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';

const MIGRACIONES = fileURLToPath(new URL('../../db/migrations/', import.meta.url));

const COMO_SUPABASE = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema if not exists extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pgcrypto with schema extensions;
alter database template1 set search_path = public, extensions;
set search_path = public, extensions;
create schema if not exists auth;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'service_role'::text $$;
create schema if not exists storage;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now(), updated_at timestamptz default now(), owner uuid);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now());
`;

/** Los archivos de migraciones en orden. `desde` y `hasta` son números (inclusive). */
export function migraciones({ desde = 0, hasta = Infinity } = {}) {
  return readdirSync(MIGRACIONES)
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort()
    .filter((f) => Number(f.slice(0, 4)) >= desde && Number(f.slice(0, 4)) <= hasta);
}

/** Aplica las migraciones de ese rango sobre la base (una por una, como migrate.mjs). */
export async function aplicarMigraciones(db, rango = {}) {
  for (const archivo of migraciones(rango)) {
    const sql = readFileSync(`${MIGRACIONES}${archivo}`, 'utf8');
    try {
      await db.exec(sql);
    } catch (err) {
      throw new Error(`La migración ${archivo} no aplica: ${err.message}`);
    }
  }
}

/** Base con todas las migraciones, o hasta una (por ejemplo, la de producción: `{ hasta: 41 }`). */
export async function baseDescartable({ hasta = Infinity } = {}) {
  const db = await PGlite.create({ extensions: { btree_gist, pgcrypto, uuid_ossp } });
  await db.exec(COMO_SUPABASE);
  await aplicarMigraciones(db, { hasta });
  return db;
}
