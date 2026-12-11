// ─── El perfil de Zernio de cada empresa ─────────────────────────────────────
// Una empresa = un perfil en Zernio, con el nombre de la empresa ("Halyon
// Team"), y adentro todas sus cuentas: WhatsApp (uno o varios), Instagram y
// Facebook. Así Halyon ve un perfil por cliente en el panel de Zernio.
// Antes cada conexión creaba su propio perfil ("Halyon Team · Instagram") y,
// si quedaba uno vacío con ese nombre, Zernio rechazaba la conexión siguiente.
//
// El id se guarda en workspaces.config.zernio_perfil_id. Si falta (empresas de
// antes) se toma el perfil donde está de verdad una de sus cuentas conectadas,
// y recién si no tiene ninguna se crea uno nuevo.
import { supabase } from '../db.js';
import { crearPerfil, listarTodasLasCuentas, moverCuentaAPerfil, obtenerPerfil, renombrarPerfil } from '../lib/zernio.js';
import { guardarConfig } from './config-empresa.js';

/** El nombre del perfil: el nombre comercial de la empresa (o el de la cuenta). */
export const nombreDePerfil = (w) => String(w?.commercial_name || w?.name || 'Empresa').trim().slice(0, 90);

const perfilDeCuenta = (a) => (typeof a?.profileId === 'object' ? a.profileId?._id : a?.profileId) ?? null;
const choqueDeNombre = (err) => err?.status === 409 && (err.code === 'profile_name_conflict' || /already exists/i.test(err.message));

/** Prueba "Nombre", "Nombre (2)", "Nombre (3)"… hasta que Zernio lo acepta (dos empresas pueden llamarse igual). */
async function conNombreLibre(nombre, hacer) {
  for (let n = 1; n <= 9; n++) {
    const intento = n === 1 ? nombre : `${nombre} (${n})`;
    try {
      return await hacer(intento);
    } catch (err) {
      if (!choqueDeNombre(err)) throw err;
    }
  }
  return hacer(`${nombre} (${Date.now().toString(36)})`);
}

async function guardarPerfil(ws, config, perfilId) {
  const { error } = await guardarConfig(ws, config ?? {}, { ...(config ?? {}), zernio_perfil_id: perfilId });
  if (error) throw error;
}

/** El perfil donde están hoy las cuentas conectadas de la empresa (según Zernio, no lo anotado). */
async function perfilDeSusCuentas(ws) {
  const { data: filas } = await supabase
    .from('cuentas_canal')
    .select('proveedor_cuenta_id, estado')
    .eq('workspace_id', ws)
    .eq('proveedor', 'zernio')
    .not('proveedor_cuenta_id', 'is', null)
    .neq('estado', 'desconectada');
  if (!filas?.length) return null;
  const enZernio = new Map((await listarTodasLasCuentas()).map((a) => [a._id, a]));
  const conectadas = [...filas].sort((a, b) => (a.estado === 'conectada' ? -1 : 0) - (b.estado === 'conectada' ? -1 : 0));
  for (const f of conectadas) {
    const p = perfilDeCuenta(enZernio.get(f.proveedor_cuenta_id));
    if (p) return p;
  }
  return null;
}

const enCurso = new Map(); // empresa → promesa: dos "Conectar" a la vez no crean dos perfiles

/**
 * El id del perfil de Zernio de la empresa: el guardado (si sigue existiendo),
 * el de sus cuentas o uno nuevo con su nombre. Lo deja guardado.
 */
export function perfilDeEmpresa(ws) {
  if (!enCurso.has(ws)) {
    const p = buscarOCrear(ws).finally(() => enCurso.delete(ws));
    enCurso.set(ws, p);
  }
  return enCurso.get(ws);
}

async function buscarOCrear(ws) {
  const { data: w, error } = await supabase.from('workspaces').select('id, name, commercial_name, config').eq('id', ws).maybeSingle();
  if (error) throw error;
  if (!w) throw new Error('Empresa no encontrada');
  const guardado = w.config?.zernio_perfil_id ?? null;
  if (guardado && (await obtenerPerfil(guardado))) return guardado;
  const deSusCuentas = await perfilDeSusCuentas(ws);
  if (deSusCuentas) {
    await guardarPerfil(ws, w.config, deSusCuentas);
    // Los perfiles de antes se llamaban "Empresa · WhatsApp": pasa a llamarse como la empresa
    await renombrarPerfilDeEmpresa(ws);
    return deSusCuentas;
  }
  const nuevo = await conNombreLibre(nombreDePerfil(w), (nombre) => crearPerfil({ nombre }));
  if (!nuevo) throw new Error('Zernio no devolvió el perfil');
  await guardarPerfil(ws, w.config, nuevo);
  return nuevo;
}

/**
 * La empresa cambió de nombre: el perfil también. Si otro perfil ya se llama
 * así, queda "Nombre (2)". Nunca frena el cambio de nombre: si Zernio falla,
 * solo queda anotado.
 */
export async function renombrarPerfilDeEmpresa(ws) {
  try {
    const { data: w } = await supabase.from('workspaces').select('name, commercial_name, config').eq('id', ws).maybeSingle();
    const perfil = w?.config?.zernio_perfil_id;
    if (!perfil) return false;
    const actual = await obtenerPerfil(perfil);
    const nombre = nombreDePerfil(w);
    if (!actual || actual.name === nombre) return false;
    await conNombreLibre(nombre, (n) => renombrarPerfil(perfil, n));
    return true;
  } catch (err) {
    console.warn('[zernio] renombrar el perfil de la empresa', ws, err.message);
    return false;
  }
}

/**
 * Lleva una cuenta de Zernio al perfil de la empresa (si estaba en otro).
 * Sigue conectada y con el mismo id. Devuelve el perfil donde quedó.
 */
export async function llevarCuentaAlPerfil(ws, accountId, perfilActual) {
  const perfil = await perfilDeEmpresa(ws);
  if (perfil && perfilActual !== perfil) await moverCuentaAPerfil(accountId, perfil);
  return perfil;
}
