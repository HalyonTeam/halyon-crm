// 15/10 (Maxi): al día siguiente del alta, Maxi le escribe al dueño de cada
// empresa nueva para saber cómo le fue. Si todavía no conectó ningún canal, le
// ofrece una mano con eso. Sale una sola vez por empresa, a las 24 h del alta.
//
// Solo a las altas de entre 24 h y 72 h: así, al publicar esto, las empresas
// viejas no lo reciben todas de golpe. No va a las demos, a la empresa de
// Halyon ni a las altas que esperan que Halyon las habilite.
import { supabase } from '../db.js';
import { APP_URL, MARCA, SUPER_ADMIN_EMAILS } from '../config.js';
import { mandarPlantilla } from '../lib/email.js';
import { guardarConfig } from './config-empresa.js';
import { cuentasPorTipo, esEmpresaDelDueno } from './planes.js';

const HORA = 3_600_000;
export const SEGUIMIENTO_DESDE_H = 24;
export const SEGUIMIENTO_HASTA_H = 72;

/** Los mails de Halyon (Super Admin, el de la firma o el dominio de la empresa) no reciben el seguimiento. */
function esDeHalyon(mail) {
  const m = String(mail ?? '').trim().toLowerCase();
  if (!m) return true;
  if (SUPER_ADMIN_EMAILS.includes(m)) return true;
  if (m === MARCA.firma.mail || m === MARCA.soporte) return true;
  return m.endsWith(`@${MARCA.dominio}`);
}

async function duenosConMail(ws) {
  const { data } = await supabase.from('team_members').select('name, email').eq('workspace_id', ws).eq('role', 'owner').eq('status', 'activo').is('deleted_at', null);
  return (data ?? []).filter((d) => !esDeHalyon(d.email));
}

/**
 * Pasada periódica: manda el seguimiento a las empresas que cumplieron 24 h.
 * Devuelve cuántas empresas lo recibieron.
 */
export async function revisarSeguimientos(ahora = new Date(), { solo = null } = {}) {
  const desde = new Date(ahora.getTime() - SEGUIMIENTO_HASTA_H * HORA).toISOString();
  const hasta = new Date(ahora.getTime() - SEGUIMIENTO_DESDE_H * HORA).toISOString();
  let q = supabase
    .from('workspaces')
    .select('id, name, commercial_name, config')
    .gte('created_at', desde)
    .lte('created_at', hasta)
    .is('config->seguimiento->>enviado_at', null)
    .is('archivada_at', null)
    .is('deleted_at', null);
  // solo: para las pruebas (no tocan las demás empresas de la base de desarrollo)
  if (solo) q = q.in('id', solo);
  const { data, error } = await q;
  if (error) throw error;
  let enviados = 0;
  for (const w of data ?? []) {
    const c = w.config ?? {};
    if (c.demo || esEmpresaDelDueno(c)) continue;
    // CV-78: un alta que espera que Halyon la habilite todavía no entró
    if (c.alta?.estado === 'esperando') continue;
    // Auditoría 08/12/2026: si el mail del alta no se confirmó, no se le escribe (como la bienvenida, CV-108)
    if (c.registro?.bienvenida === 'al_confirmar') continue;
    const duenos = await duenosConMail(w.id);
    if (!duenos.length) continue;
    const conectado = Object.values(await cuentasPorTipo(w.id)).some((n) => n > 0);
    // Se marca antes de mandar: si la pasada se corta a la mitad, no sale dos veces
    const { error: eg } = await guardarConfig(w.id, c, { ...c, seguimiento: { enviado_at: ahora.toISOString(), conectado } });
    if (eg) {
      console.warn('[seguimiento] no se pudo marcar', w.id, eg.message);
      continue;
    }
    const link = conectado ? `${APP_URL}/crm/hoy` : `${APP_URL}/crm/ajustes?seccion=canales`;
    const negocio = w.commercial_name || w.name;
    for (const d of duenos) {
      const r = await mandarPlantilla('seguimiento', { nombre: d.name, negocio, conectado, link }, { to: d.email });
      if (!r.ok) console.warn('[seguimiento] no salió el mail', w.id, r.error);
    }
    enviados++;
  }
  return { enviados };
}

/** Al arrancar la API: revisa los seguimientos cada hora. */
export function empezarSeguimientos(cadaMs = HORA) {
  const pasada = () => revisarSeguimientos().catch((e) => console.error('[seguimiento]', e.message));
  pasada();
  return setInterval(pasada, cadaMs).unref();
}
