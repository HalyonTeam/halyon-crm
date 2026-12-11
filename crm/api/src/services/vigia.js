// Vigía de la API (pedido de Maxi, 08/10): detecta intentos de abuso y le
// avisa SOLO al Super Admin, con un aviso agrupado por cuenta (no uno por pedido).
//
// Qué mira (siempre después de que la API respondió; no frena nada por sí solo):
//   empresa_ajena   pidió una empresa que no es suya (encabezado X-Halyon-Empresa)
//   super_admin     quiso usar Super Admin o el panel de soporte sin serlo
//   soporte         quiso entrar a una empresa como soporte sin ser del equipo
//   sin_permiso     insiste con lo que su rol no permite
//   id_ajeno        pide registros que no existen en su empresa (ids de otra o inventados)
//   rafaga          el limitador general le frenó pedidos (demasiados seguidos)
//   borrado_masivo  borró o archivó muchas cosas seguidas (no se frena: se avisa)
//
// Qué guarda: solo metadatos (uid, mail, empresa, IP, método, el patrón de la
// ruta, código, cuántas veces y cuándo). Nunca cuerpos, encabezados, tokens,
// ids pedidos ni contenido de los clientes. Lo de acceso (empresa ajena, Super
// Admin, soporte) se anota desde el primer intento; lo demás, recién cuando
// pasa su umbral (así el uso normal no deja rastro).
//
// Memoria acotada: los contadores y lo que espera guardarse tienen tope; se
// guarda en la base cada 15 s (seguridad_registrar, una fila por día y
// tipo + cuenta + ruta + código) y lo de más de 90 días se borra solo.
import { createHash } from 'node:crypto';
import { esSuperAdmin } from '../config.js';
import { supabase } from '../db.js';
import { ipDe } from '../lib/ip.js';

const num = (nombre, defecto) => {
  const n = Number(process.env[nombre]);
  return Number.isFinite(n) && n > 0 ? n : defecto;
};

/** Umbrales (se leen cada vez: se pueden cambiar por variable de entorno). */
export function umbrales() {
  return {
    ventanaMs: num('SEGURIDAD_VENTANA_MIN', 10) * 60_000,
    ajeno: num('SEGURIDAD_UMBRAL_AJENO', 3),
    permisos: num('SEGURIDAD_UMBRAL_PERMISOS', 10),
    ids: num('SEGURIDAD_UMBRAL_IDS', 20),
    rafaga: num('SEGURIDAD_UMBRAL_RAFAGA', 20),
    borrados: num('SEGURIDAD_UMBRAL_BORRADOS', 30),
    avisoCadaMs: num('SEGURIDAD_AVISO_CADA_MIN', 60) * 60_000,
    mailsPorDia: num('SEGURIDAD_MAILS_POR_DIA', 10),
    retencionDias: num('SEGURIDAD_RETENCION_DIAS', 90),
    // Rechazos seguidos con menos de esto entre uno y otro cuentan como un solo intento (la app pide varias cosas a la vez)
    episodioMs: num('SEGURIDAD_EPISODIO_SEG', 5) * 1000,
  };
}

/** SEGURIDAD_VIGIA=off apaga el registro y los avisos (el limitador general sigue). */
export const vigiaPrendida = () => process.env.SEGURIDAD_VIGIA !== 'off';

/**
 * Cada tipo: cómo se mide para el aviso, si se anota desde el primero y si
 * el pedido fue rechazado. "episodios" = pedidos rechazados separados por más
 * de 5 s: la app manda varios pedidos a la vez, y una empresa elegida que ya
 * no es suya (la sacaron del equipo) da una tanda de rechazos de una sola vez,
 * que cuenta como un intento.
 */
export const TIPOS = {
  empresa_ajena: { medida: 'episodios', umbral: (u) => u.ajeno, desdeElPrimero: true, altaConfianza: true, texto: 'pidió datos de una empresa que no es suya' },
  super_admin: { medida: 'episodios', umbral: (u) => u.ajeno, desdeElPrimero: true, altaConfianza: true, texto: 'quiso usar Super Admin o el panel de soporte' },
  soporte: { medida: 'episodios', umbral: (u) => u.ajeno, desdeElPrimero: true, altaConfianza: true, texto: 'quiso entrar a una empresa como soporte' },
  sin_permiso: { medida: 'episodios', umbral: (u) => u.permisos, desdeElPrimero: false, texto: 'insistió con algo que su rol no permite' },
  id_ajeno: { medida: 'ids', umbral: (u) => u.ids, desdeElPrimero: false, texto: 'pidió registros que no existen en su empresa (ids de otra empresa o inventados)' },
  rafaga: { medida: 'veces', umbral: (u) => u.rafaga, desdeElPrimero: false, texto: 'hizo demasiados pedidos seguidos y el límite los frenó' },
  borrado_masivo: { medida: 'veces', umbral: (u) => u.borrados, desdeElPrimero: false, noRechazado: true, altaConfianza: true, texto: 'borró o archivó muchas cosas seguidas' },
};

const MAX_CONTADORES = 5_000;
const MAX_PENDIENTES = 2_000;
const MAX_IDS = 64;

const contadores = new Map(); // `${tipo}|${actor}` → contador de la ventana
const pendientes = new Map(); // clave de la fila del día → fila agregada para guardar
const avisados = new Map(); // actor → último aviso (ms)
let mailsHoy = { dia: '', n: 0 };
let descartados = 0;
let ultimaLimpieza = 0;

const actorDe = ({ uid, ip }) => (uid ? `u:${uid}` : `ip:${ip || 'desconocida'}`);
const huella = (t) => createHash('sha256').update(t).digest('hex').slice(0, 32);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * La ruta sin datos: el patrón si se conoce (/api/contacts/:id); si no, el
 * camino con los ids y códigos largos tapados, sin la consulta y corto.
 */
export function rutaSegura(patron, camino = '') {
  if (patron) return String(patron).slice(0, 120);
  return String(camino || '')
    .split('?')[0]
    .split('/')
    .map((p) => (/^[0-9a-f-]{8,}$/i.test(p) || /[A-Za-z0-9_-]{16,}/.test(p) || /^\d+$/.test(p) ? ':id' : p.slice(0, 40)))
    .join('/')
    .slice(0, 120);
}

/** Si la persona es del equipo de la plataforma (Super Admin o soporte): no se vigila. */
export const esPlataforma = (u) => !!u && (u.soporte === true || !!u.plataforma || esSuperAdmin(u));

/**
 * Anota un intento. `actor`: { uid, email, workspaceId } (sin uid, se cuenta
 * por IP). `idPedido`: para id_ajeno, el id que no existía (solo se cuenta,
 * no se guarda). Devuelve true si quedó anotado en memoria.
 */
export function registrarIntento({ tipo, req = null, actor = {}, ruta, metodo, codigo = null, empresaPedida = null, idPedido = null, ahora = Date.now() }) {
  if (!vigiaPrendida() || !TIPOS[tipo]) return false;
  const def = TIPOS[tipo];
  const u = umbrales();
  const ip = actor.ip ?? (req ? ipDe(req) : null);
  const quien = { uid: actor.uid ?? null, email: actor.email ? String(actor.email).toLowerCase().slice(0, 200) : null, workspaceId: UUID.test(actor.workspaceId ?? '') ? actor.workspaceId : null, ip };
  const clave = `${tipo}|${actorDe(quien)}`;
  let c = contadores.get(clave);
  if (c && ahora - c.desde > u.ventanaMs) {
    contadores.delete(clave);
    c = null;
  }
  if (!c) {
    if (contadores.size >= MAX_CONTADORES) limpiarContadores(ahora, u.ventanaMs);
    if (contadores.size >= MAX_CONTADORES) {
      descartados++;
      return false;
    }
    c = { tipo, actor: actorDe(quien), ...quien, desde: ahora, ultima: ahora, veces: 0, rechazados: 0, episodios: 0, ids: new Set(), rutas: new Set(), empresas: new Set(), anotadoEnBase: def.desdeElPrimero, avisado: false };
    contadores.set(clave, c);
  }
  // Un intento nuevo si pasó más de un rato desde el anterior (una tanda de pedidos a la vez es uno solo)
  if (c.veces === 0 || ahora - c.ultima > u.episodioMs) c.episodios++;
  c.veces++;
  if (!def.noRechazado) c.rechazados++;
  c.ultima = ahora;
  if (quien.email) c.email = quien.email;
  if (quien.workspaceId) c.workspaceId = quien.workspaceId;
  if (quien.ip) c.ip = quien.ip;
  if (idPedido && c.ids.size < MAX_IDS) c.ids.add(huella(String(idPedido)));
  const r = rutaSegura(ruta);
  if (c.rutas.size < 5) c.rutas.add(`${metodo} ${r}`);
  if (empresaPedida && UUID.test(empresaPedida) && c.empresas.size < 5) c.empresas.add(empresaPedida);

  // A la base: lo de acceso desde el primero; lo demás desde que pasa el umbral (con lo acumulado)
  const supera = medida(c) >= def.umbral(u);
  if (c.anotadoEnBase || supera) {
    const sumar = c.anotadoEnBase ? 1 : c.veces;
    const sumarRechazados = def.noRechazado ? 0 : sumar;
    c.anotadoEnBase = true;
    anotarFila({ tipo, ...quien, email: c.email, workspaceId: c.workspaceId, metodo, ruta: r, codigo, empresaPedida: UUID.test(empresaPedida ?? '') ? empresaPedida : null, veces: sumar, rechazados: sumarRechazados, desde: sumar > 1 ? c.desde : ahora, ahora });
  }
  return true;
}

function medida(c) {
  const def = TIPOS[c.tipo];
  if (def.medida === 'episodios') return c.episodios;
  if (def.medida === 'ids') return c.ids.size;
  return c.veces;
}

function anotarFila({ tipo, uid, email, workspaceId, ip, metodo, ruta, codigo, empresaPedida, veces, rechazados, desde, ahora }) {
  const dia = new Date(ahora).toISOString().slice(0, 10);
  const clave = huella(`${dia}|${tipo}|${uid ? `u:${uid}` : `ip:${ip}`}|${metodo}|${ruta}|${codigo ?? ''}|${empresaPedida ?? ''}`);
  const f = pendientes.get(clave);
  if (f) {
    f.veces += veces;
    f.rechazados += rechazados;
    f.ultima_at = new Date(ahora).toISOString();
    return;
  }
  if (pendientes.size >= MAX_PENDIENTES) {
    descartados++;
    return;
  }
  pendientes.set(clave, {
    clave,
    tipo,
    uid: uid ?? null,
    email: email ?? null,
    workspace_id: workspaceId ?? null,
    empresa_pedida: empresaPedida ?? null,
    ip: ip ? String(ip).slice(0, 64) : null,
    metodo: metodo ? String(metodo).slice(0, 10) : null,
    ruta,
    codigo: Number.isInteger(codigo) ? codigo : null,
    veces,
    rechazados,
    primera_at: new Date(desde).toISOString(),
    ultima_at: new Date(ahora).toISOString(),
  });
}

function limpiarContadores(ahora, ventanaMs) {
  for (const [k, c] of contadores) if (ahora - c.desde > ventanaMs) contadores.delete(k);
}

/** Qué contadores pasaron su umbral y todavía no se avisaron, agrupados por cuenta (o IP). */
export function paraAvisar(ahora = Date.now()) {
  const u = umbrales();
  const porActor = new Map();
  for (const c of contadores.values()) {
    if (c.avisado || ahora - c.desde > u.ventanaMs) continue;
    if (medida(c) < TIPOS[c.tipo].umbral(u)) continue;
    const ultimo = avisados.get(c.actor) ?? 0;
    if (ahora - ultimo < u.avisoCadaMs) continue;
    if (!porActor.has(c.actor)) porActor.set(c.actor, []);
    porActor.get(c.actor).push(c);
  }
  return [...porActor.values()];
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** El texto del aviso de una cuenta (o IP): quién, qué, cuántas veces y si se rechazó. */
export function textoDelAviso(grupo, { empresa = null, ventanaMin = umbrales().ventanaMs / 60_000 } = {}) {
  const c0 = grupo[0];
  const quien = c0.email || (c0.uid ? `la cuenta ${c0.uid}` : `la IP ${c0.ip}`);
  const lineas = grupo.map((c) => {
    const def = TIPOS[c.tipo];
    const cuanto = def.medida === 'ids' ? `${plural(c.ids.size, 'id distinto', 'ids distintos')} (${plural(c.veces, 'pedido', 'pedidos')})` : plural(c.veces, 'vez', 'veces');
    const resultado = def.noRechazado ? 'No se frenó: revisá si era algo que quería hacer.' : c.rechazados === c.veces ? `${c.veces === 1 ? 'Fue rechazado' : `Los ${c.veces} fueron rechazados`}.` : `${c.rechazados} de ${c.veces} fueron rechazados.`;
    return `• ${def.texto[0].toUpperCase()}${def.texto.slice(1)}: ${cuanto} en ${ventanaMin} minutos. ${resultado}`;
  });
  const deDonde = [empresa ? `Su empresa: ${empresa}.` : null, c0.ip ? `IP: ${c0.ip}.` : null].filter(Boolean).join(' ');
  return {
    titulo: `Intentos sospechosos: ${quien}`,
    cuerpo: `${lineas.join('\n')}${deDonde ? `\n${deDonde}` : ''}\nNo se suspendió nada: revisalo en Super Admin → Sistema → Intentos.`,
  };
}

/**
 * Guarda lo pendiente, avisa lo que pasó su umbral y borra lo viejo. La API
 * lo corre cada 15 s; las pruebas, a mano. `avisar` reemplaza al aviso real en las pruebas.
 */
export async function vaciarIntentos({ ahora = Date.now(), avisar = null } = {}) {
  if (enCurso.size) await Promise.allSettled([...enCurso]);
  const filas = [...pendientes.values()];
  pendientes.clear();
  if (filas.length) {
    const { error } = await supabase.rpc('seguridad_registrar', { filas });
    if (error) console.warn('[vigía] no se pudieron guardar los intentos:', error.message);
  }
  if (descartados) {
    console.warn(`[vigía] ${descartados} intentos no se anotaron (tope de memoria)`);
    descartados = 0;
  }
  const grupos = paraAvisar(ahora);
  const hechos = [];
  for (const grupo of grupos) {
    for (const c of grupo) c.avisado = true;
    avisados.set(grupo[0].actor, ahora);
    if (avisados.size > MAX_CONTADORES) avisados.delete(avisados.keys().next().value);
    hechos.push(await avisarGrupo(grupo, { ahora, avisar }).catch((err) => console.warn('[vigía] no se pudo avisar:', err.message)));
  }
  if (ahora - ultimaLimpieza > 6 * 3_600_000) {
    ultimaLimpieza = ahora;
    await limpiarViejos(ahora).catch((err) => console.warn('[vigía] no se pudo limpiar:', err.message));
  }
  return { guardadas: filas.length, avisos: hechos.filter(Boolean).length };
}

async function avisarGrupo(grupo, { ahora, avisar }) {
  const c0 = grupo[0];
  let empresa = null;
  // Si se cortó antes de saber su empresa (pidió otra), se busca la suya
  const ws = c0.workspaceId ?? (c0.uid ? (await empresasDe([c0.uid])).get(c0.uid) : null);
  if (ws) {
    const { data } = await supabase.from('workspaces').select('name, commercial_name').eq('id', ws).maybeSingle();
    empresa = data?.commercial_name || data?.name || null;
  }
  const { titulo, cuerpo } = textoDelAviso(grupo, { empresa });
  // Mail solo para lo de alta confianza y con cupo por día; el resto queda en la bandeja del Super Admin
  const u = umbrales();
  const dia = new Date(ahora).toISOString().slice(0, 10);
  if (mailsHoy.dia !== dia) mailsHoy = { dia, n: 0 };
  const mail = grupo.some((c) => TIPOS[c.tipo].altaConfianza) && mailsHoy.n < u.mailsPorDia;
  if (mail) mailsHoy.n++;
  const aviso = { tipo: 'seguridad', titulo, cuerpo, link: '/super/sistema?pestana=intentos', mail };
  if (avisar) await avisar(aviso);
  else {
    const { avisarAlSuperAdmin } = await import('./notificaciones.js');
    await avisarAlSuperAdmin(aviso);
  }
  // Las filas de esta cuenta quedan marcadas como avisadas (la pantalla lo muestra)
  const desde = new Date(Math.min(...grupo.map((c) => c.desde)) - 60_000).toISOString();
  let q = supabase.from('seguridad_intentos').update({ avisado_at: new Date(ahora).toISOString() }).in('tipo', grupo.map((c) => c.tipo)).gte('ultima_at', desde);
  q = c0.uid ? q.eq('uid', c0.uid) : q.is('uid', null).eq('ip', c0.ip);
  const { error } = await q;
  if (error) console.warn('[vigía] no se pudo marcar el aviso:', error.message);
  return true;
}

/** La (primera) empresa de cada cuenta: uid → workspace_id. */
export async function empresasDe(uids) {
  const lista = [...new Set(uids.filter(Boolean))].slice(0, 500);
  const out = new Map();
  if (!lista.length) return out;
  const { data } = await supabase.from('team_members').select('firebase_uid, workspace_id').in('firebase_uid', lista).is('deleted_at', null).order('created_at', { ascending: true });
  for (const m of data ?? []) if (!out.has(m.firebase_uid)) out.set(m.firebase_uid, m.workspace_id);
  return out;
}

/** Borra los intentos de más de SEGURIDAD_RETENCION_DIAS días (90 por defecto). */
export async function limpiarViejos(ahora = Date.now()) {
  const limite = new Date(ahora - umbrales().retencionDias * 86_400_000).toISOString();
  const { error } = await supabase.from('seguridad_intentos').delete().lt('ultima_at', limite);
  if (error) throw new Error(error.message);
}

/** Rutas que borran o archivan (además de todo DELETE). */
const BORRA = /eliminar|archivar|borrar/;

/**
 * Mira cómo terminó un pedido a la API con login (app.js, al terminar la
 * respuesta) y anota lo sospechoso. Lo que marcan auth.js y app.js en `res`:
 *   usuarioSeguridad  la persona ya reconocida (uid, mail, empresa)
 *   actorSeguridad    quién era, si se cortó antes de reconocerla del todo
 *   motivoSeguridad   'empresa_ajena' | 'soporte' | 'sin_permiso' | 'rafaga'
 *   rutaSeguridad     el patrón de la ruta; paramsSeguridad, sus partes
 *   empresaPedida     la empresa que pidió y no era suya
 */
const enCurso = new Set(); // observaciones que todavía consultan la base (se esperan antes de guardar)

export function observarRespuesta(req, res, url) {
  const p = observar(req, res, url).finally(() => enCurso.delete(p));
  enCurso.add(p);
  return p;
}

async function observar(req, res, url) {
  if (!vigiaPrendida()) return;
  const s = res.statusCode;
  const u = res.usuarioSeguridad ?? null;
  const actor = u ? { uid: u.uid, email: u.email, workspaceId: u.workspaceId } : (res.actorSeguridad ?? {});
  const base = { req, actor, ruta: rutaSegura(res.rutaSeguridad, url.pathname), metodo: req.method, codigo: s };
  const motivo = res.motivoSeguridad;
  // Lo que auth.js ya reconoció como intento (también si es del equipo de soporte "solo demos")
  if ((motivo === 'empresa_ajena' || motivo === 'soporte') && s === 403) return void registrarIntento({ ...base, tipo: motivo, empresaPedida: res.empresaPedida ?? null });
  if (motivo === 'rafaga' && s === 429) return void registrarIntento({ ...base, tipo: 'rafaga' });
  // El equipo de la plataforma (Super Admin y soporte) no se vigila
  if (u && esPlataforma(u)) return;
  if (/^\/api\/(super|soporte)\//.test(url.pathname)) {
    // Sin sesión (o con una que no vale) a Super Admin; o con sesión de alguien que no es del equipo
    if (s === 401 && !u && !res.actorSeguridad) return void registrarIntento({ ...base, tipo: 'super_admin' });
    if (s === 403 && u) {
      const { rolDePlataforma } = await import('./soporte-halyon.js');
      if (!(await rolDePlataforma(u).catch(() => null))) registrarIntento({ ...base, tipo: 'super_admin' });
    }
    return;
  }
  if (!u) return;
  if (s === 403 && motivo === 'sin_permiso') return void registrarIntento({ ...base, tipo: 'sin_permiso' });
  // Un id que no existe en su empresa (el id solo se cuenta, distinto o repetido; no se guarda)
  if (s === 404 && res.rutaSeguridad && res.paramsSeguridad) {
    const id = Object.values(res.paramsSeguridad).filter(Boolean).join('/');
    if (id) return void registrarIntento({ ...base, tipo: 'id_ajeno', idPedido: id });
  }
  if (s < 400 && req.method !== 'GET' && (req.method === 'DELETE' || BORRA.test(res.rutaSeguridad ?? ''))) registrarIntento({ ...base, tipo: 'borrado_masivo' });
}

let reloj = null;
/** Empieza a guardar y avisar cada 15 s (server.js). */
export function empezarVigia(cadaMs = 15_000) {
  if (reloj || !vigiaPrendida()) return;
  reloj = setInterval(() => {
    vaciarIntentos().catch((err) => console.warn('[vigía]', err.message));
  }, cadaMs);
  reloj.unref?.();
}

/** Solo pruebas: olvida todo lo de memoria. */
export function _reiniciarVigia() {
  contadores.clear();
  pendientes.clear();
  avisados.clear();
  mailsHoy = { dia: '', n: 0 };
  descartados = 0;
}
export const _estadoVigia = { contadores, pendientes, avisados };
