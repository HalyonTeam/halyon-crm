// Cifra las claves guardadas en texto (Riesgo 1 de la auditoría del 05/10):
// los tokens de Google Calendar y las contraseñas de las casillas de mail.
// Usa CLAVE_CIFRADO (y CLAVE_CIFRADO_ANTERIOR para rotar) como la API.
//
//   node --env-file-if-exists=.env scripts/cifrar-claves.mjs --ver   → solo cuenta (no cambia nada)
//   node --env-file-if-exists=.env scripts/cifrar-claves.mjs         → cifra lo que está en texto
//                                                                      (y lo cifrado con la anterior, con la nueva)
//   … --empresa=<id>                                                   → solo las de esa empresa
//
// Habla con la base de SUPABASE_URL (la de la API): corrélo donde corre la
// API (o con sus variables). Nunca muestra los secretos. Se puede correr las
// veces que haga falta: lo ya cifrado con la clave actual queda igual. No hace
// falta correrlo: la API también cifra cada clave vieja la próxima vez que la usa.
import { createClient } from '@supabase/supabase-js';
import { cifradoListo, cifrar, descifrar, ErrorCifrado, estaCifrado, PREFIJO } from '../src/lib/cifrado.js';

const soloVer = process.argv.includes('--ver');
// --empresa=<id>: solo las de esa empresa (para probar con una antes de hacer todas)
const empresa = process.argv.find((a) => a.startsWith('--empresa='))?.slice('--empresa='.length) ?? null;
if (empresa && !/^[0-9a-f-]{36}$/i.test(empresa)) {
  console.error('--empresa tiene que ser el id de una empresa');
  process.exit(1);
}
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
  console.error('Faltan SUPABASE_URL y SUPABASE_SERVICE_KEY (las de la API).');
  process.exit(1);
}
if (!soloVer && !cifradoListo()) {
  console.error('Falta CLAVE_CIFRADO (32 bytes en base64: openssl rand -base64 32). Con --ver solo se cuenta.');
  process.exit(1);
}
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
console.log(`Base: ${new URL(process.env.SUPABASE_URL).host}${soloVer ? ' (solo mirar)' : ''}`);

/** Qué campos son secretos en cada fila: [lugar, nombre] con lugar 'fila' (api_key) o 'config'. */
const CAMPOS = {
  google: [['fila', 'api_key'], ['config', 'access_token'], ['config', 'refresh_token']],
  'email-imap': [['fila', 'api_key']],
};

let consulta = db.from('integrations').select('id, provider, api_key, config, updated_at').in('provider', Object.keys(CAMPOS));
if (empresa) consulta = consulta.eq('workspace_id', empresa);
const { data: filas, error } = await consulta;
if (error) {
  console.error('No se pudieron leer las integraciones:', error.message);
  process.exit(1);
}

const cuenta = { filas: filas.length, en_texto: 0, cifradas: 0, con_otra_clave: 0, no_se_leen: 0, cambiadas: 0, fallaron: 0 };
// ¿Está cifrado con la clave actual? (si lo abre la anterior, hay que recifrarlo)
const conLaActual = (v) => {
  const anterior = process.env.CLAVE_CIFRADO_ANTERIOR;
  if (!anterior) return true;
  delete process.env.CLAVE_CIFRADO_ANTERIOR;
  try {
    descifrar(v);
    return true;
  } catch {
    return false;
  } finally {
    process.env.CLAVE_CIFRADO_ANTERIOR = anterior;
  }
};

for (const f of filas) {
  const nueva = { api_key: f.api_key, config: { ...(f.config ?? {}) } };
  let cambia = false;
  let ilegible = false;
  for (const [lugar, campo] of CAMPOS[f.provider]) {
    const obj = lugar === 'fila' ? nueva : nueva.config;
    const v = obj[campo];
    if (typeof v !== 'string' || !v) continue;
    if (!estaCifrado(v)) {
      cuenta.en_texto++;
      obj[campo] = cifrar(v);
      cambia = true;
      continue;
    }
    cuenta.cifradas++;
    if (!cifradoListo()) continue; // con --ver y sin clave, solo se cuenta
    try {
      const claro = descifrar(v);
      if (!conLaActual(v)) {
        cuenta.con_otra_clave++;
        obj[campo] = cifrar(claro);
        cambia = true;
      }
    } catch (err) {
      if (!(err instanceof ErrorCifrado)) throw err;
      cuenta.no_se_leen++;
      ilegible = true;
    }
  }
  if (ilegible) console.warn(`  ${f.provider} ${f.id}: cifrada con una clave que no está cargada (no se toca)`);
  if (!cambia || soloVer || ilegible) continue;
  const { data: hecho, error: e2 } = await db.from('integrations').update(nueva).eq('id', f.id).eq('updated_at', f.updated_at).select('id').maybeSingle();
  if (e2 || !hecho) {
    cuenta.fallaron++;
    console.warn(`  ${f.provider} ${f.id}: no se pudo guardar${e2 ? ` (${e2.message})` : ' (cambió mientras tanto: correlo de nuevo)'}`);
  } else cuenta.cambiadas++;
}

console.log(`Integraciones de Google y casillas: ${cuenta.filas}`);
console.log(`  Claves en texto: ${cuenta.en_texto}${soloVer ? '' : ` → cifradas (${PREFIJO})`}`);
console.log(`  Claves ya cifradas: ${cuenta.cifradas}${cuenta.con_otra_clave ? ` (${cuenta.con_otra_clave} con la clave anterior${soloVer ? '' : ', recifradas'})` : ''}`);
if (cuenta.no_se_leen) console.log(`  Cifradas con una clave que no está cargada: ${cuenta.no_se_leen}`);
if (!soloVer) console.log(`  Filas guardadas: ${cuenta.cambiadas}${cuenta.fallaron ? ` · no se pudieron guardar: ${cuenta.fallaron}` : ''}`);
process.exit(cuenta.fallaron ? 1 : 0);
