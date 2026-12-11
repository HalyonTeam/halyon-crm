// Reconstruye el SQL de la estructura del esquema `public` leyendo el catálogo
// real de Postgres (pg_catalog) por la Management API.
//
// Uso: node dump-schema.mjs [ref] > salida.sql
// Sin ref usa el proyecto de producción del CRM.
import { pathToFileURL } from 'node:url';
import { sql, PROD_REF } from './lib.mjs';

const q = (ref, text) => sql(ref, text);
const ident = (s) => (/^[a-z_][a-z0-9_]*$/.test(s) ? s : `"${s.replace(/"/g, '""')}"`);
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

export async function dumpSchema(ref = PROD_REF, { excludeTables = [] } = {}) {
  const out = [];
  const excl = new Set(excludeTables);
  const exclSql = excludeTables.length
    ? ` and c.relname not in (${excludeTables.map(lit).join(',')})`
    : '';

  out.push('-- Estructura del esquema public, generada desde pg_catalog.');
  out.push('-- No editar a mano: los cambios van en migraciones nuevas.');
  out.push('');
  out.push('set check_function_bodies = off;');
  out.push('set client_min_messages = warning;');
  out.push('');

  // 1. Extensiones que no vienen por defecto en Supabase
  const defaultExt = new Set([
    'plpgsql', 'pg_graphql', 'pg_stat_statements', 'pgcrypto', 'pgjwt', 'supabase_vault', 'uuid-ossp',
  ]);
  const exts = await q(ref, `
    select e.extname, n.nspname
    from pg_extension e join pg_namespace n on n.oid = e.extnamespace
    order by 1`);
  const extraExt = exts.filter((e) => !defaultExt.has(e.extname));
  if (extraExt.length) {
    out.push('-- Extensiones');
    for (const e of extraExt) {
      if (e.nspname !== 'public' && e.nspname !== 'extensions') {
        out.push(`create schema if not exists ${ident(e.nspname)};`);
      }
      out.push(`create extension if not exists ${ident(e.extname)} with schema ${ident(e.nspname)};`);
    }
    out.push('');
  }

  // 2. Tipos enum
  const enums = await q(ref, `
    select t.typname, to_json(array_agg(e.enumlabel order by e.enumsortorder)) labels
    from pg_type t
    join pg_enum e on e.enumtypid = t.oid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public'
    group by t.typname order by 1`);
  if (enums.length) {
    out.push('-- Tipos');
    for (const e of enums) {
      out.push(`create type public.${ident(e.typname)} as enum (${e.labels.map(lit).join(', ')});`);
    }
    out.push('');
  }

  // 3. Funciones (antes que las tablas: las usan defaults, checks y triggers)
  const fns = await q(ref, `
    select p.proname, pg_get_functiondef(p.oid) def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    left join pg_depend d on d.objid = p.oid and d.deptype = 'e'
    where n.nspname = 'public' and p.prokind in ('f','p') and d.objid is null
    order by 1`);
  if (fns.length) {
    out.push('-- Funciones');
    for (const f of fns) out.push(f.def.trim() + ';\n');
  }

  // 4. Secuencias sueltas (las de identity/serial se crean solas)
  const seqs = await q(ref, `
    select c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    left join pg_depend d on d.objid = c.oid and d.deptype in ('a','i')
    where n.nspname = 'public' and c.relkind = 'S' and d.objid is null
    order by 1`);
  if (seqs.length) {
    out.push('-- Secuencias');
    for (const s of seqs) out.push(`create sequence if not exists public.${ident(s.relname)};`);
    out.push('');
  }

  // 5. Tablas y columnas
  const tables = await q(ref, `
    select c.oid::int oid, c.relname, c.relrowsecurity rls, c.relforcerowsecurity force_rls,
           obj_description(c.oid, 'pg_class') comment
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','p')${exclSql}
    order by 2`);
  const cols = await q(ref, `
    select a.attrelid::int oid, a.attname, format_type(a.atttypid, a.atttypmod) typ,
           a.attnotnull is_notnull, pg_get_expr(ad.adbin, ad.adrelid) def,
           a.attidentity ident, a.attgenerated gen,
           col_description(a.attrelid, a.attnum) comment
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
    where n.nspname = 'public' and c.relkind in ('r','p') and a.attnum > 0 and not a.attisdropped
    order by a.attrelid, a.attnum`);
  const cons = await q(ref, `
    select con.conrelid::int oid, con.conname, con.contype, pg_get_constraintdef(con.oid) def
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','p')
    order by con.contype = 'p' desc, con.conname`);

  out.push('-- Tablas');
  for (const t of tables) {
    const lines = [];
    for (const c of cols.filter((x) => x.oid === t.oid)) {
      let line = `  ${ident(c.attname)} ${c.typ}`;
      if (c.ident === 'a') line += ' generated always as identity';
      else if (c.ident === 'd') line += ' generated by default as identity';
      else if (c.gen === 's') line += ` generated always as (${c.def}) stored`;
      else if (c.def) line += ` default ${c.def}`;
      if (c.is_notnull) line += ' not null';
      lines.push(line);
    }
    for (const c of cons.filter((x) => x.oid === t.oid && x.contype !== 'f')) {
      lines.push(`  constraint ${ident(c.conname)} ${c.def}`);
    }
    out.push(`create table public.${ident(t.relname)} (\n${lines.join(',\n')}\n);`);
    if (t.comment) out.push(`comment on table public.${ident(t.relname)} is ${lit(t.comment)};`);
    for (const c of cols.filter((x) => x.oid === t.oid && x.comment)) {
      out.push(`comment on column public.${ident(t.relname)}.${ident(c.attname)} is ${lit(c.comment)};`);
    }
    out.push('');
  }

  // 6. Claves foráneas (al final, cuando ya existen todas las tablas)
  const tableByOid = new Map(tables.map((t) => [t.oid, t.relname]));
  const fks = cons.filter((c) => c.contype === 'f' && tableByOid.has(c.oid));
  if (fks.length) {
    out.push('-- Claves foráneas');
    for (const c of fks) {
      out.push(`alter table public.${ident(tableByOid.get(c.oid))} add constraint ${ident(c.conname)} ${c.def};`);
    }
    out.push('');
  }

  // 7. Índices que no salen de una restricción
  const idx = await q(ref, `
    select ct.relname tbl, pg_get_indexdef(i.indexrelid) def
    from pg_index i
    join pg_class ci on ci.oid = i.indexrelid
    join pg_class ct on ct.oid = i.indrelid
    join pg_namespace n on n.oid = ct.relnamespace
    left join pg_constraint con on con.conindid = i.indexrelid
    where n.nspname = 'public' and con.oid is null
    order by 1, 2`);
  const idxRows = idx.filter((i) => !excl.has(i.tbl));
  if (idxRows.length) {
    out.push('-- Índices');
    for (const i of idxRows) out.push(i.def + ';');
    out.push('');
  }

  // 8. Vistas
  const views = await q(ref, `
    select c.relname, pg_get_viewdef(c.oid, true) def
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v' order by 1`);
  if (views.length) {
    out.push('-- Vistas');
    for (const v of views) out.push(`create or replace view public.${ident(v.relname)} as\n${v.def.trim()}`);
    out.push('');
  }

  // 9. Triggers
  const trg = await q(ref, `
    select c.relname tbl, pg_get_triggerdef(t.oid) def
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and not t.tgisinternal
    order by 1, t.tgname`);
  const trgRows = trg.filter((t) => !excl.has(t.tbl));
  if (trgRows.length) {
    out.push('-- Triggers');
    for (const t of trgRows) out.push(t.def + ';');
    out.push('');
  }

  // 9b. Event triggers que apuntan a funciones de public (ej. rls_auto_enable)
  const evt = await q(ref, `
    select e.evtname, e.evtevent, p.proname, to_json(e.evttags) tags
    from pg_event_trigger e
    join pg_proc p on p.oid = e.evtfoid
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' order by 1`);
  if (evt.length) {
    out.push('-- Event triggers');
    for (const e of evt) {
      const tags = typeof e.tags === 'string' ? JSON.parse(e.tags) : e.tags;
      const when = tags && tags.length ? ` when tag in (${tags.map(lit).join(', ')})` : '';
      out.push(`drop event trigger if exists ${ident(e.evtname)};`);
      out.push(`create event trigger ${ident(e.evtname)} on ${e.evtevent}${when} execute function public.${ident(e.proname)}();`);
    }
    out.push('');
  }

  // 10. RLS y políticas
  out.push('-- Seguridad por filas (RLS)');
  for (const t of tables) {
    if (t.rls) out.push(`alter table public.${ident(t.relname)} enable row level security;`);
    if (t.force_rls) out.push(`alter table public.${ident(t.relname)} force row level security;`);
  }
  const pols = await q(ref, `
    select tablename, policyname, permissive, to_json(roles) roles, cmd, qual, with_check
    from pg_policies where schemaname = 'public' order by tablename, policyname`);
  for (const p of pols.filter((x) => !excl.has(x.tablename))) {
    let s = `create policy ${ident(p.policyname)} on public.${ident(p.tablename)}`;
    if (p.permissive === 'RESTRICTIVE') s += ' as restrictive';
    s += ` for ${p.cmd.toLowerCase()}`;
    const roles = Array.isArray(p.roles) ? p.roles : String(p.roles).replace(/[{}]/g, '').split(',');
    s += ` to ${roles.map((r) => (r === 'public' ? 'public' : ident(r))).join(', ')}`;
    if (p.qual) s += ` using (${p.qual})`;
    if (p.with_check) s += ` with check (${p.with_check})`;
    out.push(s + ';');
  }
  out.push('');

  // 11. Buckets de Storage
  const buckets = await q(ref, `select id, name, public, file_size_limit, to_json(allowed_mime_types) allowed_mime_types from storage.buckets order by 1`);
  if (buckets.length) {
    out.push('-- Buckets de Storage');
    for (const b of buckets) {
      const mimeList = typeof b.allowed_mime_types === 'string' ? JSON.parse(b.allowed_mime_types) : b.allowed_mime_types;
      const mimes = mimeList ? `array[${mimeList.map(lit).join(',')}]` : 'null';
      out.push(`insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values (${lit(b.id)}, ${lit(b.name)}, ${b.public}, ${b.file_size_limit ?? 'null'}, ${mimes}) on conflict (id) do nothing;`);
    }
    out.push('');
  }

  return out.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ref = process.argv[2] || PROD_REF;
  if (!ref) throw new Error('Falta el proyecto: node dump-schema.mjs <ref> o SUPABASE_PROD_REF en .env.local');
  dumpSchema(ref).then((s) => process.stdout.write(s + '\n')).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
