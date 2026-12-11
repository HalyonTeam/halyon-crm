import { useSyncExternalStore } from 'react';
import { API_URL, apiFetch } from './crm-api';

// Una consulta compartida por los botones de escritorio/celular y Super Admin.
let estado: { activo: boolean | null; error: boolean } = { activo: null, error: false };
let leyendo = false;
let revision = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();
const snapshot = () => estado;
function actualizar(activo: boolean | null, error = false) {
  estado = { activo, error };
  listeners.forEach((fn) => fn());
}
export async function cargarFeedbackBeta() {
  if (leyendo) return;
  leyendo = true;
  const actual = revision;
  try {
    const r = await fetch(`${API_URL}/api/public/feedback-beta`, { signal: AbortSignal.timeout(10_000), cache: 'no-store' });
    if (!r.ok) throw new Error('No se pudo leer el ajuste');
    const d = await r.json();
    if (typeof d.activo !== 'boolean') throw new Error('Respuesta inválida');
    if (actual === revision) actualizar(d.activo);
  } catch {
    if (actual === revision) actualizar(null, true);
  } finally { leyendo = false; }
}
const alVolver = () => { if (document.visibilityState === 'visible') void cargarFeedbackBeta(); };
function subscribe(fn: () => void) {
  listeners.add(fn);
  if (listeners.size === 1) {
    void cargarFeedbackBeta();
    timer = setInterval(alVolver, 60_000);
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('focus', alVolver);
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('focus', alVolver);
    }
  };
}
export function useFeedbackBeta() { return useSyncExternalStore(subscribe, snapshot); }
export async function guardarFeedbackBeta(activo: boolean) {
  const d = await apiFetch<{ activo: boolean }>('/api/super/feedback-beta', { method: 'PATCH', body: JSON.stringify({ activo }) });
  revision += 1;
  actualizar(d.activo);
}
