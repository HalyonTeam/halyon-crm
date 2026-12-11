// R2 por su API compatible con S3, firmada a mano (sin dependencias).
// Usa un token que solo puede leer y escribir el bucket de backups:
// R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ENDPOINT y R2_BUCKET.
import { createHash, createHmac } from 'node:crypto';

const sha256 = (d) => createHash('sha256').update(d).digest('hex');
const hmac = (k, d, enc) => createHmac('sha256', k).update(d).digest(enc);
// Codificación de S3: todo menos A-Z a-z 0-9 - _ . ~
const cod = (t) => encodeURIComponent(t).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function config() {
  const { R2_ACCESS_KEY_ID: id, R2_SECRET_ACCESS_KEY: secreto, R2_ENDPOINT: base, R2_BUCKET: bucket = 'crm-backups' } = process.env;
  if (!id || !secreto || !base) throw new Error('Faltan R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY y R2_ENDPOINT');
  return { id, secreto, base: base.replace(/\/$/, ''), bucket };
}

async function pedir(method, clave = '', { query = {}, cuerpo = Buffer.alloc(0), tipo = null } = {}) {
  const { id, secreto, base, bucket } = config();
  const url = new URL(`${base}/${bucket}${clave ? `/${clave.split('/').map(cod).join('/')}` : ''}`);
  const qs = Object.keys(query)
    .sort()
    .map((k) => `${cod(k)}=${cod(query[k])}`)
    .join('&');
  const ahora = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const dia = ahora.slice(0, 8);
  const hashCuerpo = sha256(cuerpo);
  const encabezados = { host: url.host, 'x-amz-content-sha256': hashCuerpo, 'x-amz-date': ahora, ...(tipo ? { 'content-type': tipo } : {}) };
  const nombres = Object.keys(encabezados).sort();
  const canonico = [method, url.pathname, qs, nombres.map((h) => `${h}:${encabezados[h]}\n`).join(''), nombres.join(';'), hashCuerpo].join('\n');
  const alcance = `${dia}/auto/s3/aws4_request`;
  const aFirmar = ['AWS4-HMAC-SHA256', ahora, alcance, sha256(canonico)].join('\n');
  const clave4 = hmac(hmac(hmac(hmac(`AWS4${secreto}`, dia), 'auto'), 's3'), 'aws4_request');
  encabezados.authorization = `AWS4-HMAC-SHA256 Credential=${id}/${alcance}, SignedHeaders=${nombres.join(';')}, Signature=${hmac(clave4, aFirmar, 'hex')}`;
  delete encabezados.host;
  for (let intento = 1; ; intento++) {
    const r = await fetch(`${url.origin}${url.pathname}${qs ? `?${qs}` : ''}`, { method, headers: encabezados, body: cuerpo.length ? cuerpo : undefined }).catch((e) => ({ ok: false, status: 0, text: async () => e.message }));
    if (r.ok || r.status === 404 || intento >= 4 || (r.status && r.status < 500 && r.status !== 429)) return r;
    await new Promise((ok) => setTimeout(ok, 1000 * intento));
  }
}

async function exigir(r, que) {
  if (r.ok) return r;
  throw new Error(`R2 ${que}: ${r.status} ${(await r.text()).slice(0, 200)}`);
}

export async function subir(clave, cuerpo, tipo = 'application/octet-stream') {
  await exigir(await pedir('PUT', clave, { cuerpo: Buffer.from(cuerpo), tipo }), `subir ${clave}`);
}

export async function bajar(clave) {
  const r = await exigir(await pedir('GET', clave), `bajar ${clave}`);
  return Buffer.from(await r.arrayBuffer());
}

export async function borrar(clave) {
  await exigir(await pedir('DELETE', clave), `borrar ${clave}`);
}

/** Todas las claves bajo un prefijo. */
export async function listar(prefijo) {
  const claves = [];
  let sigue = null;
  do {
    const query = { 'list-type': '2', prefix: prefijo, ...(sigue ? { 'continuation-token': sigue } : {}) };
    const xml = await (await exigir(await pedir('GET', '', { query }), `listar ${prefijo}`)).text();
    for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) claves.push(m[1].replace(/&amp;/g, '&'));
    sigue = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1] : null;
  } while (sigue);
  return claves;
}
