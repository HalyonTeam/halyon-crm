import { useEffect, useState } from 'react';
import { workspaceApi, type Accesos, type ApiWorkspace, type MiDato, type Permisos, type PrimaryModule, type TeamRole } from '@/lib/crm-api';

// Cache module-level + pub/sub. El sidebar y dashboard consultan el workspace
// constantemente; evitamos múltiples requests por render. Cuando se invalida,
// todos los suscriptores se enteran sin esperar el TTL.
interface WorkspaceCacheEntry {
  data: ApiWorkspace;
  isSuperAdmin: boolean;
  soporte: boolean;
  soporteDemo: boolean;
  soporteHalyon: { solo_demos: boolean } | null;
  role: TeamRole | null;
  me: MiDato | null;
  permisos: Permisos;
  accesos: Accesos;
  veEquipo: boolean;
  fetchedAt: number;
}
let CACHE: WorkspaceCacheEntry | null = null;
let inflight: Promise<WorkspaceCacheEntry> | null = null;
const CACHE_TTL_MS = 60_000;
const subscribers = new Set<() => void>();

const TODO: Permisos = { montos: true, reportes: true, importar: true, asistente: true };
const ACCESO_TOTAL: Accesos = { charlas: 'editar', contactos: 'editar', embudo: 'editar', proyectos: 'editar', agenda: 'editar', tareas: 'editar', turnos: 'editar' };
/** Lo de siempre si la API todavía no manda los permisos (igual que sus valores por defecto). */
const POR_DEFECTO: Permisos = { montos: true, reportes: false, importar: false, asistente: true };

function permisosPara(role: TeamRole | null, permisos?: Permisos): Permisos {
  if (role === 'owner' || role === 'admin') return TODO;
  return permisos ?? POR_DEFECTO;
}

function notifySubscribers() {
  subscribers.forEach((cb) => {
    try { cb(); } catch (err) { console.warn('[useWorkspace] subscriber error', err); }
  });
}

async function fetchWorkspace(): Promise<WorkspaceCacheEntry> {
  if (inflight) return inflight;
  inflight = workspaceApi.getWithMeta()
    .then((r) => {
      const entry: WorkspaceCacheEntry = {
        data: r.workspace,
        isSuperAdmin: !!r.is_super_admin,
        soporte: !!r.soporte,
        soporteDemo: !!r.soporte_demo,
        soporteHalyon: r.soporte_halyon ?? null,
        role: r.role ?? null,
        me: r.me ?? null,
        permisos: permisosPara(r.role ?? null, r.permisos),
        accesos: r.accesos ?? ACCESO_TOTAL,
        // Si la API todavía no lo manda: como antes, solo dueños y administración
        veEquipo: r.ve_equipo ?? (r.role === 'owner' || r.role === 'admin'),
        fetchedAt: Date.now(),
      };
      CACHE = entry;
      inflight = null;
      notifySubscribers();
      return entry;
    })
    .catch((err) => {
      inflight = null;
      throw err;
    });
  return inflight;
}

interface UseWorkspaceResult {
  workspace: ApiWorkspace | null;
  primaryModule: PrimaryModule;
  isSuperAdmin: boolean;
  /** Halyon está trabajando en esta empresa como soporte. */
  soporte: boolean;
  /** Es una empresa demo: Halyon está como su dueño (lo personal funciona completo). */
  soporteDemo: boolean;
  /** Es del equipo de soporte de Halyon (CV-19): se le ofrece el panel de soporte. */
  soporteHalyon: { solo_demos: boolean } | null;
  role: TeamRole | null;
  me: MiDato | null;
  /** Qué puede ver la persona (montos, reportes, importar, asistente). La API también lo cumple. */
  permisos: Permisos;
  /** Qué ve en cada sección según su rol: no | ver | editar (FB-G4). La API también lo cumple. */
  accesos: Accesos;
  /** A1: si le llega lo de todo el equipo (dueños, administración y, si la empresa lo deja, ventas). */
  veEquipo: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

/** Id de quien usa la app (del cache; null si todavía no cargó). */
export function miembroActual(): string | null {
  return CACHE?.me?.id ?? null;
}

/** Si ya se sabe quién usa la app (A1: hasta entonces no se cuentan "mis" tareas). */
export function workspaceCargado(): boolean {
  return !!CACHE;
}

/** Avisa cuando el workspace se carga o cambia (para recontar lo que depende de quién soy). */
export function alCambiarWorkspace(cb: () => void): () => void {
  subscribers.add(cb);
  return () => subscribers.delete(cb);
}

/** Forzar refresco del cache (ej: tras cambiar primary_module en Settings). */
export function invalidateWorkspaceCache() {
  CACHE = null;
  fetchWorkspace().catch(() => { /* errores manejados por suscriptores */ });
}

export function useWorkspace(): UseWorkspaceResult {
  const initial = CACHE && Date.now() - CACHE.fetchedAt < CACHE_TTL_MS ? CACHE : null;
  const [entry, setEntry] = useState<WorkspaceCacheEntry | null>(initial);
  const [loading, setLoading] = useState(!entry);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const sync = () => {
      if (cancelled) return;
      if (CACHE) {
        setEntry(CACHE);
        setError(null);
        setLoading(false);
      } else {
        setEntry(null);
      }
    };
    subscribers.add(sync);

    // Si no hay cache fresco, disparar fetch
    if (!CACHE || Date.now() - CACHE.fetchedAt >= CACHE_TTL_MS) {
      setLoading(true);
      fetchWorkspace()
        .then(() => { if (!cancelled) setError(null); })
        .catch((err) => { if (!cancelled) { setError(err?.message ?? 'error'); setLoading(false); } });
    }

    return () => { cancelled = true; subscribers.delete(sync); };
  }, []);

  return {
    workspace:     entry?.data ?? null,
    primaryModule: entry?.data?.primary_module ?? 'sales',
    isSuperAdmin:  entry?.isSuperAdmin ?? false,
    soporte:       entry?.soporte ?? false,
    soporteDemo:   entry?.soporteDemo ?? false,
    soporteHalyon: entry?.soporteHalyon ?? null,
    role:          entry?.role ?? null,
    me:            entry?.me ?? null,
    permisos:      entry?.permisos ?? permisosPara(null),
    accesos:       entry?.accesos ?? ACCESO_TOTAL,
    veEquipo:      entry?.veEquipo ?? false,
    loading,
    error,
    refresh: () => { invalidateWorkspaceCache(); },
  };
}
