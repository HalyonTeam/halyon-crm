/**
 * Aviso chico de "Guardando… / Guardado / No se guardó" para las fichas que
 * se guardan solas (EXP-04). Se usa con useGuardado().
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { crearGuardado, type EstadoGuardado } from '@/crm/lib/guardado';
import { Check, Loader2, TriangleAlert } from '@/components/iconos';
import { cn } from '@/lib/utils';

/** Devuelve [estado, guardar(clave, fn)]; "Guardado" se va solo a los 3 s. */
export function useGuardado() {
  const [estado, setEstado] = useState<EstadoGuardado>({ tipo: 'quieto' });
  const guardar = useMemo(() => crearGuardado(setEstado), []);
  useEffect(() => {
    if (estado.tipo !== 'guardado') return;
    const t = setTimeout(() => setEstado({ tipo: 'quieto' }), 3000);
    return () => clearTimeout(t);
  }, [estado]);
  return [estado, guardar] as const;
}

export function EstadoGuardadoAviso({
  estado,
  className,
}: {
  estado: EstadoGuardado;
  className?: string;
}) {
  // B8: al volver a "quieto" (a los 3 s de "Guardado") el último aviso se va
  // con un fundido en vez de desaparecer de golpe. El lugar ya está reservado
  // (min-h-7), así que nada se mueve.
  const ultimo = useRef<EstadoGuardado>(estado);
  if (estado.tipo !== 'quieto') ultimo.current = estado;
  const quieto = estado.tipo === 'quieto';
  const e = quieto ? ultimo.current : estado;
  return (
    <span
      role="status"
      aria-live="polite"
      data-estado-guardado={estado.tipo}
      className={cn(
        'inline-flex min-h-7 items-center gap-1.5 text-2xs whitespace-nowrap transition-opacity duration-(--dur-media) ease-out',
        e.tipo === 'error' ? 'font-medium text-rojo' : 'text-ink-soft',
        quieto && 'pointer-events-none opacity-0',
        className,
      )}
    >
      {/* La clave cambia con el estado: cada uno entra suave */}
      <span key={e.tipo} className={cn('inline-flex items-center gap-1.5', !quieto && 'animar-entrada')} aria-hidden={quieto || undefined}>
        {e.tipo === 'guardando' && (
          <>
            <Loader2 className="size-3.5 animate-spin" /> Guardando…
          </>
        )}
        {e.tipo === 'guardado' && (
          <>
            <Check className="animar-sello size-3.5 text-verde" /> Guardado
          </>
        )}
        {e.tipo === 'error' && (
          <>
            <TriangleAlert className="size-3.5" />
            <span title={e.mensaje}>No se guardó</span>
            <button
              type="button"
              onClick={e.reintentar}
              tabIndex={quieto ? -1 : undefined}
              className="rounded px-1 underline underline-offset-2 hover:bg-rojo-bg"
            >
              Reintentar
            </button>
          </>
        )}
      </span>
    </span>
  );
}
