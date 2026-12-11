// Backup diario del CRM a un bucket compatible con S3 (R2_BUCKET), pensado para
// correr solo en el servidor (servicio backup de docker-compose.yml). Usa la misma clave que la API
// (SUPABASE_URL y SUPABASE_SERVICE_KEY), no la clave maestra de Supabase:
//
//   crm/<nombre>/diario/AAAA-MM-DD.json.gz   los datos de todas las tablas (15 días)
//   crm/<nombre>/mensual/AAAA-MM.json.gz     el primero de cada mes (12 meses)
//   crm/<nombre>/medios/<ruta>               los archivos (fotos, audios, documentos):
//                                            se suben los nuevos y los que cambiaron
//   crm/<nombre>/medios-indice.json          huella y sha256 de cada archivo subido
//   crm/<nombre>/ultimo-ok.json              marca del último backup bueno (la vigila la API)
//
// La estructura de la base está en crm/db/migrations. Para restaurar:
// node crm/db/scripts/restaurar.mjs r2:crm/<nombre>/diario/AAAA-MM-DD.json.gz dev --vaciar
// Con --con-archivos también vuelve a subir los archivos y los verifica.
// Si algo falla, avisa en el CRM (y al monitor externo, si está) y
// termina con error.
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { bajar, borrar, listar, subir } from './r2-s3.mjs';

const DIAS = 15; // diario: se guardan los últimos 15 y los más viejos se borran solos
const MESES = 12;
const POR_PAGINA = 1000;

function env() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const clave = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !clave) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_KEY');
  return { url, clave, nombre: process.env.BACKUP_NOMBRE || 'produccion', bucketMedios: process.env.BACKUP_BUCKET_MEDIOS || 'medios' };
}

async function supa(ruta, init = {}) {
  const { url, clave } = env();
  for (let intento = 1; ; intento++) {
    const r = await fetch(`${url}${ruta}`, { ...init, headers: { apikey: clave, Authorization: `Bearer ${clave}`, ...(init.headers || {}) } }).catch((e) => ({ ok: false, status: 0, text: async () => e.message }));
    if (r.ok) return r;
    if (intento >= 4 || (r.status && r.status < 500 && r.status !== 429)) throw new Error(`Supabase ${ruta.split('?')[0]}: ${r.status} ${(await r.text()).slice(0, 200)}`);
    await new Promise((ok) => setTimeout(ok, 1000 * intento));
  }
}

/** Tablas que expone la API de la base (sin vistas ni funciones), con sus columnas. */
async function tablas() {
  const spec = await (await supa('/rest/v1/', { headers: { Accept: 'application/openapi+json' } })).json();
  return Object.entries(spec.definitions || {})
    .filter(([nombre]) => spec.paths?.[`/${nombre}`]?.post) // las vistas no aceptan POST
    .map(([nombre, d]) => ({ nombre, columnas: Object.keys(d.properties || {}) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
}

async function filasDe({ nombre, columnas }) {
  const orden = columnas.includes('id') ? '&order=id' : columnas.includes('created_at') ? '&order=created_at' : '';
  const filas = [];
  for (let desde = 0; ; desde += POR_PAGINA) {
    const r = await supa(`/rest/v1/${encodeURIComponent(nombre)}?select=*${orden}`, { headers: { 'Range-Unit': 'items', Range: `${desde}-${desde + POR_PAGINA - 1}` } });
    const pagina = await r.json();
    filas.push(...pagina);
    if (pagina.length < POR_PAGINA) return filas;
  }
}

/** Todos los archivos del bucket (recorre las carpetas). */
async function archivos(bucket, prefijo = '') {
  const lista = [];
  for (let desde = 0; ; desde += 1000) {
    const r = await supa(`/storage/v1/object/list/${bucket}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prefix: prefijo, limit: 1000, offset: desde, sortBy: { column: 'name', order: 'asc' } }),
    });
    const items = await r.json();
    for (const it of items) {
      const ruta = prefijo ? `${prefijo}/${it.name}` : it.name;
      if (it.id) lista.push({ ruta, tamano: it.metadata?.size ?? null, tipo: it.metadata?.mimetype ?? null, etag: it.metadata?.eTag ?? null, cambiado: it.updated_at ?? null });
      else lista.push(...(await archivos(bucket, ruta)));
    }
    if (items.length < 1000) return lista;
  }
}

/** Huella de un archivo según lo que informa Storage (cambia si cambia el contenido). */
export const huella = (a) => `${a.etag ?? ''}|${a.tamano ?? ''}|${a.cambiado ?? ''}`;

/**
 * Qué archivos hay que subir: los que no están en el índice o cuya huella
 * cambió (misma ruta con otro contenido, SA-12).
 */
export function archivosParaSubir(enStorage, indice) {
  return enStorage.filter((a) => indice[a.ruta]?.huella !== huella(a));
}

async function leerIndice(clave, yaEstan, enStorage) {
  try {
    return JSON.parse((await bajar(clave)).toString('utf8'));
  } catch {
    // Primera vez con índice: lo que ya estaba subido se da por igual (sin sha256)
    return Object.fromEntries(enStorage.filter((a) => yaEstan.has(a.ruta)).map((a) => [a.ruta, { huella: huella(a), sha256: null }]));
  }
}

export async function backupDiario(ahora = new Date()) {
  const { nombre, bucketMedios } = env();
  const hoy = new Date(ahora.getTime() - 3 * 3_600_000).toISOString().slice(0, 10); // fecha de Argentina
  const t0 = Date.now();

  // 1) Datos
  const datos = {};
  const resumen = {};
  for (const t of await tablas()) {
    datos[t.nombre] = await filasDe(t);
    resumen[t.nombre] = datos[t.nombre].length;
  }
  // 2) Archivos: se suben los nuevos y los que cambiaron (con su sha256)
  const enStorage = await archivos(bucketMedios);
  const prefijoMedios = `crm/${nombre}/medios/`;
  const claveIndice = `crm/${nombre}/medios-indice.json`;
  const yaEstan = new Set((await listar(prefijoMedios)).map((k) => k.slice(prefijoMedios.length)));
  const indice = await leerIndice(claveIndice, yaEstan, enStorage);
  let nuevos = 0;
  for (const a of archivosParaSubir(enStorage, indice)) {
    // Sin caché: si el archivo se reemplazó con la misma ruta, Storage puede
    // entregar la copia vieja por un rato (visto en el ensayo del 26/09)
    const r = await supa(`/storage/v1/object/authenticated/${bucketMedios}/${a.ruta.split('/').map(encodeURIComponent).join('/')}?sin-cache=${Date.now()}`, { headers: { 'cache-control': 'no-cache' } });
    const cuerpo = Buffer.from(await r.arrayBuffer());
    const sha256 = createHash('sha256').update(cuerpo).digest('hex');
    await subir(`${prefijoMedios}${a.ruta}`, cuerpo, a.tipo || 'application/octet-stream');
    // AU-76: cada versión queda también guardada por su huella, que no se pisa:
    // restaurar una fecha vieja trae el archivo de esa fecha, no el de hoy
    await subir(`crm/${nombre}/medios-sha/${sha256}`, cuerpo, a.tipo || 'application/octet-stream');
    indice[a.ruta] = { huella: huella(a), sha256 };
    nuevos++;
  }
  if (nuevos) await subir(claveIndice, Buffer.from(JSON.stringify(indice)), 'application/json');

  const storage = enStorage.map((a) => ({ ...a, sha256: indice[a.ruta]?.sha256 ?? null }));
  const backup = { version: 3, ref: nombre, fecha: ahora.toISOString(), datos, resumen, storage };
  const archivo = gzipSync(Buffer.from(JSON.stringify(backup)));
  const diario = `crm/${nombre}/diario/${hoy}.json.gz`;
  await subir(diario, archivo, 'application/gzip');
  const mensual = `crm/${nombre}/mensual/${hoy.slice(0, 7)}.json.gz`;
  const mensuales = await listar(`crm/${nombre}/mensual/`);
  if (!mensuales.includes(mensual)) await subir(mensual, archivo, 'application/gzip');

  // 3) Retención
  const diarios = (await listar(`crm/${nombre}/diario/`)).sort();
  for (const k of diarios.slice(0, Math.max(0, diarios.length - DIAS))) await borrar(k);
  const todos = (await listar(`crm/${nombre}/mensual/`)).sort();
  for (const k of todos.slice(0, Math.max(0, todos.length - MESES))) await borrar(k);

  // 4) Marca del último backup bueno: la API la vigila y avisa si pasa un día sin backup
  const resultado = {
    fecha: ahora.toISOString(),
    diario,
    filas: Object.values(resumen).reduce((s, n) => s + n, 0),
    archivos: enStorage.length,
  };
  await subir(`crm/${nombre}/ultimo-ok.json`, Buffer.from(JSON.stringify(resultado)), 'application/json');
  await pingMonitor('');

  return {
    diario,
    kb: Math.round(archivo.length / 1024),
    filas: Object.values(resumen).reduce((s, n) => s + n, 0),
    tablas: Object.keys(resumen).length,
    archivos: enStorage.length,
    archivos_nuevos: nuevos,
    segundos: Math.round((Date.now() - t0) / 1000),
  };
}

/**
 * Monitor externo (opcional, BACKUP_PING_URL, por ejemplo healthchecks.io):
 * se le avisa cada backup bueno y cada falla. Si un día no llega nada, el
 * monitor avisa solo, aunque este servicio o la base estén caídos.
 */
export async function pingMonitor(sufijo) {
  const url = process.env.BACKUP_PING_URL;
  if (!url) return;
  await fetch(`${url.replace(/\/$/, '')}${sufijo}`, { method: 'POST' }).catch((e) => console.warn('[backup] monitor:', e.message));
}

/** Avisa en el CRM de Halyon (campanita y mail del equipo, si está configurado) y al monitor externo. */
export async function avisarFalla(error) {
  await pingMonitor('/fail');
  const ws = process.env.HALYON_WORKSPACE_ID;
  if (!ws) return;
  await supa('/rest/v1/notificaciones', {
    method: 'POST',
    headers: { 'content-type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ workspace_id: ws, tipo: 'backup', titulo: 'Falló el backup diario del CRM', cuerpo: String(error?.message || error).slice(0, 500) }),
  }).catch((e) => console.error('[backup] tampoco se pudo avisar:', e.message));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const r = await backupDiario();
    console.log('[backup] listo', JSON.stringify(r));
  } catch (err) {
    console.error('[backup] falló:', err.message);
    await avisarFalla(err);
    process.exit(1);
  }
}
