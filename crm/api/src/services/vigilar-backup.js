// Vigila el backup diario desde otro proceso (SA-12). El servicio de backup
// deja en R2 una marca con la fecha del último backup bueno
// (crm/<nombre>/ultimo-ok.json). Si pasan más de 26 horas sin marca nueva (el
// backup falló, se apagó o la base no respondía), se avisa al Super Admin por
// mail directo, sin pasar por la base (que puede ser la que está caída).
//
// Necesita, en la API, un token de R2 que pueda LEER el bucket de backups:
// R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ENDPOINT (y R2_BUCKET,
// BACKUP_NOMBRE). Sin eso no vigila (queda anotado en el arranque).
import { createHash, createHmac } from 'node:crypto';
import { SUPER_ADMIN_EMAILS } from '../config.js';
import { sendEmail } from '../lib/email.js';
import { armarMail } from '../lib/mail-plantillas.js';
import { avisarAlSuperAdmin } from './notificaciones.js';

const HORAS_MAX = 26;

/** GET firmado a R2 (API compatible con S3). */
async function leerDeR2(clave) {
  const { R2_ACCESS_KEY_ID: id, R2_SECRET_ACCESS_KEY: secreto, R2_ENDPOINT: base, R2_BUCKET: bucket = 'halyon-backups' } = process.env;
  const url = new URL(`${base.replace(/\/$/, '')}/${bucket}/${clave.split('/').map(encodeURIComponent).join('/')}`);
  const ahora = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const dia = ahora.slice(0, 8);
  const vacio = createHash('sha256').update('').digest('hex');
  const h = { host: url.host, 'x-amz-content-sha256': vacio, 'x-amz-date': ahora };
  const nombres = Object.keys(h).sort();
  const canonico = ['GET', url.pathname, '', nombres.map((n) => `${n}:${h[n]}\n`).join(''), nombres.join(';'), vacio].join('\n');
  const alcance = `${dia}/auto/s3/aws4_request`;
  const firmar = (k, d) => createHmac('sha256', k).update(d).digest();
  const clave4 = firmar(firmar(firmar(firmar(`AWS4${secreto}`, dia), 'auto'), 's3'), 'aws4_request');
  const firma = createHmac('sha256', clave4).update(['AWS4-HMAC-SHA256', ahora, alcance, createHash('sha256').update(canonico).digest('hex')].join('\n')).digest('hex');
  const r = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { 'x-amz-content-sha256': vacio, 'x-amz-date': ahora, authorization: `AWS4-HMAC-SHA256 Credential=${id}/${alcance}, SignedHeaders=${nombres.join(';')}, Signature=${firma}` } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`R2 ${r.status}`);
  return r.json();
}

/**
 * Estado del backup: 'al_dia', 'atrasado' (más de 26 h), 'sin_marca' o
 * 'no_se_pudo_leer'. `leer` se puede reemplazar en las pruebas.
 */
export async function estadoDelBackup({ ahora = new Date(), leer = () => leerDeR2(`crm/${process.env.BACKUP_NOMBRE || 'produccion'}/ultimo-ok.json`) } = {}) {
  let marca;
  try {
    marca = await leer();
  } catch (err) {
    return { estado: 'no_se_pudo_leer', detalle: err.message };
  }
  if (!marca?.fecha) return { estado: 'sin_marca' };
  const horas = (ahora.getTime() - new Date(marca.fecha).getTime()) / 3_600_000;
  return { estado: horas > HORAS_MAX ? 'atrasado' : 'al_dia', horas: Math.round(horas), ultimo: marca.fecha };
}

let avisadoEl = null;

/** Revisa y, si hace falta, avisa (una vez por día). */
export async function vigilarBackup({ ahora = new Date(), leer, mandar = sendEmail, avisarCRM = avisarAlSuperAdmin } = {}) {
  const e = await estadoDelBackup({ ahora, ...(leer ? { leer } : {}) });
  if (e.estado === 'al_dia') return e;
  const hoy = ahora.toISOString().slice(0, 10);
  if (avisadoEl === hoy) return e;
  avisadoEl = hoy;
  const texto =
    e.estado === 'atrasado'
      ? `El último backup del CRM es de hace ${e.horas} horas (${e.ultimo}). Revisá el servicio de copias diarias (backup).`
      : e.estado === 'sin_marca'
        ? 'No encontramos la marca del último backup del CRM en R2. Revisá el servicio de copias diarias (backup).'
        : `No pudimos revisar el backup del CRM (${e.detalle}). Revisá el servicio crm-backup y el acceso a R2.`;
  // Mail directo (no depende de la base); después, el aviso en el CRM si la base anda
  const mail = armarMail('aviso', { titulo: 'Revisá el backup del CRM', cuerpo: texto, importante: true });
  for (const to of SUPER_ADMIN_EMAILS) await mandar({ to, ...mail, sistema: true, plantilla: 'aviso', prioridad: 'importante' }).catch(() => {});
  await avisarCRM({ tipo: 'backup', titulo: 'Revisá el backup del CRM', cuerpo: texto, link: '/super/sistema', mail: false }).catch(() => {});
  return e;
}

/** Al arrancar la API: revisa cada 6 horas (si tiene acceso de lectura a R2). */
export function empezarVigilanciaBackup(cadaMs = 6 * 3_600_000) {
  if (!process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY || !process.env.R2_ENDPOINT) {
    console.log('[backup] vigilancia apagada: faltan R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY y R2_ENDPOINT');
    return null;
  }
  const vuelta = () => vigilarBackup().catch((e) => console.error('[backup] vigilancia:', e.message));
  setTimeout(vuelta, 60_000);
  return setInterval(vuelta, cadaMs);
}

export function _olvidarAviso() {
  avisadoEl = null;
}
