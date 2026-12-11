import { HalyonLetras } from './brand';

/** Pantalla de carga: el logo de letras de Halyon respirando, sin texto de más. */
export function ScreenLoader() {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background"
      role="status"
      aria-live="polite"
    >
      <HalyonLetras className="h-6 animate-pulse motion-reduce:animate-none" />
      <span className="sr-only">Cargando…</span>
    </div>
  );
}
