import type { UsoIA } from '@/crm/lib/uso-ia';
import { fijarZonaNegocio } from '@/lib/zona-negocio';
import { preguntar } from './preguntar';
import { auth } from './firebase';
import { tokenDelDispositivo } from './sesion';
import type { Moneda } from './monedas';
import { DOMINIO_PAGINAS } from './pagina-propia';

/** URL de la API: por variable (VITE_API_URL). Sin dominios fijos en el código. */
const getApiUrl = () => {
  const envUrl = import.meta.env.VITE_API_URL?.trim();
  return (envUrl || 'http://localhost:3000').replace(/\/$/, '');
};

export const API_URL = getApiUrl();

/** Códigos machine-readable que devuelve el backend en 403/401 para bloqueos de cuenta. */
export type AuthBlockCode = 'user_not_registered' | 'user_inactive' | 'workspace_suspended' | 'alta_esperando';

/** Excepción que lanza apiFetch cuando el backend rechaza la cuenta del usuario. */
export class AuthBlockedError extends Error {
  code: AuthBlockCode;
  constructor(code: AuthBlockCode, message: string) {
    super(message);
    this.name = 'AuthBlockedError';
    this.code = code;
  }
}

/** Listeners globales que se enteran cuando el backend devuelve un código de bloqueo. */
const _authBlockedListeners = new Set<(code: AuthBlockCode) => void>();
export function onAuthBlocked(cb: (code: AuthBlockCode) => void): () => void {
  _authBlockedListeners.add(cb);
  return () => _authBlockedListeners.delete(cb);
}
function _emitAuthBlocked(code: AuthBlockCode) {
  _authBlockedListeners.forEach((cb) => {
    try { cb(code); } catch { /* noop */ }
  });
}

// ─── Modo soporte (Super Admin trabajando en otra empresa) ─────────────────

const CLAVE_SOPORTE = 'halyon:soporte';

/**
 * Empresa en la que Halyon está como soporte (solo en esta pestaña). `volver`:
 * a dónde vuelve al salir (la ficha en Super Admin, o el panel de soporte para
 * el equipo de soporte, CV-19).
 */
export function soporteActivo(): { id: string; nombre: string; volver?: string } | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(CLAVE_SOPORTE) ?? 'null');
    return v && typeof v.id === 'string' ? v : null;
  } catch {
    return null;
  }
}

// ─── Empresa elegida (una persona en varias empresas, P5) ──────────────────

const CLAVE_EMPRESA = 'halyon:empresa';

type AlmacenSimple = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
interface Almacenes {
  /** De esta pestaña (sessionStorage). */
  pestana: AlmacenSimple | null;
  /** Del navegador, compartido entre pestañas (localStorage): la última elegida. */
  navegador: AlmacenSimple | null;
}

function almacenesDelNavegador(): Almacenes {
  const leer = (f: () => Storage): AlmacenSimple | null => {
    try {
      return f();
    } catch {
      return null;
    }
  };
  return { pestana: leer(() => window.sessionStorage), navegador: leer(() => window.localStorage) };
}

/**
 * La empresa con la que se trabaja EN ESTA PESTAÑA (AU-07). Antes era una sola
 * para todo el navegador: cambiar de empresa en una pestaña cambiaba la de la
 * otra sin avisar, y un mensaje o una tarea podía ir a la empresa equivocada.
 * Una pestaña nueva arranca con la última elegida y desde ahí queda fija.
 */
export function empresaElegida(a: Almacenes = almacenesDelNavegador()): string | null {
  try {
    const propia = a.pestana?.getItem(CLAVE_EMPRESA) ?? null;
    if (propia) return propia;
    const ultima = a.navegador?.getItem(CLAVE_EMPRESA) ?? null;
    if (ultima) a.pestana?.setItem(CLAVE_EMPRESA, ultima);
    return ultima;
  } catch {
    return null;
  }
}

export function elegirEmpresa(id: string | null, a: Almacenes = almacenesDelNavegador()) {
  try {
    if (id) {
      a.pestana?.setItem(CLAVE_EMPRESA, id);
      a.navegador?.setItem(CLAVE_EMPRESA, id);
    } else {
      a.pestana?.removeItem(CLAVE_EMPRESA);
      a.navegador?.removeItem(CLAVE_EMPRESA);
    }
  } catch {
    /* sin almacenamiento: se usa la primera empresa */
  }
}

/**
 * Confirmar algo que sale afuera estando como soporte (B2). La API frena con
 * 409 `soporte_confirmar` lo que le llega a los clientes (mensajes, mails,
 * el agente); la app pregunta y, si la persona dice que sí, reintenta el mismo
 * pedido con `X-Halyon-Soporte-Confirmado: 1`. El cartel de soporte registra
 * un diálogo propio; sin él, se usa el confirm del navegador.
 */
type ConfirmadorSoporte = (mensaje: string) => Promise<boolean>;
let _confirmadorSoporte: ConfirmadorSoporte | null = null;
export function registrarConfirmadorSoporte(fn: ConfirmadorSoporte | null) {
  _confirmadorSoporte = fn;
}
export const CONFIRMADO_SOPORTE = 'X-Halyon-Soporte-Confirmado';
/** ¿La respuesta pide confirmar como soporte, y todavía no se confirmó? */
export function pideConfirmarSoporte(status: number, code: string | undefined, headers: HeadersInit | undefined): boolean {
  if (status !== 409 || code !== 'soporte_confirmar' || !soporteActivo()) return false;
  const h = new Headers(headers ?? {});
  return !h.has(CONFIRMADO_SOPORTE);
}
async function confirmarComoSoporte(mensaje: string): Promise<boolean> {
  if (_confirmadorSoporte) return _confirmadorSoporte(mensaje);
  return typeof window !== 'undefined' && preguntar(mensaje, { titulo: 'Estás como soporte', si: 'Sí, mandarlo' });
}
/** La persona dijo que no: no se mandó nada. */
export const NO_SE_MANDO = 'No se mandó nada: lo cancelaste (estás como soporte).';

/**
 * Dos pasos (login nuevo): la API avisa con 403 `dos_pasos_requerido` que este
 * navegador todavía no es de confianza. La sesión (auth-context) se entera y
 * muestra la pantalla del código.
 */
const _dosPasosListeners = new Set<() => void>();
export function onDosPasosRequerido(cb: () => void): () => void {
  _dosPasosListeners.add(cb);
  return () => _dosPasosListeners.delete(cb);
}

/** El token del dispositivo de confianza de quien está adentro (si tiene). */
function encabezadoDispositivo(): Record<string, string> {
  const token = tokenDelDispositivo(auth.currentUser?.email ?? null);
  return token ? { 'X-Halyon-Dispositivo': token } : {};
}

/** Encabezados de contexto: soporte (Super Admin) o la empresa elegida, y el dispositivo de confianza. */
function encabezadosDeContexto(path = ''): Record<string, string> {
  const dispositivo = encabezadoDispositivo();
  // Super Admin y el panel de soporte (CV-19) van siempre sin el encabezado de soporte
  const soporte = !path.startsWith('/api/super') && !path.startsWith('/api/soporte/') ? soporteActivo() : null;
  if (soporte) return { 'X-Halyon-Soporte': soporte.id, ...dispositivo };
  const empresa = empresaElegida();
  return empresa ? { 'X-Halyon-Empresa': empresa, ...dispositivo } : dispositivo;
}

/**
 * CV-30: abre el canal de avisos al instante (Server-Sent Events) con la sesión
 * y la empresa elegida. Se arma con fetch (y no con EventSource) para poder
 * mandar el login en los encabezados y no en la dirección.
 */
export async function abrirCanalDeEventos(signal: AbortSignal): Promise<Response> {
  const user = auth.currentUser;
  const token = user ? await user.getIdToken() : null;
  return fetch(`${API_URL}/api/eventos`, {
    signal,
    cache: 'no-store',
    headers: {
      Accept: 'text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...encabezadosDeContexto('/api/eventos'),
    },
  });
}

/** Para los pedidos que arman su propio fetch (la cotización): el dispositivo de confianza. */
export const encabezadosDeSesion = () => encabezadoDispositivo();

export interface MiEmpresa {
  id: string;
  nombre: string;
  logo_url: string | null;
  color: string | null;
  rol: TeamRole;
  suspendida: boolean;
}
export const misEmpresasApi = () => apiFetch<{ ok: boolean; actual: string; empresas: MiEmpresa[] }>('/api/me/empresas');
/** Un dueño suma otra empresa (FB-G2): arranca con su logo, su rubro y su plan. */
export const crearEmpresaApi = (b: { nombre: string; plantillas?: PlantillaId[] }) =>
  apiFetch<{ ok: boolean; empresa: { id: string; nombre: string } }>('/api/me/empresas', { method: 'POST', body: JSON.stringify(b) });

export function cambiarSoporte(empresa: { id: string; nombre: string; volver?: string } | null) {
  try {
    if (empresa) sessionStorage.setItem(CLAVE_SOPORTE, JSON.stringify(empresa));
    else sessionStorage.removeItem(CLAVE_SOPORTE);
  } catch {
    /* sin almacenamiento: el modo soporte no se puede usar */
  }
}

/**
 * ¿Se reintenta el pedido? Solo lecturas (GET), que no cambian nada, cuando la
 * API no respondió o respondió que se está reiniciando (un deploy): hasta 3
 * veces. Las escrituras nunca, así no se duplica nada (P11).
 */
export function debeReintentar(metodo: string | undefined, estado: number | 'sin_red', intento: number): boolean {
  if ((metodo ?? 'GET').toUpperCase() !== 'GET' || intento >= 3) return false;
  return estado === 'sin_red' || estado === 502 || estado === 503 || estado === 504;
}

export async function apiFetch<T>(path: string, init?: RequestInit, renovada = false): Promise<T> {
  const user = auth.currentUser;
  const token = user ? await user.getIdToken(renovada) : null;
  const contexto = encabezadosDeContexto(path);

  let res: Response | undefined;
  for (let intento = 0; ; intento++) {
    try {
      res = await fetch(`${API_URL}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...contexto,
          ...(init?.headers ?? {}),
        },
      });
      if (!debeReintentar(init?.method, res.status, intento)) break;
    } catch (err) {
      if (!debeReintentar(init?.method, 'sin_red', intento)) throw err;
    }
    await new Promise((r) => setTimeout(r, [500, 1500, 3000][intento] ?? 3000));
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    const code = (err as { code?: string }).code;
    // Sesión vencida o revocada: se renueva una vez y, si no se puede, se
    // cierra (vuelve al login en vez de mostrar todo vacío)
    if (res.status === 401 && user) {
      if (!renovada) {
        try {
          return await apiFetch<T>(path, init, true);
        } catch (e) {
          if (e instanceof ApiError && e.status !== 401) throw e;
        }
      }
      await auth.signOut().catch(() => {});
      throw new ApiError('Tu sesión venció. Volvé a entrar.', 401, 'sesion_vencida');
    }
    // Dos pasos: este navegador todavía no es de confianza (la app pide el código)
    if (res.status === 403 && code === 'dos_pasos_requerido') {
      _dosPasosListeners.forEach((cb) => {
        try {
          cb();
        } catch {
          /* nada */
        }
      });
    }
    // Como soporte, lo que sale afuera se confirma y se reintenta el mismo pedido (B2)
    if (pideConfirmarSoporte(res.status, code, init?.headers)) {
      if (!(await confirmarComoSoporte((err as { error?: string }).error ?? 'Estás como soporte. ¿Seguro?'))) throw new ApiError(NO_SE_MANDO, 409, 'soporte_cancelado');
      return apiFetch<T>(path, { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), [CONFIRMADO_SOPORTE]: '1' } });
    }
    // El Super Admin sin empresa propia: a Super Admin, desde donde entra como soporte
    if (res.status === 403 && code === 'solo_super' && typeof window !== 'undefined') {
      // Se recuerda en la pestaña: Super Admin esconde "Volver a mi CRM" (no hay CRM propio al que volver)
      try {
        sessionStorage.setItem('halyon:solo-super', '1');
      } catch {
        /* sin almacenamiento: el botón queda */
      }
      if (!window.location.pathname.startsWith('/super')) window.location.assign('/super/empresas');
    }
    // Soporte de Halyon sin empresa propia (CV-19): al panel de soporte, desde donde entra a las empresas
    if (res.status === 403 && code === 'solo_soporte' && typeof window !== 'undefined') {
      if (!window.location.pathname.startsWith('/soporte')) window.location.assign('/soporte');
    }
    // Le sacaron el rol de soporte (o "Solo demos" y la empresa es real) estando adentro: se sale del modo soporte
    if (res.status === 403 && (code === 'soporte_no_permitido' || code === 'soporte_solo_demos') && contexto['X-Halyon-Soporte'] && typeof window !== 'undefined') {
      cambiarSoporte(null);
      if (!window.location.pathname.startsWith('/soporte') && !window.location.pathname.startsWith('/super')) window.location.assign('/soporte');
    }
    // La empresa guardada ya no es de esta persona (la sacaron, o entró otra cuenta): se olvida y se reintenta
    if (res.status === 403 && code === 'empresa_no_permitida' && contexto['X-Halyon-Empresa']) {
      elegirEmpresa(null);
      return apiFetch<T>(path, init);
    }
    if (res.status === 403 && (code === 'user_not_registered' || code === 'user_inactive' || code === 'workspace_suspended' || code === 'alta_esperando')) {
      _emitAuthBlocked(code as AuthBlockCode);
      throw new AuthBlockedError(code as AuthBlockCode, (err as { error?: string }).error ?? 'Acceso bloqueado');
    }
    throw new ApiError((err as { error?: string }).error ?? `HTTP ${res.status}`, res.status, code);
  }
  return res.json() as Promise<T>;
}

/** Error de la API con el código HTTP y, si viene, un código propio (ej. 'ventana_cerrada'). */
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Descarga un blob autenticado y devuelve un object URL (para imágenes/audio). */
export async function fetchAuthMediaBlob(path: string): Promise<string> {
  const user = auth.currentUser;
  const token = user ? await user.getIdToken() : null;
  const res = await fetch(`${API_URL}${path}`, {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...encabezadosDeContexto(path),
    },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

// ── Raw DB types ─────────────────────────────────────────────────────────────

export interface ApiContact {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  instagram: string | null;
  website: string | null;
  pipeline_stage: string | null;
  last_contacted_at: string | null;
  /** En la lista: lo último entre la fecha cargada y el último mensaje de sus charlas. */
  ultimo_contacto_at?: string | null;
  custom_fields: { key: string; value: string }[];
  created_at: string;
  module_key: string;
  rubro?: string | null;
  ciudad?: string | null;
  /** CV-163: la dirección, para el mapa de la ficha. */
  direccion?: string | null;
  notes?: string | null;
  source?: string | null;
  /** Resumen de sus oportunidades (viene en la lista). */
  leads?: Array<{ id: string; title: string; stage: string; semaforo: Semaforo | null; cerrada_at: string | null; proxima_accion_at: string | null; assigned_to?: string | null }>;
  /** Lo que Pipo sabe de la persona (si el rol ve todas las charlas de las que salió). */
  memoria?: MemoriaContacto | null;
  /** Negocios de turnos (T3, Bloque 15): su próximo turno, su última visita y cuántas veces vino. */
  turnos?: { proximo: string | null; ultima_visita: string | null; visitas: number };
}

export interface ContactoImportado {
  name?: string | null;
  company?: string | null;
  phone?: string | null;
  email?: string | null;
  instagram?: string | null;
  website?: string | null;
  rubro?: string | null;
  ciudad?: string | null;
  notes?: string | null;
}

export interface GrupoDuplicados {
  motivo: string;
  contactos: Array<Pick<ApiContact, 'id' | 'name' | 'company' | 'phone' | 'email' | 'created_at'>>;
}

export type Semaforo = 'verde' | 'amarillo' | 'rojo';
/** Qué necesita la consulta: la lista sale de la plantilla de la empresa. */
export type Necesidad = string;
export type Dominio = 'si' | 'no' | 'no_sabe';

export interface ApiLead {
  id: string;
  title: string;
  company: string | null;
  stage: string;
  channel: string | null;
  notes: string | null;
  contact_id: string | null;
  /** CV-175: la charla de donde vino la consulta (para "Ver chat"). */
  conversacion_id?: string | null;
  created_at: string;
  updated_at: string;
  contact: { id: string; name: string; company?: string | null; phone?: string | null; email?: string | null; instagram?: string | null; rubro?: string | null; ciudad?: string | null; avatar_url?: string | null; source?: string | null; created_at?: string | null } | null;
  // Campos de venta (migración 0004)
  semaforo?: Semaforo | null;
  necesidad?: Necesidad | null;
  dominio?: Dominio | null;
  problema?: string | null;
  respuesta?: string | null;
  proxima_accion?: string | null;
  proxima_accion_at?: string | null;
  motivo_descarte?: string | null;
  monto?: number | null;
  moneda?: Moneda;
  campos?: Record<string, unknown>;
  etapa_cambiada_at?: string;
  cerrada_at?: string | null;
  assigned_to?: string | null;
}

/** Ficha de una oportunidad (GET /api/leads/:id). */
export interface FichaOportunidad {
  ok: boolean;
  lead: ApiLead;
  notas: Array<{ id: string; texto: string; autor_nombre: string | null; created_at: string; lead_id: string | null }>;
  actividad: ApiActividad[];
  tareas: Array<{ id: string; title: string; status: string; due_date: string | null; priority: string | null }>;
  reuniones: Array<{ id: string; titulo: string; inicio: string; fin: string; meet_url: string | null; estado: string } & ReunionPropiedad>;
  charla: { id: string; canal: Channel; ultimo_mensaje_at: string | null } | null;
  /** Inmobiliaria: propiedades en cartera que le pueden servir. */
  propiedades?: PropiedadQueSirve[];
}

export interface PropiedadQueSirve {
  id: string;
  nombre: string;
  etapa: string;
  direccion: string | null;
  precio: number | null;
  moneda: Moneda;
  /** 09/10: el período del precio ("mes" en los alquileres). */
  periodo?: 'noche' | 'semana' | 'mes' | null;
  /** Link público (/p/…) si está compartida. */
  link: string | null;
  razones: string[];
  avisos: string[];
}

export interface ConsultaInteresada {
  id: string;
  titulo: string;
  contacto: string | null;
  telefono: string | null;
  razones: string[];
  avisos: string[];
}

export type CambioOportunidad = Partial<
  Pick<
    ApiLead,
    | 'title'
    | 'company'
    | 'stage'
    | 'semaforo'
    | 'necesidad'
    | 'dominio'
    | 'problema'
    | 'respuesta'
    | 'proxima_accion'
    | 'proxima_accion_at'
    | 'motivo_descarte'
    | 'monto'
    | 'moneda'
    | 'channel'
    | 'assigned_to'
    | 'notes'
    | 'contact_id'
    | 'campos'
  >
>;

export interface ApiNota {
  id: string;
  texto: string;
  contact_id: string | null;
  lead_id: string | null;
  conversacion?: string | null;
  autor_nombre: string | null;
  created_at: string;
  updated_at: string;
}

export type EstadoReunion = 'agendada' | 'hecha' | 'cancelada' | 'no_vino';

/** I4 (09/10): a qué propiedad (o proyecto) es la visita y quién va. */
export interface ReunionPropiedad {
  project_id?: string | null;
  responsable_id?: string | null;
  propiedad?: { id: string; nombre: string; direccion: string | null } | null;
  responsable?: { id: string; name: string } | null;
}

export interface ApiReunion extends ReunionPropiedad {
  id: string;
  contact_id: string | null;
  lead_id: string | null;
  titulo: string;
  descripcion: string | null;
  inicio: string;
  fin: string;
  meet_url: string | null;
  google_event_id: string | null;
  invitados: string[];
  estado: EstadoReunion;
  origen: string;
  created_at: string;
  contact?: { id: string; name: string; company: string | null; phone: string | null; email: string | null } | null;
}

export interface ApiActividad {
  id: string;
  tipo: string;
  detalle: Record<string, unknown>;
  lead_id: string | null;
  autor_nombre: string | null;
  created_at: string;
}

export interface ApiMensajeCorto {
  id: string;
  channel: Channel;
  direction: 'inbound' | 'outbound';
  waba_phone: string;
  contact_phone: string;
  type: string;
  body: string | null;
  media_nombre?: string | null;
  status: string;
  sent_by: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface ApiFichaContacto {
  contact: ApiContact;
  leads: ApiLead[];
  projects: ApiProject[];
  tasks: ApiTask[];
  reuniones: ApiReunion[];
  notas: ApiNota[];
  actividad: ApiActividad[];
  mensajes: ApiMensajeCorto[];
  /** Su última charla (rediseño 04/10): "Abrir chat" y "Lo que sugiere Pipo". Sin Chats, null. */
  charla?: { id: string; canal: Channel } | null;
}

/**
 * Sprint 81 (Maxi 2026-05-21) — campos extra por rubro en rubro_data.
 * Schema flexible JSONB en backend. El shape depende del business_type
 * del workspace. Helpers tipados en /crm/lib/rubro-data.ts.
 */
export interface ProjectRubroData {
  // Inmobiliaria
  tipo?: 'departamento' | 'casa' | 'ph' | 'lote' | 'local' | 'oficina' | 'galpon' | 'cochera' | 'otro';
  operacion?: 'venta' | 'alquiler' | 'alquiler_temporario';
  direccion?: string;
  /** Ciudad o localidad (si falta, se usa la de la empresa para el mapa). */
  localidad?: string;
  m2_cubiertos?: number;
  m2_totales?: number;
  ambientes?: number;
  dormitorios?: number;
  banos?: number;
  cocheras?: number;
  antiguedad?: number;
  expensas?: number;
  amenities?: string;
  /** La descripción del aviso (Bloque 17: se puede escribir con Pipo). */
  descripcion?: string;
  precio?: number | null;
  moneda_precio?: Moneda;
  /** 09/10: en el alquiler temporario, si el precio es por noche, semana o mes (por defecto, mes). */
  precio_por?: 'noche' | 'semana' | 'mes';
  /** Rutas de las fotos (se suben con projectsApi.subirFoto; acá solo se reordenan). */
  fotos?: string[];
  /** Página pública (04/10): el barrio (si falta, lo que va después de la coma en la dirección). */
  barrio?: string;
  /** "Mostrar en mi página": sin tocar, solo las Publicadas. */
  en_pagina?: boolean;
  /** "Mostrar la dirección exacta": si no, el aviso muestra el barrio y la zona. */
  direccion_exacta?: boolean;
  lat?: number;
  lng?: number;
  /** Lo que hay cerca (lo busca el servidor con Google al guardar la dirección). */
  cerca?: LugarCerca[];
  /** "A 4 cuadras del centro de Tandil". */
  cerca_destacado?: string | null;
  // Sprint 103 — listados externos (Argenprop, Zonaprop, etc)
  external_listings?: Array<{
    url: string;
    title?: string | null;
    description?: string | null;
    image?: string | null;
    price?: string | null;
    siteName?: string | null;
  }>;

  // Sprint 80 (Maxi 2026-05-21) — Rubro DIGITAL
  /** Array de URLs de imágenes para galería del proyecto. */
  gallery?: string[];
  /** Link al archivo Figma (o equivalente: Adobe XD, Sketch, etc). */
  figma_url?: string;
  /** Link al repo de código (GitHub/GitLab/Bitbucket/etc). */
  repo_url?: string;
  /** Hitos del proyecto con check de hechos. */
  milestones?: Array<{ id: string; label: string; done: boolean }>;
  /** Número de factura (referencia interna o del sistema contable). */
  invoice_number?: string;
  /** Link al PDF/imagen de la factura. */
  invoice_url?: string;

  // Otros rubros (productos) — campos a definir en sprint 82.
  [key: string]: unknown;
}

export interface Entregable {
  id: string;
  texto: string;
  hecho: boolean;
}

export interface ApiProject {
  id: string;
  name: string;
  stage: string;
  servicio: 'presencia' | 'catalogo' | 'tienda' | 'especial' | 'otro' | null;
  monto: number | null;
  moneda: Moneda;
  cobrado: number;
  entregables: Entregable[];
  delivery_date: string | null;
  notes: string | null;
  client_name: string | null;
  contact_id: string | null;
  lead_id: string | null;
  assigned_to: string | null;
  share_enabled: boolean;
  share_token: string | null;
  /** Qué muestra el link público. */
  share_campos?: CamposLink;
  /** Desde cuándo el link público deja de andar (null: no vence). */
  share_vence_at?: string | null;
  rubro_data?: ProjectRubroData;
  /** Fotos de la propiedad con link firmado (1 h), en orden: la primera es la principal. */
  fotos_urls?: Array<{ ruta: string; url: string }>;
  /** Inmobiliaria: el link del aviso público (null si no está en la página). */
  link_publico?: string | null;
  /** Inmobiliaria: si se ve en la página pública (por la casilla o por estar Publicada). */
  en_pagina?: boolean;
  etapa_cambiada_at: string;
  terminado_at: string | null;
  created_at: string;
  updated_at: string;
  contact?: { id: string; name: string; company: string | null; phone: string | null; email: string | null } | null;
  lead?: { id: string; title: string } | null;
}

export interface CamposLink {
  entregables: boolean;
  entrega: boolean;
  cliente: boolean;
  propiedad: boolean;
}

export type CambioProyecto = Partial<
  Pick<ApiProject, 'name' | 'stage' | 'servicio' | 'monto' | 'moneda' | 'cobrado' | 'entregables' | 'delivery_date' | 'notes' | 'client_name' | 'contact_id' | 'lead_id' | 'assigned_to' | 'rubro_data' | 'share_vence_at'>
> & { share_campos?: Partial<CamposLink> };

export type Channel = 'whatsapp' | 'instagram' | 'facebook' | 'email';

export interface ApiTask {
  id: string;
  title: string;
  description: string | null;
  status: 'pendiente' | 'en_progreso' | 'hecho';
  priority: 'baja' | 'media' | 'alta' | null;
  due_date: string | null;
  completed_at: string | null;
  lead_id: string | null;
  project_id: string | null;
  contact_id: string | null;
  assigned_to: string | null;
  created_at: string;
  updated_at: string;
  contact?: { id: string; name: string; company: string | null } | null;
  lead?: { id: string; title: string } | null;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 60) return `hace ${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `hace ${d}d`;
  return `hace ${Math.floor(d / 7)}sem`;
}

export function formatShortDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso.includes('T') ? iso : iso + 'T12:00:00');
  return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
}

// ── API methods ───────────────────────────────────────────────────────────────

/** Filtros de la lista de Contactos (se aplican en el servidor). */
export type FiltroContactos = 'todos' | 'con' | 'sin' | 'proximo' | 'hace_rato';

/** Una página de la lista de Contactos (de a 50). La primera trae también el total sin filtros y lo que llena los filtros. */
export interface PaginaContactos {
  contacts: ApiContact[];
  /** Cuántos hay con estos filtros. */
  total: number;
  /** Desde dónde pedir la próxima página, o null si no hay más. */
  siguiente: number | null;
  total_todos?: number;
  rubros?: string[];
  canales?: string[];
}

export const contactsApi = {
  /** La lista de Contactos, de a páginas, con la búsqueda y los filtros en el servidor. */
  pagina: (p: { q?: string; filtro?: FiltroContactos; canal?: string | null; rubro?: string | null; conTurnos?: boolean; exportar?: boolean; limite?: number; desde?: number } = {}) =>
    apiFetch<{ ok: boolean } & PaginaContactos>(
      `/api/contacts?${new URLSearchParams({
        limite: String(p.limite ?? 50),
        ...(p.desde ? { desde: String(p.desde) } : {}),
        ...(p.q?.trim() ? { q: p.q.trim() } : {}),
        ...(p.filtro && p.filtro !== 'todos' ? { filtro: p.filtro } : {}),
        ...(p.canal ? { canal: p.canal } : {}),
        ...(p.rubro ? { rubro: p.rubro } : {}),
        ...(p.conTurnos ? { con: 'turnos' } : {}),
        ...(p.exportar ? { exportar: '1' } : {}),
      })}`,
    ),

  /** CV-197: el buscador de clientes (Pedidos, POS): hasta 8, buscando en la base. */
  /** 14/10: destinatarios de un mail: contactos con mail (hasta 8). */
  buscarConMail: (q: string) => apiFetch<{ ok: boolean; contacts: { id: string; name: string | null; email: string }[] }>(`/api/contacts?para=buscar&con=mail&q=${encodeURIComponent(q)}`).then((r) => r.contacts),
  buscar: (q: string) => apiFetch<{ ok: boolean; contacts: Pick<ApiContact, 'id' | 'name' | 'phone'>[] }>(`/api/contacts?para=buscar&q=${encodeURIComponent(q)}`).then((r) => r.contacts),
  /** Para elegir un contacto en un formulario: todos, solo con lo que sirve para encontrarlo. */
  paraElegir: () =>
    apiFetch<{ ok: boolean; contacts: ApiContact[] }>('/api/contacts?para=elegir').then((r) => r.contacts),

  create: (body: Partial<Omit<ApiContact, 'id' | 'created_at'>>) =>
    apiFetch<{ ok: boolean; contact: ApiContact }>('/api/contacts', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => r.contact),

  update: (id: string, body: Partial<Omit<ApiContact, 'id' | 'created_at'>>) =>
    apiFetch<{ ok: boolean; contact: ApiContact }>(`/api/contacts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }).then((r) => r.contact),

  delete: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/contacts/${id}`, { method: 'DELETE' }),

  importar: (contactos: ContactoImportado[], completar = true) =>
    apiFetch<{ ok: boolean; creados: number; completados: number; salteados: { fila: number; motivo: string }[]; sin_lugar?: number; aviso?: string }>(
      '/api/contacts/importar',
      { method: 'POST', body: JSON.stringify({ contactos, completar }) },
    ),

  duplicados: () =>
    apiFetch<{ ok: boolean; grupos: GrupoDuplicados[] }>('/api/contacts/duplicados').then((r) => r.grupos),

  /** Une `con` dentro de `id` (pasa oportunidades, tareas, notas, mensajes) y borra el repetido. */
  fusionar: (id: string, con: string) =>
    apiFetch<{ ok: boolean }>(`/api/contacts/${id}/fusionar`, { method: 'POST', body: JSON.stringify({ con }) }),

  /** Todo lo del contacto: oportunidades, tareas, reuniones, notas, actividad y mensajes. */
  ficha: (id: string) =>
    apiFetch<{ ok: boolean } & ApiFichaContacto>(`/api/contacts/${id}/ficha`),
};

// ─── Conversaciones (bandeja) ────────────────────────────────────────────────

export type EstadoMensaje = 'received' | 'sent' | 'delivered' | 'read' | 'failed' | 'pending';

export interface Conversacion {
  id: string;
  canal: Channel;
  cuenta: string;
  contacto_ref: string;
  contact_id: string | null;
  asignada_a: string | null;
  estado: 'abierta' | 'archivada';
  no_leidos: number;
  marcada_no_leida: boolean;
  ultimo_mensaje_at: string | null;
  ultimo_mensaje_texto: string | null;
  ultimo_mensaje_tipo: string | null;
  ultimo_mensaje_direccion: 'inbound' | 'outbound' | null;
  ultimo_entrante_at: string | null;
  bot_pausado: boolean;
  bot_pausado_por: string | null;
  derivada: boolean;
  derivada_motivo: string | null;
  derivada_at: string | null;
  /** Bloque 16 bis: de qué se habla (lo pone el agente): turnos, ventas o consulta. */
  tema?: TareaBot | null;
  ventana_abierta: boolean;
  ventana_cierra_at: string | null;
  contact: { id: string; name: string; company: string | null; phone: string | null; email: string | null; rubro: string | null; ciudad: string | null } | null;
  asignada: { id: string; name: string | null; email: string } | null;
  oportunidad?: { id: string; title: string; stage: string; semaforo: Semaforo | null; proxima_accion: string | null; proxima_accion_at: string | null } | null;
  /** Nombre que trae el último mensaje (remitente del mail, perfil de WhatsApp o Instagram). */
  nombre_sugerido?: string | null;
  /** Mail: el asunto del último mail (P15). */
  asunto?: string | null;
  /**
   * Charla de una cuenta de prueba (empresas demo): lo que se responde no le
   * llega a nadie. como_cliente: Halyon (Super Admin o soporte) puede escribir
   * como si fuera el cliente.
   */
  prueba?: { cuenta: string; como_cliente: boolean } | null;
}

/** Una cuenta de prueba de la empresa (solo la ve Halyon). */
export interface CuentaDePrueba {
  id: string;
  canal: Channel;
  nombre: string;
}

export interface DireccionMail {
  name: string;
  address: string;
}
export interface MailCompleto {
  html: string | null;
  html_recortado: boolean;
  texto: string;
  de: DireccionMail[];
  para: DireccionMail[];
  cc: DireccionMail[];
  cco: DireccionMail[];
}

export interface Mensaje {
  id: string;
  conversacion_id: string;
  channel: Channel;
  direction: 'inbound' | 'outbound';
  type: string;
  body: string | null;
  status: EstadoMensaje;
  error_message: string | null;
  sent_by: string | null;
  autor: string | null;
  sent_at: string | null;
  created_at: string;
  external_id: string | null;
  responde_a: string | null;
  media_url: string | null;
  media_mime_type: string | null;
  media_nombre: string | null;
  media_tamano: number | null;
  transcripcion: string | null;
  reacciones: { de: 'inbound' | 'outbound'; emoji: string }[];
  asunto: string | null;
  ubicacion: { latitude: number; longitude: number; name?: string; address?: string } | null;
  cita: { id: string | null; body: string | null; type: string; direction: 'inbound' | 'outbound' | null; nombre?: string | null } | null;
}

export interface Plantilla {
  nombre: string;
  idioma: string;
  categoria: string;
  texto: string;
  parametros: number;
}

export type FiltroCharlas = 'abiertas' | 'sin-leer' | 'sin-responder' | 'mias' | 'sin-asignar' | 'derivadas' | 'archivadas' | 'con-oportunidad' | 'con-turno';
export type CanalCharla = 'whatsapp' | 'instagram' | 'facebook' | 'email';
/** Chats (mensajería) o Correo: son bandejas aparte. */
export type GrupoBandeja = 'chats' | 'correo';

/** Qué pasa con el agente en una charla (CV-09): lo calcula la API con las reglas del agente. */
export type EstadoBotClave = 'responde' | 'apagado' | 'solo_whatsapp' | 'ia_apagada' | 'suspendida' | 'fuera_de_horario' | 'pausado' | 'derivada' | 'callado';
export type AccionBot = 'prender' | 'reanudar' | 'reanudar_ya';
export interface EstadoBot {
  estado: EstadoBotClave;
  texto: string;
  /** El agente está prendido en el número de la charla. */
  prendido: boolean;
  /** Hasta cuándo sigue callado o cuándo vuelve su horario (ISO). */
  hasta: string | null;
  motivo?: string | null;
  /** El botón que ve quien mira (solo si tiene permiso). */
  accion: { id: AccionBot; texto: string } | null;
}

export const conversacionesApi = {
  list: (filtro: FiltroCharlas = 'abiertas', q = '', canal: CanalCharla | null = null, extra: { grupo?: GrupoBandeja; cuenta?: string | null; tema?: TareaBot | null } = {}) =>
    apiFetch<{ ok: boolean; conversaciones: Conversacion[] }>(
      `/api/conversaciones?${new URLSearchParams({
        filtro,
        ...(q ? { q } : {}),
        ...(canal ? { canal } : {}),
        ...(extra.grupo ? { grupo: extra.grupo } : {}),
        ...(extra.cuenta ? { cuenta: extra.cuenta } : {}),
        ...(extra.tema ? { tema: extra.tema } : {}),
      })}`,
    ).then((r) => r.conversaciones),
  /** Chats de a páginas (0070): `desde` = cuántas ya se ven; `limite` = cuántas traer (de a 50). */
  pagina: (filtro: FiltroCharlas = 'abiertas', q = '', canal: CanalCharla | null = null, extra: { grupo?: GrupoBandeja; cuenta?: string | null; tema?: TareaBot | null; limite?: number; desde?: number } = {}) =>
    apiFetch<{ ok: boolean; conversaciones: Conversacion[]; hay_mas: boolean; siguiente: number | null }>(
      `/api/conversaciones?${new URLSearchParams({
        filtro,
        limite: String(extra.limite ?? 50),
        ...(extra.desde ? { desde: String(extra.desde) } : {}),
        ...(q ? { q } : {}),
        ...(canal ? { canal } : {}),
        ...(extra.grupo ? { grupo: extra.grupo } : {}),
        ...(extra.cuenta ? { cuenta: extra.cuenta } : {}),
        ...(extra.tema ? { tema: extra.tema } : {}),
      })}`,
    ),
  noLeidas: () =>
    apiFetch<{
      ok: boolean;
      charlas: number;
      mensajes: number;
      por_canal: Record<CanalCharla, number>;
      por_cuenta?: Record<string, number>;
      canales: CanalCharla[];
      /** Charlas sin leer de Chats y de Correo, y comentarios nuevos. */
      chats?: number;
      correo?: number;
      comentarios?: number;
    }>('/api/conversaciones/no-leidas'),
  get: (id: string, antes?: string) =>
    apiFetch<{
      ok: boolean;
      conversacion: Conversacion;
      mensajes: Mensaje[];
      hay_mas: boolean;
      /** Desde cuándo pedir lo nuevo la próxima vez (`novedades`). */
      hasta?: string | null;
      notas: { id: string; texto: string; autor_nombre: string | null; created_at: string }[];
      oportunidades: Array<Pick<ApiLead, 'id' | 'title' | 'stage' | 'semaforo' | 'necesidad' | 'proxima_accion' | 'proxima_accion_at' | 'monto' | 'moneda' | 'cerrada_at'>>;
      /** CV-165: los links mandados desde la charla y si los abrió. */
      links?: LinkEnviado[];
    }>(`/api/conversaciones/${id}${antes ? `?antes=${encodeURIComponent(antes)}` : ''}`),
  /**
   * Lo que cambió en la charla desde `despues` (el `hasta` de la vez anterior):
   * mensajes nuevos, estados, reacciones y borrados. Sin notas ni oportunidades.
   * `completo: false` = hubo demasiados cambios: pedir la charla entera.
   */
  novedades: (id: string, despues: string) =>
    apiFetch<{ ok: boolean; novedades: true; conversacion: Conversacion; mensajes: Mensaje[]; borrados: string[]; hasta: string | null; completo: boolean; links?: LinkEnviado[] }>(
      `/api/conversaciones/${id}?despues=${encodeURIComponent(despues)}`,
    ),
  enviar: (id: string, texto: string, respondeA?: string | null, asunto?: string, copias?: { cc?: string[]; cco?: string[] }) =>
    apiFetch<{ ok: boolean; mensaje: Mensaje }>(`/api/conversaciones/${id}/mensajes`, {
      method: 'POST',
      body: JSON.stringify({ texto, responde_a: respondeA ?? null, ...(asunto ? { asunto } : {}), ...(copias?.cc?.length ? { cc: copias.cc } : {}), ...(copias?.cco?.length ? { cco: copias.cco } : {}) }),
    }).then((r) => r.mensaje),
  /** 14/10: el mail completo para el lector (su diseño, el texto con renglones y quiénes iban). */
  verMail: (id: string, mensaje: string) => apiFetch<{ ok: boolean; mail: MailCompleto }>(`/api/conversaciones/${id}/mensajes/${mensaje}/mail`).then((r) => r.mail),
  plantilla: (id: string, nombre: string, idioma: string, parametros: string[], texto?: string) =>
    apiFetch<{ ok: boolean; mensaje: Mensaje }>(`/api/conversaciones/${id}/plantilla`, {
      method: 'POST',
      body: JSON.stringify({ nombre, idioma, parametros, texto }),
    }).then((r) => r.mensaje),
  /** Escribir primero con plantilla. `cuenta`: desde qué WhatsApp (id); sin cuenta, el principal. */
  nueva: (telefono: string, plantilla: { nombre: string; idioma: string; parametros: string[]; texto?: string }, contactId?: string | null, cuenta?: string | null) =>
    apiFetch<{ ok: boolean; conversacion: Conversacion }>('/api/conversaciones/nueva', {
      method: 'POST',
      body: JSON.stringify({ telefono, contact_id: contactId ?? null, plantilla, ...(cuenta ? { cuenta } : {}) }),
    }).then((r) => r.conversacion),
  leida: (id: string) => apiFetch<{ ok: boolean }>(`/api/conversaciones/${id}/leida`, { method: 'POST' }),
  /** Charla de prueba: entra como mensaje del cliente, por el camino de uno real (solo Halyon). */
  comoCliente: (id: string, texto: string) =>
    apiFetch<{ ok: boolean; mensaje: Mensaje }>(`/api/conversaciones/${id}/como-cliente`, { method: 'POST', body: JSON.stringify({ texto }) }).then((r) => r.mensaje),
  /** Qué pasa con el agente en esta charla (CV-09). No gasta IA. */
  estadoBot: (id: string) => apiFetch<{ ok: boolean; bot: EstadoBot }>(`/api/conversaciones/${id}/bot`).then((r) => r.bot),
  /** Prender el agente del número o que vuelva a responder en la charla. Devuelve el estado nuevo. */
  accionBot: (id: string, accion: AccionBot) =>
    apiFetch<{ ok: boolean; bot: EstadoBot }>(`/api/conversaciones/${id}/bot`, { method: 'POST', body: JSON.stringify({ accion }) }).then((r) => r.bot),
  /** Las cuentas de prueba de la empresa (vacío si no es Halyon). */
  cuentasDePrueba: () => apiFetch<{ ok: boolean; cuentas: CuentaDePrueba[] }>('/api/conversaciones/prueba/cuentas').then((r) => r.cuentas),
  /** Charla nueva de prueba con un cliente inventado. Devuelve la charla. */
  nuevaDePrueba: (datos: { cuenta_id: string; nombre?: string; texto: string }) =>
    apiFetch<{ ok: boolean; conversacion_id: string }>('/api/conversaciones/prueba/nueva', { method: 'POST', body: JSON.stringify(datos) }).then((r) => r.conversacion_id),
  /** Mail nuevo a cualquier dirección (P15). Devuelve la charla. */
  nuevoMail: (datos: { para: string; asunto: string; texto: string; cc?: string[]; cco?: string[] }) =>
    apiFetch<{ ok: boolean; conversacion_id: string }>('/api/conversaciones/nuevo-mail', { method: 'POST', body: JSON.stringify(datos) }).then((r) => r.conversacion_id),
  /** La IA mejora un borrador (claro, amable, sin inventar, P15). */
  redactar: (texto: string, canal: Channel) =>
    apiFetch<{ ok: boolean; texto: string }>('/api/asistente/redactar', { method: 'POST', body: JSON.stringify({ texto, canal }) }).then((r) => r.texto),
  /** Saca un mensaje del CRM (a WhatsApp no se le borra lo que ya llegó, P19). */
  eliminarMensaje: (id: string, mensaje: string) => apiFetch<{ ok: boolean }>(`/api/conversaciones/${id}/mensajes/${mensaje}`, { method: 'DELETE' }),
  /** CV-184: reaccionar a un mensaje (emoji null saca la reacción); le llega al cliente. */
  reaccionar: (id: string, mensaje: string, emoji: string | null) =>
    apiFetch<{ ok: boolean; reacciones: Mensaje['reacciones'] }>(`/api/conversaciones/${id}/mensajes/${mensaje}/reaccion`, { method: 'POST', body: JSON.stringify({ emoji }) }),
  /** Guarda en contactos a quien escribe (P18). */
  guardarContacto: (id: string, datos: { nombre: string; negocio?: string; email?: string; ciudad?: string; rubro?: string }) =>
    apiFetch<{ ok: boolean; conversacion: Conversacion }>(`/api/conversaciones/${id}/contacto`, { method: 'POST', body: JSON.stringify(datos) }).then((r) => r.conversacion),
  cambiar: (
    id: string,
    cambio: Partial<{ asignada_a: string | null; estado: 'abierta' | 'archivada'; bot_pausado: boolean; derivada: boolean; marcada_no_leida: boolean; contact_id: string | null; etapa: string | null }>,
  ) =>
    apiFetch<{ ok: boolean; conversacion: Conversacion }>(`/api/conversaciones/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(cambio),
    }).then((r) => r.conversacion),
  /** CV-123: borra un mail (la charla entera): va a la papelera de la casilla y sale de Halyon. */
  borrarMail: (id: string) => apiFetch<{ ok: boolean; en_la_casilla: number; sin_papelera: boolean }>(`/api/conversaciones/${id}`, { method: 'DELETE' }),
  /** Las aprobadas de un WhatsApp (`cuenta`: la clave de la charla o el id de la cuenta). */
  plantillas: (cuenta?: string | null) =>
    apiFetch<{ ok: boolean; plantillas: Plantilla[]; conectado: boolean }>(`/api/whatsapp/plantillas${cuenta ? `?cuenta=${encodeURIComponent(cuenta)}` : ''}`),
  /** La IA propone la próxima respuesta (la persona la revisa antes de mandarla). */
  sugerir: (id: string) => apiFetch<{ ok: boolean; texto: string }>(`/api/conversaciones/${id}/sugerir`, { method: 'POST' }),
  /** La IA resume la charla y sugiere semáforo y próximo paso. */
  analizar: (id: string) =>
    apiFetch<{ ok: boolean; resumen: string; semaforo: Semaforo | null; proximo_paso: string | null; cuando: string; oportunidad_id: string | null }>(
      `/api/conversaciones/${id}/analizar`,
      { method: 'POST' },
    ),
  /** Sube un archivo (el cuerpo es el archivo). voz=true: nota de voz. */
  archivo: async (id: string, archivo: Blob, nombre: string, opciones: { texto?: string; voz?: boolean } = {}, confirmado = false): Promise<Mensaje> => {
    const user = auth.currentUser;
    const token = user ? await user.getIdToken() : null;
    const qs = new URLSearchParams({ ...(opciones.texto ? { texto: opciones.texto } : {}), ...(opciones.voz ? { voz: '1' } : {}) });
    const headers: Record<string, string> = {
      'Content-Type': archivo.type || 'application/octet-stream',
      'X-Nombre': encodeURIComponent(nombre),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...encabezadosDeContexto(),
      ...(confirmado ? { [CONFIRMADO_SOPORTE]: '1' } : {}),
    };
    const res = await fetch(`${API_URL}/api/conversaciones/${id}/archivo?${qs}`, { method: 'POST', headers, body: archivo });
    const j = await res.json().catch(() => ({}));
    // Como soporte, mandar un archivo al cliente se confirma (B2)
    if (pideConfirmarSoporte(res.status, j.code, headers)) {
      if (!(await confirmarComoSoporte(j.error ?? 'Estás como soporte. ¿Seguro?'))) throw new ApiError(NO_SE_MANDO, 409, 'soporte_cancelado');
      return conversacionesApi.archivo(id, archivo, nombre, opciones, true);
    }
    if (!res.ok) throw new ApiError(j.error ?? `HTTP ${res.status}`, res.status, j.code);
    return j.mensaje as Mensaje;
  },
};

// ─── Hoy ──────────────────────────────────────────────────────────────────────

export interface OportunidadHoy {
  id: string;
  title: string;
  stage: string;
  semaforo: Semaforo | null;
  monto: number | null;
  moneda: Moneda | null;
  proxima_accion: string | null;
  proxima_accion_at: string | null;
  dias_en_etapa: number;
  dias_frio: number;
  updated_at?: string;
  /** Lo que busca (inmobiliaria: alquilar, comprar, tasar…) y sus campos (ambientes, zona). */
  necesidad?: string | null;
  campos?: Record<string, string | number | boolean | null> | null;
  /** Por dónde llegó. */
  channel?: string | null;
  contact: { id: string; name: string; company: string | null; phone: string | null; source?: string | null } | null;
}

export interface PrimerPaso {
  id: string;
  titulo: string;
  ayuda: string;
  link: string;
  hecho: boolean;
}

export interface DatosHoy {
  ok: boolean;
  /** CV-170: los pedidos (si la empresa tiene Pedidos). */
  pedidos?: {
    en_curso: number;
    cuantos_para_confirmar: number;
    atrasados: number;
    de_hoy: number;
    vendido_hoy: number;
    moneda: Moneda;
    para_confirmar: { id: string; numero: number; cliente: string | null; total: number; moneda: Moneda; motivo: string | null }[];
    /** Los que siguen en curso, primero los que tienen hora (Hoy, 12/10). */
    proximos?: { id: string; numero: number; estado: EstadoPedido; entrega: EntregaPedido; cliente: string | null; total: number; moneda: Moneda; para_cuando: string | null; atrasado: boolean }[];
  };
  alcance: 'mio' | 'equipo';
  /** Cuántas personas hay en el equipo (A15). */
  equipo?: number;
  /** Empresa nueva: lo que le falta configurar (solo dueños y administradores). */
  primeros_pasos?: { pasos: PrimerPaso[]; hechos: number; total: number } | null;
  /** 05/10: lo que Pipo aprendió de las charlas y espera revisión (solo dueños y administradores). */
  aprendizaje_nuevas?: number;
  esperan: Array<{
    id: string;
    canal: Channel;
    contacto_ref: string;
    no_leidos: number;
    ultimo_mensaje_texto: string | null;
    ultimo_mensaje_tipo: string | null;
    esperando_desde: string | null;
    derivada: boolean;
    derivada_motivo: string | null;
    contact: { id: string; name: string; company: string | null } | null;
    /** A5: cómo se presenta quien escribe sin ser contacto (el perfil, el "De" del mail). */
    nombre_sugerido?: string | null;
    /** El próximo paso de su oportunidad abierta, si tiene. */
    proximo_paso?: string | null;
    oportunidad_id?: string | null;
  }>;
  reuniones: Array<{ id: string; titulo: string; inicio: string; fin: string; meet_url: string | null; estado: string; lead_id: string | null; contact: { id: string; name: string; company: string | null } | null }>;
  tareas: { vencidas: HoyTarea[]; hoy: HoyTarea[] };
  /** Tanda 16: lo que otra persona le pasó a quien mira y sigue pendiente (siempre lo suyo). */
  te_asignaron?: TeAsignaron[];
  oportunidades: { atrasadas: OportunidadHoy[]; hoy?: OportunidadHoy[]; sin_paso: OportunidadHoy[]; quietas: OportunidadHoy[]; cuantos?: { atrasadas: number; hoy: number; sin_paso: number; quietas: number } };
  numeros: {
    charlas_semana: number;
    reuniones_semana: number;
    ganadas_mes: number;
    /** No llega si el rol no ve montos (P49). */
    monto_ganado_mes?: number;
    abiertas: number;
    turnos_semana?: number;
    atendidos_semana?: number;
    no_vinieron_semana?: number;
    /** T2: confirmados en los últimos 7 días que nadie marcó (ni vino ni no vino). */
    sin_marcar_semana?: number;
    /** CV-72: la semana anterior, para comparar. */
    charlas_semana_anterior?: number;
    turnos_semana_anterior?: number;
  };
  /** CV-72: la franja del día, según el rubro. */
  tu_dia?: TuDia | null;
  /** CV-72: no llega si la persona no ve montos (P49) o eligió no verla en Hoy. */
  plata?: PlataHoy | null;
  ver_plata?: { permiso: boolean; mostrar: boolean };
  /** Qué hace la empresa: vende (embudo) y/o da turnos. */
  perfil?: { ventas: boolean; turnos: boolean; tipo?: TipoNegocio | null };
  turnos?: { hoy: TurnoHoy[]; solo_mios?: boolean; por_confirmar: number; por_confirmar_proximos?: TurnoPorConfirmar[]; link: string | null } | null;
  /** Datos de los gráficos chicos del panel de arriba. */
  graficos?: {
    /** Mensajes recibidos por día, los últimos 7 (el último es hoy). */
    mensajes_dia: Array<{ dia: string; cantidad: number }>;
    /** Oportunidades abiertas por etapa, en el orden del embudo. */
    etapas: Array<{ id: string; nombre: string; cantidad: number; monto: number }>;
    tareas: { vencidas: number; hoy: number; hechas_hoy: number };
    /** Reuniones y turnos por día, los próximos 7 (el primero es hoy). */
    agenda: Array<{ dia: string; reuniones: number; turnos: number }>;
  };
}

/** Tanda 16: algo que otra persona le asignó a quien mira (Hoy → "Te asignaron"). */
export interface TeAsignaron {
  tipo: 'tarea' | 'oportunidad' | 'proyecto';
  id: string;
  titulo: string;
  /** "Vence hoy 18:00", el próximo paso o el cliente. */
  detalle: string | null;
  vencida: boolean;
  /** Quién se lo pasó. */
  por: string;
  at: string;
  link: string;
}

/** Lo que espera que alguien lo confirme (los próximos, desde ahora). */
export interface TurnoPorConfirmar {
  id: string;
  start_at: string;
  status: EstadoTurno;
  contact_name_snapshot?: string | null;
  contact_name?: string | null;
  guests?: number | null;
  mesa?: { name: string } | null;
  service?: { name: string } | null;
  staff?: { name: string } | null;
  contact: { id: string; name: string; phone?: string | null } | null;
}

export interface TurnoHoy {
  id: string;
  /** CV-67: en un restaurante, Hoy muestra reservas de mesa con la forma de un turno. */
  reserva?: boolean;
  start_at: string;
  end_at: string;
  status: EstadoTurno;
  source: string;
  contact_name_snapshot: string | null;
  /** CV-22: para quién es, si no es el contacto que lo pidió. */
  a_nombre_de?: string | null;
  service: { name: string; price: number | null; currency: string } | null;
  staff: { id: string; name: string; color: string | null } | null;
  contact: { id: string; name: string; phone: string | null } | null;
}

/** CV-72 · "Tu día": un bloque de la franja (turno, clase o reunión). */
export interface BloqueDia {
  id: string;
  inicio: string;
  fin: string;
  /** Estado del turno, o 'clase' | 'cancelada' | 'movida' | 'reunion'. */
  estado: string;
  titulo: string;
  detalle: string | null;
  anotados?: number;
  cupo?: number;
}

export interface FilaDia {
  id: string | null;
  nombre: string | null;
  color: string | null;
  /** Lo que hace la persona (Estilista, Manicuría), o los lugares de la mesa. */
  detalle?: string | null;
  /** Mesas: la zona (Salón, Vereda…). */
  grupo?: string | null;
  /** Horario de atención, en minutos del día. */
  franjas: Array<[number, number]>;
  bloques: BloqueDia[];
  /** Lo libre de acá en adelante que alcanza para un turno. */
  huecos: Array<{ inicio: string; fin: string; minutos: number }>;
}

export interface TuDia {
  tipo: 'turnos' | 'clases' | 'mesas' | 'agenda';
  dia: string;
  /** Minutos del día que se dibujan. */
  desde: number;
  hasta: number;
  cerrado: string | null;
  filas: FilaDia[];
  /** Restaurante: mesas y personas en cada media hora. */
  curva?: Array<{ minuto: number; mesas: number; personas: number }>;
  mesas_total?: number;
  franjas?: Array<[number, number]>;
  resumen: {
    cantidad: number;
    ocupacion?: number | null;
    huecos?: number;
    minutos_libres?: number;
    no_vinieron?: number;
    por_confirmar?: number;
    anotados?: number;
    lugares_libres?: number;
    llenas?: number;
    personas?: number;
    pico?: { minuto: number; mesas: number } | null;
  };
}

export type PlataHoy =
  | {
      tipo: 'turnos';
      hoy: { estimado: number };
      semana: { facturado: number; perdido_por_ausencias: number; semana_anterior: number; dias: Array<{ dia: string; valor: number }> };
    }
  | {
      tipo: 'ventas';
      /** La moneda en la que trabaja el negocio (los pesos y los dólares no se suman). */
      moneda?: Moneda;
      hoy: { en_juego: number };
      semana: { ganado: number; semana_anterior: number; dias: Array<{ dia: string; valor: number }> };
    };

export interface HoyTarea {
  id: string;
  title: string;
  due_date: string;
  priority: 'baja' | 'media' | 'alta' | null;
  status: string;
  contact_id: string | null;
  lead_id: string | null;
  contact: { id: string; name: string } | null;
}

export interface Reportes {
  ok: boolean;
  periodo: { id: string; desde: string; hasta: string };
  /** La persona elegida (null: todo el equipo). */
  persona?: string | null;
  resumen: {
    oportunidades_nuevas: number;
    ganadas: number;
    perdidas: number;
    tasa_cierre: number | null;
    /** No llega si el rol no ve montos (P49). */
    monto_ganado?: { ARS: number; USD: number };
    ciclo_dias: number | null;
    charlas_nuevas: number;
    mensajes_recibidos: number;
    primera_respuesta_min: number | null;
    primera_respuesta_persona_min: number | null;
    reuniones: number;
    reuniones_bot: number;
    tareas_hechas: number;
  };
  embudo: { id: string; nombre: string; cantidad: number; paso: number | null }[];
  motivos: { nombre: string; cantidad: number }[];
  tiempo_por_etapa: { id: string; nombre: string; dias: number | null; casos: number }[];
  por_rubro: { nombre: string; total: number; avanzaron: number; ganadas: number }[];
  por_origen: { nombre: string; total: number; avanzaron: number; ganadas: number }[];
  /** V4 (Bloque 11): qué origen trae plata. Sin el permiso de montos no llega `monto`. */
  plata_por_origen: { nombre: string; canal?: string | null; charlas: number; oportunidades: number; ganadas: number; monto?: number; /** V2: lo ganado en dólares, aparte. */ monto_usd?: number; /** CV-162: las demás monedas, cada una aparte. */ monto_otras?: Record<string, number> }[];
  etapa_intermedia: string;
  quien_responde: { nombre: string; cantidad: number }[];
  perfil: { principal: string; ventas: boolean; turnos: boolean };
  /** Qué buscan (necesidades de la plantilla) y zonas (inmobiliaria). */
  por_necesidad: Reportes['por_rubro'];
  por_zona: Reportes['por_rubro'];
  turnos: ReporteTurnos | null;
}

export interface ReporteTurnos {
  /** Clientes que venían seguido y hace rato no vuelven. */
  recuperar: {
    id: string;
    nombre: string;
    telefono: string | null;
    visitas: number;
    ultima: string;
    dias: number;
    servicio: string | null;
  }[];
  resumen: {
    turnos: number;
    atendidos: number;
    no_vinieron: number;
    ausentismo: number | null;
    cancelados: number;
    /** La plata no llega si el rol no ve montos (P49). */
    facturado?: number | null;
    /** AU-48: lo facturado en dólares, aparte (no se suma a los pesos). */
    facturado_usd?: number | null;
    /** M3: en mesas, las personas (cubiertos) de las reservas y de las que vinieron. */
    personas?: number;
    personas_vinieron?: number;
    /** AU-49: qué tan llenas estuvieron las clases, en promedio (%). */
    llenado_clases?: number | null;
    perdido_por_ausencias?: number | null;
    ticket_promedio?: number | null;
    clientes: number;
    clientes_nuevos: number;
    vuelven: number | null;
    ocupacion: number | null;
    reservados_online: number | null;
    anticipacion_dias: number | null;
  };
  proximos: { turnos: number; ocupacion: number | null; para_confirmar: number };
  por_servicio: { nombre: string; turnos: number; facturado?: number | null; /** M3: en mesas. */ personas?: number }[];
  por_persona: {
    id: string;
    nombre: string;
    color: string | null;
    turnos: number;
    atendidos: number;
    no_vinieron: number;
    facturado?: number;
    ocupacion: number | null;
  }[];
  por_dia: { nombre: string; turnos: number }[];
  por_hora: { hora: string; turnos: number }[];
  por_origen: { nombre: string; cantidad: number }[];
  motivos_cancelacion: { nombre: string; cantidad: number }[];
}

export const reportesApi = {
  /** `persona`: el id de alguien del equipo (sin ella, todo el equipo). */
  get: (periodo: string, persona?: string | null) => apiFetch<Reportes>(`/api/reportes?periodo=${encodeURIComponent(periodo)}${persona ? `&persona=${encodeURIComponent(persona)}` : ''}`),
};

/** CV-171: tickets de ayuda. */
export type EstadoTicket = 'abierto' | 'respondido' | 'resuelto';
export interface Ticket {
  id: string;
  numero: number;
  workspace_id: string;
  creado_por: string | null;
  creado_nombre: string | null;
  creado_email: string | null;
  asunto: string;
  pantalla: string | null;
  estado: EstadoTicket;
  resuelto_at: string | null;
  created_at: string;
  updated_at: string;
  empresa?: { id: string; name: string; commercial_name: string | null } | null;
}
export interface MensajeTicket {
  id: string;
  de: 'cliente' | 'halyon';
  autor_nombre: string | null;
  texto: string;
  created_at: string;
}
export const ticketsApi = {
  lista: () => apiFetch<{ ok: boolean; tickets: Ticket[] }>('/api/ayuda/tickets').then((r) => r.tickets),
  nuevo: (b: { asunto: string; texto: string; pantalla?: string | null }) => apiFetch<{ ok: boolean; ticket: Ticket }>('/api/ayuda/tickets', { method: 'POST', body: JSON.stringify(b) }).then((r) => r.ticket),
  ver: (id: string) => apiFetch<{ ok: boolean; ticket: Ticket; mensajes: MensajeTicket[] }>(`/api/ayuda/tickets/${id}`),
  responder: (id: string, texto: string) => apiFetch<{ ok: boolean; mensajes: MensajeTicket[]; estado: EstadoTicket }>(`/api/ayuda/tickets/${id}/mensajes`, { method: 'POST', body: JSON.stringify({ texto }) }),
  resuelto: (id: string) => apiFetch<{ ok: boolean; estado: EstadoTicket }>(`/api/ayuda/tickets/${id}/resuelto`, { method: 'POST' }),
};
export const superTicketsApi = {
  lista: (estado?: EstadoTicket | null) => apiFetch<{ ok: boolean; tickets: Ticket[]; abiertos: number }>(`/api/super/tickets${estado ? `?estado=${estado}` : ''}`),
  ver: (id: string) => apiFetch<{ ok: boolean; ticket: Ticket; mensajes: MensajeTicket[] }>(`/api/super/tickets/${id}`),
  responder: (id: string, texto: string, resolver = false) => apiFetch<{ ok: boolean; mensajes: MensajeTicket[]; estado: EstadoTicket }>(`/api/super/tickets/${id}/mensajes`, { method: 'POST', body: JSON.stringify({ texto, resolver }) }),
  estado: (id: string, estado: EstadoTicket) => apiFetch<{ ok: boolean; estado: EstadoTicket }>(`/api/super/tickets/${id}`, { method: 'PATCH', body: JSON.stringify({ estado }) }),
};

export const embudoApi = {
  /** CV-175: si cada consulta nueva (WhatsApp, Instagram o Facebook) entra sola al embudo. */
  /** CV-191: prender o apagar el Embudo (sale del menú; lo cargado queda). */
  usar: (usar: boolean) => apiFetch<{ ok: boolean; usar: boolean }>('/api/embudo/usar', { method: 'PUT', body: JSON.stringify({ usar }) }),
  entrada: (activo: boolean) => apiFetch<{ ok: boolean; embudo_auto: { activo: boolean } }>('/api/embudo/entrada', { method: 'PUT', body: JSON.stringify({ activo }) }),
  /** V5 (Bloque 11): qué puede necesitar cada oportunidad y los datos extra que se cargan. */
  guardarOpciones: (b: { necesidades: Array<{ id?: string; nombre: string; titulo?: string }>; campos: Array<{ id?: string; nombre: string; tipo?: 'texto' | 'dominio' }> }) =>
    apiFetch<{ ok: boolean; necesidades: NecesidadDef[]; campos: CampoDef[] }>('/api/embudo/opciones', { method: 'PUT', body: JSON.stringify(b) }),
  guardarEtapas: (etapas: Array<{ id?: string; nombre: string; tipo: 'abierta' | 'ganada' | 'perdida'; diasFrio?: number; terminadoCuando?: string }>) =>
    apiFetch<{ ok: boolean; etapas: Array<{ id: string; nombre: string; tipo: 'abierta' | 'ganada' | 'perdida'; diasFrio?: number; terminadoCuando?: string }> }>('/api/embudo/etapas', {
      method: 'PUT',
      body: JSON.stringify({ etapas }),
    }),
};

export interface MensajeAsistente {
  rol: 'usuario' | 'asistente';
  texto: string;
}
export type AccionAsistente =
  | { tipo: 'tarea'; id: string; titulo: string; cuando: string | null }
  | { tipo: 'nota'; id: string; contacto: string; contacto_id: string };

/** Qué se practica en el Laboratorio de Pipo (Bloque 16): una por rubro; con turnos, la de su tipo. */
export type PracticaPipo = 'ventas' | 'inmobiliaria' | 'servicios' | 'clases' | 'gastronomia';

/** En qué pantalla está la persona (P2, Bloque 17). La API lo valida contra el rol. */
export type PantallaPipo = 'general' | 'hoy' | 'embudo' | 'chats' | 'correo' | 'contacto' | 'productos' | 'propiedades' | 'turnos' | 'reportes' | 'pedidos';

/** Lo que la app le cuenta a Pipo de la pantalla (la API lo valida y descarta lo que no corresponde). */
export interface ContextoPipo {
  contact_id?: string | null;
  lead_id?: string | null;
  pantalla?: PantallaPipo | null;
  conversacion_id?: string | null;
  periodo?: string | null;
}

/**
 * Una acción que Pipo propone y la persona confirma (P3, Bloque 17). `datos`
 * es lo que va a la ruta de siempre (tareas, notas, oportunidades, agenda,
 * turnos, reservas, contactos) cuando se toca Confirmar.
 */
export type PropuestaPipo =
  | { id: string; tipo: 'tarea'; resumen: string; datos: { title: string; due_date: string | null; contact_id: string | null; lead_id: string | null; assigned_to: string | null; status: 'pendiente'; priority: 'media' }; extra: { contacto: string | null } }
  | { id: string; tipo: 'nota'; resumen: string; datos: { texto: string; contact_id: string }; extra: { contacto: string } }
  | { id: string; tipo: 'etapa'; resumen: string; datos: { stage: string; motivo_descarte?: string }; extra: { oportunidad_id: string; oportunidad: string; de: string; etapas: { id: string; nombre: string; tipo: 'abierta' | 'ganada' | 'perdida' }[] } }
  | { id: string; tipo: 'proximo_paso'; resumen: string; datos: { proxima_accion: string; proxima_accion_at: string | null }; extra: { oportunidad_id: string; oportunidad: string; antes: string | null } }
  | { id: string; tipo: 'cita'; resumen: string; datos: { titulo: string; inicio: string; fin: string; contact_id: string | null; lead_id: string | null; origen: 'manual' | 'charla' | 'oportunidad' }; extra: { contacto: string | null; cita: 'reunión' | 'visita'; minutos: number } }
  | { id: string; tipo: 'turno' | 'clase'; resumen: string; datos: { servicio_id: string; inicio: string; contacto_id: string | null; nombre?: string }; extra: { contacto: string | null; servicio: string; libres: { inicio: string; texto: string }[] } }
  | { id: string; tipo: 'reserva'; resumen: string; datos: { inicio: string; personas: number; contacto_id: string | null; nombre?: string }; extra: { contacto: string | null; libres: { inicio: string; texto: string }[] } }
  | { id: string; tipo: 'contacto'; resumen: string; datos: { name: string; phone: string | null; email: string | null; company: string | null; source: 'directo' }; extra: Record<string, never> }
  | { id: string; tipo: 'respuesta'; resumen: string; datos: { texto: string }; extra: { conversacion_id: string; canal: string } }
  // CV-170: un pedido y el cambio de estado de un pedido
  | { id: string; tipo: 'pedido'; resumen: string; datos: Required<Pick<DatosPedido, 'items'>> & DatosPedido; extra: { contacto: string | null; total: number; moneda: Moneda; conversacion_id: string | null } }
  | { id: string; tipo: 'estado_pedido'; resumen: string; datos: { estado: EstadoPedido; motivo: string | null }; extra: { pedido_id: string; numero: number; de: string; a: string } };

type PedidoAsistente = { modo: 'ayuda' | 'entrenador'; mensajes: MensajeAsistente[]; contexto?: ContextoPipo; semilla?: number; practica?: PracticaPipo | null };
type RespuestaAsistente = { ok: boolean; texto: string; acciones: AccionAsistente[]; propuestas?: PropuestaPipo[]; pantalla?: PantallaPipo; termino?: boolean; practica?: PracticaPipo };

/** Lo que la app hace mientras Pipo responde en vivo (14/10). */
export interface AlResponderEnVivo {
  /** Un pedazo más del texto. */
  texto: (t: string) => void;
  /** Borrar lo mostrado (iba a usar una herramienta, o contestó la otra IA). */
  reiniciar: () => void;
  /** Qué está mirando ("Mirando tu día…"). */
  estado: (texto: string) => void;
}

const conListas = (r: RespuestaAsistente) => ({ ...r, acciones: r.acciones ?? [], propuestas: r.propuestas ?? [] });

/**
 * 14/10 (Maxi): Pipo responde de a poco, como ChatGPT (OpenAI o Claude). Si algo no deja
 * leer de a poco (un proxy, una sesión vencida, un control de antes de empezar), pide la
 * respuesta como siempre: nunca queda sin contestar por esto.
 */
async function conversarEnVivo(body: PedidoAsistente, al: AlResponderEnVivo) {
  const path = '/api/asistente/en-vivo';
  const user = auth.currentUser;
  const token = user ? await user.getIdToken() : null;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...encabezadosDeContexto(path) },
      body: JSON.stringify(body),
    });
  } catch {
    return asistenteApi.conversar(body);
  }
  // Los controles de antes de empezar (sesión, permiso, límite) responden en JSON: por el camino de siempre
  if (!res.ok || !res.body || !(res.headers.get('content-type') ?? '').includes('text/event-stream')) return asistenteApi.conversar(body);
  const lector = res.body.getReader();
  const deco = new TextDecoder();
  let resto = '';
  let final: RespuestaAsistente | null = null;
  let falla: { status?: number; code?: string; error?: string } | null = null;
  for (;;) {
    const { value, done } = await lector.read();
    if (done) break;
    resto += deco.decode(value, { stream: true });
    let corte;
    while ((corte = resto.indexOf('\n\n')) >= 0) {
      const bloque = resto.slice(0, corte);
      resto = resto.slice(corte + 2);
      const evento = /^event: (.+)$/m.exec(bloque)?.[1];
      const crudo = /^data: (.+)$/m.exec(bloque)?.[1];
      if (!evento) continue;
      let dato: Record<string, unknown> = {};
      try {
        dato = crudo ? JSON.parse(crudo) : {};
      } catch {
        continue;
      }
      if (evento === 'texto') al.texto(String(dato.t ?? ''));
      else if (evento === 'reiniciar') al.reiniciar();
      else if (evento === 'estado') al.estado(String(dato.texto ?? ''));
      else if (evento === 'fin') final = dato as unknown as RespuestaAsistente;
      else if (evento === 'error') falla = dato;
    }
  }
  if (final) return conListas(final);
  if (falla) throw new ApiError(falla.error || 'La IA no respondió. Probá de nuevo en un rato.', falla.status ?? 502, falla.code);
  throw new ApiError('Se cortó la respuesta. Probá de nuevo.', 502);
}

export const asistenteApi = {
  conversar: (body: PedidoAsistente) =>
    apiFetch<RespuestaAsistente>('/api/asistente', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then(conListas),
  conversarEnVivo,
  /** "✨ Escribir con Pipo": la descripción de un producto o de una propiedad (no guarda nada). */
  escribir: (body: { tipo: 'producto' | 'propiedad'; datos: Record<string, string | number | boolean | null>; foto?: string | null }) =>
    apiFetch<{ ok: boolean; texto: string }>('/api/asistente/escribir', { method: 'POST', body: JSON.stringify(body) }).then((r) => r.texto),
};

export interface AjustesBot {
  ok: boolean;
  ia_prendida: boolean;
  whatsapp: { conectado: boolean; cuenta: string | null };
  bot_prendido: boolean;
  /** Bot por cuenta (1.6): cada WhatsApp con su interruptor y (Bloque 16 bis) su agente propio. */
  bot_por_cuenta: BotDeNumero[];
  /** Tanda 16: "Respuestas a comentarios" de cada Instagram y Facebook. */
  comentarios_por_cuenta?: { id: string; nombre: string; canal: string; conectada: boolean; modo: ModoComentarios }[];
  /** Bloque 16 bis: lo que se puede elegir para cada número. */
  tareas_disponibles: { id: TareaBot; nombre: string }[];
  herramientas_disponibles: { id: HerramientaBot; tarea: TareaBot | null; nombre: string }[];
  equipo: { id: string; nombre: string; /** CV-16 */ foto?: string | null; descripcion?: string | null }[];
  hay_horario_negocio: boolean;
  prompt: string;
  prompt_por_defecto: string;
  limite: { mensajes: number; ventana_min: number };
  consumo_mes: { pedidos: number; pedidos_bot: number; usd: number; tope_usd: number };
  /** Lo que se elige en el asistente del agente (P25). */
  opciones: {
    rubro: string;
    sin_precios: boolean;
    responsable: string | null;
    /** CV-121: cómo le habla a los clientes; trato_elegido = lo eligió (si no, es el de su país). */
    trato: TratoBot;
    trato_elegido: boolean;
    asistente: RespuestasAsistente | null;
    /** Saludo y cierre propios (D2); vacío = los cálidos por defecto. */
    saludo: string | null;
    cierre: string | null;
    /** PR-4: guardar solo lo confiable de las charlas sin preguntar. */
    autoguardar_confiable: boolean;
    /** Bloque 17: cuándo responde y a quién deriva, para toda la empresa (los números lo heredan). */
    horario?: HorarioBot;
    derivar_a?: Partial<Record<TareaBot, string>>;
  };
  /** Cómo saluda y cierra hoy (texto de las instrucciones). */
  saludo_y_cierre: string;
  /** Correcciones del dueño (D3): el agente las respeta de ahí en más. */
  correcciones: CorreccionBot[];
  /** Laboratorio del agente (PR-8): cuántos casos hay y el último resultado, en resumen. */
  laboratorio: { casos: number; ultimo: { cuando: string; resumen: ResumenLaboratorio; con_prompt_sin_guardar: boolean; numero?: { id: string; nombre: string } | null } | null };
}

/** Bloque 16 bis: lo que puede hacer el agente de un número. */
export type TareaBot = 'turnos' | 'ventas' | 'atencion';
export type HerramientaBot = 'turnos' | 'calificar' | 'cita' | 'propiedades' | 'datos';
export interface HorarioBot {
  modo: 'siempre' | 'dentro' | 'fuera' | 'propio';
  dias?: number[];
  desde?: string;
  hasta?: string;
}
/** Lo propio de un número (lo que falta se hereda de la configuración general). */
export interface BotPropio {
  tareas?: (TareaBot | 'todo')[];
  prompt?: string;
  saludo?: string;
  cierre?: string;
  horario?: HorarioBot;
  herramientas?: HerramientaBot[];
  derivar_a?: Partial<Record<TareaBot, string>>;
}
export interface BotDeNumero {
  id: string;
  nombre: string;
  /** whatsapp, instagram o facebook: el agente atiende los mensajes de los tres. */
  canal?: string;
  detalle: string | null;
  conectada: boolean;
  prendido: boolean;
  bot: BotPropio;
  /** Las tareas que hace de verdad (con lo heredado). */
  tareas: TareaBot[];
  tareas_texto: string;
}
/** Para guardar: null vuelve a lo general. */
export type CambioBotNumero = { [K in keyof BotPropio]?: BotPropio[K] | null };

export interface CorreccionBot {
  id: string;
  cliente: string;
  respondio: string | null;
  deberia: string;
  cuando: string;
  por: string | null;
}

export interface ResumenLaboratorio {
  bien: number;
  atencion: number;
  mal: number;
  total: number;
}

export type VeredictoLab = 'bien' | 'atencion' | 'mal';

export interface CasoLaboratorio {
  id: string;
  titulo: string;
  espera: string[];
  vueltas: Array<{ cliente: string; respuesta: string; haria: { herramienta: string; que: string; datos: Record<string, unknown> }[]; freno_precio: boolean }>;
  veredicto: VeredictoLab;
  etiqueta: 'en_lo_suyo' | 'pidio_datos' | 'derivo' | 'invento' | 'no_supo';
  motivo: string;
}

export interface Laboratorio {
  cuando: string;
  duracion_ms: number;
  con_prompt_sin_guardar: boolean;
  resumen: ResumenLaboratorio;
  casos: CasoLaboratorio[];
  /** Bloque 16 bis: de qué número fue (null = el general). */
  numero?: { id: string; nombre: string } | null;
}

/** El contacto y la oportunidad "de prueba" que el agente va armando en Probar el agente (D1). */
export type EstadoPrueba = { contacto?: Record<string, unknown> | null; lead?: Record<string, unknown> | null; turno?: Record<string, unknown> | null; reunion?: string | null; derivada?: boolean; tema?: TareaBot | null };

/** Respuestas del asistente que arma las instrucciones del agente. */
export type RespuestasAsistente = Partial<{
  que_hace: string;
  donde: string;
  horarios: string;
  da_precios: boolean;
  precios_texto: string;
  tono: 'cercano' | 'profesional' | 'divertido';
  preguntas: string;
  evitar: string;
  responsable: string;
}>;

export type OpcionesBot = { sin_precios?: boolean; responsable?: string | null; trato?: TratoBot };
/** CV-121 (10/10): de vos, de tú o de usted. */
export type TratoBot = 'vos' | 'tu' | 'usted';
/** CV-120: lo que la entrevista con Pipo saca de las respuestas (null = no lo dijo). */
export type OpcionesEntrevista = { da_precios: boolean | null; responsable: string | null; trato: TratoBot | null };

/** Entrevista con Pipo (05/10). */
export interface MensajeEntrevista {
  rol: 'pipo' | 'dueno';
  texto: string;
}

/** Lo que Pipo aprendió de las charlas del equipo (05/10): nunca se aplica solo. */
export interface SugerenciaBot {
  id: string;
  texto: string;
  ejemplo: string | null;
  estado: 'nueva' | 'agregada' | 'descartada';
  cuando: string;
}
export interface AprendizajeBot {
  cuando: string;
  respuestas_leidas: number;
  sugerencias: SugerenciaBot[];
}

/** CV-218: lo que el negocio elige para los comentarios de Instagram y Facebook. */
export interface GatilloComentario { id?: string; palabras: string[]; publica: string; privado: string; activo: boolean }
export interface AjustesComentarios { instrucciones: string; privado: { activo: boolean; texto: string }; gatillos: GatilloComentario[] }
export interface PruebaComentario { tipo: 'gatillo' | 'responder' | 'privado' | 'queja' | 'insulto' | 'spam' | 'vacia'; palabra?: string; publica: string | null; privado: string | null; motivo?: string }

export const ajustesApi = {
  comentarios: () => apiFetch<{ ok: boolean; comentarios: AjustesComentarios }>('/api/ajustes/comentarios').then((r) => r.comentarios),
  guardarComentarios: (c: Partial<AjustesComentarios>) => apiFetch<{ ok: boolean; comentarios: AjustesComentarios }>('/api/ajustes/comentarios', { method: 'PUT', body: JSON.stringify(c) }).then((r) => r.comentarios),
  probarComentario: (texto: string) => apiFetch<PruebaComentario & { ok: boolean }>('/api/ajustes/comentarios/probar', { method: 'POST', body: JSON.stringify({ texto }) }),
  bot: () => apiFetch<AjustesBot>('/api/ajustes/bot'),
  guardarBot: (c: Partial<{ prompt: string; ia_prendida: boolean; bot_prendido: boolean; bot_cuentas: Record<string, boolean>; comentarios_cuentas: Record<string, ModoComentarios>; limite_mensajes: number; limite_ventana_min: number; sin_precios: boolean; responsable: string | null; trato: TratoBot | null; asistente: RespuestasAsistente | null; saludo: string | null; cierre: string | null; autoguardar_confiable: boolean; horario: HorarioBot; derivar_a: Partial<Record<TareaBot, string | null>> | null }>) =>
    apiFetch<AjustesBot>('/api/ajustes/bot', { method: 'PUT', body: JSON.stringify(c) }),
  /** 05/10: un paso de la entrevista con Pipo (la próxima pregunta o las instrucciones). */
  entrevista: (charla: MensajeEntrevista[]) =>
    apiFetch<{ listo: boolean; pregunta?: string; instrucciones?: string; resumen?: string | null; opciones?: OpcionesEntrevista }>('/api/ajustes/bot/entrevista', { method: 'POST', body: JSON.stringify({ charla }) }),
  /** 05/10: lo que Pipo aprendió de las charlas del equipo. */
  aprendizaje: () => apiFetch<{ aprendizaje: AprendizajeBot | null }>('/api/ajustes/bot/aprender').then((r) => r.aprendizaje),
  aprender: () => apiFetch<{ nuevas: number; respuestas_leidas: number; aprendizaje: AprendizajeBot }>('/api/ajustes/bot/aprender', { method: 'POST', body: '{}' }),
  marcarSugerencia: (id: string, estado: 'agregada' | 'descartada') =>
    apiFetch<{ aprendizaje: AprendizajeBot }>(`/api/ajustes/bot/aprender/${id}`, { method: 'PATCH', body: JSON.stringify({ estado }) }).then((r) => r.aprendizaje),
  armarBot: (respuestas: RespuestasAsistente) =>
    apiFetch<{ ok: boolean; prompt: string }>('/api/ajustes/bot/armar', { method: 'POST', body: JSON.stringify({ respuestas }) }).then((r) => r.prompt),
  probarBot: (mensajes: { rol: 'cliente' | 'bot'; texto: string }[], prompt: string | null, opciones?: OpcionesBot, estado?: EstadoPrueba | null, cuentaId?: string | null) =>
    apiFetch<{ ok: boolean; respuesta: string; haria: { herramienta: string; que: string; datos: Record<string, unknown> }[]; freno_precio: boolean; estado: EstadoPrueba; tema: { id: TareaBot; nombre: string; cambio: boolean } | null }>('/api/ajustes/bot/probar', {
      method: 'POST',
      body: JSON.stringify({ mensajes, prompt, ...(opciones ? { opciones } : {}), ...(estado ? { estado } : {}), ...(cuentaId ? { cuenta_id: cuentaId } : {}) }),
    }),
  /** Bloque 16 bis: el agente propio de un número (null = volver a lo general). */
  guardarBotNumero: (id: string, c: CambioBotNumero) => apiFetch<AjustesBot>(`/api/ajustes/bot/numero/${id}`, { method: 'PUT', body: JSON.stringify(c) }),
  /** D3: el dueño corrige una respuesta y el agente la respeta de ahí en más. */
  corregirBot: (b: { cliente: string; respondio?: string | null; deberia: string }) =>
    apiFetch<{ ok: boolean; correcciones: CorreccionBot[] }>('/api/ajustes/bot/correcciones', { method: 'POST', body: JSON.stringify(b) }).then((r) => r.correcciones),
  borrarCorreccion: (id: string) => apiFetch<{ ok: boolean; correcciones: CorreccionBot[] }>(`/api/ajustes/bot/correcciones/${id}`, { method: 'DELETE' }).then((r) => r.correcciones),
  /** PR-8: el laboratorio del agente (último resultado y correrlo). */
  laboratorio: () => apiFetch<{ ok: boolean; laboratorio: Laboratorio | null; pipo: string | null; etiquetas: Record<string, string> }>('/api/ajustes/bot/laboratorio'),
  correrLaboratorio: (prompt: string | null, opciones?: OpcionesBot, cuentaId?: string | null) =>
    apiFetch<{ ok: boolean; laboratorio: Laboratorio; pipo: string; etiquetas: Record<string, string> }>('/api/ajustes/bot/laboratorio', { method: 'POST', body: JSON.stringify({ prompt, ...(opciones ? { opciones } : {}), ...(cuentaId ? { cuenta_id: cuentaId } : {}) }) }),
};

export const yoApi = {
  /** Mis datos (FB-G1): nombre y teléfono. */
  cambiar: (b: { name?: string; telefono?: string | null }) => apiFetch<{ ok: boolean; me: MiDato }>('/api/yo', { method: 'PATCH', body: JSON.stringify(b) }),
  /** CV-42: la foto de perfil (data URL chica), o null para sacarla. */
  foto: (foto: string | null) => apiFetch<{ ok: boolean; foto: string | null }>('/api/yo/foto', { method: 'PUT', body: JSON.stringify({ foto }) }),
};

/** Quién usa la app en esta empresa. */
export interface MiDato {
  id: string;
  name: string | null;
  email: string;
  role: TeamRole;
  telefono?: string | null;
  rol_personalizado?: string | null;
  /** Nombre del rol propio, si tiene uno ("Cadete"). */
  rol_nombre?: string | null;
  /** CV-42: la foto que subió (si no hay, se usa la de Google). */
  avatar_url?: string | null;
}

// ─── Roles por sección (FB-G3, FB-G4) ───────────────────────────────────────

export type SeccionAcceso = 'charlas' | 'contactos' | 'embudo' | 'proyectos' | 'agenda' | 'tareas' | 'turnos';
export type NivelAcceso = 'no' | 'ver' | 'editar';
export type Accesos = Record<SeccionAcceso, NivelAcceso>;

export interface RolConAccesos {
  id: string;
  nombre: string;
  ayuda: string;
  propio: boolean;
  ajustable: boolean;
  base?: TeamRole;
  secciones: Accesos;
  permisos: Permisos;
  personas: number;
}

export const rolesApi = {
  list: () =>
    apiFetch<{
      ok: boolean;
      secciones: { id: SeccionAcceso; nombre: string }[];
      permisos: { id: PermisoClave; nombre: string; ayuda: string }[];
      roles: RolConAccesos[];
      vendedor_ve: 'todo' | 'lo_suyo';
    }>('/api/roles'),
  crear: (b: { nombre: string; base: 'vendedor' | 'operador' | 'viewer'; secciones?: Partial<Accesos>; permisos?: Partial<Permisos> }) =>
    apiFetch<{ ok: boolean; rol: RolConAccesos }>('/api/roles', { method: 'POST', body: JSON.stringify(b) }),
  cambiar: (id: string, b: { nombre?: string; secciones?: Partial<Accesos>; permisos?: Partial<Permisos> }) =>
    apiFetch<{ ok: boolean }>(`/api/roles/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(b) }),
  borrar: (id: string) => apiFetch<{ ok: boolean }>(`/api/roles/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export const hoyApi = {
  get: (todo = false) => apiFetch<DatosHoy>(`/api/hoy${todo ? '?todo=1' : ''}`),
  /** CV-72: "Mostrar la plata en Hoy" (Mi cuenta). permiso: si el rol ve montos. */
  preferencias: () => apiFetch<{ ok: boolean; plata: { permiso: boolean; mostrar: boolean } }>('/api/hoy/preferencias'),
  cambiarPreferencias: (b: { plata: boolean }) =>
    apiFetch<{ ok: boolean; plata: { permiso: boolean; mostrar: boolean } }>('/api/hoy/preferencias', { method: 'PUT', body: JSON.stringify(b) }),
};

export interface Aviso {
  id: string;
  tipo: string;
  titulo: string;
  cuerpo: string | null;
  link: string | null;
  leida_at: string | null;
  created_at: string;
}

export const avisosApi = {
  list: () => apiFetch<{ ok: boolean; avisos: Aviso[]; sin_leer: number }>('/api/notificaciones'),
  marcarLeidos: (ids?: string[]) =>
    apiFetch<{ ok: boolean }>('/api/notificaciones/leidas', { method: 'POST', body: JSON.stringify(ids ? { ids } : {}) }),
  /** CV-34: saca de la campana los avisos ya vistos (solo para esta persona). */
  limpiar: () => apiFetch<{ ok: boolean; limpiados: number }>('/api/notificaciones/limpiar', { method: 'POST', body: '{}' }),
};

/**
 * El Google Calendar conectado no se pudo leer (A11): no se ofrecen horarios
 * (nunca se toma como "todo libre"). El mensaje es para mostrar tal cual.
 */
export class AgendaNoDisponible extends Error {
  constructor(aviso?: string) {
    super(aviso || 'No pudimos revisar la agenda. Probá de nuevo en un rato.');
  }
}

/** Mi cuenta → Notificaciones (A5.3): avisos en el celular y la compu. */
export type TipoAvisoPush = 'mensaje' | 'charla' | 'comentario' | 'turno' | 'tarea' | 'canal' | 'sistema';
export interface PreferenciasAvisos {
  tipos: Partial<Record<TipoAvisoPush, boolean>>;
  sonido: boolean;
  silencio: { desde: string; hasta: string } | null;
  solo_mio: boolean;
  /** CV-160: el resumen del día por mail, a la hora que elija. */
  mail_diario: { activo: boolean; hora: string };
  /** CV-160: el resumen de la semana por mail (dia: 0 = domingo). */
  mail_semanal: { activo: boolean; dia: number; hora: string };
  /** CV-160: consejos y novedades de Halyon. */
  novedades: boolean;
}
export interface DispositivoAvisos {
  id: string;
  nombre: string | null;
  apagados: TipoAvisoPush[];
  ultimo_aviso_at: string | null;
  created_at: string;
  huella: string;
}
export interface MisAvisos {
  push: { disponible: boolean; clave_publica: string | null; simulado: boolean };
  tipos: { id: TipoAvisoPush; nombre: string; ayuda: string }[];
  preferencias: PreferenciasAvisos;
  dispositivos: DispositivoAvisos[];
  /** CV-160: si los mails del sistema están listos para salir. */
  mails?: boolean;
}
export const misAvisosApi = {
  ver: () => apiFetch<{ ok: boolean } & MisAvisos>('/api/yo/avisos'),
  cambiar: (p: Partial<PreferenciasAvisos>) => apiFetch<{ ok: boolean } & MisAvisos>('/api/yo/avisos', { method: 'PUT', body: JSON.stringify(p) }),
  anotar: (s: { endpoint: string; keys: { p256dh: string; auth: string }; nombre: string }) =>
    apiFetch<{ ok: boolean; dispositivo: DispositivoAvisos }>('/api/yo/avisos/dispositivos', { method: 'POST', body: JSON.stringify(s) }),
  cambiarDispositivo: (id: string, d: { apagados?: TipoAvisoPush[]; nombre?: string }) =>
    apiFetch<{ ok: boolean } & MisAvisos>(`/api/yo/avisos/dispositivos/${id}`, { method: 'PATCH', body: JSON.stringify(d) }),
  quitar: (id: string) => apiFetch<{ ok: boolean }>(`/api/yo/avisos/dispositivos/${id}`, { method: 'DELETE' }),
  /** Al cerrar sesión: este navegador deja de recibir avisos. */
  salir: (endpoint: string) => apiFetch<{ ok: boolean; quitados: number }>('/api/yo/avisos/salir', { method: 'POST', body: JSON.stringify({ endpoint }) }),
  probar: () => apiFetch<{ ok: boolean; dispositivos: number }>('/api/yo/avisos/prueba', { method: 'POST', body: '{}' }),
};

export const notasApi = {
  list: (filtro: { contact_id?: string; lead_id?: string; conversacion?: string }) =>
    apiFetch<{ ok: boolean; notas: ApiNota[] }>(
      `/api/notas?${new URLSearchParams(filtro as Record<string, string>)}`,
    ).then((r) => r.notas),
  create: (body: { texto: string; contact_id?: string | null; lead_id?: string | null; conversacion?: string | null }) =>
    apiFetch<{ ok: boolean; nota: ApiNota }>('/api/notas', { method: 'POST', body: JSON.stringify(body) }).then((r) => r.nota),
  update: (id: string, texto: string) =>
    apiFetch<{ ok: boolean; nota: ApiNota }>(`/api/notas/${id}`, { method: 'PATCH', body: JSON.stringify({ texto }) }).then((r) => r.nota),
  delete: (id: string) => apiFetch<{ ok: boolean }>(`/api/notas/${id}`, { method: 'DELETE' }),
};

/** Días para reuniones (05/10): cuándo puede ofrecer reuniones el agente. */
export interface DiaReunion {
  fecha: string;
  desde: string;
  hasta: string;
}
export interface DisponibilidadReuniones {
  modo: 'atencion' | 'dias';
  dias: DiaReunion[];
  google: boolean;
  google_vencida: boolean;
  google_email: string | null;
  /** Lo que el agente ofrecería ahora (los primeros 6). */
  proximos: { inicio: string; texto: string }[];
  /** Cuántos ve en total (en una inmobiliaria, repartidos en los próximos días hábiles). */
  total_proximos?: number;
}

export const reunionesApi = {
  disponibilidad: () => apiFetch<DisponibilidadReuniones>('/api/reuniones/disponibilidad'),
  guardarDisponibilidad: (b: { modo: 'atencion' | 'dias'; dias: DiaReunion[] }) =>
    apiFetch<DisponibilidadReuniones>('/api/reuniones/disponibilidad', { method: 'PUT', body: JSON.stringify(b) }),
  /** "Sincronizar con Google Calendar" (A9.2): sube lo que quedó solo en el CRM y trae lo que se movió o canceló allá. */
  sincronizar: () =>
    apiFetch<{ ok: boolean; revisadas: number; subidas: number; movidas: number; canceladas: number }>('/api/reuniones/sincronizar', { method: 'POST', body: '{}' }),
  list: (filtro: { desde?: string; hasta?: string; contact_id?: string; lead_id?: string; project_id?: string } = {}) =>
    apiFetch<{ ok: boolean; reuniones: ApiReunion[] }>(
      `/api/reuniones?${new URLSearchParams(filtro as Record<string, string>)}`,
    ).then((r) => r.reuniones),
  create: (body: {
    titulo: string;
    inicio: string;
    fin: string;
    descripcion?: string | null;
    contact_id?: string | null;
    lead_id?: string | null;
    project_id?: string | null;
    responsable_id?: string | null;
    invitados?: string[];
    con_meet?: boolean;
    origen?: 'manual' | 'charla' | 'oportunidad';
  }) =>
    apiFetch<{ ok: boolean; reunion: ApiReunion; google: string; /** I3: la etapa a la que pasó la oportunidad. */ etapa?: string }>('/api/reuniones', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  update: (id: string, body: Partial<Pick<ApiReunion, 'titulo' | 'descripcion' | 'inicio' | 'fin' | 'estado' | 'project_id' | 'responsable_id'>>) =>
    apiFetch<{ ok: boolean; reunion: ApiReunion }>(`/api/reuniones/${id}`, { method: 'PATCH', body: JSON.stringify(body) }).then((r) => r.reunion),
  delete: (id: string) => apiFetch<{ ok: boolean }>(`/api/reuniones/${id}`, { method: 'DELETE' }),
};

// ─── Productos (Sprint 82 + 104, Maxi 2026-05-21) ─────────────────────────

export type ProductKind = 'fisico' | 'digital' | 'servicio';

/** CV-166: lo que Pipo propone para una charla (o que ya tiene oportunidad). */
export interface PropuestaOportunidad {
  conversacion_id?: string;
  /** CV-166 en Comentarios: la propuesta sale de un comentario de Instagram o Facebook. */
  comentario_id?: string;
  canal: CanalCharla;
  contacto: { id: string; nombre: string | null; empresa: string | null } | null;
  contacto_ref: string;
  ya_tiene?: { id: string; titulo: string };
  crear?: boolean;
  titulo?: string;
  etapa?: string;
  proxima_accion?: string | null;
  motivo?: string | null;
}

/** CV-165: un link mandado desde una charla y si el cliente lo abrió. */
export interface LinkEnviado {
  codigo: string;
  tipo: 'producto' | 'propiedad' | 'proyecto' | 'otro';
  creado_at: string;
  abierto_at: string | null;
  ultima_at: string | null;
  veces: number;
}

/** Maxi (11/10): los nombres posibles de la sección Proyectos en una empresa que vende. */
export type NombreProyectos = 'proyectos' | 'trabajos' | 'pedidos' | 'encargos';

export interface ApiProductCategory {
  id: string;
  workspace_id: string;
  name: string;
  color: string | null;
  created_at: string;
  updated_at: string;
}

/** CV-170, etapa 4: un grupo de opciones de un producto (tamaño, gustos, agregados). */
export interface GrupoOpciones {
  nombre: string;
  tipo: 'una' | 'varias';
  obligatoria: boolean;
  max?: number;
  opciones: { nombre: string; precio: number }[];
}

/** CV-190: una variante de un producto. precio null = el del producto; stock null = no se cuenta. */
export interface VarianteProducto {
  id: string;
  nombre: string;
  precio: number | null;
  stock: number | null;
  sku: string | null;
  orden: number;
  activa: boolean;
}

export interface ApiProduct {
  id: string;
  workspace_id: string;
  name: string;
  sku: string | null;
  description: string | null;
  kind: ProductKind;
  category_id: string | null;
  category?: { id: string; name: string; color: string | null } | null;
  price_usd: number;
  /** Precio en `moneda` (V1, Bloque 11). null = a consultar. */
  precio: number | null;
  moneda: Moneda;
  /** Stock o cupos, en cualquier tipo (Maxi, 11/10). NULL = no se cuenta. */
  stock: number | null;
  /** Umbral para badge "low stock". NULL = sin alerta. */
  stock_alert: number | null;
  /** Foto: por link o subida (image_path, que llega como link firmado en image_url). */
  image_url: string | null;
  image_path?: string | null;
  /** Dirección pública del producto: /producto/<share_token>. */
  share_token?: string;
  /** CV-170, etapa 4: opciones para elegir al pedirlo. */
  opciones?: GrupoOpciones[];
  /** CV-190: variantes (talle, tamaño) con su precio, stock y código; y cómo se llaman ("Talle"). */
  variantes?: VarianteProducto[];
  variantes_titulo?: string | null;
  /** CV-200: se muestra en "Destacados", arriba de la tienda. */
  destacado?: boolean;
  active: boolean;
  tags: string[];
  created_at: string;
  updated_at: string;
}

/** Lo que ve cualquiera en /producto/<token> (sin login). */
export interface ProductoPublico {
  nombre: string;
  descripcion: string | null;
  precio: number | null;
  moneda: Moneda;
  foto: string | null;
  hay_stock: boolean | null;
  empresa: { nombre: string; logo: string | null; color: string | null; whatsapp: string | null };
}

/** Sin login: el producto por su link público. */
export const productoPublicoApi = async (token: string, envio?: string | null): Promise<ProductoPublico> => {
  // CV-165: el código del link mandado desde una charla (?e=…), para que la empresa sepa que lo abrió
  const e = envio && /^[a-z0-9]{6,16}$/.test(envio) ? `?e=${envio}` : '';
  const r = await fetch(`${API_URL}/api/public/productos/${encodeURIComponent(token)}${e}`);
  const cuerpo = (await r.json().catch(() => ({}))) as { ok?: boolean; producto?: ProductoPublico; error?: string };
  if (!r.ok || !cuerpo.producto) throw new ApiError(cuerpo.error ?? 'Ese link no existe', r.status);
  return cuerpo.producto;
};

// ─── Pedidos (CV-170) ────────────────────────────────────────────────────────

export type EstadoPedido = 'nuevo' | 'confirmado' | 'preparando' | 'listo' | 'en_camino' | 'entregado' | 'cancelado';
export type EntregaPedido = 'retiro' | 'envio' | 'mesa';
export type FormaDePago = 'efectivo' | 'transferencia' | 'tarjeta' | 'otro';
export type OrigenPedido = 'mostrador' | 'whatsapp' | 'instagram' | 'facebook' | 'web' | 'telefono' | 'otro';

export interface ConfigPedidos {
  usar: boolean;
  confirmar_solos: boolean;
  tope: number | null;
  pausados: boolean;
  /** Etapa 2: la tienda o el menú web prendido. */
  web: boolean;
  /** Etapa 3: la caja (mostrador, mesas y cierre del día). */
  caja: boolean;
  /** CV-198: la pantalla de la cocina (entrada propia en el menú). */
  cocina: boolean;
  entrega: { retiro: boolean; envio: boolean; mesa: boolean; costo_envio: number; /** Etapa 4: zonas de envío con su costo. */ zonas: { nombre: string; costo: number }[] };
  pagos: { efectivo: boolean; transferencia: boolean; tarjeta: boolean; otro: boolean; alias: string };
  avisos: Record<AvisoPedido, { activo: boolean; texto: string }>;
}

export type AvisoPedido = 'confirmado' | 'preparando' | 'listo_retiro' | 'listo_envio' | 'en_camino' | 'entregado' | 'cancelado';

/** Lo que pasó con el aviso al cliente después de un cambio (null: ese aviso está apagado o no corresponde). */
/** Ficha del pedido (12/10): un paso del historial, sacado de la actividad. */
export interface EventoPedido {
  tipo: 'pedido' | 'pedido_estado' | 'pedido_horario' | 'pedido_aviso';
  detalle: { id: string; numero: number; de?: string | null; a?: string | null; cobrado?: FormaDePago; que?: 'estado' | 'comprobante'; estado?: EstadoPedido; enviado?: 'texto' | 'plantilla' | false; total?: number };
  autor_nombre: string | null;
  created_at: string;
}
export type ResultadoAviso = { enviado: 'texto' | 'plantilla' | false; motivo?: string; explicacion?: string; texto: string } | null;

export interface RenglonPedido {
  id?: string;
  product_id: string | null;
  /** CV-190: la variante elegida (su nombre ya va en el del renglón). */
  variante_id?: string | null;
  nombre: string;
  cantidad: number;
  precio: number;
  nota: string | null;
  orden?: number;
  /** Etapa 4: lo elegido de las opciones del producto. */
  opciones?: { grupo: string; opcion: string; precio: number }[];
}

export interface ApiPedido {
  id: string;
  numero: number;
  contact_id: string | null;
  conversacion_id: string | null;
  cliente_nombre: string | null;
  cliente_telefono: string | null;
  origen: OrigenPedido;
  tomado_por: 'persona' | 'agente' | 'pipo' | 'web';
  estado: EstadoPedido;
  revisar_motivo: string | null;
  entrega: EntregaPedido;
  direccion: string | null;
  entrega_nota: string | null;
  costo_envio: number;
  para_cuando: string | null;
  /** CV-189: "cuenta" = quedó en la cuenta corriente del cliente. */
  pago_forma: FormaDePago | 'cuenta' | null;
  pagado: boolean;
  subtotal: number;
  descuento: number;
  total: number;
  moneda: Moneda;
  notas: string | null;
  token: string;
  assigned_to: string | null;
  created_by: string | null;
  estado_cambiado_at: string;
  /** Cuándo salió cada aviso; además de los de estado, "horario" (con para cuándo) y "comprobante" (ficha, 12/10). */
  avisos?: Partial<Record<AvisoPedido | 'horario' | 'comprobante', { at: string; enviado: 'texto' | 'plantilla' | false; motivo?: string; para?: string }>>;
  confirmado_at: string | null;
  entregado_at: string | null;
  cancelado_at: string | null;
  cancelado_motivo: string | null;
  created_at: string;
  updated_at: string;
  contact?: { id: string; name: string | null; phone: string | null } | null;
  mesa_id?: string | null;
  mesa?: { id: string; name: string } | null;
  pagado_at?: string | null;
  zona_envio?: string | null;
  /** CV-186: el cupón que usó y cuánto descontó. */
  cupon_codigo?: string | null;
  cupon_descuento?: number;
  /** CV-210: lo que descontaron las promos automáticas y cuáles. */
  promo_descuento?: number;
  promos?: { id: string; nombre: string; descuento: number }[];
  items: RenglonPedido[];
}

export type DatosPedido = {
  contact_id?: string | null;
  mesa_id?: string | null;
  zona_envio?: string | null;
  /** La charla de la que salió (para avisarle por ahí). */
  conversacion_id?: string | null;
  cliente_nombre?: string | null;
  cliente_telefono?: string | null;
  origen?: OrigenPedido;
  entrega?: EntregaPedido;
  direccion?: string | null;
  entrega_nota?: string | null;
  costo_envio?: number;
  para_cuando?: string | null;
  pago_forma?: FormaDePago | null;
  pagado?: boolean;
  descuento?: number;
  /** CV-186: el código de un cupón (se aplica en el servidor, junto con su uso). */
  cupon?: string;
  /** CV-189: va a la cuenta corriente del cliente (y `forzar_limite`, si el dueño autoriza pasar el límite). */
  a_cuenta?: boolean;
  forzar_limite?: boolean;
  notas?: string | null;
  assigned_to?: string | null;
  items?: { product_id?: string | null; /** CV-190 */ variante_id?: string | null; nombre?: string | null; cantidad: number; precio?: number | null; nota?: string | null; opciones?: { grupo: string; opcion: string }[] }[];
};

export interface MesaCaja {
  id: string;
  nombre: string;
  lugares: number | null;
  /** Los pedidos abiertos de la mesa (la cuenta). */
  pedidos: string[];
  total: number;
  desde: string | null;
}
export interface CierreCaja {
  dia: string;
  moneda: Moneda;
  cobrado: number;
  ventas: number;
  por_forma: Record<FormaDePago | 'sin_anotar', number>;
  cancelados: number;
  entregados_sin_cobrar: { cantidad: number; total: number };
  /** CV-189: vendido a cuenta ese día y lo que entró por pagos de cuentas corrientes (ya sumado en por_forma). */
  a_cuenta?: { cantidad: number; total: number };
  pagos_de_cuentas?: { cantidad: number; total: number };
}

/** CV-186: un cupón de descuento (POS y tienda). */
export interface Cupon {
  id: string;
  codigo: string;
  tipo: 'porcentaje' | 'monto';
  valor: number;
  minimo: number | null;
  vence_at: string | null;
  tope_usos: number | null;
  tope_por_cliente: number | null;
  para: 'todos' | 'elegidos';
  activo: boolean;
  usos: number;
  nota: string | null;
  created_at: string;
  clientes: { id: string; name: string | null; phone: string | null }[];
}
export type DatosCupon = Partial<Omit<Cupon, 'id' | 'usos' | 'created_at' | 'clientes'>> & { clientes?: string[] };

/** CV-207: direcciones de Google para el envío (por la API: la clave no sale al navegador). */
export type DireccionSugerida = { texto: string; principal: string; secundario: string };
export const lugaresApi = {
  direcciones: (q: string, sesion: string) =>
    apiFetch<{ ok: boolean; direcciones: DireccionSugerida[]; google: boolean }>(`/api/lugares/direcciones?q=${encodeURIComponent(q)}&sesion=${encodeURIComponent(sesion)}`).then((r) => r.direcciones),
};

/** CV-210: promos automáticas (sin código) del POS, la tienda y los pedidos. */
export type TipoPromo = 'porcentaje' | 'nxm' | 'precio';
export type CanalPromo = 'pos' | 'tienda' | 'pedidos';
export interface Promo {
  id: string;
  nombre: string;
  tipo: TipoPromo;
  valor: number | null;
  lleva: number | null;
  paga: number | null;
  alcance: 'todo' | 'productos' | 'categorias';
  product_ids: string[];
  category_ids: string[];
  dias: number[] | null;
  hora_desde: string | null;
  hora_hasta: string | null;
  desde: string | null;
  hasta: string | null;
  canales: CanalPromo[];
  activa: boolean;
  etiqueta: string;
  vale_ahora?: boolean;
}
export type DatosPromo = Partial<Omit<Promo, 'id' | 'etiqueta' | 'vale_ahora'>>;
export interface CuentaPromos { descuento: number; detalle: { id: string; nombre: string; descuento: number }[] }
export interface ItemCarritoPromo { product_id: string; variante_id?: string | null; cantidad: number; opciones?: { grupo: string; opcion: string }[] }
export const promosApi = {
  lista: () => apiFetch<{ ok: boolean; promociones: Promo[] }>('/api/promociones').then((r) => r.promociones),
  crear: (b: DatosPromo) => apiFetch<{ ok: boolean; promocion: Promo }>('/api/promociones', { method: 'POST', body: JSON.stringify(b) }).then((r) => r.promocion),
  cambiar: (id: string, b: DatosPromo) => apiFetch<{ ok: boolean; promocion: Promo }>(`/api/promociones/${id}`, { method: 'PATCH', body: JSON.stringify(b) }).then((r) => r.promocion),
  borrar: (id: string) => apiFetch<{ ok: boolean }>(`/api/promociones/${id}`, { method: 'DELETE' }),
  /** Cuánto descuentan las promos de ahora sobre un carrito (el POS, antes de cobrar). */
  calcular: (items: ItemCarritoPromo[], canal: CanalPromo = 'pos') => apiFetch<CuentaPromos & { ok: boolean }>('/api/promociones/calcular', { method: 'POST', body: JSON.stringify({ items, canal }) }),
};

export const cuponesApi = {
  lista: () => apiFetch<{ ok: boolean; cupones: Cupon[] }>('/api/cupones').then((r) => r.cupones),
  crear: (b: DatosCupon) => apiFetch<{ ok: boolean; cupon: Cupon }>('/api/cupones', { method: 'POST', body: JSON.stringify(b) }).then((r) => r.cupon),
  cambiar: (id: string, b: DatosCupon) => apiFetch<{ ok: boolean; cupon: Cupon }>(`/api/cupones/${id}`, { method: 'PATCH', body: JSON.stringify(b) }).then((r) => r.cupon),
  borrar: (id: string) => apiFetch<{ ok: boolean }>(`/api/cupones/${id}`, { method: 'DELETE' }),
  /** Vista previa en el POS: cuánto descuenta (no lo usa). */
  revisar: (codigo: string, subtotal: number, contactId?: string | null) =>
    apiFetch<{ ok: true; codigo: string; descuento: number } | { ok: false; code?: string; error: string }>(
      `/api/cupones/revisar?${new URLSearchParams({ codigo, subtotal: String(subtotal), ...(contactId ? { contact_id: contactId } : {}) })}`,
    ),
};

/** CV-189: la cuenta corriente de un cliente. */
export interface MovimientoCuenta {
  id: string;
  tipo: 'cargo' | 'pago' | 'ajuste';
  /** Positivo: suma a lo que debe; negativo: lo baja. */
  importe: number;
  pedido_id: string | null;
  forma_pago: FormaDePago | null;
  nota: string | null;
  created_at: string;
  anulado_at: string | null;
  autor: string | null;
}
export interface CuentaCliente {
  habilitada: boolean;
  limite: number | null;
  /** Lo que debe (negativo: a favor). */
  saldo: number;
  movimientos: MovimientoCuenta[];
}
export const cuentaCorrienteApi = {
  ver: (contacto: string) => apiFetch<{ ok: boolean } & CuentaCliente>(`/api/contacts/${contacto}/cuenta`),
  configurar: (contacto: string, b: { habilitada?: boolean; limite?: number | null }) => apiFetch<{ ok: boolean } & CuentaCliente>(`/api/contacts/${contacto}/cuenta`, { method: 'PUT', body: JSON.stringify(b) }),
  /** Un pago (o, para el dueño, un ajuste). `operacion`: el mismo número si se reintenta. */
  registrar: (contacto: string, b: { monto: number; forma?: FormaDePago; nota?: string | null; ajuste?: 'suma' | 'resta'; operacion: string }) =>
    apiFetch<{ ok: boolean; repetido: boolean } & CuentaCliente>(`/api/contacts/${contacto}/cuenta/movimientos`, { method: 'POST', body: JSON.stringify(b) }),
  anular: (movimiento: string) => apiFetch<{ ok: boolean } & CuentaCliente>(`/api/cuenta/movimientos/${movimiento}/anular`, { method: 'POST', body: '{}' }),
  enviar: (contacto: string) => apiFetch<{ ok: boolean; enviado: 'texto' | 'plantilla' | false; explicacion: string | null; texto: string }>(`/api/contacts/${contacto}/cuenta/enviar`, { method: 'POST', body: '{}' }),
  deudores: (limite = 20) => apiFetch<{ ok: boolean; deudores: { contacto: { id: string; name: string | null; phone: string | null; cuenta_limite: number | null }; saldo: number; ultimo_at: string }[] }>(`/api/cuenta/deudores?limite=${limite}`).then((r) => r.deudores),
};

/** Repaso del 12/10: al cambiar los productos o reabrir un pedido, el cupón se vuelve a aplicar; si no vale, esto. */
export type CuponQueNoVale = { codigo: string; error: string };

export const pedidosApi = {
  list: (opts?: { todos?: boolean; contact_id?: string; /** CV-198: solo lo de la cocina (liviano). */ cocina?: boolean; /** CV-191: cuántos traer (los más nuevos). */ limite?: number }) => {
    const qs = new URLSearchParams();
    if (opts?.todos) qs.set('todos', '1');
    if (opts?.cocina) qs.set('cocina', '1');
    if (opts?.contact_id) qs.set('contact_id', opts.contact_id);
    if (opts?.limite) qs.set('limite', String(opts.limite));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ ok: boolean; pedidos: ApiPedido[]; estados: { id: EstadoPedido; nombre: string; ayuda: string }[]; config: ConfigPedidos }>(`/api/pedidos${suffix}`);
  },
  get: (id: string) => apiFetch<{ ok: boolean; pedido: ApiPedido }>(`/api/pedidos/${id}`).then((r) => r.pedido),
  create: (body: DatosPedido & { estado?: 'nuevo' | 'confirmado' | 'entregado'; avisar?: boolean }) =>
    apiFetch<{ ok: boolean; pedido: ApiPedido; aviso: ResultadoAviso }>('/api/pedidos', { method: 'POST', body: JSON.stringify(body) }),
  /** Con cupón, si ya no vale para lo nuevo, `cupon` dice por qué (el pedido quedó sin ese descuento). */
  update: (id: string, body: DatosPedido) => apiFetch<{ ok: boolean; pedido: ApiPedido; cupon?: CuponQueNoVale }>(`/api/pedidos/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  estado: (id: string, estado: EstadoPedido, opciones?: { motivo?: string | null; avisar?: boolean }) =>
    apiFetch<{ ok: boolean; pedido: ApiPedido; aviso: ResultadoAviso; cupon?: CuponQueNoVale }>(`/api/pedidos/${id}/estado`, { method: 'POST', body: JSON.stringify({ estado, motivo: opciones?.motivo ?? null, ...(opciones?.avisar === false ? { avisar: false } : {}) }) }),
  remove: (id: string) => apiFetch<{ ok: boolean }>(`/api/pedidos/${id}`, { method: 'DELETE' }),
  /** Etapa 3: la caja. */
  cobrar: (id: string, pago_forma: FormaDePago) => apiFetch<{ ok: boolean; pedido: ApiPedido }>(`/api/pedidos/${id}/cobrar`, { method: 'POST', body: JSON.stringify({ pago_forma }) }).then((r) => r.pedido),
  /** Ficha (12/10): confirma para cuándo está y le avisa al cliente. */
  horario: (id: string, para_cuando: string, avisar = true) =>
    apiFetch<{ ok: boolean; pedido: ApiPedido; aviso: ResultadoAviso }>(`/api/pedidos/${id}/horario`, { method: 'POST', body: JSON.stringify({ para_cuando, avisar }) }),
  /** Ficha (12/10): reenvía el aviso del estado o manda el comprobante por WhatsApp. */
  avisar: (id: string, que: 'estado' | 'comprobante') =>
    apiFetch<{ ok: boolean; pedido: ApiPedido; aviso: ResultadoAviso }>(`/api/pedidos/${id}/avisar`, { method: 'POST', body: JSON.stringify({ que }) }),
  /** Ficha (12/10): lo que pasó con el pedido. */
  historial: (id: string) => apiFetch<{ ok: boolean; eventos: EventoPedido[] }>(`/api/pedidos/${id}/historial`).then((r) => r.eventos),
  mesas: () => apiFetch<{ ok: boolean; mesas: MesaCaja[] }>('/api/pedidos/mesas').then((r) => r.mesas),
  cantidadMesas: (cantidad: number) => apiFetch<{ ok: boolean; mesas: MesaCaja[] }>('/api/pedidos/mesas', { method: 'PUT', body: JSON.stringify({ cantidad }) }).then((r) => r.mesas),
  cierre: (dia?: string) => apiFetch<CierreCaja>(`/api/pedidos/cierre${dia ? `?dia=${dia}` : ''}`),
  ajustes: () => apiFetch<{ ok: boolean; config: ConfigPedidos }>('/api/pedidos/ajustes').then((r) => r.config),
  guardarAjustes: (body: Partial<Omit<ConfigPedidos, 'entrega' | 'pagos' | 'avisos'>> & { entrega?: Partial<ConfigPedidos['entrega']>; pagos?: Partial<ConfigPedidos['pagos']>; avisos?: Partial<Record<AvisoPedido, { activo?: boolean; texto?: string }>> }) =>
    apiFetch<{ ok: boolean; config: ConfigPedidos }>('/api/pedidos/ajustes', { method: 'PUT', body: JSON.stringify(body) }).then((r) => r.config),
};

/** Lo que se manda al crear o editar un producto (CV-190: las variantes, sin orden ni estado: los pone la API). */
export type DatosProducto = Partial<Omit<ApiProduct, 'id' | 'workspace_id' | 'created_at' | 'updated_at' | 'category' | 'variantes'>> & {
  variantes?: { id?: string; nombre: string; precio: number | null; stock: number | null; sku: string | null }[];
};

export const productsApi = {
  list: (opts?: { category_id?: string; kind?: ProductKind; active?: boolean; lowStock?: boolean }) => {
    const qs = new URLSearchParams();
    if (opts?.category_id) qs.set('category_id', opts.category_id);
    if (opts?.kind)        qs.set('kind', opts.kind);
    if (opts?.active !== undefined) qs.set('active', opts.active ? 'true' : 'false');
    if (opts?.lowStock)    qs.set('low_stock', '1');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ ok: boolean; products: ApiProduct[] }>(`/api/products${suffix}`).then((r) => r.products);
  },
  create: (body: DatosProducto) =>
    apiFetch<{ ok: boolean; product: ApiProduct }>('/api/products', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => r.product),
  /** Sube la foto del producto (el cuerpo es la imagen). */
  foto: async (id: string, archivo: Blob) => {
    const user = auth.currentUser;
    const token = user ? await user.getIdToken() : null;
    const res = await fetch(`${API_URL}/api/products/${id}/foto`, {
      method: 'POST',
      headers: { 'Content-Type': archivo.type || 'image/jpeg', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...encabezadosDeContexto(`/api/products/${id}/foto`) },
      body: archivo,
    });
    const cuerpo = (await res.json().catch(() => ({}))) as { ok?: boolean; product?: ApiProduct; error?: string };
    if (!res.ok || !cuerpo.product) throw new ApiError(cuerpo.error ?? `HTTP ${res.status}`, res.status);
    return cuerpo.product;
  },
  /** El texto (y la foto) para mandar un producto por el chat (V1). */
  /** CV-165: con la charla, el link lleva su código para saber si el cliente lo abrió. */
  paraElChat: (id: string, conversacionId?: string | null) =>
    apiFetch<{ ok: boolean; texto: string; link: string; foto: string | null }>(`/api/products/${id}/para-el-chat${conversacionId ? `?conversacion=${encodeURIComponent(conversacionId)}` : ''}`),
  update: (id: string, body: DatosProducto) =>
    apiFetch<{ ok: boolean; product: ApiProduct }>(`/api/products/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }).then((r) => r.product),
  delete: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/products/${id}`, { method: 'DELETE' }),
};

export const productCategoriesApi = {
  list: () =>
    apiFetch<{ ok: boolean; categories: ApiProductCategory[] }>('/api/product-categories').then((r) => r.categories),
  create: (body: { name: string; color?: string }) =>
    apiFetch<{ ok: boolean; category: ApiProductCategory }>('/api/product-categories', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => r.category),
  update: (id: string, body: Partial<{ name: string; color: string }>) =>
    apiFetch<{ ok: boolean; category: ApiProductCategory }>(`/api/product-categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }).then((r) => r.category),
  delete: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/product-categories/${id}`, { method: 'DELETE' }),
};

export const leadsApi = {
  list: (filtro: { estado?: 'abiertas' | 'cerradas'; contact_id?: string } = {}) =>
    apiFetch<{ ok: boolean; leads: ApiLead[] }>(`/api/leads?${new URLSearchParams(filtro as Record<string, string>)}`).then((r) => r.leads),

  get: (id: string) => apiFetch<FichaOportunidad>(`/api/leads/${id}`),

  create: (body: CambioOportunidad & { title: string; contacto?: { name: string; phone?: string | null; email?: string | null; company?: string | null } }) =>
    apiFetch<{ ok: boolean; lead: ApiLead }>('/api/leads', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => r.lead),

  update: (id: string, body: CambioOportunidad) =>
    apiFetch<{ ok: boolean; lead: ApiLead }>(`/api/leads/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }).then((r) => r.lead),

  updateStage: (id: string, stage: string, motivo?: string) =>
    apiFetch<{ ok: boolean; lead: ApiLead }>(`/api/leads/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ stage, ...(motivo ? { motivo_descarte: motivo } : {}) }),
    }).then((r) => r.lead),

  delete: (id: string) => apiFetch<{ ok: boolean }>(`/api/leads/${id}`, { method: 'DELETE' }),
};

export const tasksApi = {
  list: (filtro: { abiertas?: boolean; hechas_desde?: string; contact_id?: string; lead_id?: string; assigned_to?: string } = {}) => {
    const q = new URLSearchParams();
    if (filtro.abiertas) q.set('abiertas', '1');
    if (filtro.hechas_desde) q.set('hechas_desde', filtro.hechas_desde);
    if (filtro.contact_id) q.set('contact_id', filtro.contact_id);
    if (filtro.lead_id) q.set('lead_id', filtro.lead_id);
    if (filtro.assigned_to) q.set('assigned_to', filtro.assigned_to);
    return apiFetch<{ ok: boolean; tasks: ApiTask[] }>(`/api/tasks${q.size ? `?${q}` : ''}`).then((r) => r.tasks);
  },

  create: (body: Partial<Omit<ApiTask, 'id' | 'created_at' | 'updated_at' | 'completed_at' | 'contact' | 'lead'>>) =>
    apiFetch<{ ok: boolean; task: ApiTask }>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => r.task),

  update: (id: string, body: Partial<Omit<ApiTask, 'id' | 'created_at' | 'updated_at' | 'completed_at' | 'contact' | 'lead'>>) =>
    apiFetch<{ ok: boolean; task: ApiTask }>(`/api/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }).then((r) => r.task),

  delete: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/tasks/${id}`, { method: 'DELETE' }),
};



// ─── Branding (logo, nombre comercial, color de marca) ──────────────────────

export interface ApiBranding {
  id:              string;
  name:            string;
  commercial_name: string | null;
  logo_url:        string | null;
  brand_color:     string | null;
}

// ─── Workspace ───────────────────────────────────────────────────────────────

export type PrimaryModule = 'sales' | 'appointments' | 'reservations' | 'collections' | 'orders' | 'support';

/** CV-219: secciones ocultas y las dos de la barra del celular (null: las de siempre). */
export interface MenuEmpresa {
  ocultos: string[];
  barra: string[] | null;
  elegido: boolean;
}

export interface ApiWorkspace {
  id:              string;
  name:            string;
  slug:            string | null;
  primary_module:  PrimaryModule;
  commercial_name: string | null;
  logo_url:        string | null;
  brand_color:     string | null;
  sales_enabled?:        boolean;
  appointments_enabled?: boolean;
  reservations_enabled?: boolean;
  /** Sprint 131 — habilita módulo Productos (/crm/productos). Default false. */
  products_enabled?:     boolean;
  /** 05/10: empresa demo para mostrar a clientes (el menú ofrece la presentación). */
  demo?: boolean;
  /** CV-223: "Ver como" (solo el dueño): en la empresa de pruebas o en la del plan Dueño. */
  ver_como?: 'pruebas' | 'dueno' | null;
  ai_features_enabled?:  boolean;
  business_type?:        string;
  /** Plantillas por rubro (ventas, inmobiliaria, turnos) y la que manda. */
  plantillas?:           string[];
  plantilla_principal?:  PlantillaId;
  embudo?:               { etapas?: unknown[]; necesidades?: NecesidadDef[]; campos?: CampoDef[] };
  proyectos?:            { etapas?: unknown[]; /** 09/10: false si la empresa sacó Proyectos del menú (un almacén). */ usar?: boolean };
  /** CV-170: Pedidos (si lo usa, cómo entrega y cómo le pagan). */
  pedidos?:              ConfigPedidos;
  /** Cómo se llaman las cosas en este rubro (cliente, consulta, propiedad…). */
  textos?:               Partial<TextosRubro>;
  /** Qué agenda el agente: reunión, visita o nada. */
  cita?:                 'reunion' | 'visita' | null;
  negocio?:              { descripcion?: string; ciudad?: string };
  /** Tipo de negocio de turnos (T1, Bloque 12): turnos de a uno, clases o mesas. null si no tiene turnos. */
  tipo_negocio?:         TipoNegocio | null;
  /** CV-162: la moneda de la empresa (con la que arrancan precios y montos). */
  moneda?:               Moneda;
  /** CV-159: si el dueño pidió borrar la empresa, desde cuándo se borra. */
  borrado?:              { pedido_at: string; borrar_desde: string; por: string | null } | null;
  /** CV-175: si cada consulta nueva entra sola al embudo. */
  embudo_auto?:          { activo: boolean };
  /** CV-191: si usa el Embudo (con Pedidos viene apagado). */
  embudo_usar?:          boolean;
  /** CV-219: el menú que eligió el dueño. */
  menu?:                 MenuEmpresa;
  /** CV-219: qué funciones incluye el plan. */
  plan_incluye?:         Partial<Record<string, boolean>>;
  /** La tarjeta de fidelidad está prendida (T4). */
  fidelidad?:            boolean;
  /** Hay una casilla de correo conectada o charlas de mail (A10). */
  correo?:               boolean;
  /** 05/10: el plan tiene chats, o quedaron charlas de antes para leer (Gratis). */
  chats?:                boolean;
  /** 05/10: el plan incluye los chats (sin esto, las charlas de antes quedan para leer). */
  plan_chats?:           boolean;
  /** 'pendiente' mientras el dueño no hizo el primer ingreso guiado. */
  primer_ingreso?:       'pendiente' | 'hecho' | null;
  /** 09/10: el Super Admin, como soporte, revisa el onboarding de esta empresa. */
  revisar_onboarding?:   boolean;
  /** 06/10: la empresa está en la beta (todo abierto y gratis mientras dure). */
  en_beta?: boolean;
  /** CV-108: la bienvenida a la beta le toca a esta persona (una sola vez). */
  bienvenida_beta?: boolean;
  /** CV-108: esta persona todavía no confirmó su mail (se registró con mail y contraseña). */
  mail_sin_confirmar?: boolean;
  /** Prueba de 14 días en curso (Bloque 8); solo la ven dueños y administradores. */
  prueba?:               PruebaPlan | null;
}

/** La prueba gratis del plan completo: hasta cuándo dura y a qué plan vuelve. */
export interface PruebaPlan {
  plan: string;
  plan_id: string;
  vuelve_a: string;
  hasta: string;
  dias: number;
}

export interface Negocio {
  descripcion: string;
  ciudad: string;
  horarios: Horarios | null;
  primer_ingreso: 'pendiente' | 'hecho' | null;
  plantillas: PlantillaId[];
  /** L3: el rubro elegido en el alta (estetica, salud, gimnasio, restaurante, inmobiliaria, ventas, otro). */
  rubro?: string | null;
  /** CV-162: la moneda de la empresa. */
  moneda?: Moneda;
  /** CV-161: dónde te encuentran (Pipo pasa la dirección solo si dar_direccion). */
  direccion?: string;
  dar_direccion?: boolean;
  web?: string;
  redes?: Record<RedNegocio, string>;
  /** 14/10: el país (de ahí la hora, los feriados, el código de teléfono y vos o tú) y su zona horaria. */
  pais?: string;
  zona_horaria?: string;
  paises?: { id: string; nombre: string; zonas: string[]; moneda: Moneda | null }[];
}

/** CV-161: las redes de la empresa. */
export type RedNegocio = 'instagram' | 'facebook' | 'tiktok' | 'linkedin' | 'youtube';

/** CV-161: una red con su link, para las páginas públicas. */
export interface RedPublica {
  red: RedNegocio;
  nombre: string;
  usuario: string;
  link: string;
}

export const negocioApi = {
  get: () => apiFetch<{ ok: boolean; negocio: Negocio }>('/api/negocio').then((r) => r.negocio),
  guardar: (b: { descripcion?: string; ciudad?: string; moneda?: Moneda; pais?: string; zona_horaria?: string; horarios?: Horarios; primer_ingreso?: 'hecho'; direccion?: string; dar_direccion?: boolean; web?: string; redes?: Partial<Record<RedNegocio, string>> }) =>
    apiFetch<{ ok: boolean; negocio: Negocio }>('/api/negocio', { method: 'PUT', body: JSON.stringify(b) }).then((r) => r.negocio),
};

export type PlantillaId = 'ventas' | 'inmobiliaria' | 'turnos';

export interface NecesidadDef {
  id: string;
  nombre: string;
  /** Para el título de la oportunidad ("Busca alquilar", "Catálogo"). */
  titulo?: string;
}

export interface CampoDef {
  id: string;
  nombre: string;
  tipo: 'texto' | 'dominio';
}

export interface TextosRubro {
  contacto: string;
  contactos: string;
  oportunidad: string;
  oportunidades: string;
  embudo: string;
  proyecto: string;
  proyectos: string;
  reunion: string;
  reuniones: string;
  /** "venta" / "operación" */
  venta: string;
  ventas: string;
}

/** CV-223: "Ver como", la empresa de pruebas de Halyon. */
export type RubroPrueba = 'comercio' | 'ventas' | 'inmobiliaria' | 'turnos' | 'clases' | 'restaurante';
export type PlanPrueba = 'dueno' | 'prueba' | 'inicial' | 'negocio' | 'pro';
export interface FuncionesPrueba { pedidos: boolean; tienda: boolean; pos: boolean; cocina: boolean; fidelidad: boolean; proyectos: boolean }
export interface EstadoVerComo {
  ok: boolean;
  disponible: boolean;
  es_pruebas?: boolean;
  empresa_pruebas?: { id: string; nombre: string } | null;
  rubro?: RubroPrueba | null;
  plan?: string | null;
  funciones?: FuncionesPrueba;
  volver_a?: { id: string; nombre: string } | null;
}
export const verComoApi = {
  estado: () => apiFetch<EstadoVerComo>('/api/ver-como'),
  crearEmpresa: () => apiFetch<{ ok: boolean; empresa: { id: string; nombre: string } }>('/api/ver-como/empresa', { method: 'POST' }).then((r) => r.empresa),
  guardar: (b: { rubro?: RubroPrueba; funciones?: Partial<FuncionesPrueba>; plan?: PlanPrueba }) =>
    apiFetch<{ ok: boolean; rubro: RubroPrueba | null; plan: string | null; funciones: FuncionesPrueba }>('/api/ver-como', { method: 'PUT', body: JSON.stringify(b) }),
};

export const workspaceApi = {
  /** CV-219: guarda el menú de la empresa (dueños y administradores). */
  guardarMenu: (menu: { ocultos: string[]; barra: string[] | null }) =>
    apiFetch<{ ok: boolean; menu: MenuEmpresa }>('/api/workspace/menu', { method: 'PUT', body: JSON.stringify(menu) }).then((r) => r.menu),
  /** CV-159: el dueño pide borrar la empresa (se borra en 30 días) o se arrepiente. */
  pedirBorrado: (confirmar_nombre: string) => apiFetch<{ ok: boolean; borrado: { pedido_at: string; borrar_desde: string } }>('/api/empresa/borrado', { method: 'POST', body: JSON.stringify({ confirmar_nombre }) }),
  cancelarBorrado: () => apiFetch<{ ok: boolean }>('/api/empresa/borrado', { method: 'DELETE' }),
  get: () =>
    apiFetch<{ ok: boolean; workspace: ApiWorkspace; is_super_admin?: boolean }>('/api/workspace').then((r) => r.workspace),

  /** Igual que get() pero con is_super_admin, el rol y los datos del usuario. */
  getWithMeta: () =>
    apiFetch<{
      ok: boolean;
      workspace: ApiWorkspace;
      is_super_admin?: boolean;
      soporte?: boolean;
      /** Empresa demo: Halyon está como su dueño (lo personal funciona). */
      soporte_demo?: boolean;
      /** Es del equipo de soporte de Halyon (CV-19): la app le ofrece el panel de soporte. */
      soporte_halyon?: { solo_demos: boolean } | null;
      role?: TeamRole;
      me?: MiDato | null;
      /** A1: si le llega lo de todo el equipo (botón "Todo el equipo" de Tareas, Agenda y Hoy). */
      ve_equipo?: boolean;
      /** Lo que la persona puede ver según lo que eligió el dueño (P49). */
      permisos?: Permisos;
      /** Qué ve en cada sección según su rol (FB-G4). */
      accesos?: Accesos;
    }>('/api/workspace'),
};

// ─── Turnos (plantilla Turnos) ──────────────────────────────────────────

/** Franjas por día de la semana (0 = domingo): [["09:00","13:00"], …]. */
export type Horarios = Record<string, [string, string][]>;

export type EstadoTurno =
  | 'requested'
  | 'pending_confirmation'
  | 'confirmed'
  | 'reschedule_requested'
  | 'cancelled'
  | 'completed'
  | 'no_show'
  | 'human_required';

export interface ServicioTurno {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  duration_minutes: number;
  price: number | null;
  currency: Moneda;
  color: string | null;
  active: boolean;
  reserva_online: boolean;
  display_order: number;
  /** Lugares por clase (T1, Bloque 12). null = turno de una persona; más de 1 = clase con cupo. */
  cupo?: number | null;
  /** Días y horas en que se da la clase: { "1": ["18:00"], … } (0 = domingo). */
  horarios_fijos?: Record<string, string[]> | null;
  /** 10/10: la foto del servicio (link firmado de 1 hora), o null. */
  foto_url?: string | null;
}

/** Tipo de negocio de turnos (T1): turnos de a uno, clases con cupo o reserva de mesas. */
export type TipoNegocio = 'servicios' | 'clases' | 'gastronomia';

export interface PersonaTurno {
  id: string;
  name: string;
  color: string | null;
  /** CV-16: foto y descripción para la página pública. */
  avatar_url?: string | null;
  descripcion?: string | null;
  working_hours: Horarios | Record<string, never> | null;
  team_member_id: string | null;
  active: boolean;
  display_order: number;
}

/** Lo editable de la página para sacar turno. */
export interface PaginaTurnos {
  titulo: string;
  bienvenida: string;
  direccion: string;
  whatsapp: string;
  instagram: string;
  /** CL1: para "Escribinos" cuando no hay WhatsApp conectado. */
  telefono?: string;
  mail?: string;
  mostrar_precios: boolean;
  mostrar_horarios: boolean;
  destacados: string[];
  /** 10/10: cuántos servicios se ven en "Lo más pedido" (0 = no se muestra). */
  vidriera?: number;
  /** 10/10: restaurantes, el link a la carta (https). */
  carta?: string;
  /** Hay foto de portada. */
  portada: boolean;
  portada_version?: number;
}

/** CV-18: una promo de un servicio (precio con descuento o porcentaje), con fechas y días opcionales. */
export interface PromoServicio {
  tipo: 'precio' | 'porcentaje';
  valor: number;
  desde?: string | null;
  hasta?: string | null;
  dias?: number[] | null;
  etiqueta?: string | null;
}

type DatosTurnos = {
  ok: boolean;
  /** CV-18: promos por servicio (id → promo). */
  promos?: Record<string, PromoServicio>;
  /** CV-18: los combos (servicio → los ids que incluye). */
  combos?: Record<string, string[]>;
  config: ConfigTurnos;
  servicios: ServicioTurno[];
  equipo: PersonaTurno[];
  link: string | null;
  link_propio?: string | null;
  pagina: PaginaTurnos;
  whatsapp: boolean;
  /** T1 (Bloque 15): si ya eligió el tipo y si esta persona lo puede cambiar (solo Halyon, una vez elegido). */
  tipo_elegido?: boolean;
  puede_cambiar_tipo?: boolean;
  /** T10: los feriados que vienen (el negocio elige si abre). */
  feriados?: Feriado[];
  /** CV-66: los países de los que se pueden tomar los feriados. */
  paises_feriados?: { id: string; nombre: string }[];
};

/** Un feriado nacional (T10). provisorio: la fecha puede moverse cuando salga el decreto. */
export interface Feriado {
  fecha: string;
  nombre: string;
  provisorio?: boolean;
}

/** Un cierre puntual o vacaciones (T10). */
export interface Cierre {
  desde: string;
  hasta: string;
  motivo: string;
}

export interface ConfigTurnos {
  /** Tipo de negocio: la pantalla de Turnos se adapta (T1, Bloque 12). */
  tipo: TipoNegocio;
  /** Gastronomía: cuántos minutos se guarda la mesa en cada reserva. */
  duracion_reserva: number;
  horarios: Horarios;
  intervalo: number;
  anticipacion_horas: number;
  dias_adelante: number;
  confirmacion: 'auto' | 'manual';
  mensaje: string;
  /** Recordatorio al cliente por WhatsApp (o mail) antes del turno. */
  recordatorio: { activo: boolean; horas: number };
  /** T10: cierres puntuales y vacaciones, y los feriados en que abre igual. */
  cierres?: Cierre[];
  feriados_abiertos?: string[];
  /** CV-66: de qué país son los feriados ("AR" si no eligió; "ninguno" los apaga). */
  pais?: string;
  /** T5: marcar "vino" solos los turnos pasados sin ausencia (apagado por defecto). */
  auto_vino?: boolean;
  /** T15: confirmarle solo por WhatsApp a quien reservó en la página y escribió (prendido). */
  confirmar_por_whatsapp?: boolean;
  /** AU-50: reservas a futuro por persona desde la página (3 en turnos y 10 en clases por defecto). Las clases fijas no cuentan. */
  tope_reservas?: number;
  /** CL1: los planes por semana (el precio es informativo). */
  planes?: PlanFijo[];
  /** 05/10: qué servicios hace cada profesional ({ persona: [servicios] }); quien no está, hace todos. */
  servicios_de?: Record<string, string[]>;
}

/** Un plan de clases fijas (CL1): 1, 2 o 3 veces por semana, con precio informativo. */
export interface PlanFijo {
  id?: string;
  nombre: string;
  veces: number;
  precio: number | null;
  moneda?: Moneda;
  detalle?: string | null;
  activo?: boolean;
}

export interface ApiTurno {
  id: string;
  start_at: string;
  end_at: string;
  status: EstadoTurno;
  source: string;
  notes: string | null;
  cancellation_reason: string | null;
  contact_id: string | null;
  service_id: string | null;
  staff_member_id: string | null;
  contact_name_snapshot: string | null;
  contact_phone_snapshot: string | null;
  /** CV-22: para quién es el turno, si no es el contacto que lo pidió (su número es el de los avisos). */
  a_nombre_de?: string | null;
  token: string | null;
  /** Cuándo se le mandó el recordatorio al cliente. */
  recordado_at?: string | null;
  /** Qué pasó con el recordatorio: enviado, sin_canal (no hay por dónde avisar) o fallo. */
  recordatorio_estado?: 'enviado' | 'sin_canal' | 'fallo' | null;
  recordatorio_detalle?: string | null;
  /** Bloque 15: cuándo lo vio el equipo (null = entró y nadie lo miró), su código y su charla de WhatsApp. */
  visto_at?: string | null;
  codigo?: string | null;
  conversacion_id?: string | null;
  whatsapp_at?: string | null;
  /** AU-54: por qué no se le pudo confirmar solo por WhatsApp. */
  aviso_fallo?: string | null;
  /** CL1: la clase puntual de un alumno fijo (vino, no vino, avisó que falta o se movió la clase). */
  inscripcion_id?: string | null;
  inscripcion_inicio?: string | null;
  created_at: string;
  /** 0058: el precio del servicio cuando se sacó. CV-220: el cupón usado y cuánto descontó. */
  precio?: number | null;
  cupon_codigo?: string | null;
  cupon_descuento?: number;
  service: { id: string; name: string; color: string | null; duration_minutes: number; price: number | null; currency: string; cupo?: number | null } | null;
  staff: { id: string; name: string; color: string | null } | null;
  contact: { id: string; name: string; phone: string | null; email: string | null } | null;
}

export interface HorarioLibre {
  inicio: string;
  hora: string;
  personas?: string[];
  /** Solo en las clases: cuántos lugares quedan y cuál es el cupo. */
  lugares?: number;
  cupo?: number;
}

/** Una clase del día con sus anotados (T1). */
export interface ClaseDelDia {
  servicio_id: string;
  nombre: string;
  color: string | null;
  inicio: string;
  fin: string;
  hora: string;
  cupo: number;
  lugares: number;
  /** Los turnos (ids) de quienes están anotados. */
  turnos: string[];
  /** CL1: los alumnos fijos que ocupan su lugar en esta clase. */
  fijos?: FijoEnClase[];
  /** AU-50: la clase se canceló o se movió entera. */
  sesion?: { estado: 'cancelada' | 'movida'; nuevo_inicio: string | null; motivo: string | null };
  /** AU-50: esta clase viene de otra que se movió (su horario de antes). */
  movida_de?: string;
}

export interface FijoEnClase {
  inscripcion_id: string;
  contact_id: string | null;
  nombre: string;
  plan: string | null;
  estado: EstadoFija;
}

export type EstadoFija = 'pendiente' | 'activa' | 'baja' | 'rechazada' | 'cancelada';

/** Un día y hora fijos de una clase (CL1). */
export interface HorarioFijo {
  servicio_id: string;
  servicio: string;
  color: string | null;
  dia: number;
  hora: string;
  texto: string;
}

/** Una inscripción fija (CL1). */
export interface InscripcionFija {
  id: string;
  estado: EstadoFija;
  vigente: boolean;
  contacto: { id: string; nombre: string; telefono: string | null } | null;
  nombre: string;
  telefono: string | null;
  plan: PlanFijo | null;
  horarios: HorarioFijo[];
  texto: string;
  desde: string;
  hasta: string | null;
  origen: 'manual' | 'web' | 'whatsapp';
  notas: string | null;
  motivo: string | null;
  codigo: string | null;
  visto: boolean;
  conversacion_id: string | null;
  whatsapp_at: string | null;
  aviso_fallo: string | null;
  link: string;
  creada: string;
}

/** Cada día y hora de cada clase con los lugares fijos que quedan (CL1). */
export interface LugarFijo {
  servicio_id: string;
  slug: string;
  servicio: string;
  color: string | null;
  dia: number;
  hora: string;
  cupo: number;
  lugares: number;
  fijos: number;
}

/** Una próxima clase de un alumno fijo. */
export interface ClaseDelFijo {
  inicio: string;
  servicio: string;
  servicio_id: string;
  estado: 'va' | 'falta' | 'vino' | 'no_vino' | 'cerrado' | 'cancelada' | 'movida';
  motivo?: string | null;
  nuevo_inicio?: string;
}

/** AU-50: resultado de mover o cancelar una clase entera. */
export interface ResultadoSesion {
  ok: boolean;
  accion: 'cancelar' | 'mover';
  anotados: number;
  avisados: number;
  sin_aviso: { nombre: string; enviado: false; explicacion?: string }[];
}

/** Lo que sumó la tarjeta del cliente al marcar la visita como atendida (T4). */
export interface SumoTarjeta {
  /** AU-61: no se pudo sumar ahora y se reintenta solo. */
  pendiente?: boolean;
  saldo: number;
  sumo: number;
  premio_listo: boolean;
  /** T5 (Bloque 15): si se le avisó por WhatsApp (null = el aviso está apagado). */
  aviso?: { enviado: 'texto' | 'plantilla' | false; motivo?: string; explicacion?: string } | null;
}

/** Lo que entró por la página o el agente y nadie vio (T11/T12, Bloque 15). */
export interface Entrante {
  id: string;
  tipo: 'turno' | 'clase' | 'reserva' | 'fija';
  nombre: string;
  telefono: string | null;
  contacto_id: string | null;
  /** null en un pedido de clases fijas (CL1). */
  inicio: string | null;
  que: string;
  estado: string;
  origen: string;
  entro: string;
  /** Ya se le confirmó por WhatsApp (AU-89: "lo recibimos" no cuenta). */
  whatsapp: boolean;
  /** Escribió por WhatsApp con su código (la reserva quedó unida a la charla). */
  escribio?: boolean;
  /** AU-54: la confirmación automática por WhatsApp no salió (y por qué). */
  aviso_fallo?: string | null;
}

/** CV-13: un turno o una reserva que el cliente canceló o movió (para "Novedades de turnos" en Hoy). */
export interface CambioDeTurno {
  id: string;
  titulo: string;
  cuerpo: string | null;
  link: string | null;
  cuando: string;
}

export type TipoAviso = 'confirmacion' | 'cambio' | 'cancelacion';

/** El aviso al cliente antes de mandarlo (T15). */
export interface VistaAviso {
  texto: string;
  ventana_abierta: boolean;
  con_plantilla: boolean;
  plantilla: string | null;
  conversacion_id: string | null;
  telefono: string | null;
}

const rutaDe = (clase: 'turno' | 'reserva', id: string) => (clase === 'turno' ? `/api/turnos/${id}` : `/api/turnos/salon/reservas/${id}`);

export const entrantesApi = {
  nuevos: () => apiFetch<{ ok: boolean; total: number; ultimo: string | null; items: Entrante[]; cambios?: CambioDeTurno[] }>('/api/turnos/nuevos'),
  visto: (ids?: string[], cambios?: string[], soloCambios = false) =>
    apiFetch<{ ok: boolean }>('/api/turnos/nuevos/visto', { method: 'POST', ...cuerpo({ ...(ids ? { ids } : {}), ...(cambios?.length ? { cambios } : {}), ...(soloCambios ? { solo_cambios: true } : {}) }) }),
  guardarContacto: (clase: 'turno' | 'reserva', id: string) =>
    apiFetch<{ ok: boolean; contacto: { id: string; name: string; phone: string | null }; ya_era: boolean }>(`${rutaDe(clase, id)}/contacto`, { method: 'POST' }),
  verAviso: (clase: 'turno' | 'reserva', id: string, tipo: TipoAviso) => apiFetch<{ ok: boolean } & VistaAviso>(`${rutaDe(clase, id)}/avisar?tipo=${tipo}`),
  avisar: (clase: 'turno' | 'reserva', id: string, b: { tipo: TipoAviso; texto?: string; motivo?: string | null }) =>
    apiFetch<{ ok: boolean; enviado: 'texto' | 'plantilla' | false; texto: string; conversacion_id?: string | null }>(`${rutaDe(clase, id)}/avisar`, { method: 'POST', ...cuerpo(b) }),
};

export interface CambioTurno {
  estado?: 'pending_confirmation' | 'confirmed' | 'cancelled' | 'completed' | 'no_show';
  inicio?: string;
  servicio_id?: string;
  persona_id?: string | null;
  notas?: string | null;
  motivo?: string | null;
  forzar?: boolean;
  /** AU-62: confirmar un "vino" que completa la tarjeta. */
  confirmar_premio?: boolean;
}

/** AU-62: lo que se descontó (o no) de la tarjeta al corregir un "vino". */
export interface CorreccionTarjeta {
  sumado: number;
  descontado: number;
  premio_usado: boolean;
  unidad: string;
  error?: string;
}

const cuerpo = (b: unknown) => ({ body: JSON.stringify(b) });

export const turnosApi = {
  /** CV-220: poner o sacar un cupón desde la ficha del turno. */
  usarCupon: (id: string, codigo: string) => apiFetch<{ ok: boolean; cupon: { codigo: string; descuento: number }; precio: number; a_pagar: number }>(`/api/turnos/${id}/cupon`, { method: 'POST', body: JSON.stringify({ codigo }) }),
  sacarCupon: (id: string) => apiFetch<{ ok: boolean }>(`/api/turnos/${id}/cupon`, { method: 'DELETE' }),
  list: (q: { desde?: string; hasta?: string; contacto?: string } = {}) => {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => !!v) as [string, string][]);
    return apiFetch<{ ok: boolean; turnos: ApiTurno[] }>(`/api/turnos${p.size ? `?${p}` : ''}`).then((r) => r.turnos);
  },
  libres: (q: { servicio: string; dia: string; persona?: string | null; ignorar?: string | null }) => {
    const p = new URLSearchParams({ servicio: q.servicio, dia: q.dia });
    if (q.persona) p.set('persona', q.persona);
    if (q.ignorar) p.set('ignorar', q.ignorar);
    return apiFetch<{ ok: boolean; libres: HorarioLibre[]; agenda_desconocida?: boolean; aviso?: string }>(`/api/turnos/libres?${p}`).then((r) => {
      if (r.agenda_desconocida) throw new AgendaNoDisponible(r.aviso);
      return r.libres;
    });
  },
  /** Igual que libres, pero dice si ese día el negocio está cerrado (feriado, cierre o vacaciones: T10). */
  libresDelDia: (q: { servicio: string; dia: string; persona?: string | null; ignorar?: string | null }) => {
    const p = new URLSearchParams({ servicio: q.servicio, dia: q.dia });
    if (q.persona) p.set('persona', q.persona);
    if (q.ignorar) p.set('ignorar', q.ignorar);
    return apiFetch<{ ok: boolean; libres: HorarioLibre[]; agenda_desconocida?: boolean; aviso?: string; cerrado?: string }>(`/api/turnos/libres?${p}`).then((r) => {
      if (r.agenda_desconocida) throw new AgendaNoDisponible(r.aviso);
      return { libres: r.libres, cerrado: r.cerrado ?? null };
    });
  },
  crear: (b: { servicio_id: string; inicio: string; persona_id?: string | null; contacto_id?: string | null; nombre?: string; telefono?: string; a_nombre_de?: string; notas?: string | null; forzar?: boolean }) =>
    apiFetch<{ ok: boolean; turno: ApiTurno }>('/api/turnos', { method: 'POST', ...cuerpo(b) }).then((r) => r.turno),
  cambiar: (id: string, b: CambioTurno) =>
    apiFetch<{ ok: boolean; turno: ApiTurno }>(`/api/turnos/${id}`, { method: 'PATCH', ...cuerpo(b) }).then((r) => r.turno),
  /** Igual que cambiar, pero también dice si la visita sumó en la tarjeta del cliente (T4). */
  cambiarConTarjeta: (id: string, b: CambioTurno) =>
    apiFetch<{ ok: boolean; turno: ApiTurno; tarjeta?: SumoTarjeta; correccion?: CorreccionTarjeta; confirmacion?: { enviado: 'texto' | 'plantilla' | false; explicacion?: string } }>(`/api/turnos/${id}`, { method: 'PATCH', ...cuerpo(b) }),
  borrar: (id: string) => apiFetch<{ ok: boolean; correccion?: CorreccionTarjeta }>(`/api/turnos/${id}`, { method: 'DELETE' }),
  /** Las clases de un día con su cupo y sus anotados (T1). */
  clases: (dia: string) => apiFetch<{ ok: boolean; clases: ClaseDelDia[] }>(`/api/turnos/clases?dia=${dia}`).then((r) => r.clases),
  /** C1: las clases de un rango de días (la Semana de Clases). */
  clasesEntre: (desde: string, dias: number) => apiFetch<{ ok: boolean; clases: ClaseDelDia[] }>(`/api/turnos/clases?desde=${desde}&dias=${dias}`).then((r) => r.clases),
  /** El calendario del día, igual al de Hoy (04/10): por profesional, por clase o por mesa. */
  dia: (dia: string) => apiFetch<{ ok: boolean; dia: TuDia }>(`/api/turnos/dia?dia=${dia}`).then((r) => r.dia),
  /** Clientes que hace rato que no vienen (T5). */
  paraVolver: (todos = false) => apiFetch<{ ok: boolean; total: number; clientes: ClienteParaVolver[] }>(`/api/turnos/para-volver${todos ? '?todos=1' : ''}`),
  preferencias: (contacto: string) => apiFetch<{ ok: boolean } & Preferencias>(`/api/turnos/clientes/${contacto}/preferencias`),
  guardarPreferencias: (contacto: string, b: { profesional_id?: string | null; servicio_id?: string | null; mesa_id?: string | null; nota?: string | null }) =>
    apiFetch<{ ok: boolean } & Preferencias>(`/api/turnos/clientes/${contacto}/preferencias`, { method: 'PUT', ...cuerpo(b) }),

  config: () => apiFetch<DatosTurnos>('/api/turnos/config'),
  guardarConfig: (b: Partial<ConfigTurnos>) => apiFetch<DatosTurnos>('/api/turnos/config', { method: 'PUT', ...cuerpo(b) }),
  guardarPagina: (b: Partial<Omit<PaginaTurnos, 'portada' | 'portada_version'>>) => apiFetch<DatosTurnos>('/api/turnos/pagina', { method: 'PUT', ...cuerpo(b) }),
  /** CV-68: cambia la dirección de la página (la vieja sigue llevando a la nueva). */
  cambiarDireccion: (direccion: string) => apiFetch<{ ok: boolean; direccion: string; link: string }>('/api/turnos/pagina/direccion', { method: 'PUT', ...cuerpo({ direccion }) }),
  guardarPortada: (imagen: string | null) => apiFetch<DatosTurnos>('/api/turnos/pagina/portada', { method: 'PUT', ...cuerpo({ imagen }) }),
  nuevoServicio: (b: Partial<ServicioTurno> & { name: string; duration_minutes: number }) =>
    apiFetch<{ ok: boolean; servicio: ServicioTurno }>('/api/turnos/servicios', { method: 'POST', ...cuerpo(b) }).then((r) => r.servicio),
  /** CV-18: guarda (o saca, con null) la promo de un servicio. */
  promo: (id: string, promo: PromoServicio | null) => apiFetch<{ ok: boolean; promos: Record<string, PromoServicio> }>(`/api/turnos/servicios/${id}/promo`, { method: 'PUT', ...cuerpo({ promo }) }),
  /** CV-18: hace de un servicio un combo de otros (o lo saca, con null). */
  combo: (id: string, incluye: string[] | null) => apiFetch<{ ok: boolean; combos: Record<string, string[]> }>(`/api/turnos/servicios/${id}/combo`, { method: 'PUT', ...cuerpo({ incluye }) }),
  cambiarServicio: (id: string, b: Partial<ServicioTurno>) =>
    apiFetch<{ ok: boolean; servicio: ServicioTurno }>(`/api/turnos/servicios/${id}`, { method: 'PATCH', ...cuerpo(b) }).then((r) => r.servicio),
  borrarServicio: (id: string) => apiFetch<{ ok: boolean }>(`/api/turnos/servicios/${id}`, { method: 'DELETE' }),
  /** 10/10: la foto del servicio (JPG, PNG o WebP, hasta 8 MB). */
  fotoServicio: async (id: string, foto: Blob) => {
    const user = auth.currentUser;
    const token = user ? await user.getIdToken() : null;
    const res = await fetch(`${API_URL}/api/turnos/servicios/${id}/foto`, {
      method: 'POST',
      headers: { 'Content-Type': foto.type || 'application/octet-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...encabezadosDeContexto() },
      body: foto,
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(j.error ?? `HTTP ${res.status}`, res.status, j.code);
    return (j as { servicio: ServicioTurno }).servicio;
  },
  quitarFotoServicio: (id: string) => apiFetch<{ ok: boolean; servicio: ServicioTurno }>(`/api/turnos/servicios/${id}/foto`, { method: 'DELETE' }).then((r) => r.servicio),
  nuevaPersona: (b: { name: string; color?: string | null; working_hours?: Horarios | null; team_member_id?: string | null }) =>
    apiFetch<{ ok: boolean; persona: PersonaTurno }>('/api/turnos/equipo', { method: 'POST', ...cuerpo(b) }).then((r) => r.persona),
  cambiarPersona: (id: string, b: Partial<Omit<PersonaTurno, 'id' | 'working_hours'>> & { working_hours?: Horarios | null }) =>
    apiFetch<{ ok: boolean; persona: PersonaTurno }>(`/api/turnos/equipo/${id}`, { method: 'PATCH', ...cuerpo(b) }).then((r) => r.persona),
  /** AU-44: sus turnos por venir pasan a quien está libre; los que no, quedan sin asignar. */
  borrarPersona: (id: string) => apiFetch<{ ok: boolean; reasignados: number; sin_asignar: { id: string; inicio: string; servicio: string | null }[] }>(`/api/turnos/equipo/${id}`, { method: 'DELETE' }),
  /** AU-50: mover o cancelar una clase entera, avisando a los anotados. */
  sesion: (b: { servicio_id: string; inicio: string; accion: 'cancelar' | 'mover'; nuevo_inicio?: string; motivo?: string | null; avisar?: boolean; forzar?: boolean }) =>
    apiFetch<ResultadoSesion>('/api/turnos/clases/sesion', { method: 'POST', ...cuerpo(b) }),
};

/** CL1: clases fijas y planes por semana. */
export const fijasApi = {
  listar: (q: { ver?: 'pendientes' | 'vigentes' | 'todas'; contacto?: string } = {}) => {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => !!v) as [string, string][]);
    return apiFetch<{ ok: boolean; fijas: InscripcionFija[]; planes: PlanFijo[] }>(`/api/turnos/fijas${p.size ? `?${p}` : ''}`);
  },
  lugares: (ignorar?: string | null) => apiFetch<{ ok: boolean; horarios: LugarFijo[]; planes: PlanFijo[] }>(`/api/turnos/fijas/lugares${ignorar ? `?ignorar=${ignorar}` : ''}`),
  alta: (b: { contacto_id?: string | null; nombre?: string; telefono?: string; plan_id?: string | null; horarios: { servicio_id: string; dia: number; hora: string }[]; desde?: string; notas?: string | null }) =>
    apiFetch<{ ok: boolean; fija: InscripcionFija }>('/api/turnos/fijas', { method: 'POST', ...cuerpo(b) }).then((r) => r.fija),
  cambiar: (id: string, b: { estado?: 'activa' | 'rechazada'; motivo?: string | null; horarios?: { servicio_id: string; dia: number; hora: string }[]; plan_id?: string | null }) =>
    apiFetch<{ ok: boolean; fija: InscripcionFija; aviso?: { enviado: 'texto' | 'plantilla' | false; explicacion: string | null } }>(`/api/turnos/fijas/${id}`, { method: 'PATCH', ...cuerpo(b) }),
  baja: (id: string, motivo?: string | null) => apiFetch<{ ok: boolean; fija: InscripcionFija }>(`/api/turnos/fijas/${id}/baja`, { method: 'POST', ...cuerpo({ motivo: motivo || undefined }) }).then((r) => r.fija),
  /** Su clase puntual como turno (para marcar vino, no vino o que avisó que falta). */
  clase: (id: string, b: { inicio: string; estado?: 'confirmed' | 'cancelled'; motivo?: string | null }) =>
    apiFetch<{ ok: boolean; turno: ApiTurno; ya: boolean }>(`/api/turnos/fijas/${id}/clase`, { method: 'POST', ...cuerpo(b) }).then((r) => r.turno),
  proximas: (id: string) => apiFetch<{ ok: boolean; clases: ClaseDelFijo[] }>(`/api/turnos/fijas/${id}/proximas`).then((r) => r.clases),
};

// Página pública para sacar turno (sin login)

/** T15: el WhatsApp del negocio con el mensaje ya escrito (y el código de la reserva). */
export interface WhatsappParaReservar {
  numero: string;
  texto: string;
  link: string;
}

export interface EmpresaPublica {
  nombre: string;
  slug: string;
  logo_url: string | null;
  color: string | null;
}

export interface ServicioPublico {
  slug: string;
  nombre: string;
  descripcion: string | null;
  duracion: number;
  precio: number | null;
  moneda: Moneda;
  destacado?: boolean;
  /** Clase con cupo (T1): la página muestra los lugares que quedan. */
  cupo?: number | null;
  /** CV-18: el precio con la promo, su etiqueta ("-20 %") y cuándo vale. */
  precio_promo?: number;
  promo_etiqueta?: string;
  promo_cuando?: string | null;
  /** CV-18: si es un combo, lo que incluye. */
  incluye?: string[] | null;
  /** 10/10: la foto del servicio, o null. */
  foto?: string | null;
}

/** Lo que cada negocio personaliza de su página para sacar turno. */
export interface PaginaPublica {
  titulo: string | null;
  bienvenida: string | null;
  direccion: string | null;
  whatsapp: string | null;
  instagram: string | null;
  horarios: string | null;
  /** Ruta de la API con la foto de portada, o null. */
  portada: string | null;
  /** CV-161: las redes y la web de la empresa. */
  redes?: RedPublica[];
  web?: string | null;
  /** 10/10: cuántos servicios se ven en "Lo más pedido" (0 = no se muestra). */
  vidriera?: number;
  /** 10/10: restaurantes, el link a la carta. */
  carta?: string | null;
}

/** URL completa de algo público de la API (ej. la portada de una página). */
export const urlApi = (ruta: string) => `${API_URL}${ruta}`;

async function publico<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  // 14/10: la zona del negocio (las horas de las páginas públicas van en la del negocio)
  fijarZonaNegocio(res.headers.get('x-halyon-zona'));
  const body = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string; code?: string } & T) | null;
  if (!res.ok || !body?.ok) throw new ApiError(body?.error || 'No pudimos conectarnos. Probá de nuevo.', res.status, body?.code);
  return body as T;
}

/** CL1: cómo escribirle al negocio si no encuentra horario (su WhatsApp, su teléfono o su mail). */
export interface ContactoNegocio {
  whatsapp?: string;
  telefono?: string;
  mail?: string;
}

/** CL1: la inscripción fija que ve el alumno con su link. */
export interface FijaPublica {
  nombre: string | null;
  estado: EstadoFija;
  plan: { nombre: string; veces: number } | null;
  texto: string;
  horarios: { servicio: string; dia: number; hora: string; texto: string }[];
  hasta: string | null;
  puede_baja: boolean;
  baja_desde: string;
  clases: (ClaseDelFijo & { puede_faltar: boolean; puede_volver: boolean })[];
}

/** Página de propiedades (inmobiliaria, 04/10): lo que se edita en Configuración. */
export interface PaginaPropiedades {
  titulo: string;
  bienvenida: string;
  direccion: string;
  whatsapp: string;
  instagram: string;
  telefono: string;
  mail: string;
  mostrar_horarios: boolean;
  mostrar_precios: boolean;
  portada: boolean;
  portada_version?: number;
  /** 13/10 (CV-208): el color de la tienda; vacío = el de la marca. */
  color?: string;
}

export interface DatosPaginaPropiedades {
  pagina: PaginaPropiedades;
  slug: string;
  /** CV-200: la misma página es la de propiedades (inmobiliaria) o la tienda (Pedidos). */
  tipo?: 'propiedades' | 'tienda';
  link: string;
  /** Dominio de la dirección propia (DOMINIO_PAGINAS) o null si todavía no anda. */
  dominio: string | null;
  publicadas: number;
}

export const propiedadesPaginaApi = {
  ver: () => apiFetch<DatosPaginaPropiedades>('/api/propiedades/pagina'),
  guardar: (b: Partial<Omit<PaginaPropiedades, 'portada' | 'portada_version'>>) => apiFetch<DatosPaginaPropiedades>('/api/propiedades/pagina', { method: 'PUT', ...cuerpo(b) }),
  portada: (imagen: string | null) => apiFetch<DatosPaginaPropiedades>('/api/propiedades/pagina/portada', { method: 'PUT', ...cuerpo({ imagen }) }),
  cambiarDireccion: (direccion: string) => apiFetch<{ ok: boolean; direccion: string; link: string }>('/api/propiedades/pagina/direccion', { method: 'PUT', ...cuerpo({ direccion }) }),
};

/** La propiedad en una tarjeta del catálogo. */
export interface PropiedadTarjeta {
  slug: string;
  titulo: string;
  tipo: string | null;
  operacion: 'venta' | 'alquiler' | 'alquiler_temporario' | null;
  precio: number | null;
  moneda: Moneda;
  /** 09/10: "mes" en los alquileres; en el temporario, noche, semana o mes. */
  periodo?: 'noche' | 'semana' | 'mes' | null;
  barrio: string | null;
  localidad: string | null;
  ambientes: number | null;
  dormitorios: number | null;
  banos: number | null;
  m2: number | null;
  foto: string | null;
  fotos: number;
}

/** Un lugar cerca de la propiedad (sale de Google, una vez por propiedad). */
export interface LugarCerca {
  tipo: string;
  nombre: string;
  detalle?: string | null;
  /** Auditoría 14/10: null cuando la propiedad no muestra la dirección exacta (sin distancias). */
  metros: number | null;
}

export interface PropiedadAviso extends Omit<PropiedadTarjeta, 'fotos'> {
  fotos: string[];
  expensas: number | null;
  cocheras: number | null;
  antiguedad: number | null;
  m2_cubiertos: number | null;
  m2_totales: number | null;
  detalles: string[];
  descripcion: string | null;
  ubicacion: { exacta: boolean; direccion: string | null; zona: string | null; lat: number | null; lng: number | null; buscar: string };
  cerca: LugarCerca[] | null;
  cerca_destacado: string | null;
}

/** Datos de la inmobiliaria para la página (contacto y textos). */
export interface PaginaInmobiliaria {
  titulo: string | null;
  bienvenida: string | null;
  portada: string | null;
  whatsapp: string | null;
  telefono: string | null;
  mail: string | null;
  instagram: string | null;
  direccion: string | null;
  horarios: string | null;
  /** CV-161: las redes y la web de la empresa. */
  redes?: RedPublica[];
  web?: string | null;
}

export const propiedadesPublicasApi = {
  /** Qué página tiene un negocio en su dirección propia: la de propiedades o la de turnos. */
  negocio: (slug: string) => publico<{ tipo: 'propiedades' | 'turnos' | 'tienda'; slug: string; /** CV-176: además tiene la tienda prendida. */ tienda?: boolean }>(`/api/public/negocio/${encodeURIComponent(slug)}`),
  catalogo: (slug: string) => publico<{ empresa: EmpresaPublica; pagina: PaginaInmobiliaria; link: string; propiedades: PropiedadTarjeta[] }>(`/api/public/propiedades/${encodeURIComponent(slug)}`),
  // CV-165: `envio` es el código del link que mandó el agente en una charla (?e=…), para saber que lo abrió
  aviso: (slug: string, propiedad: string, envio?: string | null) =>
    publico<{ empresa: EmpresaPublica; pagina: PaginaInmobiliaria; link: string; catalogo: string; total: number; propiedad: PropiedadAviso; otras: PropiedadTarjeta[] }>(
      `/api/public/propiedades/${encodeURIComponent(slug)}/${encodeURIComponent(propiedad)}${envio && /^[a-z0-9]{6,16}$/.test(envio) ? `?e=${envio}` : ''}`,
    ),
  consultar: (slug: string, propiedad: string, b: { nombre: string; contacto: string; mensaje?: string; sitio?: string }) =>
    publico<{ ok: true }>(`/api/public/propiedades/${encodeURIComponent(slug)}/${encodeURIComponent(propiedad)}/consulta`, { method: 'POST', body: JSON.stringify(b) }),
};

export const fijasPublicasApi = {
  ver: (slug: string) =>
    publico<{ empresa: EmpresaPublica; planes: PlanFijo[]; horarios: { servicio: string; nombre: string; dia: number; hora: string; lugares: number; cupo: number }[]; contacto: ContactoNegocio }>(`/api/public/turnos/${encodeURIComponent(slug)}/fijos`),
  pedir: (slug: string, b: { plan_id: string; horarios: { servicio: string; dia: number; hora: string }[]; nombre: string; telefono: string; email?: string; notas?: string; sitio?: string }) =>
    publico<{ fija: { token: string; estado: EstadoFija; plan: PlanFijo; texto: string; codigo: string; whatsapp: WhatsappParaReservar | null } }>(`/api/public/turnos/${encodeURIComponent(slug)}/fijos`, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.fija),
  inscripcion: (token: string) => publico<{ empresa: EmpresaPublica; fija: FijaPublica; contacto: ContactoNegocio }>(`/api/public/fijo/${encodeURIComponent(token)}`),
  falta: (token: string, inicio: string, deshacer = false) => publico<{ ok: boolean }>(`/api/public/fijo/${encodeURIComponent(token)}/falta`, { method: 'POST', body: JSON.stringify({ inicio, ...(deshacer ? { deshacer: true } : {}) }) }),
  baja: (token: string) => publico<{ ok: boolean; estado: EstadoFija; hasta: string }>(`/api/public/fijo/${encodeURIComponent(token)}/baja`, { method: 'POST' }),
};

export const turnosPublicosApi = {
  empresa: (slug: string) =>
    publico<{ empresa: EmpresaPublica; tipo?: TipoNegocio; mensaje: string; pagina?: PaginaPublica; dias_adelante: number; /** P2: en mesas, los días que no abre ({ dia: motivo }). */ dias_cerrados?: Record<string, string>; confirmacion: 'auto' | 'manual'; servicios: ServicioPublico[]; equipo: { id: string; nombre: string; /** CV-16 */ foto?: string | null; descripcion?: string | null; /** 05/10: los servicios que hace (su slug); null = todos */ servicios?: string[] | null }[]; planes?: PlanFijo[] }>(
      `/api/public/turnos/${encodeURIComponent(slug)}`,
    ),
  dias: (slug: string, servicio: string, q: { desde?: string; persona?: string | null; cuantos?: number } = {}) => {
    const p = new URLSearchParams();
    if (q.desde) p.set('desde', q.desde);
    if (q.cuantos) p.set('cuantos', String(q.cuantos));
    if (q.persona) p.set('persona', q.persona);
    return publico<{ dias: { dia: string; libres: number; cerrado?: string }[] }>(`/api/public/turnos/${encodeURIComponent(slug)}/${encodeURIComponent(servicio)}/dias?${p}`).then((r) => r.dias);
  },
  libres: (slug: string, servicio: string, dia: string, persona?: string | null) => {
    const p = new URLSearchParams({ dia });
    if (persona) p.set('persona', persona);
    return publico<{ libres: HorarioLibre[]; agenda_desconocida?: boolean; aviso?: string }>(`/api/public/turnos/${encodeURIComponent(slug)}/${encodeURIComponent(servicio)}/libres?${p}`).then((r) => {
      if (r.agenda_desconocida) throw new AgendaNoDisponible(r.aviso);
      return r.libres;
    });
  },
  /** CV-220: cuánto descuenta un cupón antes de reservar (no lo usa: se usa al crear el turno). */
  cupon: (slug: string, servicio: string, b: { codigo: string; telefono?: string | null }) =>
    publico<{ ok: true; codigo: string; descuento: number; precio: number } | { ok: false; error: string }>(`/api/public/turnos/${encodeURIComponent(slug)}/${encodeURIComponent(servicio)}/cupon`, { method: 'POST', body: JSON.stringify(b) }),
  reservar: (slug: string, servicio: string, b: { inicio: string; nombre: string; telefono: string; email?: string; notas?: string; persona_id?: string | null; cupon?: string; sitio?: string }) =>
    publico<{ turno: { token: string; inicio: string; hora: string; estado: EstadoTurno; servicio: string; codigo?: string | null; whatsapp?: WhatsappParaReservar | null; cupon?: { codigo: string; descuento: number } } }>(
      `/api/public/turnos/${encodeURIComponent(slug)}/${encodeURIComponent(servicio)}`,
      { method: 'POST', body: JSON.stringify(b) },
    ).then((r) => r.turno),
  ver: (token: string) =>
    publico<{ empresa: EmpresaPublica; turno: { servicio: string; duracion: number | null; con: string | null; nombre: string | null; inicio: string; estado: EstadoTurno; puede_cancelar: boolean; /** CV-67 */ clase?: boolean } }>(
      `/api/public/turno/${encodeURIComponent(token)}`,
    ),
  cancelar: (token: string) => publico<{ ok: boolean }>(`/api/public/turno/${encodeURIComponent(token)}/cancelar`, { method: 'POST' }),
};

// ─── Turnos y reservas (Bloque 12): mesas, fidelización y preferencias ────

/** Una mesa del salón (T2). */
export interface Mesa {
  id: string;
  nombre: string;
  capacidad: number;
  zona: string;
  nota: string | null;
  activa: boolean;
  orden: number;
}

export type EstadoReserva = 'requested' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' | 'no_show';

/** Una reserva de mesa (T2). */
export interface ReservaMesa {
  id: string;
  mesa_id: string | null;
  mesa: { id: string; nombre: string; capacidad: number; zona: string } | null;
  contacto_id: string | null;
  nombre: string;
  /** CV-22: para quién es la reserva, si no es el contacto que la pidió. */
  a_nombre_de?: string | null;
  telefono: string | null;
  personas: number;
  inicio: string;
  fin: string;
  estado: EstadoReserva;
  origen: string | null;
  notas: string | null;
  token: string | null;
  /** Bloque 15: la vio el equipo, su charla de WhatsApp y cuándo se le confirmó por ahí. */
  visto?: boolean;
  conversacion_id?: string | null;
  whatsapp_at?: string | null;
}

export interface Salon {
  dia: string;
  /** Cuánto hay cada día de esa semana (para la tira de días). */
  por_dia: Record<string, { reservas: number; personas: number }>;
  /** Reservas por venir que esperan que el negocio las confirme. */
  por_confirmar: ReservaMesa[];
  /** 14/10: la cantidad exacta (la lista trae hasta 20). */
  por_confirmar_total?: number;
  config: { duracion_reserva: number; intervalo: number; horarios: Horarios; confirmacion: 'auto' | 'manual'; cierres?: Cierre[]; feriados_abiertos?: string[] };
  /** T3: los feriados que vienen (para saber qué días está cerrado, como en Turnos). */
  feriados?: Feriado[];
  /** M2: si ese día está cerrado, por qué ("Los lunes no abre"). */
  cerrado?: string | null;
  zonas: string[];
  mesas: Mesa[];
  reservas: ReservaMesa[];
  /** P3: la dirección completa de la página (la misma que en Configurar). */
  link: string | null;
}

/** M1: un día de la semana de Reservas, por servicio. */
export interface DiaDelSalon {
  dia: string;
  cerrado: string | null;
  reservas: number;
  personas: number;
  servicios: { nombre: string; reservas: number; personas: number }[];
}

export const salonApi = {
  ver: (dia: string) => apiFetch<{ ok: boolean } & Salon>(`/api/turnos/salon?dia=${dia}`),
  /** M1: las reservas de un rango, por día y servicio. */
  semana: (desde: string, dias = 7) => apiFetch<{ ok: boolean; dias: DiaDelSalon[] }>(`/api/turnos/salon/semana?desde=${desde}&dias=${dias}`).then((r) => r.dias),
  /** Mesas libres a esa hora para esa cantidad de personas. */
  mesasLibres: (q: { dia: string; hora: string; personas: number; ignorar?: string | null }) => {
    const p = new URLSearchParams({ dia: q.dia, hora: q.hora, personas: String(q.personas) });
    if (q.ignorar) p.set('ignorar', q.ignorar);
    return apiFetch<{ ok: boolean; inicio: string; mesas: Mesa[] }>(`/api/turnos/salon/libres?${p}`);
  },
  /** Horarios del día con mesa para esa cantidad de personas. */
  horarios: (q: { dia: string; personas: number; ignorar?: string | null }) => {
    const p = new URLSearchParams({ dia: q.dia, personas: String(q.personas) });
    if (q.ignorar) p.set('ignorar', q.ignorar);
    return apiFetch<{ ok: boolean; horarios: { inicio: string; hora: string; mesas: number }[]; cerrado?: string }>(`/api/turnos/salon/libres?${p}`).then((r) => r.horarios);
  },
  /** M2: los horarios con mesa y, si el día está cerrado, por qué. */
  horariosDelDia: (q: { dia: string; personas: number; ignorar?: string | null }) => {
    const p = new URLSearchParams({ dia: q.dia, personas: String(q.personas) });
    if (q.ignorar) p.set('ignorar', q.ignorar);
    return apiFetch<{ ok: boolean; horarios: { inicio: string; hora: string; mesas: number }[]; cerrado?: string }>(`/api/turnos/salon/libres?${p}`);
  },
  nuevaMesa: (b: { nombre: string; capacidad: number; zona?: string; nota?: string | null }) => apiFetch<{ ok: boolean; mesa: Mesa }>('/api/turnos/salon/mesas', { method: 'POST', ...cuerpo(b) }).then((r) => r.mesa),
  cambiarMesa: (id: string, b: Partial<Pick<Mesa, 'nombre' | 'capacidad' | 'zona' | 'nota' | 'activa' | 'orden'>>) =>
    apiFetch<{ ok: boolean; mesa: Mesa }>(`/api/turnos/salon/mesas/${id}`, { method: 'PATCH', ...cuerpo(b) }).then((r) => r.mesa),
  borrarMesa: (id: string) => apiFetch<{ ok: boolean }>(`/api/turnos/salon/mesas/${id}`, { method: 'DELETE' }),
  reservar: (b: { inicio: string; personas: number; mesa_id?: string | null; contacto_id?: string | null; nombre?: string; telefono?: string; notas?: string | null }) =>
    apiFetch<{ ok: boolean; reserva: ReservaMesa }>('/api/turnos/salon/reservas', { method: 'POST', ...cuerpo(b) }).then((r) => r.reserva),
  cambiar: (id: string, b: { estado?: EstadoReserva; inicio?: string; personas?: number; mesa_id?: string; notas?: string | null; confirmar_premio?: boolean }) =>
    apiFetch<{ ok: boolean; reserva: ReservaMesa; tarjeta?: SumoTarjeta; correccion?: CorreccionTarjeta; confirmacion?: { enviado: 'texto' | 'plantilla' | false; explicacion?: string } }>(`/api/turnos/salon/reservas/${id}`, { method: 'PATCH', ...cuerpo(b) }),
  borrar: (id: string) => apiFetch<{ ok: boolean }>(`/api/turnos/salon/reservas/${id}`, { method: 'DELETE' }),
  /** CV-28: las reservas de un cliente (por venir y del último año). */
  delCliente: (contactoId: string) => apiFetch<{ ok: boolean; reservas: ReservaMesa[] }>(`/api/turnos/salon/reservas?contacto=${contactoId}`).then((r) => r.reservas),
};

/** Cómo suma la tarjeta de fidelidad del negocio (T4). */
export interface ConfigFidelidad {
  activa: boolean;
  tipo: 'sellos' | 'puntos';
  por_visita: number;
  meta: number;
  premio: string;
  gift_cards: boolean;
  /** T5 (Bloque 15): avisarle por WhatsApp lo que sumó. */
  avisar?: boolean;
}

export interface TarjetaFidelidad {
  id: string;
  contact_id: string;
  saldo: number;
  ganado: number;
  canjes: number;
  ultima_visita_at: string | null;
  faltan: number;
  premio_listo: boolean;
  /** La página pública de la tarjeta, para mandársela al cliente. */
  link: string;
}

export interface GiftCard {
  id: string;
  codigo: string;
  concepto: string | null;
  monto: number | null;
  saldo: number | null;
  moneda: Moneda;
  de_nombre: string | null;
  para_nombre: string | null;
  para_contact_id: string | null;
  mensaje: string | null;
  estado: 'activa' | 'usada' | 'anulada' | 'vencida';
  vence_at: string | null;
  usada_at: string | null;
  created_at: string;
  link: string;
  /** D4-5: quien no ve montos recibe la gift card sin monto ni saldo. */
  montos_ocultos?: boolean;
}

/** Un cliente de los que más vienen (T6). */
export interface ClienteFrecuente {
  id: string;
  nombre: string;
  telefono: string | null;
  visitas: number;
  ultima_visita: string;
}

export type FiltroTarjetas = 'premio' | 'cerca' | 'dormidas';
export type FiltroGifts = 'activa' | 'usada' | 'vencida' | 'anulada';

export interface MovimientoTarjeta {
  id: string;
  tipo: 'visita' | 'ajuste' | 'canje' | 'correccion';
  cantidad: number;
  motivo: string | null;
  cuando: string;
  autor: string | null;
  /** AU-62: la visita se corrigió (no vino). */
  anulado?: boolean;
  /** AU-66: de qué turno o reserva salió. */
  origen?: { que: string; cuando: string } | null;
}

/** T1: el último turno o reserva del cliente que ya empezó y nadie marcó. */
export interface TurnoPorSellar {
  tipo: 'turno' | 'reserva';
  id: string;
  /** El servicio ("Corte") o "Mesa para 4". */
  que: string;
  inicio: string;
  /** "jueves 8 de octubre, 10:00". */
  cuando: string;
}

export const fidelidadApi = {
  ver: (q: { q?: string; tarjetas?: FiltroTarjetas | null; gifts?: FiltroGifts | null } = {}) => {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => !!v) as [string, string][]);
    return apiFetch<{
      ok: boolean;
      config: ConfigFidelidad;
      resumen: { tarjetas: number; con_premio: number; canjes: number; gift_cards_activas: number };
      tarjetas: (TarjetaFidelidad & { cliente: { id: string; nombre: string; telefono: string | null } })[];
      gift_cards: GiftCard[];
      los_que_mas_vienen?: ClienteFrecuente[];
    }>(`/api/turnos/fidelidad${p.size ? `?${p}` : ''}`);
  },
  guardarConfig: (b: Partial<ConfigFidelidad> & { confirmar_tipo?: boolean }) => apiFetch<{ ok: boolean; config: ConfigFidelidad }>('/api/turnos/fidelidad/config', { method: 'PUT', ...cuerpo(b) }).then((r) => r.config),
  cliente: (contacto: string) => apiFetch<{ ok: boolean; config: ConfigFidelidad; tarjeta: TarjetaFidelidad | null; movimientos: MovimientoTarjeta[]; gift_cards: GiftCard[]; /** T1: turnos que ya pasaron y nadie marcó. */ sin_marcar?: number }>(`/api/turnos/fidelidad/cliente/${contacto}`),
  /**
   * Suma a mano (o corrige). T1 (05/10): si el cliente tiene un turno que ya
   * empezó y nadie marcó, la API pide antes preguntar si vino (ApiError
   * 'vino_al_turno'); `sin_turno` suma igual ("vino sin turno").
   */
  sumar: (contacto: string, b: { cantidad?: number; motivo?: string | null; sin_turno?: boolean } = {}) =>
    apiFetch<{ ok: boolean; tarjeta: TarjetaFidelidad }>(`/api/turnos/fidelidad/cliente/${contacto}/sumar`, { method: 'POST', ...cuerpo(b) }).then((r) => r.tarjeta),
  /** T1: el turno (o la reserva) por el que se pregunta "¿Vino?" antes de sumar. */
  porSellar: (contacto: string) =>
    apiFetch<{ ok: boolean; turno: TurnoPorSellar | null }>(`/api/turnos/fidelidad/cliente/${contacto}/por-sellar`).then((r) => r.turno),
  /** AU-59: operacion (el mismo número si se reintenta) no descuenta dos veces. */
  canjear: (contacto: string, operacion?: string) =>
    apiFetch<{ ok: boolean; premio: string; tarjeta: TarjetaFidelidad; repetido?: boolean }>(`/api/turnos/fidelidad/cliente/${contacto}/canjear`, { method: 'POST', ...cuerpo(operacion ? { operacion } : {}) }),
  nuevaGiftCard: (b: { monto?: number | null; concepto?: string | null; moneda?: Moneda; de_nombre?: string | null; para_nombre?: string | null; para_contacto_id?: string | null; mensaje?: string | null; vence?: string | null }) =>
    apiFetch<{ ok: boolean; gift_card: GiftCard }>('/api/turnos/fidelidad/gift-cards', { method: 'POST', ...cuerpo(b) }).then((r) => r.gift_card),
  buscarGiftCard: (codigo: string) => apiFetch<{ ok: boolean; gift_card: GiftCard }>(`/api/turnos/fidelidad/gift-cards/buscar?codigo=${encodeURIComponent(codigo)}`).then((r) => r.gift_card),
  usarGiftCard: (id: string, b: { monto?: number | null; nota?: string | null; operacion?: string } = {}) =>
    apiFetch<{ ok: boolean; gift_card: GiftCard }>(`/api/turnos/fidelidad/gift-cards/${id}/usar`, { method: 'POST', ...cuerpo(b) }).then((r) => r.gift_card),
  anularGiftCard: (id: string) => apiFetch<{ ok: boolean; gift_card: GiftCard }>(`/api/turnos/fidelidad/gift-cards/${id}/anular`, { method: 'POST' }).then((r) => r.gift_card),
};

/** Algo que el historial sugiere (con cuántas veces pasó) o que una persona confirmó. */
export interface DatoPreferencia {
  id: string;
  nombre: string;
  veces?: number;
  de?: number;
}

/** Qué le gusta a un cliente (T5): lo confirmado, lo que sugiere el historial y cada cuánto viene. */
export interface Preferencias {
  confirmadas: { profesional: DatoPreferencia | null; servicio: DatoPreferencia | null; mesa: DatoPreferencia | null; nota: string | null; confirmada_at: string | null };
  sugeridas: { profesional: DatoPreferencia | null; servicio: DatoPreferencia | null; mesa: DatoPreferencia | null };
  horario: { texto: string; veces: number; de: number } | null;
  frecuencia: { dias: number; texto: string } | null;
  visitas: number;
  ultima_visita: string | null;
  proximo: string | null;
  aviso: { dias: number; texto: string } | null;
}

export interface ClienteParaVolver {
  id: string;
  nombre: string;
  telefono: string | null;
  visitas: number;
  ultima_visita: string;
  frecuencia: { dias: number; texto: string };
  aviso: string;
  dias: number;
}

// Páginas públicas del Bloque 12 (sin login): reservar mesa, ver la reserva, la tarjeta y el regalo

export interface TarjetaPublica {
  nombre: string | null;
  tipo: 'sellos' | 'puntos';
  saldo: number;
  meta: number;
  faltan: number;
  premio: string;
  premio_listo: boolean;
  canjes: number;
  reservar: string | null;
  /** T4: rutas de la API para agregarla a Google o Apple Wallet (null = todavía no disponible). */
  wallet?: { google: string | null; apple: string | null };
}

export interface RegaloPublico {
  codigo: string;
  concepto: string | null;
  monto: number | null;
  saldo: number | null;
  moneda: Moneda;
  de: string | null;
  para: string | null;
  mensaje: string | null;
  estado: 'activa' | 'usada' | 'anulada' | 'vencida';
  vence: string | null;
  reservar: string | null;
}

/** CV-170: el link del cliente para seguir su pedido (/pedido/:token). */
export interface PedidoPublico {
  numero: number;
  nombre: string | null;
  estado: EstadoPedido;
  pasos: { id: EstadoPedido; nombre: string }[];
  entrega: EntregaPedido;
  direccion: string | null;
  para_cuando: string | null;
  items: { nombre: string; cantidad: number; precio: number; nota: string | null; opciones?: string[] }[];
  subtotal: number;
  costo_envio: number;
  descuento: number;
  total: number;
  moneda: Moneda;
  pago_forma: FormaDePago | null;
  pagado: boolean;
  alias: string | null;
  creado_at: string;
  estado_at: string;
}
/** CV-170 · etapa 2: la tienda o el menú web. */
export interface TiendaPublica {
  empresa: EmpresaPublica & { redes?: RedPublica[]; web?: string | null };
  /** CV-200: portada, título, bienvenida, contacto y horarios ("Tu tienda" en Configuración). */
  pagina?: PaginaInmobiliaria;
  tienda: { pausada: boolean; abierta: boolean; /** CV-193: Pedidos básico: el pedido se manda por WhatsApp. */ solo_menu?: boolean; entrega: { retiro: boolean; envio: boolean; costo_envio: number; zonas: { nombre: string; costo: number }[] }; pagos: FormaDePago[]; descripcion: string | null; direccion: string | null };
  productos: { id: string; nombre: string; descripcion: string | null; precio: number; moneda: Moneda; foto: string | null; categoria: string | null; sin_stock: boolean; opciones: GrupoOpciones[]; /** CV-200 */ destacado?: boolean; /** 13/10: la etiqueta de su promo ("2x1", "20% off") */ promo?: string | null; /** CV-190 */ variantes_titulo?: string | null; variantes?: { id: string; nombre: string; precio: number | null; sin_stock: boolean }[] }[];
  whatsapp: WhatsappParaReservar | null;
}
export const tiendaPublicaApi = {
  ver: (slug: string) => publico<TiendaPublica>(`/api/public/tienda/${encodeURIComponent(slug)}`),
  /** CV-210: cuánto descuentan las promos automáticas sobre el carrito. */
  promos: (slug: string, items: ItemCarritoPromo[]) => publico<CuentaPromos & { ok: true }>(`/api/public/tienda/${encodeURIComponent(slug)}/promos`, { method: 'POST', body: JSON.stringify({ items }) }),
  /** CV-186: cuánto descuenta un cupón antes de pedir (si no vale, tira el error con el motivo). */
  cupon: (slug: string, body: { codigo: string; subtotal: number; telefono?: string | null }) =>
    publico<{ ok: true; codigo: string; descuento: number }>(`/api/public/tienda/${encodeURIComponent(slug)}/cupon`, { method: 'POST', body: JSON.stringify(body) }),
  pedir: (slug: string, body: { nombre: string; telefono: string; entrega: 'retiro' | 'envio'; direccion?: string | null; zona?: string | null; pago?: FormaDePago | null; para_cuando?: string | null; nota?: string | null; cupon?: string | null; items: { product_id: string; /** CV-190 */ variante_id?: string | null; cantidad: number; nota?: string | null; opciones?: { grupo: string; opcion: string }[] }[]; sitio?: string }) =>
    publico<{ pedido: { numero: number; token: string; confirmado: boolean; total: string; alias: string | null; whatsapp: WhatsappParaReservar | null } | null }>(`/api/public/tienda/${encodeURIComponent(slug)}/pedido`, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.pedido),
};

export const pedidoPublicoApi = {
  ver: (token: string) => publico<{ empresa: EmpresaPublica; pedido: PedidoPublico }>(`/api/public/pedido/${encodeURIComponent(token)}`),
};

export const reservasPublicasApi = {
  libres: (slug: string, dia: string, personas: number) =>
    publico<{ libres: { inicio: string; hora: string }[]; hasta: number; cerrado?: string }>(`/api/public/mesas/${encodeURIComponent(slug)}/libres?dia=${dia}&personas=${personas}`),
  reservar: (slug: string, b: { inicio: string; personas: number; nombre: string; telefono: string; notas?: string; sitio?: string }) =>
    publico<{ reserva: { token: string; inicio: string; hora: string; personas: number; estado: EstadoReserva; codigo?: string | null; whatsapp?: WhatsappParaReservar | null } }>(`/api/public/mesas/${encodeURIComponent(slug)}`, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.reserva),
  ver: (token: string) =>
    publico<{ empresa: EmpresaPublica; reserva: { nombre: string | null; personas: number; inicio: string; estado: EstadoReserva; zona: string | null; puede_cancelar: boolean } }>(`/api/public/reserva/${encodeURIComponent(token)}`),
  cancelar: (token: string) => publico<{ ok: boolean }>(`/api/public/reserva/${encodeURIComponent(token)}/cancelar`, { method: 'POST' }),
};

export const fidelidadPublicaApi = {
  tarjeta: (token: string) => publico<{ empresa: EmpresaPublica; tarjeta: TarjetaPublica }>(`/api/public/tarjeta/${encodeURIComponent(token)}`),
  regalo: (token: string) => publico<{ empresa: EmpresaPublica; regalo: RegaloPublico }>(`/api/public/regalo/${encodeURIComponent(token)}`),
};

export const brandingApi = {
  get: () =>
    apiFetch<{ ok: boolean; branding: ApiBranding }>('/api/branding').then((r) => r.branding),

  update: (body: Partial<Pick<ApiBranding, 'commercial_name' | 'logo_url' | 'brand_color'>>) =>
    apiFetch<{ ok: boolean; branding: ApiBranding }>('/api/branding', {
      method: 'PUT',
      body:   JSON.stringify(body),
    }).then((r) => r.branding),
};

// ─── Snippets (plantillas de respuesta rápida) ───────────────────────────────

export interface ApiSnippet {
  id:         string;
  shortcut:   string;
  label:      string;
  body:       string;
  created_at: string;
  updated_at: string;
}

export const snippetsApi = {
  list: () =>
    apiFetch<{ ok: boolean; snippets: ApiSnippet[] }>('/api/snippets').then((r) => r.snippets),

  create: (body: { shortcut: string; label: string; body: string }) =>
    apiFetch<{ ok: boolean; snippet: ApiSnippet }>('/api/snippets', {
      method: 'POST',
      body:   JSON.stringify(body),
    }).then((r) => r.snippet),

  update: (id: string, body: Partial<Pick<ApiSnippet, 'shortcut' | 'label' | 'body'>>) =>
    apiFetch<{ ok: boolean; snippet: ApiSnippet }>(`/api/snippets/${id}`, {
      method: 'PATCH',
      body:   JSON.stringify(body),
    }).then((r) => r.snippet),

  remove: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/snippets/${id}`, { method: 'DELETE' }),
};

export interface ApiIntegration {
  id: string;
  provider: string;
  status: 'connected' | 'disconnected' | 'error';
  has_key: boolean;
  api_key_last4: string | null;
  config: Record<string, unknown>;
  last_error: string | null;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProviderModel {
  id: string;
  displayName: string;
  description: string;
  inputTokenLimit: number | null;
  outputTokenLimit: number | null;
}

// ── Asistente IA ─────────────────────────────────────────────────────────────

export interface AiContext {
  contact: { id: string; name: string; company: string | null; pipeline_stage: string | null } | null;
  lead: { id: string; title: string; stage: string; temperature: string | null; service_type: string | null; amount_usd: number | null } | null;
  projects: { id: string; name: string; type: string | null; progress_pct: number }[];
  recentMessages: { direction: 'inbound' | 'outbound'; body: string | null; type: string; sent_at: string | null }[];
}



// ─── Google OAuth + Calendar ─────────────────────────────────────────────────

export interface ApiCalendarEvent {
  id:           string;
  title:        string;
  description?: string;
  start:        string; // ISO 8601 or YYYY-MM-DD (allDay)
  end:          string;
  allDay?:      boolean;
  color?:       string;
  location?:    string;
  htmlLink?:    string;
  status?:      string;
}

export interface ApiGoogleStatus {
  connected:        boolean;
  /** Estaba conectado y Google cortó la conexión (Bloque 17): hay que volver a conectar. */
  vencida?:         boolean;
  email?:           string;
  scope?:           string;
  connected_at_ms?: number;
}

export const googleApi = {
  /** Devuelve la URL del consent screen para abrir en una ventana nueva. */
  getAuthUrl: () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return apiFetch<{ ok: boolean; url: string }>(`/api/integrations/google/auth-url?origin=${encodeURIComponent(origin)}`).then((r) => r.url);
  },

  /** Estado actual: si está conectado y con qué cuenta. */
  status: () =>
    apiFetch<{ ok: boolean } & ApiGoogleStatus>('/api/integrations/google/status'),

  /** Desconecta y revoca tokens. */
  disconnect: () =>
    apiFetch<{ ok: boolean }>('/api/integrations/google', { method: 'DELETE' }),

  /** 06/10 (seguridad, alto 6): "Sí, conectar" después de volver de Google. */
  confirmar: (pendiente: string) =>
    apiFetch<{ ok: boolean; email: string }>('/api/integrations/google/confirmar', { method: 'POST', body: JSON.stringify({ pendiente }) }),
};

export const calendarApi = {
  /** Lista eventos entre [start, end] (ISO 8601). Lee en vivo de Google Calendar. */
  listEvents: (start: string, end: string, q?: string) => {
    const params = new URLSearchParams({ start, end });
    if (q) params.set('q', q);
    return apiFetch<{ ok: boolean; events: ApiCalendarEvent[] }>(
      `/api/calendar/events?${params}`,
    ).then((r) => r.events);
  },

};

// ─── Meta (Facebook Login → Instagram) ──────────────────────────────────────

export interface ApiMetaStatus {
  connected:           boolean;
  /** Instagram se prende cuando Meta aprueba la app de Halyon. */
  habilitado?:         boolean;
  ig_username?:        string;
  page_name?:          string;
  profile_picture_url?: string;
  connected_at_ms?:    number;
  expires_at_ms?:      number;
}

export const metaApi = {
  getAuthUrl: () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return apiFetch<{ ok: boolean; url: string }>(`/api/integrations/meta/auth-url?origin=${encodeURIComponent(origin)}`).then((r) => r.url);
  },

  status: () =>
    apiFetch<{ ok: boolean } & ApiMetaStatus>('/api/integrations/meta/status'),

  disconnect: () =>
    apiFetch<{ ok: boolean }>('/api/integrations/meta', { method: 'DELETE' }),
};

// ─── Plantillas de WhatsApp ─────────────────────────────────────────────────

export type EstadoPlantilla = 'no_enviada' | 'en_revision' | 'aprobada' | 'rechazada' | 'pausada' | 'deshabilitada' | string;

export interface PlantillaRecomendada {
  nombre: string;
  titulo: string;
  para_que: string;
  texto: string;
  variables: string[];
  categoria: string;
  estado: EstadoPlantilla;
  motivo: string | null;
  categoria_meta: string | null;
}

export interface PlantillaPropia {
  nombre: string;
  texto: string;
  estado: EstadoPlantilla;
  motivo: string | null;
  categoria_meta: string | null;
}

export interface EstadoPlantillas {
  conectado: boolean;
  /** El WhatsApp del que son (cada número tiene las suyas). */
  cuenta: { id: string; nombre: string } | null;
  recomendadas: PlantillaRecomendada[];
  propias: PlantillaPropia[];
}

/** Plantillas de un WhatsApp (`cuenta`: su id; sin cuenta, el principal). */
export const plantillasWaApi = {
  estado: (cuenta?: string | null) =>
    apiFetch<{ ok: boolean } & EstadoPlantillas>(`/api/whatsapp/plantillas/estado${cuenta ? `?cuenta=${encodeURIComponent(cuenta)}` : ''}`),
  enviar: (nombres?: string[], cuenta?: string | null) =>
    apiFetch<{ ok: boolean; enviadas: number; errores: { nombre: string; titulo?: string; error: string }[] } & EstadoPlantillas>('/api/whatsapp/plantillas/enviar', {
      method: 'POST',
      body: JSON.stringify({ ...(nombres ? { nombres } : {}), ...(cuenta ? { cuenta } : {}) }),
    }),
  pedir: (b: { titulo: string; tipo: 'aviso' | 'promocion'; texto: string; ejemplos: string[]; cuenta?: string | null }) =>
    apiFetch<{ ok: boolean; nombre: string } & EstadoPlantillas>('/api/whatsapp/plantillas/pedir', { method: 'POST', body: JSON.stringify(b) }),
};

// ─── Team / Invitaciones ────────────────────────────────────────────────────

export type TeamRole = 'owner' | 'admin' | 'vendedor' | 'operador' | 'viewer';

/** Lo que el dueño puede prender o apagar por rol (P49). */
export type PermisoClave = 'montos' | 'reportes' | 'importar' | 'asistente';
export type Permisos = Record<PermisoClave, boolean>;
/** Roles a los que el dueño les elige permisos (dueños y administradores tienen todo). */
export type RolConPermisos = 'vendedor' | 'operador' | 'viewer';

export interface PermisosDelEquipo {
  permisos: Record<RolConPermisos, Permisos>;
  catalogo: { id: PermisoClave; nombre: string; ayuda: string }[];
  roles: RolDelRubro[];
}
export type TeamStatus = 'pendiente' | 'activo' | 'inactivo';

export interface ApiTeamMember {
  id:             string;
  email:          string;
  name:           string | null;
  /** CV-42: la foto que subió. */
  avatar_url?:    string | null;
  /** CV-40: atiende clientes (está en "Quiénes atienden"). */
  atiende?:       boolean;
  role:           TeamRole;
  /** Todos sus roles (P24); `role` es el principal. */
  roles?:         TeamRole[] | null;
  /** Rol propio de la empresa (FB-G4), si tiene uno. */
  rol_personalizado?: string | null;
  status:         TeamStatus;
  firebase_uid:   string | null;
  invited_by:     string | null;
  invited_at:     string;
  accepted_at:    string | null;
  last_active_at: string | null;
  /** Tiene prendida la verificación en dos pasos (login nuevo). */
  dos_pasos?: boolean;
}

export interface RolDelRubro {
  id: TeamRole;
  nombre: string;
  ayuda: string;
}

export interface MiembroCorto {
  id: string;
  name: string | null;
  email: string;
  role: TeamRole;
}

export const teamApi = {
  /** CV-158: el dueño cierra la sesión de todo el equipo (la suya, solo si incluirme). */
  cerrarSesiones: (incluirme = false) => apiFetch<{ ok: boolean; personas: number; cerradas: number }>('/api/team/cerrar-sesiones', { method: 'POST', body: JSON.stringify({ incluirme }) }),
  /** Qué ven las personas de ventas: todo o solo lo suyo. */
  visibilidad: () => apiFetch<{ ok: boolean; vendedor_ve: 'todo' | 'lo_suyo' }>('/api/team/visibilidad').then((r) => r.vendedor_ve),
  cambiarVisibilidad: (vendedor_ve: 'todo' | 'lo_suyo') =>
    apiFetch<{ ok: boolean; vendedor_ve: 'todo' | 'lo_suyo' }>('/api/team/visibilidad', { method: 'PUT', body: JSON.stringify({ vendedor_ve }) }).then((r) => r.vendedor_ve),

  /** Nombres del equipo activo; lo puede pedir cualquier integrante. */
  corto: () => apiFetch<{ ok: boolean; equipo: MiembroCorto[] }>('/api/equipo').then((r) => r.equipo),
  list: () =>
    apiFetch<{ ok: boolean; members: ApiTeamMember[] }>('/api/team').then((r) => r.members),
  /** La lista con lo de seguridad del equipo (quién tiene los dos pasos y si el dueño los pide a todos). */
  listaConSeguridad: () => apiFetch<{ ok: boolean; members: ApiTeamMember[]; seguridad?: { exigir_dos_pasos: boolean }; /** CV-03: atienden sin usar el CRM. */ atienden_sin_cuenta?: { id: string; nombre: string }[] }>('/api/team'),
  /** CV-40: "Atiende clientes", aparte del perfil (con persona_id se une a alguien que atendía sin cuenta). */
  atiende: (id: string, atiende: boolean, persona_id?: string | null) =>
    apiFetch<{ ok: boolean; atiende: boolean }>(`/api/team/${id}/atiende`, { method: 'POST', body: JSON.stringify({ atiende, ...(persona_id ? { persona_id } : {}) }) }),
  exigirDosPasos: (exigir_dos_pasos: boolean) =>
    apiFetch<{ ok: boolean; seguridad: { exigir_dos_pasos: boolean } }>('/api/team/seguridad', { method: 'PUT', body: JSON.stringify({ exigir_dos_pasos }) }).then((r) => r.seguridad),

  invite: (body: {
    email: string;
    role?: TeamRole;
    /** Más de un rol (P24). */
    roles?: TeamRole[];
    name?: string;
    /** Sprint 8 — módulos donde el invitado actúa como staff: 'appointments' y/o 'reservations'. */
    staff_for?: Array<'appointments' | 'reservations'>;
    staff_color?: string;
    /** Un rol propio de la empresa (FB-G4). */
    rol_personalizado?: string | null;
    /** CV-40: atiende clientes (aparece en la página para sacar turno). */
    atiende?: boolean;
    /** CV-03: alguien que ya atendía sin cuenta. */
    persona_id?: string | null;
  }) =>
    apiFetch<{ ok: boolean; member: ApiTeamMember; staff_for?: { appointments: boolean; reservations: boolean } }>('/api/team/invite', {
      method: 'POST',
      body:   JSON.stringify(body),
    }).then((r) => r.member),

  /** Los roles con los nombres del rubro de la empresa. */
  roles: () => apiFetch<{ ok: boolean; roles: RolDelRubro[] }>('/api/team/roles').then((r) => r.roles),

  /** Qué puede ver cada rol (P49). Solo dueños y administradores. */
  permisos: () => apiFetch<{ ok: boolean } & PermisosDelEquipo>('/api/team/permisos'),
  cambiarPermisos: (permisos: Partial<Record<RolConPermisos, Partial<Permisos>>>) =>
    apiFetch<{ ok: boolean } & PermisosDelEquipo>('/api/team/permisos', { method: 'PUT', body: JSON.stringify({ permisos }) }),
  /** Rol propio (FB-G4); null vuelve al rol de siempre. */
  rolPropio: (id: string, rol_personalizado: string | null) =>
    apiFetch<{ ok: boolean; member: ApiTeamMember }>(`/api/team/${id}`, { method: 'PATCH', body: JSON.stringify({ rol_personalizado }) }).then((r) => r.member),
  /** CV-39: le vuelve a mandar el mail de invitación a quien todavía no entró. */
  reenviar: (id: string) => apiFetch<{ ok: boolean; email: string }>(`/api/team/${id}/reenviar`, { method: 'POST', body: '{}' }),
  updateRoles: (id: string, roles: TeamRole[]) =>
    apiFetch<{ ok: boolean; member: ApiTeamMember }>(`/api/team/${id}`, { method: 'PATCH', body: JSON.stringify({ roles }) }).then((r) => r.member),
  updateRole: (id: string, role: TeamRole) =>
    apiFetch<{ ok: boolean; member: ApiTeamMember }>(`/api/team/${id}`, {
      method: 'PATCH',
      body:   JSON.stringify({ role }),
    }).then((r) => r.member),

  remove: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/team/${id}`, { method: 'DELETE' }),

  pendingSignups: () =>
    apiFetch<{ ok: boolean; signups: ApiPendingSignup[] }>('/api/team/pending-signups')
      .then((r) => r.signups),

  approveSignup: (id: string, role: TeamRole) =>
    apiFetch<{ ok: boolean; member: ApiTeamMember }>(`/api/team/pending-signups/${id}/approve`, {
      method: 'POST',
      body:   JSON.stringify({ role }),
    }).then((r) => r.member),

  rejectSignup: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/team/pending-signups/${id}/reject`, { method: 'POST' }),
};

export interface ApiPendingSignup {
  id:               string;
  firebase_uid:     string;
  email:            string | null;
  display_name:     string | null;
  status:           'pending' | 'approved' | 'rejected';
  attempted_at:     string;
  last_attempt_at:  string;
  attempts:         number;
  decided_at:       string | null;
}

// ─── Sprint 11 — Resources & Reservations ─────────────────────────────────────

export interface ApiResource {
  id:            string;
  workspace_id:  string;
  name:          string;
  type:          string | null;
  capacity:      number;
  color:         string | null;
  description:   string | null;
  active:        boolean;
  display_order: number;
  metadata:      Record<string, unknown>;
  created_at:    string;
  updated_at:    string;
  deleted_at:    string | null;
}

export type ReservationStatus = 'requested' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' | 'no_show';

export interface ApiReservation {
  id:            string;
  workspace_id:  string;
  resource_id:   string | null;
  contact_id:    string | null;
  contact_name:  string | null;
  contact_phone: string | null;
  contact_email: string | null;
  guests:        number;
  start_at:      string;
  end_at:        string;
  status:        ReservationStatus;
  source:        string | null;
  amount:        number | null;
  currency:      string;
  paid:          boolean;
  notes:         string | null;
  metadata:      Record<string, unknown>;
  created_at:    string;
  updated_at:    string;
  resource?:     Pick<ApiResource, 'id' | 'name' | 'color' | 'type' | 'capacity'> | null;
  contact?:      { id: string; name: string; phone: string | null; email: string | null } | null;
}

// ─── Super Admin (solo Halyon) ─────────────────────────────────────────────

export interface ConsumoEmpresa {
  ia_usd: number;
  ia_pedidos: number;
  mensajes_recibidos: number;
  mensajes_enviados: number;
  mensajes_bot: number;
  turnos: number;
}

export interface EmpresaSuper {
  id: string;
  nombre: string;
  razon: string;
  slug: string | null;
  logo_url: string | null;
  color: string | null;
  plantillas: PlantillaId[];
  /** T1 (Bloque 15): de a uno, clases o mesas (solo si da turnos). */
  tipo_negocio?: TipoNegocio | null;
  ia: boolean;
  suspendida_at: string | null;
  suspendida_motivo: string | null;
  /** Archivada: fuera de la lista y sin acceso; se puede recuperar o eliminar (P8). */
  archivada_at: string | null;
  creada_at: string;
  whatsapp: boolean;
  ciudad: string | null;
  primer_ingreso: string | null;
  /** CV-148: entró en la beta (al contratar Inicial tiene el precio de la beta; se aplica solo). */
  beta?: boolean;
  /** Tope de IA por mes en USD (null = el de todas). */
  tope_ia_usd: number | null;
  tope_ia_por_defecto: number;
  /** IA extra que Halyon sumó solo para este mes. */
  ia_extra_usd_mes: number;
  plan: PlanEmpresa | null;
  /** B3: la empresa del dueño (plan "Dueño", sin topes por empresa). */
  empresa_dueno?: boolean;
  /** Empresa de prueba en vivo (empresas-demo.mjs): etiqueta "Demo". */
  demo?: boolean;
  /** activa · prueba · suspendida · archivada */
  estado: EstadoEmpresa;
  prueba_hasta: string | null;
  prueba_vencida_at?: string | null;
  /** Cómo se dio de alta sola (Bloque 8), si fue por /registro. */
  registro?: { origen: 'mail' | 'google'; at: string } | null;
}

/** Alta por cuenta propia (Bloque 8). */
export interface RegistroPropio {
  id: string;
  email: string;
  nombre: string;
  telefono: string | null;
  negocio: string;
  plantilla: PlantillaId;
  origen: 'mail' | 'google';
  estado: 'pendiente' | 'completado';
  workspace_id: string | null;
  created_at: string;
  completado_at: string | null;
  workspace?: { id: string; name: string; commercial_name: string | null; archivada_at: string | null } | null;
}

export type EstadoEmpresa = 'activa' | 'prueba' | 'suspendida' | 'archivada';

/** Plan contratado por la empresa (P10). Con `id`, es un plan del catálogo (SA-5). */
export interface PlanEmpresa {
  id?: string;
  nombre: string;
  precio_ars: number | null;
  /** CV-48: precio por mes en dólares (el del sitio). */
  precio_usd?: number | null;
  usuarios: number | null;
  ia_usd_mes: number | null;
  cuentas_por_canal?: number | null;
  /** 05/10: canales por tipo y en total (null = sin tope); sin esto vale cuentas_por_canal. */
  canales?: CanalesPlan | null;
  /** 05/10: lo que sale cada canal de más. */
  canal_extra_usd?: number | null;
  /** CV-193: lo que sale sumar el POS (si el plan no lo trae). */
  pos_extra_usd?: number | null;
  /** Agregados de la empresa: personas y canales de más (cuentas: canales extra, de cualquier tipo); CV-193: el POS como extra. */
  extras?: { usuarios: number; cuentas: number; pos?: boolean };
  /** Plan "Dueño" (B3): sin tope de personas, cuentas ni IA por empresa. */
  ilimitado?: boolean;
  /** CV-49/CV-71: lo que el plan no incluye va en false. */
  funciones?: FuncionesPlan;
  contactos_max?: number | null;
}

/** CV-71: las funciones que se prenden y apagan por plan (false = no la incluye). */
export const FUNCIONES_PLAN = ['ia', 'chats', 'facebook', 'fidelizacion', 'recordatorios', 'casilla_mail', 'google_calendar', 'varios_atienden', 'pedidos_completo', 'pos', 'cuenta_corriente'] as const;
/** 05/10: topes de canales del plan (null = sin tope). */
export type CanalesPlan = { whatsapp: number | null; instagram: number | null; facebook: number | null; total: number | null };
export type FuncionPlan = (typeof FUNCIONES_PLAN)[number];
export type FuncionesPlan = Partial<Record<FuncionPlan, boolean>>;
/** CV-71: el plan armado a medida para una empresa (por ejemplo, con dos rubros). */
export const PLAN_A_MEDIDA = 'a-medida';
export type AMedida = Partial<Pick<PlanEmpresa, 'precio_usd' | 'precio_ars' | 'usuarios' | 'cuentas_por_canal' | 'canales' | 'canal_extra_usd' | 'ia_usd_mes' | 'contactos_max' | 'funciones'>>;

/** Un plan del catálogo (Super Admin → Planes). null en un límite = sin límite. */
export interface PlanCatalogo {
  id: string;
  nombre: string;
  descripcion: string;
  precio_ars: number | null;
  /** CV-48: precio por mes en dólares (el del sitio). */
  precio_usd?: number | null;
  usuarios: number | null;
  cuentas_por_canal: number | null;
  /** 05/10: canales por tipo y en total, y lo que sale uno de más. */
  canales?: CanalesPlan | null;
  canal_extra_usd?: number | null;
  /** CV-193: lo que sale sumar el POS. */
  pos_extra_usd?: number | null;
  ia_usd_mes: number | null;
  /** CV-71: tope de contactos cargados a mano (null = sin tope) y un interruptor por función. */
  contactos_max?: number | null;
  funciones?: FuncionesPlan;
  /** Se arma solo con los topes y las funciones (CV-71). */
  incluye: string[];
  agregados: string[];
  orden: number;
  activo: boolean;
  /** Cuántas empresas lo tienen. */
  empresas?: number;
}

/** Algo de una empresa que merece atención (SA-2). problema = hay que actuar. */
export interface AlertaEmpresa {
  tipo: string;
  nivel: 'problema' | 'atencion';
  texto: string;
}

/** Una cuenta de canal vista desde Super Admin, con su salud. */
export interface CuentaCanalSuper {
  id: string;
  canal: 'whatsapp' | 'instagram' | 'facebook' | 'email';
  nombre: string;
  proveedor: string;
  estado: EstadoCuenta;
  detalle: string | null;
  ultimo_error: string | null;
  conectada_at: string | null;
  ultimo_recibido: string | null;
  ultimo_enviado: string | null;
  /** A23: la misma salud que ve la empresa en Canales (null si no se pudo leer). */
  salud?: { aviso: string | null; recibiendo: boolean } | null;
  empresa?: { id: string; nombre: string };
}

export interface SolicitudAcceso {
  id: string;
  firebase_uid: string;
  email: string | null;
  display_name: string | null;
  status: 'pending' | 'approved' | 'rejected';
  attempts: number;
  attempted_at: string;
  last_attempt_at: string;
  decided_at: string | null;
}

export const miPlanApi = () =>
  apiFetch<{
    ok: boolean;
    plan: PlanEmpresa | null;
    prueba: PruebaPlan | null;
    prueba_vencida: boolean;
    usuarios: { usados: number; incluidos: number | null };
    cuentas_por_canal?: number | null;
    ia: { prendida: boolean; gastado_usd: number | null; tope_usd: number | null; extra_usd: number } & Partial<UsoIA>;
  }>('/api/me/plan');

/** La barra de uso de la IA (IA1): el porcentaje para todo el equipo; los dólares, solo para dueños y administradores. */
export const usoIAApi = () => apiFetch<UsoIA & { ok: boolean }>('/api/me/uso-ia');

export interface EmpresaSuperFila extends EmpresaSuper {
  usuarios: number;
  invitaciones: number;
  ultima_actividad: string | null;
  mes: ConsumoEmpresa;
  /** Cuentas por canal: cuántas hay, cuántas andan y cuántas tienen problemas. */
  canales: Partial<Record<'whatsapp' | 'instagram' | 'facebook', { total: number; conectadas: number; con_problemas: number }>>;
  alertas: AlertaEmpresa[];
}

export interface Auditoria {
  id: number;
  created_at: string;
  actor_email: string | null;
  accion: string;
  detalle: Record<string, unknown>;
  workspace?: { id: string; name: string; commercial_name: string | null } | null;
}

export interface FichaEmpresaSuper {
  empresa: EmpresaSuper;
  equipo: Array<{ id: string; name: string | null; email: string; role: TeamRole; status: string; last_active_at: string | null; invited_at: string | null; accepted_at: string | null }>;
  consumo: Array<ConsumoEmpresa & { mes: string }>;
  auditoria: Auditoria[];
  canales: CuentaCanalSuper[];
  alertas: AlertaEmpresa[];
  ultima_actividad: string | null;
}

export interface Invitacion {
  texto: string;
  mail: boolean;
  email: string;
}

const conCuerpo = (method: string, b?: unknown) => ({ method, ...(b === undefined ? {} : { body: JSON.stringify(b) }) });

/** Buscador del CRM (⌘K): busca en el servidor con los permisos de la persona. */
export interface ResultadosBusqueda {
  contactos: Array<{ id: string; name: string | null; company: string | null; phone: string | null; email: string | null }>;
  oportunidades: Array<{ id: string; title: string | null; company: string | null; stage: string; contact: { id: string; name: string | null } | null }>;
  proyectos: Array<{ id: string; name: string | null; client_name: string | null }>;
  /** A11 (10/10): charlas y mails donde aparece lo buscado, con el pedacito. */
  charlas?: Array<{ id: string; canal: string; nombre: string; fragmento: string; cuando: string | null }>;
  mails?: Array<{ id: string; canal: string; nombre: string; fragmento: string; cuando: string | null }>;
}
/** Link privado para ver la agenda en el calendario del celular (P6). */
export const calendarioApi = {
  ver: () => apiFetch<{ ok: boolean; url: string | null; atiende?: boolean }>('/api/me/calendario'),
  crear: () => apiFetch<{ ok: boolean; url: string }>('/api/me/calendario', { method: 'POST' }),
  cortar: () => apiFetch<{ ok: boolean }>('/api/me/calendario', { method: 'DELETE' }),
};

export const buscarApi = (q: string) => apiFetch<{ ok: boolean } & ResultadosBusqueda>(`/api/buscar?q=${encodeURIComponent(q)}`);

export interface CuentaZernioSuper {
  id: string;
  plataforma: string;
  usuario: string | null;
  nombre_visible: string | null;
  activa: boolean;
  empresa: { id: string; nombre: string; cuenta_canal_id: string; nombre_cuenta: string; estado: EstadoCuenta } | null;
}

// ─── Soporte de Halyon (CV-19) ─────────────────────────────────────────────

export interface EmpresaSoporte {
  id: string;
  nombre: string;
  logo_url: string | null;
  color: string | null;
  plantillas: PlantillaId[];
  ciudad: string | null;
  demo: boolean;
  suspendida: boolean;
}

export interface PersonaSoporte {
  id: string;
  email: string;
  nombre: string | null;
  solo_demos: boolean;
  /** Ya entró alguna vez con ese mail. */
  entro: boolean;
  creado_por: string | null;
  created_at: string;
}

/** El panel de soporte: lo usa el equipo de soporte y también el Super Admin. */
export const soporteApi = {
  yo: () => apiFetch<{ ok: boolean; rol: 'super' | 'soporte' | null; solo_demos: boolean | null; tiene_empresa: boolean; email: string | null }>('/api/soporte/yo'),
  empresas: () => apiFetch<{ ok: boolean; rol: 'super' | 'soporte'; solo_demos: boolean; empresas: EmpresaSoporte[] }>('/api/soporte/empresas'),
  entrar: (id: string) => apiFetch<{ ok: boolean; empresa: { id: string; nombre: string; demo: boolean } }>(`/api/soporte/empresas/${id}/entrar`, conCuerpo('POST')),
  salir: (id: string) => apiFetch<{ ok: boolean }>(`/api/soporte/empresas/${id}/salir`, conCuerpo('POST')),
};

/** CV-71: un mes de Inicio del Super Admin. */
export interface MesSuper {
  mes: string;
  empresas: { nuevas: number; bajas: number; activas: number };
  mensajes: { recibidos: number; enviados: number };
  /** null = no se pudo leer (se muestra "sin dato"). clientes_usd: sin Halyon ni las demo. */
  ia: { usd: number; clientes_usd: number | null; pedidos: number; por_uso: Record<string, number>; por_grupo: Array<{ nombre: string; usd: number; pedidos: number }> } | null;
  ingresos: { usd: number; ars: number };
}
export interface SeriesSuper {
  ok: boolean;
  meses: MesSuper[];
  por_plan: Array<{ id: string; nombre: string; empresas: number; usd: number; ars: number }>;
  nota_ingresos: string;
}

/** Super Admin → Demos para clientes (05/10): una empresa demo por rubro. */
export interface DemoCliente {
  clave: string;
  id: string;
  nombre: string;
  rubro: string;
  slug: string;
  equipo: { nombre: string; email: string; rol: string; para: string }[];
  armado: boolean;
  armado_at: string | null;
  pagina: string | null;
  armando: boolean;
}

export const demosApi = {
  listar: () => apiFetch<{ ok: boolean; con_contrasena: boolean; demos: DemoCliente[]; otras: { id: string; nombre: string; archivada: boolean }[] }>('/api/super/demos'),
  armar: (clave: string) => apiFetch<{ ok: boolean; demo: { id: string; nombre: string } }>(`/api/super/demos/${clave}`, conCuerpo('POST')),
};

/** Un grupo de intentos sospechosos (misma cuenta o IP y mismo tipo), para Super Admin → Sistema → Intentos. */
export type IntentoSospechoso = {
  clave: string;
  tipo: 'empresa_ajena' | 'super_admin' | 'soporte' | 'sin_permiso' | 'id_ajeno' | 'rafaga' | 'borrado_masivo';
  /** Qué hizo, en palabras ("pidió datos de una empresa que no es suya"). */
  que: string;
  /** false: no se frena (borrados seguidos), solo se avisa. */
  rechaza: boolean;
  uid: string | null;
  email: string | null;
  empresa: { id: string; nombre: string | null } | null;
  ips: string[];
  rutas: string[];
  empresas_pedidas: number;
  veces: number;
  rechazados: number;
  primera_at: string;
  ultima_at: string;
  avisado_at: string | null;
  revisado_at: string | null;
  revisado_por: string | null;
  ids: string[];
};

/** CV-217: las dos IAs de texto (sin las claves). */
export type EstadoIAs = {
  principal: 'openai' | 'anthropic';
  openai: { conectada: boolean; modelo: string };
  anthropic: { conectada: boolean; modelo: string; complejo: string };
};

export const superApi = {
  /** CV-217: qué IA contesta primero; la otra queda de respaldo. */
  ia: () => apiFetch<{ ok: boolean } & EstadoIAs>('/api/super/ia'),
  cambiarIA: (principal: EstadoIAs['principal']) => apiFetch<{ ok: boolean } & EstadoIAs>('/api/super/ia', conCuerpo('PUT', { principal })),
  /** Equipo de Halyon (CV-19): quién es Soporte. Solo el Super Admin. */
  equipoHalyon: () => apiFetch<{ ok: boolean; equipo: PersonaSoporte[]; super_admins: string[] }>('/api/super/equipo-halyon'),
  sumarSoporte: (b: { email: string; nombre?: string; solo_demos: boolean; confirmar_reales?: boolean }) =>
    apiFetch<{ ok: boolean; persona: PersonaSoporte }>('/api/super/equipo-halyon', conCuerpo('POST', b)),
  cambiarSoporte: (id: string, b: { solo_demos: boolean; confirmar_reales?: boolean }) =>
    apiFetch<{ ok: boolean; persona: PersonaSoporte }>(`/api/super/equipo-halyon/${id}`, conCuerpo('PATCH', b)),
  quitarSoporte: (id: string) => apiFetch<{ ok: boolean }>(`/api/super/equipo-halyon/${id}`, { method: 'DELETE' }),
  empresas: () =>
    apiFetch<{ ok: boolean; empresas: EmpresaSuperFila[]; plantillas: { id: PlantillaId; nombre: string; descripcion: string }[] }>('/api/super/empresas'),
  empresa: (id: string) => apiFetch<{ ok: boolean } & FichaEmpresaSuper>(`/api/super/empresas/${id}`),
  alta: (b: { nombre: string; plantillas: PlantillaId[]; tipo_negocio?: TipoNegocio; ciudad?: string; descripcion?: string; ia?: boolean; plan_id?: string; dueno: { nombre: string; email: string }; mandar_mail?: boolean; confirmar?: boolean }) =>
    apiFetch<{ ok: boolean; empresa: EmpresaSuper; invitacion: Invitacion }>('/api/super/empresas', conCuerpo('POST', b)),
  cambiar: (
    id: string,
    b: { nombre?: string; direccion?: string; plantillas?: PlantillaId[]; tipo_negocio?: TipoNegocio; ia?: boolean; tope_ia_usd?: number | null; plan?: PlanEmpresa | null; plan_id?: string | null; a_medida?: AMedida; extras?: { usuarios: number; cuentas: number }; ia_extra_usd_mes?: number },
  ) =>
    apiFetch<{ ok: boolean } & FichaEmpresaSuper>(`/api/super/empresas/${id}`, conCuerpo('PATCH', b)),
  /** Prueba de 14 días (Bloque 8): extenderla (o volver a abrirla) o terminarla ahora. */
  prueba: (id: string, accion: 'extender' | 'terminar', dias?: number) =>
    apiFetch<{ ok: boolean } & FichaEmpresaSuper>(`/api/super/empresas/${id}/prueba`, conCuerpo('POST', { accion, ...(dias ? { dias } : {}) })),
  /** CV-68: altas que esperan que Halyon las habilite (modo beta). */
  altas: () => apiFetch<{ ok: boolean; altas: AltaEsperando[] }>('/api/super/altas'),
  habilitarAlta: (id: string) => apiFetch<{ ok: boolean; empresa: { id: string; nombre: string; prueba_hasta: string | null } }>(`/api/super/altas/${id}/habilitar`, { method: 'POST' }),
  registros: (p: { pagina?: number; estado?: 'pendiente' | 'completado' } = {}) =>
    apiFetch<{ ok: boolean; registros: RegistroPropio[]; total: number; pagina: number; por_pagina: number }>(
      `/api/super/registros?${new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]))}`,
    ),
  /** CV-149: borra un registro sin terminar (los completos no se tocan). */
  borrarRegistro: (id: string) => apiFetch<{ ok: boolean }>(`/api/super/registros/${id}`, { method: 'DELETE' }),
  suspender: (id: string, motivo: string) =>
    apiFetch<{ ok: boolean } & FichaEmpresaSuper>(`/api/super/empresas/${id}/suspender`, conCuerpo('POST', { motivo })),
  reactivar: (id: string) => apiFetch<{ ok: boolean } & FichaEmpresaSuper>(`/api/super/empresas/${id}/reactivar`, conCuerpo('POST')),
  /** 09/10: revisar el onboarding de la empresa entrando como soporte (no crea ni cambia nada). */
  revisarOnboarding: (id: string) => apiFetch<{ ok: boolean } & FichaEmpresaSuper>(`/api/super/empresas/${id}/revisar-onboarding`, conCuerpo('POST', { confirmo: true })),
  revisionOnboardingLista: (id: string) => apiFetch<{ ok: boolean }>('/api/super/revisar-onboarding/listo', conCuerpo('POST', { id })),
  archivar: (id: string, motivo?: string) => apiFetch<{ ok: boolean } & FichaEmpresaSuper>(`/api/super/empresas/${id}/archivar`, conCuerpo('POST', { motivo })),
  desarchivar: (id: string) => apiFetch<{ ok: boolean } & FichaEmpresaSuper>(`/api/super/empresas/${id}/desarchivar`, conCuerpo('POST')),
  eliminar: (id: string, confirmar_nombre: string) => apiFetch<{ ok: boolean; archivos: number }>(`/api/super/empresas/${id}`, conCuerpo('DELETE', { confirmar_nombre })),
  sacarDelEquipo: (id: string, miembro: string) => apiFetch<{ ok: boolean }>(`/api/super/empresas/${id}/equipo/${miembro}`, { method: 'DELETE' }),
  archivadas: () =>
    apiFetch<{ ok: boolean; empresas: EmpresaSuperFila[] }>('/api/super/empresas?archivadas=1').then((r) => r.empresas),
  invitar: (id: string, b: { nombre: string; email: string; rol?: TeamRole; mandar_mail?: boolean; confirmar?: boolean }) =>
    apiFetch<{ ok: boolean; invitacion: Invitacion }>(`/api/super/empresas/${id}/invitar`, conCuerpo('POST', b)).then((r) => r.invitacion),
  /** Las cuentas conectadas en Zernio (de todas las empresas) y a quién están asignadas. */
  cuentasZernio: () => apiFetch<{ ok: boolean; zernio: boolean; simulado?: boolean; cuentas: CuentaZernioSuper[] }>('/api/super/zernio/cuentas'),
  asignarCuentaZernio: (id: string, cuenta: string, mover = false) =>
    apiFetch<{ ok: boolean; mudada?: boolean; ya?: boolean }>(`/api/super/empresas/${id}/zernio`, conCuerpo('POST', { cuenta, mover })),
  quitarCuentaZernio: (id: string, cuentaCanalId: string) => apiFetch<{ ok: boolean }>(`/api/super/empresas/${id}/zernio/${cuentaCanalId}`, { method: 'DELETE' }),
  soporte: (id: string) => apiFetch<{ ok: boolean; empresa: { id: string; nombre: string } }>(`/api/super/empresas/${id}/soporte`, conCuerpo('POST')),
  /** Sale del modo soporte: queda en la auditoría (B2). */
  salirSoporte: (id: string) => apiFetch<{ ok: boolean }>(`/api/super/empresas/${id}/soporte/salir`, conCuerpo('POST')),
  trabajos: () =>
    apiFetch<{
      ok: boolean;
      pendientes: number;
      fallidos: Array<{ id: string; tipo: string; intentos: number; ultimo_error: string | null; updated_at: string; workspace: { name: string; commercial_name: string | null } | null }>;
    }>('/api/super/trabajos'),
  reintentarTrabajo: (id: string) => apiFetch<{ ok: boolean }>(`/api/super/trabajos/${id}/reintentar`, conCuerpo('POST')),
  /** 08/10: intentos sospechosos contra la API (agrupados por cuenta y tipo). */
  intentos: (ver: 'pendientes' | 'revisados' = 'pendientes') =>
    apiFetch<{ ok: boolean; ver: string; dias: number; sin_revisar: number; intentos: IntentoSospechoso[] }>(`/api/super/seguridad?ver=${ver}`),
  revisarIntentos: (ids: string[], revisado = true) =>
    apiFetch<{ ok: boolean; cambiados: number }>('/api/super/seguridad/revisar', conCuerpo('POST', { ids, revisado })),
  /** Resumen del SaaS y salud del sistema (SA-1, SA-9). */
  resumen: () =>
    apiFetch<{
      ok: boolean;
      empresas: { total: number; activas: number; suspendidas: number; por_plantilla: Record<PlantillaId, number>; con_problemas: Array<{ id: string; nombre: string; alertas: AlertaEmpresa[] }> };
      /** S1: los clientes vivos (sin Halyon ni las demo), los mismos de la tarjeta del mes y de Pipo. */
      clientes?: { activos: number; en_prueba: number };
      usuarios_activos: number;
      solicitudes_pendientes: number;
      /** CV-71: las altas que esperan que las habiliten. */
      altas_esperando: Array<{ id: string; nombre: string; pedida_at: string }>;
      /** A8: la bandeja del Super Admin (tope general de la IA, backup, cuentas sin empresa…), agrupada. */
      avisos?: Array<{ tipo: string; titulo: string; cuerpo: string | null; link: string | null; created_at: string; veces: number }>;
      registros_pendientes: number;
      pruebas: { activas: number; por_vencer: number; empresas: Array<{ id: string; nombre: string; hasta: string }> };
      mes: { ia_usd: number; mensajes: number; turnos: number };
      salud: {
        trabajos: { pendientes: number; fallidos: number } | null;
        ultimo_webhook: string | null;
        backup: { estado: string; ultimo?: string | null; horas?: number | null; detalle?: string };
        cuentas: { total: number; conectadas: number; con_problemas: number; /** A23 */ para_revisar?: number };
        zernio: { configurado: boolean; simulado: boolean };
      };
    }>('/api/super/resumen'),
  /** CV-71: los gráficos de Inicio, por mes (del más viejo al actual). */
  series: (meses = 6) => apiFetch<SeriesSuper>(`/api/super/series?meses=${meses}`),
  planes: () => apiFetch<{ ok: boolean; planes: PlanCatalogo[] }>('/api/super/planes').then((r) => r.planes),
  /** 06/10: los planes y cuántos lugares tiene la beta (BETA_CUPO, 100 por defecto). */
  planesYCupo: () => apiFetch<{ ok: boolean; planes: PlanCatalogo[]; beta_cupo: number }>('/api/super/planes'),
  crearPlan: (b: Partial<PlanCatalogo> & { nombre: string }) => apiFetch<{ ok: boolean; plan: PlanCatalogo }>('/api/super/planes', conCuerpo('POST', b)),
  /** 06/10: los del plan Beta pasan a Gratis (marcados por haber estado en la beta) y la beta se apaga para las altas nuevas. */
  cerrarBeta: () => apiFetch<{ ok: boolean; empresas: { id: string; nombre: string }[] }>('/api/super/planes/beta/cerrar', conCuerpo('POST', { confirmar: true })),
  cambiarPlan: (id: string, b: Partial<Omit<PlanCatalogo, 'id' | 'empresas'>>) =>
    apiFetch<{ ok: boolean; plan: PlanCatalogo; empresas: number }>(`/api/super/planes/${id}`, conCuerpo('PATCH', b)),
  solicitudes: (p: { pagina?: number; estado?: 'pending' | 'rejected' | 'approved'; q?: string } = {}) =>
    apiFetch<{ ok: boolean; solicitudes: SolicitudAcceso[]; total: number; pagina: number; por_pagina: number }>(
      `/api/super/solicitudes?${new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))}`,
    ),
  accionSolicitudes: (b: { accion: 'rechazar' | 'ignorar'; ids: string[] } | { accion: 'aprobar'; ids: string[]; empresa_id: string; rol: TeamRole }) =>
    apiFetch<{ ok: boolean; hechas: number; sin_mail?: number; empresa?: string }>('/api/super/solicitudes/acciones', conCuerpo('POST', b)),
  limpiarSolicitudes: (dias: number) => apiFetch<{ ok: boolean; borradas: number }>('/api/super/solicitudes/limpiar', conCuerpo('POST', { dias })),
  actividad: (p: { pagina?: number; empresa?: string; tipo?: string } = {}) =>
    apiFetch<{ ok: boolean; actividad: Auditoria[]; total: number; pagina: number; por_pagina: number }>(
      `/api/super/actividad?${new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))}`,
    ),
  canales: () =>
    apiFetch<{
      ok: boolean;
      cuentas: CuentaCanalSuper[];
      zernio: { configurado: boolean; simulado: boolean; libres: CuentaZernioSuper[]; webhooks: Array<{ nombre: string; url: string; activo: boolean; eventos: number }>; error: string | null };
      ultimo_webhook: string | null;
    }>('/api/super/canales'),
};

export const projectsApi = {
  list: () => apiFetch<{ ok: boolean; projects: ApiProject[] }>('/api/projects').then((r) => r.projects),
  get: (id: string) =>
    apiFetch<{
      ok: boolean;
      project: ApiProject;
      tareas: Array<{ id: string; title: string; status: string; due_date: string | null; assigned_to: string | null }>;
      interesados?: ConsultaInteresada[];
    }>(`/api/projects/${id}`),
  create: (body: CambioProyecto & { name: string }) =>
    apiFetch<{ ok: boolean; project: ApiProject }>('/api/projects', { method: 'POST', body: JSON.stringify(body) }).then((r) => r.project),
  update: (id: string, patch: CambioProyecto) =>
    apiFetch<{ ok: boolean; project: ApiProject }>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }).then((r) => r.project),
  updateStage: (id: string, stage: string) =>
    apiFetch<{ ok: boolean; project: ApiProject }>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify({ stage }) }).then((r) => r.project),
  remove: (id: string) => apiFetch<{ ok: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),
  /** Sube una foto de la propiedad (JPG, PNG o WebP, hasta 8 MB). */
  /** Busca de nuevo la ubicación y lo que hay cerca (Google). */
  ubicar: (id: string) => apiFetch<{ project: ApiProject }>(`/api/projects/${id}/ubicacion`, { method: 'POST' }).then((r) => r.project),
  subirFoto: async (id: string, foto: Blob) => {
    const user = auth.currentUser;
    const token = user ? await user.getIdToken() : null;
    const res = await fetch(`${API_URL}/api/projects/${id}/fotos`, {
      method: 'POST',
      headers: {
        'Content-Type': foto.type || 'application/octet-stream',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...encabezadosDeContexto(),
      },
      body: foto,
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(j.error ?? `HTTP ${res.status}`, res.status, j.code);
    return (j as { project: ApiProject }).project;
  },
  quitarFoto: (id: string, ruta: string) =>
    apiFetch<{ ok: boolean; project: ApiProject }>(`/api/projects/${id}/fotos?ruta=${encodeURIComponent(ruta)}`, { method: 'DELETE' }).then((r) => r.project),
  enableShare: (id: string) => apiFetch<{ ok: boolean; share_token: string; share_enabled: boolean }>(`/api/projects/${id}/share`, { method: 'POST' }),
  disableShare: (id: string) => apiFetch<{ ok: boolean; share_enabled: boolean }>(`/api/projects/${id}/share`, { method: 'DELETE' }),
  /** CV-165: el código para el link que se le manda al cliente y cuándo lo abrió. */
  envio: (id: string) => apiFetch<{ ok: boolean; codigo: string | null; abierto: { ultima_at: string; veces: number } | null }>(`/api/projects/${id}/share/envio`),
  regenerateShare: (id: string) => apiFetch<{ ok: boolean; share_token: string; share_enabled: boolean }>(`/api/projects/${id}/share/regenerate`, { method: 'POST' }),
  guardarEtapas: (etapas: Array<{ id?: string; nombre: string; tipo: 'activa' | 'terminada'; ayuda?: string }>) =>
    apiFetch<{ ok: boolean; etapas: EtapaProyecto[] }>('/api/proyectos/etapas', { method: 'PUT', body: JSON.stringify({ etapas }) }),
  /** 09/10: prender o apagar Proyectos (un almacén que vende productos lo saca del menú). */
  usar: (usar: boolean) => apiFetch<{ ok: boolean; usar: boolean }>('/api/proyectos/usar', { method: 'PUT', body: JSON.stringify({ usar }) }),
  /** Maxi (11/10): cómo se llama la sección (Proyectos, Trabajos, Pedidos o Encargos). */
  nombre: (nombre: NombreProyectos) => apiFetch<{ ok: boolean; nombre: NombreProyectos }>('/api/proyectos/nombre', { method: 'PUT', body: JSON.stringify({ nombre }) }),
};

export interface EtapaProyecto {
  id: string;
  nombre: string;
  tipo: 'activa' | 'terminada';
  ayuda?: string;
}

/** Lo que ve el cliente en el link público: solo el avance. */
export interface ProyectoPublico {
  project: {
    name: string;
    /** null en una propiedad: sus estados son internos (PP4). */
    stage: string | null;
    servicio: string | null;
    entregables: { texto: string; hecho: boolean }[];
    delivery_date: string | null;
    client_name: string | null;
    propiedad: { tipo: string | null; operacion: string | null; direccion: string | null; ambientes: number | null; m2_cubiertos: number | null; precio: number | null; moneda: Moneda | null; /** 09/10 */ periodo?: 'noche' | 'semana' | 'mes' | null; descripcion?: string | null } | null;
    updated_at: string;
  };
  etapas: { id: string; nombre: string; tipo: 'activa' | 'terminada' }[];
  workspace: { nombre: string; logo_url: string | null; brand_color: string | null };
}

export const publicProjectApi = {
  // CV-165: `envio` es el código del link que se le mandó (?e=…), para saber que lo abrió
  get: (token: string, envio?: string | null) =>
    fetch(`${API_URL}/api/public/projects/${encodeURIComponent(token)}${envio && /^[a-z0-9]{6,16}$/.test(envio) ? `?e=${envio}` : ''}`).then(async (res) => {
      const body = (await res.json().catch(() => null)) as ({ ok: boolean; error?: string } & Partial<ProyectoPublico>) | null;
      if (!res.ok || !body?.ok) throw new Error(body?.error || `HTTP ${res.status}`);
      return body as ProyectoPublico;
    }),
};

// Sprint 103 (Maxi 2026-05-21) — Unfurl de URLs externas.
export interface UrlPreview {
  url: string;
  finalUrl?: string;
  title?: string | null;
  description?: string | null;
  image?: string | null;
  siteName?: string | null;
  price?: string | null;
}

export const unfurlApi = {
  fetch: (url: string) =>
    apiFetch<{ ok: boolean; preview: UrlPreview; cached?: boolean }>(
      `/api/unfurl?url=${encodeURIComponent(url)}`,
    ).then((r) => r.preview),
};

export interface ApiEmailImapStatus {
  configured: boolean;
  user: string | null;
  /** 06/10: la dirección que ven los clientes, si es otra que la de entrar (dominio propio). */
  remitente?: string | null;
  imap_host: string | null;
  imap_port?: number;
  smtp_host: string | null;
  smtp_port?: number;
  source?: 'db' | 'env';
  /** 14/10: si los mails cuentan en Hoy (apagado por defecto). */
  opciones?: { en_hoy: boolean };
}


/** Resultado de probar la casilla: 'clave' = mail o contraseña mal, 'servidor' = no existe, 'tiempo' = no responde. */
export type PruebaCasilla = { ok: boolean; error?: string; codigo?: 'clave' | 'servidor' | 'tiempo' | 'conexion' | 'otro' };
export const emailImapApi = {
  status: () =>
    apiFetch<ApiEmailImapStatus>('/api/integrations/email-imap'),

  test: (cfg: { user: string; password: string; imap_host: string; imap_port: number; smtp_host: string; smtp_port: number; remitente?: string | null }) =>
    apiFetch<{ ok: boolean; imap: PruebaCasilla; smtp: PruebaCasilla }>(
      '/api/integrations/email-imap/test',
      { method: 'POST', body: JSON.stringify(cfg) },
    ),

  save: (cfg: { user: string; password: string; imap_host: string; imap_port: number; smtp_host: string; smtp_port: number; remitente?: string | null }) =>
    apiFetch<{ ok: boolean }>('/api/integrations/email-imap', {
      method: 'PUT',
      body: JSON.stringify(cfg),
    }),

  disconnect: () =>
    apiFetch<{ ok: boolean }>('/api/integrations/email-imap', { method: 'DELETE' }),

  opciones: (o: { en_hoy: boolean }) =>
    apiFetch<{ ok: boolean; opciones: { en_hoy: boolean } }>('/api/integrations/email-imap/opciones', { method: 'PATCH', body: JSON.stringify(o) }).then((r) => r.opciones),
};

// ─── Canales (cuentas conectadas) y comentarios ────────────────────────────

export type EstadoCuenta = 'conectando' | 'conectada' | 'vencida' | 'error' | 'desconectada';

export interface CuentaCanal {
  id: string;
  canal: 'whatsapp' | 'instagram' | 'facebook' | 'email';
  nombre: string;
  /** Lo que guardan las charlas en `cuenta`: sirve para filtrar la bandeja. */
  clave: string;
  /** Qué se puede hacer con la cuenta (la app no sabe qué proveedor la conecta). */
  se_reconecta?: boolean;
  se_desconecta?: boolean;
  /** Cuenta de ejemplo: se ve en la bandeja pero no manda nada. */
  de_ejemplo?: boolean;
  estado: EstadoCuenta;
  /** Número o usuario visible (+54 9 …, @cuenta). */
  detalle: string | null;
  ultimo_error: string | null;
  conectada_at: string | null;
  /** WhatsApp: con la app WhatsApp Business en el celular o solo por el CRM. */
  modo?: 'coexistencia' | 'solo_crm' | null;
  /** Salud (FB-G7, FB-G15): autorizada, vinculada, recibiendo y el último mensaje. */
  salud?: SaludCuenta;
  /** WhatsApp: si el agente responde en este número. */
  bot?: boolean;
  /** Bloque 16 bis: qué hace el agente de este número ("Turnos", "Atención al cliente"). */
  bot_tareas?: string[];
}

export interface SaludCuenta {
  autorizada: boolean;
  vinculada: boolean;
  recibiendo: boolean;
  ultimo_recibido: string | null;
  ultimo_enviado: string | null;
  aviso: string | null;
}

export const canalesApi = {
  list: () => apiFetch<{ ok: boolean; cuentas: CuentaCanal[]; conexion_lista: boolean; puede_conectar: boolean; cuentas_por_canal: number | null; plan_canales?: string | null; lugar?: Record<string, { hay: boolean; texto: string | null }> | null; temas?: { id: TareaBot; nombre: string }[] }>('/api/canales'),
  /** `cuenta`: reconectar esa misma (vencida o con error) en vez de sumar otra. */
  /** `volver`: a dónde vuelve después de la ventana oficial (Canales o el primer ingreso). */
  conectar: (canal: string, extra: { nombre?: string; cuenta?: string; volver?: 'canales' | 'primer-ingreso'; modo?: 'coexistencia' | 'solo_crm' } = {}) =>
    apiFetch<{ ok: boolean; cuenta: CuentaCanal; url: string }>('/api/canales/conectar', { method: 'POST', body: JSON.stringify({ canal, ...extra }) }),
  confirmar: (id: string, cuentaProveedor?: string | null) =>
    apiFetch<{ ok: boolean; cuenta: CuentaCanal }>(`/api/canales/${id}/confirmar`, conCuerpo('POST', cuentaProveedor ? { cuenta_proveedor: cuentaProveedor } : undefined)),
  renombrar: (id: string, nombre: string) =>
    apiFetch<{ ok: boolean; cuenta: CuentaCanal }>(`/api/canales/${id}`, { method: 'PATCH', body: JSON.stringify({ nombre }) }),
  desconectar: (id: string) => apiFetch<{ ok: boolean }>(`/api/canales/${id}`, { method: 'DELETE' }),
};

export type EstadoComentario = 'nuevo' | 'visto' | 'respondido' | 'oculto';

export interface Comentario {
  id: string;
  cuenta_id: string;
  plataforma: 'instagram' | 'facebook';
  externo_id: string;
  post_externo_id: string;
  post_texto: string | null;
  post_imagen: string | null;
  post_link: string | null;
  autor_usuario: string | null;
  autor_nombre: string | null;
  autor_foto: string | null;
  texto: string | null;
  estado: EstadoComentario;
  respuesta_privada_at: string | null;
  /** CV-184: cuándo la empresa le puso "Me gusta". */
  me_gusta_at?: string | null;
  anuncio: { id: string | null; titulo: string | null; estado: string | null } | null;
  contact_id: string | null;
  escrito_at: string;
  respuestas: { texto: string | null; escrito_at: string; por_agente?: boolean }[];
  /** Tanda 16: lo que hizo el agente (borrador para publicar, publicado, para una persona o descartado). */
  agente_estado?: AgenteComentario | null;
  /** El borrador, lo publicado o la invitación al mensaje directo. */
  agente_texto?: string | null;
  /** Por qué lo dejó para una persona. */
  agente_motivo?: string | null;
  /** Sugiere seguir por mensaje directo. */
  agente_privado?: boolean;
  agente_at?: string | null;
}

export type AgenteComentario = 'borrador' | 'publicado' | 'para_persona' | 'descartado';
/** Tanda 16: "Respuestas a comentarios" de una cuenta de Instagram o Facebook. */
export type ModoComentarios = 'apagado' | 'propone' | 'solo';

export const comentariosApi = {
  list: (estado: 'pendientes' | 'todos' | 'ocultos' = 'pendientes', cuenta?: string | null) =>
    apiFetch<{ ok: boolean; comentarios: Comentario[] }>(`/api/comentarios?${new URLSearchParams({ estado, ...(cuenta ? { cuenta } : {}) })}`).then((r) => r.comentarios),
  responder: (id: string, texto: string, privado = false) =>
    apiFetch<{ ok: boolean; comentario: Comentario }>(`/api/comentarios/${id}/responder`, { method: 'POST', body: JSON.stringify({ texto, privado }) }),
  ocultar: (id: string, ocultar = true) => apiFetch<{ ok: boolean }>(`/api/comentarios/${id}/ocultar`, { method: 'POST', body: JSON.stringify({ ocultar }) }),
  /** CV-184: "Me gusta" de la empresa al comentario (o lo saca). */
  meGusta: (id: string, gusta = true) => apiFetch<{ ok: boolean; me_gusta_at: string | null }>(`/api/comentarios/${id}/me-gusta`, { method: 'POST', body: JSON.stringify({ gusta }) }),
  cambiar: (id: string, estado: 'nuevo' | 'visto' | 'respondido') =>
    apiFetch<{ ok: boolean }>(`/api/comentarios/${id}`, { method: 'PATCH', body: JSON.stringify({ estado }) }),
  /** Tanda 16: publicar el borrador de Pipo (tal cual o editado). */
  publicarBorrador: (id: string, texto?: string) =>
    apiFetch<{ ok: boolean; comentario: Comentario }>(`/api/comentarios/${id}/borrador/publicar`, { method: 'POST', body: JSON.stringify(texto ? { texto } : {}) }),
  /** Tanda 16: el borrador (o el aviso) de Pipo no se usa. */
  descartarBorrador: (id: string) => apiFetch<{ ok: boolean; comentario: Comentario }>(`/api/comentarios/${id}/borrador/descartar`, { method: 'POST' }),
};

// ─── Registro propio (Bloque 8) ─────────────────────────────────────────────

export interface DatosRegistro {
  /** CV-108: se puede dejar para después (la API usa el de Google o el del mail). */
  nombre?: string | null;
  telefono?: string | null;
  /** CV-108: se puede dejar para después ("Negocio de …"). */
  negocio?: string | null;
  plantilla: PlantillaId;
  /** T1 (Bloque 15): si es de turnos, qué tipo de negocio. */
  tipo_negocio?: TipoNegocio | null;
  /** CV-49: el plan que eligió en el sitio y de dónde vino (utm). */
  plan?: PlanDelSitio | null;
  utm?: Record<string, string> | null;
  acepta_terminos: true;
  /** CV-68: lo que contestó en el alta. */
  rubro?: RubroAlta | null;
  equipo?: 'solo' | 'chico' | 'grande' | null;
  canales?: CanalAlta[] | null;
  objetivo?: 'turnos' | 'whatsapp' | 'clientes' | 'vender' | null;
  pais?: string | null;
  ciudad?: string | null;
  /** CV-68: la dirección de su página (negocio.tudominio.com). */
  direccion?: string | null;
  /** CV-135: "¿Qué hacés exactamente?" (queda como "A qué se dedica"). */
  /** Si vende productos (Comercio, Restauración y comida): arranca con Pedidos. */
  vende?: 'productos' | 'servicios' | null;
  /** CV-170: restauración y comida: con salón (mesas y caja) y/o con envíos. */
  pedidos_inicial?: { mesas: boolean; envio: boolean } | null;
  que_hace?: string | null;
}
export interface AltaEsperando {
  id: string;
  nombre: string;
  direccion: string;
  plantillas: PlantillaId[];
  tipo_negocio: TipoNegocio | null;
  pedida_at: string;
  plan_elegido: PlanDelSitio | null;
  respuestas: { rubro?: RubroAlta; equipo?: string; canales?: string[]; objetivo?: string; pais?: string; ciudad?: string };
  dueno: { name: string | null; email: string; telefono: string | null } | null;
}
export type RubroAlta = 'estetica' | 'salud' | 'gimnasio' | 'restaurante' | 'inmobiliaria' | 'ventas' | 'otro';
export type CanalAlta = 'whatsapp' | 'instagram' | 'facebook' | 'telefono' | 'web' | 'mail';

export type PlanDelSitio = 'gratis' | 'inicial' | 'negocio' | 'pro' | 'personalizado';

// ─── Mi cuenta → Seguridad (login nuevo, 30/09) ─────────────────────────────

export interface SeguridadDeCuenta {
  ok: boolean;
  email: string;
  verificado: boolean;
  /** true / false, o null si no se pudo saber (se ofrece "Crear o cambiar"). */
  contrasena: boolean | null;
  google: boolean;
  /** La prendió la persona. */
  dos_pasos: boolean;
  /** Empresas que la piden a todo su equipo. */
  exigido_por: string[];
  /** Se le pide (por ella o por su empresa). */
  requerido: boolean;
  /** Este navegador puede seguir (no se le pide o ya es de confianza). */
  dispositivo_ok: boolean;
  dispositivo_confiable: boolean;
  codigo: { minutos: number; reenviar_en: number };
}

export interface DispositivoConfiable {
  id: string;
  nombre: string | null;
  created_at: string;
  usado_at: string;
  actual: boolean;
}

export const cuentaApi = {
  seguridad: () => apiFetch<SeguridadDeCuenta>('/api/cuenta/seguridad'),
  pedirCodigo: (motivo: 'entrar' | 'prender' = 'entrar') =>
    apiFetch<{ ok: boolean; minutos: number; reenviar_en: number }>('/api/cuenta/dos-pasos/codigo', conCuerpo('POST', { motivo })),
  confirmarCodigo: (codigo: string, prender = false) =>
    apiFetch<{ ok: boolean; token: string; dos_pasos: boolean }>('/api/cuenta/dos-pasos/confirmar', conCuerpo('POST', { codigo, ...(prender ? { prender: true } : {}) })),
  apagar: () => apiFetch<{ ok: boolean; dos_pasos: boolean }>('/api/cuenta/dos-pasos/apagar', { method: 'POST' }),
  salirDelDispositivo: () => apiFetch<{ ok: boolean; revocado: boolean }>('/api/cuenta/dispositivo/salir', { method: 'POST' }),
  // 10/10: al cerrar sesión, el pase deja de valer también en el servidor
  salir: () => apiFetch<{ ok: boolean }>('/api/cuenta/salir', { method: 'POST' }),
  salirDeTodos: () => apiFetch<{ ok: boolean }>('/api/cuenta/salir-de-todos', { method: 'POST' }),
  dispositivos: () => apiFetch<{ ok: boolean; dispositivos: DispositivoConfiable[] }>('/api/cuenta/dispositivos').then((r) => r.dispositivos),
  olvidarOtros: () => apiFetch<{ ok: boolean; olvidados: number }>('/api/cuenta/dispositivos/olvidar-otros', { method: 'POST' }),
  contrasenaLista: () => apiFetch<{ ok: boolean }>('/api/cuenta/contrasena/lista', { method: 'POST' }),
};

/**
 * "Es la primera vez / no tengo contraseña" y "¿Olvidaste tu contraseña?" (sin
 * login). La API responde siempre lo mismo, exista o no el mail.
 */
export async function pedirLinkDeContrasena(email: string, motivo: 'crear' | 'olvido') {
  const r = await fetch(`${API_URL}/api/public/entrar/contrasena`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim().toLowerCase(), motivo }) });
  const cuerpo = (await r.json().catch(() => ({}))) as { ok?: boolean; mensaje?: string; error?: string };
  if (!r.ok) throw new ApiError(cuerpo.error ?? (r.status === 429 ? 'Pediste muchos links seguidos. Esperá un rato.' : 'No pudimos mandarte el link. Probá de nuevo.'), r.status);
  return cuerpo.mensaje ?? '';
}

/** CV-135: lo que se arma con el rubro (embudo y secciones, o agenda y página). */
export type VistaDelAlta =
  | { tipo: 'ventas'; nombre_embudo: string; embudo: Array<{ nombre: string; tipo: 'abierta' | 'ganada' | 'perdida' }>; datos: string[]; seccion: { nombre: string; etapas: string[] } }
  | { tipo: 'turnos' | 'clases'; dominio: string };

export const registroApi = {
  /** Si el registro por cuenta propia está abierto. Si no se pudo averiguar, se toma como abierto (el formulario avisa al mandar). */
  abierto: async (): Promise<boolean> => (await registroApi.estado()).abierto,
  /** 06/10: si el registro está abierto y si la beta lo está (con la beta, no hay prueba de 14 días). */
  estado: async (): Promise<{ abierto: boolean; beta: boolean; betaCompleta: boolean }> => {
    try {
      const r = await fetch(`${API_URL}/api/public/registro`);
      const cuerpo = (await r.json()) as { abierto?: boolean; beta?: boolean; beta_completa?: boolean };
      return { abierto: cuerpo.abierto !== false, beta: cuerpo.beta === true, betaCompleta: cuerpo.beta_completa === true };
    } catch {
      return { abierto: true, beta: false, betaCompleta: false };
    }
  },
  /** CV-135: lo que se arma con el rubro elegido (para mostrarlo en el alta). null si no se pudo averiguar. */
  vista: async (q: { plantilla: PlantillaId; vende?: 'productos' | 'servicios'; tipo?: TipoNegocio | null }): Promise<VistaDelAlta | null> => {
    try {
      const p = new URLSearchParams({ plantilla: q.plantilla, ...(q.vende ? { vende: q.vende } : {}), ...(q.tipo ? { tipo: q.tipo } : {}) });
      const r = await fetch(`${API_URL}/api/public/registro/vista?${p}`);
      if (!r.ok) return null;
      return ((await r.json()) as { vista: VistaDelAlta }).vista;
    } catch {
      return null;
    }
  },
  /** La página pública: deja los datos y pide el mail de confirmación (sin login). */
  publico: async (b: Partial<DatosRegistro> & { email: string; acepta_terminos: true; /** CV-108: con la contraseña, la API crea la cuenta y se entra enseguida. */ contrasena?: string; turnstile?: string; sitio?: string }) => {
    const r = await fetch(`${API_URL}/api/public/registro`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    const cuerpo = (await r.json().catch(() => ({}))) as { ok?: boolean; mensaje?: string; error?: string; code?: string };
    if (!r.ok) throw new ApiError(cuerpo.error ?? `HTTP ${r.status}`, r.status, cuerpo.code);
    return cuerpo as {
      ok: true;
      mensaje?: string;
      codigo?: { digitos: number; minutos: number; reenviar_en: number };
      /** L4: el mail ya tiene una cuenta. */
      ya_tiene_cuenta?: boolean;
      /** CV-108: la cuenta quedó creada (falta entrar con el mail y la contraseña). */
      cuenta?: boolean;
      codigo_enviado?: boolean;
    };
  },
  /** CV-108: confirma el mail ya adentro, con el código de 6 números. */
  verificar: (codigo: string) => apiFetch<{ ok: boolean; verificado: boolean }>('/api/registro/verificar', conCuerpo('POST', { codigo })),
  /** CV-108: otro código al mail de la cuenta (con espera entre uno y otro). */
  reenviarCodigo: () => apiFetch<{ ok: boolean; verificado?: boolean; minutos?: number; reenviar_en?: number }>('/api/registro/verificar/reenviar', conCuerpo('POST')),
  /**
   * ON2 (Bloque 18 A): confirma el mail con el código de 6 números. Devuelve el
   * link para entrar (el mismo del botón del mail). Si el código no sirve
   * (equivocado, vencido o sin intentos), tira ApiError con un solo mensaje:
   * la API no dice cuál, así no se puede averiguar si un mail ya es cliente.
   */
  codigo: async (email: string, codigo: string) => {
    const r = await fetch(`${API_URL}/api/public/registro/codigo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, codigo }) });
    const cuerpo = (await r.json().catch(() => ({}))) as { ok?: boolean; link?: string; error?: string; code?: string };
    if (!r.ok || !cuerpo.link) throw new ApiError(cuerpo.error ?? `HTTP ${r.status}`, r.status, cuerpo.code);
    return cuerpo.link;
  },
  /** Pide un código nuevo (con espera entre uno y otro). */
  reenviar: async (email: string) => {
    const r = await fetch(`${API_URL}/api/public/registro/reenviar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
    const cuerpo = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; code?: string; reenviar_en?: number };
    if (!r.ok) throw Object.assign(new ApiError(cuerpo.error ?? `HTTP ${r.status}`, r.status, cuerpo.code), { reenviar_en: cuerpo.reenviar_en ?? null });
    return { reenviar_en: cuerpo.reenviar_en ?? 60 };
  },
  /** Con login pero sin empresa: lo que dejó en /registro, para no volver a escribirlo. */
  pendiente: () =>
    apiFetch<{ ok: boolean; email: string | null; verificado: boolean; /** CV-108: puede armar su empresa (aunque falte confirmar el mail). */ puede_crear?: boolean; nombre_sugerido: string | null; dias_prueba: number; /** 06/10: la beta abierta (sin prueba de 14 días) y si se llenó su cupo. */ beta?: boolean; beta_completa?: boolean; registro_abierto?: boolean; /** CV-68: 'aprobacion' en la beta. */ modo?: 'abierto' | 'aprobacion' | 'cerrado'; pendiente: Omit<DatosRegistro, 'acepta_terminos'> | null; /** CV-44: lo sacaron de este equipo. */ ex_equipo?: { empresa: string; cuando: string } | null }>(
      '/api/registro/pendiente',
    ),
  completar: (b: DatosRegistro) =>
    apiFetch<{ ok: boolean; empresa: { id: string; nombre: string; prueba_hasta: string | null; direccion?: string; alta?: 'esperando' | null; verificado?: boolean } }>('/api/registro/completar', conCuerpo('POST', b)),
  /** CV-68: la dirección de la página que le toca (por el nombre) o si la que pidió está libre. */
  direccion: async (q: { nombre?: string; direccion?: string }) => {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]);
    const r = await fetch(`${API_URL}/api/public/registro/direccion?${p}`);
    const cuerpo = (await r.json().catch(() => ({}))) as { ok?: boolean; libre?: boolean; direccion?: string; dominio?: string; error?: string };
    if (!r.ok) throw new ApiError(cuerpo.error ?? `HTTP ${r.status}`, r.status);
    return { libre: !!cuerpo.libre, direccion: cuerpo.direccion ?? '', dominio: cuerpo.dominio ?? DOMINIO_PAGINAS, error: cuerpo.error ?? null };
  },
};

/** CV-108: la bienvenida a la beta, una sola vez por persona. */
export const bienvenidaBetaApi = {
  vista: () => apiFetch<{ ok: boolean; vista: boolean }>('/api/bienvenida-beta/vista', conCuerpo('POST')),
};

// ─── IA para todos los rubros (Bloque 10, PR-1 a PR-4) ──────────────────────

export interface GrupoRecuperar {
  id: 'propuestas' | 'esperan' | 'quietas';
  titulo: string;
  ayuda: string;
  cantidad: number;
  monto: number | null;
  oportunidades: OportunidadHoy[];
}
export interface Recuperar {
  ok: boolean;
  con_montos: boolean;
  total: number;
  /** 14/10: todos los ids (los grupos traen hasta 10 con datos). */
  ids?: string[];
  monto_total: number | null;
  grupos: GrupoRecuperar[];
}
export interface BorradorSeguimiento {
  oportunidad_id: string;
  titulo: string;
  contacto: { id: string; nombre: string | null; telefono: string | null } | null;
  texto: string;
}
export interface MemoriaContacto {
  resumen: string;
  busca: string | null;
  ultimo_acuerdo: string | null;
  pendientes: Array<{ texto: string; de: 'nosotros' | 'cliente' | null; urgente: boolean }>;
  compromisos: Array<{ texto: string; cuando: string | null }>;
  proximo_paso: string | null;
  cuando: string;
  semaforo: Semaforo | null;
  hasta_at: string;
  ultimo_contacto_at: string | null;
  actualizado_at: string;
  fuentes: { mensajes: number; notas: number };
  contacto_id: string | null;
  oportunidad_id: string | null;
}
export interface DatoDetectado {
  valor: string;
  confianza: 'alta' | 'media';
  nombre: string;
}
export interface Deteccion {
  ok: boolean;
  hasta_at: string | null;
  nuevos: Record<string, DatoDetectado>;
  guardados: Array<{ campo: string; valor: string; cuando: string; automatico: boolean }>;
  gasto_ia: boolean;
  contacto_id: string | null;
  oportunidad_id: string | null;
  /** CV-54: Pipo propone sumar la charla al embudo (si todavía no hay oportunidad). */
  propuesta?: { titulo: string; por_que: string | null; canal: string | null } | null;
}
export interface AccionAudio {
  tipo: 'actualizar_oportunidad' | 'agendar' | 'crear_tarea';
  titulo: string;
  detalle: string | null;
  cuando: string | null;
}
export interface AudioPipo {
  ok: boolean;
  transcripcion: string;
  resumen: string;
  datos: Record<string, string>;
  acciones: AccionAudio[];
  oportunidad_id: string | null;
  contacto_id: string | null;
  cita: 'reunión' | 'visita' | 'turno' | null;
}

export const iaTodosApi = {
  /** CV-166: Pipo propone una oportunidad por charla elegida (no guarda nada; hasta 10). */
  oportunidadesDeCharlas: (ids: string[], comentarios: string[] = []) =>
    apiFetch<{ ok: boolean; propuestas: PropuestaOportunidad[] }>('/api/ia/oportunidades-de-charlas', conCuerpo('POST', { ids, comentarios })).then((r) => r.propuestas),
  recuperar: (todo = false) => apiFetch<Recuperar>(`/api/hoy/recuperar${todo ? '?todo=1' : ''}`),
  /** P6: Pipo a la mañana (una vez por día y por persona; null sin IA). */
  pipoManana: () => apiFetch<{ ok: boolean; texto: string | null; dia?: string; hora?: string | null }>('/api/hoy/pipo'),
  /** Borradores de seguimiento con Pipo (hasta 5); nunca se mandan solos. */
  prepararSeguimientos: (ids: string[]) => apiFetch<{ ok: boolean; borradores: BorradorSeguimiento[] }>('/api/hoy/recuperar/preparar', conCuerpo('POST', { ids })).then((r) => r.borradores),
  ponermeAlDia: (conv: string, forzar = false) => apiFetch<{ ok: boolean; memoria: MemoriaContacto; nuevos_leidos: number; gasto_ia: boolean }>(`/api/conversaciones/${conv}/ponerme-al-dia`, conCuerpo('POST', { forzar })),
  detectar: (conv: string, forzar = false) => apiFetch<Deteccion>(`/api/conversaciones/${conv}/detectar`, conCuerpo('POST', { forzar })),
  guardarDetectados: (conv: string, datos: Record<string, string>) => apiFetch<{ ok: boolean; guardados: string[]; sin_permiso?: string[]; fallaron?: string[] }>(`/api/conversaciones/${conv}/detectados/guardar`, conCuerpo('POST', { datos })),
  /** "No es así" (DN): deja de proponer esos datos en la charla. */
  descartarDetectados: (conv: string, campos: string[]) => apiFetch<{ ok: boolean; descartados: string[] }>(`/api/conversaciones/${conv}/detectados/descartar`, conCuerpo('POST', { campos })),
  audio: (conv: string, mensaje: string) => apiFetch<AudioPipo>(`/api/conversaciones/${conv}/mensajes/${mensaje}/audio`, { method: 'POST' }),
  /** Pipo lee un archivo (audio, imagen o texto) y devuelve el texto para sumar a la charla. */
  adjuntoPipo: async (archivo: File) => {
    const user = auth.currentUser;
    const token = user ? await user.getIdToken() : null;
    const res = await fetch(`${API_URL}/api/asistente/adjunto`, {
      method: 'POST',
      headers: { 'Content-Type': archivo.type || 'application/octet-stream', 'X-Nombre': encodeURIComponent(archivo.name), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...encabezadosDeContexto('/api/asistente/adjunto') },
      body: archivo,
    });
    const cuerpo = (await res.json().catch(() => ({}))) as { ok?: boolean; tipo?: string; texto?: string; error?: string; code?: string };
    if (!res.ok) throw new ApiError(cuerpo.error ?? `HTTP ${res.status}`, res.status, cuerpo.code);
    return cuerpo as { ok: true; tipo: 'audio' | 'imagen' | 'texto'; texto: string };
  },
};

/** CV-48: el precio de un plan para mostrar: en dólares (el del sitio) o, si no hay, en pesos. */
/**
 * S8 y S3: el precio de un plan, igual en todos lados: "US$ 25/mes" (no
 * "USD"), "Gratis" si es 0 y "A medida" si no tiene precio (antes "Precio a
 * definir" al lado de "A medida" para lo mismo).
 */
export function precioDePlan(p: { precio_usd?: number | null; precio_ars: number | null } | null | undefined): string {
  if (p?.precio_usd != null) return p.precio_usd === 0 ? 'Gratis' : `US$\u00a0${p.precio_usd.toLocaleString('es-AR')}/mes`;
  if (p?.precio_ars != null) return p.precio_ars === 0 ? 'Gratis' : `$\u00a0${p.precio_ars.toLocaleString('es-AR')}/mes`;
  return 'A medida';
}
