// Restaura los datos de un backup (el de backup-r2.mjs) en una base que ya
// tiene la estructura (migraciones aplicadas).
//
// Uso:
//   node restaurar.mjs <archivo.json.gz | r2:crm/.../AAAA-MM-DD.json.gz> dev [--vaciar] [--con-archivos]
//   node restaurar.mjs <...> prod --vaciar --confirmo-produccion [--con-archivos]
//
// --con-archivos también vuelve a subir los archivos (fotos, audios,
// documentos) desde R2 al bucket `medios` del destino y los verifica byte a
// byte (sha256) bajándolos de nuevo (SA-12). Para el destino usa
// DESTINO_SUPABASE_URL y DESTINO_SUPABASE_SERVICE_KEY (en dev, si no están,
// las de crm/api/.env).
//
// --vaciar borra primero todos los datos de la base destino. Las tablas se
// cargan en el orden de sus claves foráneas, con los triggers apagados (para
// que no recalculen nada) y se comparan las cantidades al final.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { loadRootEnv, PROD_REF, ROOT, sql } from './lib.mjs';
import { bajar } from './r2.mjs';

loadRootEnv();
const [origen, cual, ...banderas] = process.argv.slice(2);
if (!origen || !['dev', 'prod'].includes(cual)) {
  console.error('Uso: node restaurar.mjs <archivo | r2:clave> <dev|prod> [--vaciar] [--confirmo-produccion]');
  process.exit(1);
}
if (cual === 'prod' && !banderas.includes('--confirmo-produccion')) {
  console.error('Restaurar producción pisa los datos actuales. Si es lo que querés, agregá --confirmo-produccion (y hacé un backup antes).');
  process.exit(1);
}
const ref = cual === 'prod' ? PROD_REF : process.env.SUPABASE_DEV_REF;
const vaciar = banderas.includes('--vaciar');
const conArchivos = banderas.includes('--con-archivos');
const t0 = Date.now();

const crudo = origen.startsWith('r2:') ? await bajar(origen.slice(3)) : readFileSync(origen);
const backup = JSON.parse((origen.endsWith('.gz') ? gunzipSync(crudo) : crudo).toString('utf8'));
console.log(`Backup de ${backup.ref} del ${backup.fecha} → ${cual} (${ref})`);

// Tablas y claves foráneas de la base destino
const tablas = (await sql(ref, `select c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','p')`)).map((x) => x.t);
const fks = await sql(
  ref,
  `select c.conrelid::regclass::text hija, c.confrelid::regclass::text madre from pg_constraint c join pg_namespace n on n.oid = c.connamespace where c.contype = 'f' and n.nspname = 'public'`,
);
const limpio = (t) => t.replace(/^public\./, '').replace(/"/g, '');
const madres = new Map(tablas.map((t) => [t, new Set()]));
for (const f of fks) if (limpio(f.hija) !== limpio(f.madre)) madres.get(limpio(f.hija))?.add(limpio(f.madre));

// Orden: primero las que no dependen de nadie
const orden = [];
const pendientes = new Set(tablas);
while (pendientes.size) {
  const listas = [...pendientes].filter((t) => [...madres.get(t)].every((m) => !pendientes.has(m)));
  if (!listas.length) throw new Error(`Hay un ciclo de claves foráneas entre: ${[...pendientes].join(', ')}`);
  for (const t of listas.sort()) {
    orden.push(t);
    pendientes.delete(t);
  }
}

// Columnas que se pueden cargar (las generadas no)
const cols = await sql(ref, `select table_name t, column_name c from information_schema.columns where table_schema = 'public' and is_generated = 'NEVER' order by ordinal_position`);
const columnas = new Map();
for (const { t, c } of cols) columnas.set(t, [...(columnas.get(t) ?? []), c]);
const id = (s) => `"${s.replace(/"/g, '""')}"`;

await sql(ref, orden.map((t) => `alter table public.${id(t)} disable trigger user;`).join('\n'));
try {
  if (vaciar) {
    for (const t of [...orden].reverse()) await sql(ref, `delete from public.${id(t)};`);
    console.log('Base destino vaciada.');
  }
  for (const t of orden) {
    const filas = backup.datos[t] ?? [];
    if (!filas.length) continue;
    const lista = (columnas.get(t) ?? []).filter((c) => Object.prototype.hasOwnProperty.call(filas[0], c));
    const campos = lista.map(id).join(', ');
    for (let i = 0; i < filas.length; i += 300) {
      const lote = JSON.stringify(filas.slice(i, i + 300).map((f) => Object.fromEntries(lista.map((c) => [c, f[c]]))));
      const marca = `$h${Math.random().toString(36).slice(2, 8)}$`;
      await sql(ref, `insert into public.${id(t)} (${campos}) overriding system value select ${campos} from json_populate_recordset(null::public.${id(t)}, ${marca}${lote}${marca}::json);`);
    }
    process.stdout.write(`${t} ${filas.length} · `);
  }
  console.log('');
} finally {
  await sql(ref, orden.map((t) => `alter table public.${id(t)} enable trigger user;`).join('\n'));
}

// Las secuencias quedan después del último id cargado
await sql(
  ref,
  `do $$ declare r record; begin
     for r in select s.relname seq, t.relname tabla, a.attname col from pg_class s
       join pg_depend d on d.objid = s.oid join pg_class t on t.oid = d.refobjid
       join pg_attribute a on a.attrelid = t.oid and a.attnum = d.refobjsubid
       join pg_namespace n on n.oid = s.relnamespace
       where s.relkind = 'S' and n.nspname = 'public' loop
       execute format('select setval(%L, coalesce((select max(%I) from public.%I), 0) + 1, false)', 'public.' || r.seq, r.col, r.tabla);
     end loop; end $$;`,
);

// Comparación
const diferencias = [];
for (const t of orden) {
  const [{ n }] = await sql(ref, `select count(*)::int n from public.${id(t)}`);
  const esperado = backup.datos[t]?.length ?? 0;
  if (n !== esperado && (vaciar || n < esperado)) diferencias.push(`${t}: ${n} en la base, ${esperado} en el backup`);
}
if (diferencias.length) {
  console.error('Diferencias:\n' + diferencias.join('\n'));
  process.exit(1);
}
console.log(`✓ Restaurado: ${orden.length} tablas con las mismas cantidades que el backup (${Math.round((Date.now() - t0) / 1000)} s).`);

if (conArchivos) await restaurarArchivos();

/** Destino de Storage: variables explícitas o, en dev, las de la API local. */
function destinoStorage() {
  let url = process.env.DESTINO_SUPABASE_URL;
  let clave = process.env.DESTINO_SUPABASE_SERVICE_KEY;
  const envApi = resolve(ROOT, 'crm/api/.env');
  if ((!url || !clave) && cual === 'dev' && existsSync(envApi)) {
    for (const linea of readFileSync(envApi, 'utf8').split('\n')) {
      const m = /^\s*(SUPABASE_URL|SUPABASE_SERVICE_KEY)\s*=\s*(.*)\s*$/.exec(linea);
      if (m && m[1] === 'SUPABASE_URL') url ||= m[2].replace(/^['"]|['"]$/g, '');
      if (m && m[1] === 'SUPABASE_SERVICE_KEY') clave ||= m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  if (!url || !clave) throw new Error('Faltan DESTINO_SUPABASE_URL y DESTINO_SUPABASE_SERVICE_KEY para restaurar archivos');
  if (url.includes(ref) === false) throw new Error(`El Storage destino (${url}) no es el del proyecto ${ref}`);
  return { url: url.replace(/\/$/, ''), clave };
}

async function restaurarArchivos() {
  const t1 = Date.now();
  const { url, clave } = destinoStorage();
  const auth = { apikey: clave, Authorization: `Bearer ${clave}` };
  const ruta = (r) => r.split('/').map(encodeURIComponent).join('/');
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const lista = backup.storage ?? [];
  let ok = 0;
  const problemas = [];
  for (const a of lista) {
    try {
      // AU-76: primero la versión de esa fecha (por su huella); los backups de
      // antes de guardarla así solo tienen la ruta (la última versión)
      const cuerpo = a.sha256
        ? await bajar(`crm/${backup.ref}/medios-sha/${a.sha256}`).catch(() => bajar(`crm/${backup.ref}/medios/${a.ruta}`))
        : await bajar(`crm/${backup.ref}/medios/${a.ruta}`);
      if (a.sha256 && sha(cuerpo) !== a.sha256) throw new Error('el archivo guardado en R2 no coincide con su huella');
      const up = await fetch(`${url}/storage/v1/object/medios/${ruta(a.ruta)}`, { method: 'POST', headers: { ...auth, 'content-type': a.tipo || 'application/octet-stream', 'x-upsert': 'true' }, body: cuerpo });
      if (!up.ok) throw new Error(`no se pudo subir (${up.status})`);
      const vuelta = await fetch(`${url}/storage/v1/object/authenticated/medios/${ruta(a.ruta)}?sin-cache=${Date.now()}`, { headers: { ...auth, 'cache-control': 'no-cache' } });
      if (!vuelta.ok) throw new Error(`no se pudo leer después de subirlo (${vuelta.status})`);
      if (sha(Buffer.from(await vuelta.arrayBuffer())) !== sha(cuerpo)) throw new Error('el archivo restaurado no es igual al del backup');
      ok++;
    } catch (err) {
      problemas.push(`${a.ruta}: ${err.message}`);
    }
  }
  if (problemas.length) {
    console.error(`Archivos con problemas (${problemas.length} de ${lista.length}):\n${problemas.join('\n')}`);
    process.exit(1);
  }
  console.log(`✓ Archivos: ${ok} de ${lista.length} restaurados y verificados byte a byte (${Math.round((Date.now() - t1) / 1000)} s).`);
}
