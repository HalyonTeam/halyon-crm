// Soporte de Halyon (CV-19): el equipo de plataforma, además del Super Admin.
//
// El Super Admin (por variables: SUPER_ADMIN_EMAILS o SUPER_ADMIN_UID) da o
// saca el rol "Soporte" desde Super Admin → Equipo de Halyon (tabla
// soporte_halyon, migración 0051). La persona soporte entra con su login de
// siempre: la API la reconoce por su mail VERIFICADO o por su uid, igual que
// al Super Admin.
//
// Qué puede: entrar a las empresas como soporte (las mismas reglas del modo
// soporte, services/soporte.js) y escribir como el cliente en las cuentas de
// prueba. Con "Solo demos" (por defecto), únicamente a las empresas demo.
// Qué no: nada de /api/super/* (planes, altas, roles, configuración): esas
// rutas siguen pidiendo el Super Admin (requireSuperAdmin).
//
// Se lee poco (solo en los pedidos de soporte y en el panel) y con un cache
// corto: sacar a alguien lo borra del cache al instante en este servidor, y
// en cualquier otro a los 10 segundos como mucho.
import { esSuperAdmin } from '../config.js';
import { supabase } from '../db.js';

const VIGENCIA_MS = 10_000;
/** "uid|mail" → { valor, vence } */
const _cache = new Map();

/** Olvida lo guardado (al sumar, cambiar o sacar a alguien). */
export function olvidarSoporteHalyon() {
  _cache.clear();
}

/**
 * La fila de soporte de la persona (o null). Por uid o por mail verificado:
 * un mail sin verificar nunca alcanza (cualquiera podría crear una cuenta con
 * un mail ajeno).
 */
export async function soporteDe(u) {
  if (!u?.uid) return null;
  const mail = u.email_verified === true && u.email ? String(u.email).toLowerCase() : null;
  const clave = `${u.uid}|${mail ?? ''}`;
  const guardado = _cache.get(clave);
  if (guardado && guardado.vence > Date.now()) return guardado.valor;
  // Dos consultas con .eq (sin armar filtros con texto de la persona)
  const campos = 'id, email, nombre, firebase_uid, solo_demos';
  const [porUid, porMail] = await Promise.all([
    supabase.from('soporte_halyon').select(campos).eq('firebase_uid', String(u.uid)).limit(1),
    mail ? supabase.from('soporte_halyon').select(campos).eq('email', mail).limit(1) : Promise.resolve({ data: [], error: null }),
  ]);
  // Si no se puede leer, no se abre nada (mejor un reintento que una puerta abierta)
  const error = porUid.error ?? porMail.error;
  if (error) throw new Error(`No se pudo revisar el equipo de soporte: ${error.message}`);
  // Si hubiera dos (uid de una, mail de otra), vale la más restrictiva
  const filas = [...(porUid.data ?? []), ...(porMail.data ?? [])];
  const fila = filas.find((f) => f.solo_demos) ?? filas[0] ?? null;
  // La primera vez que entra con su mail verificado queda guardado su uid
  if (fila && mail && fila.email === mail && !fila.firebase_uid) {
    await supabase.from('soporte_halyon').update({ firebase_uid: u.uid, updated_at: new Date().toISOString() }).eq('id', fila.id).is('firebase_uid', null);
  }
  const valor = fila ? { id: fila.id, email: fila.email, nombre: fila.nombre, soloDemos: fila.solo_demos !== false } : null;
  _cache.set(clave, { valor, vence: Date.now() + VIGENCIA_MS });
  return valor;
}

/**
 * El rol de plataforma de la persona: { rol: 'super' } (todo),
 * { rol: 'soporte', soloDemos } o null (un usuario común).
 */
export async function rolDePlataforma(u) {
  if (!u) return null;
  if (esSuperAdmin(u)) return { rol: 'super', soloDemos: false };
  const s = await soporteDe(u);
  return s ? { rol: 'soporte', soloDemos: s.soloDemos, id: s.id } : null;
}

/** ¿Puede entrar como soporte a esta empresa? (demo = config.demo === true, lo mira la API) */
export function puedeEntrarA(plataforma, empresa) {
  if (!plataforma || !empresa) return false;
  if (plataforma.rol === 'super') return true;
  if (empresa.archivada_at) return false;
  return !plataforma.soloDemos || empresa.demo === true;
}
