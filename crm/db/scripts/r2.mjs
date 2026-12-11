// Bucket de R2 para los backups (Cloudflare). Usa la API de Cloudflare con
// CLOUDFLARE_ACCOUNT_ID y CLOUDFLARE_API_TOKEN (o R2_BACKUPS_TOKEN); el bucket
// es R2_BACKUPS_BUCKET (o R2_BUCKET, o crm-backups). Todo lo del CRM va bajo crm/.
import { loadRootEnv } from './lib.mjs';

function config() {
  loadRootEnv();
  const cuenta = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.R2_BACKUPS_TOKEN || process.env.CLOUDFLARE_API_TOKEN;
  if (!cuenta || !token) throw new Error('Faltan CLOUDFLARE_ACCOUNT_ID y CLOUDFLARE_API_TOKEN (o R2_BACKUPS_TOKEN)');
  const bucket = process.env.R2_BACKUPS_BUCKET || process.env.R2_BUCKET || 'crm-backups';
  return { base: `https://api.cloudflare.com/client/v4/accounts/${cuenta}/r2/buckets/${bucket}/objects`, h: { Authorization: `Bearer ${token}` }, bucket };
}

async function pedir(url, init, intentos = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, init);
      if ((r.status === 429 || r.status >= 500) && i < intentos) {
        await new Promise((ok) => setTimeout(ok, 1000 * i));
        continue;
      }
      return r;
    } catch (e) {
      if (i >= intentos) throw e;
      await new Promise((ok) => setTimeout(ok, 1000 * i));
    }
  }
}

export async function subir(clave, cuerpo, tipo = 'application/octet-stream') {
  const { base, h } = config();
  const r = await pedir(`${base}/${encodeURIComponent(clave)}`, { method: 'PUT', headers: { ...h, 'content-type': tipo }, body: cuerpo });
  if (!r.ok) throw new Error(`R2 no aceptó ${clave}: ${r.status} ${(await r.text()).slice(0, 200)}`);
}

export async function bajar(clave) {
  const { base, h } = config();
  const r = await pedir(`${base}/${encodeURIComponent(clave)}`, { headers: h });
  if (!r.ok) throw new Error(`No se pudo bajar ${clave} de R2: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

export async function borrar(clave) {
  const { base, h } = config();
  const r = await pedir(`${base}/${encodeURIComponent(clave)}`, { method: 'DELETE', headers: h });
  if (!r.ok && r.status !== 404) throw new Error(`No se pudo borrar ${clave}: ${r.status}`);
}

/** Lista las claves con ese prefijo (con tamaño y fecha). */
export async function listar(prefijo) {
  const { base, h } = config();
  const todas = [];
  let cursor = '';
  do {
    const r = await pedir(`${base}?prefix=${encodeURIComponent(prefijo)}&per_page=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { headers: h });
    const j = await r.json();
    if (!j.success) throw new Error(`R2 no listó ${prefijo}: ${JSON.stringify(j.errors)}`);
    todas.push(...(j.result ?? []).map((o) => ({ clave: o.key, tamano: Number(o.size), fecha: o.last_modified })));
    cursor = j.result_info?.is_truncated ? j.result_info.cursor : '';
  } while (cursor);
  return todas;
}
