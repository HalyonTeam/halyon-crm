// Corre el backup todos los días a la hora de BACKUP_HORA (hora de Argentina,
// por defecto 03:30). Si falla, reintenta a la hora siguiente (hasta 3 veces).
import { avisarFalla, backupDiario } from './diario.mjs';

const [hh, mm] = (process.env.BACKUP_HORA || '03:30').split(':').map(Number);
const OFFSET_H = 3;

function proxima(desde = new Date()) {
  const p = new Date(desde);
  p.setUTCHours(hh + OFFSET_H, mm, 0, 0);
  if (p <= desde) p.setUTCDate(p.getUTCDate() + 1);
  return p;
}

async function correr(intento = 1) {
  try {
    const r = await backupDiario();
    console.log(new Date().toISOString(), '[backup] listo', JSON.stringify(r));
  } catch (err) {
    console.error(new Date().toISOString(), `[backup] falló (intento ${intento}):`, err.message);
    if (intento < 3) return setTimeout(() => correr(intento + 1), 60 * 60_000);
    await avisarFalla(err);
  }
}

function programar() {
  const cuando = proxima();
  console.log(`[backup] próximo: ${cuando.toISOString()}`);
  setTimeout(async () => {
    await correr();
    programar();
  }, cuando.getTime() - Date.now());
}

if (process.env.BACKUP_AL_ARRANCAR === '1') await correr();
programar();
