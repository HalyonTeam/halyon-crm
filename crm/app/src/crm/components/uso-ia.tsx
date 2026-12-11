/** La barra de uso de la IA (IA1): en Tu plan, en Automatizaciones y en el panel de Pipo cuando está cerca del tope. */
import { useEffect, useState } from 'react';
import { usoIAApi } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { colorUsoIA, textosUsoIA, type UsoIA } from '@/crm/lib/uso-ia';

/** Trae el uso de la IA del mes (null mientras carga o si falla). */
export function useUsoIA(activo = true) {
  const [uso, setUso] = useState<UsoIA | null>(null);
  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    usoIAApi()
      .then((u) => vivo && setUso(u))
      .catch(() => vivo && setUso(null));
    return () => {
      vivo = false;
    };
  }, [activo]);
  return uso;
}

export function BarraUsoIA({ uso, gestion, compacta = false, className }: { uso: UsoIA; gestion: boolean; compacta?: boolean; className?: string }) {
  if (!uso.prendida) return null;
  const t = textosUsoIA(uso, gestion);
  // Plan Dueño (B3): sin barra, solo lo que se usó
  if (uso.sin_tope) {
    return (
      <div className={cn('flex flex-col gap-0.5', className)} data-uso-ia="sin_tope">
        <p className={cn('font-medium text-ink', compacta ? 'text-2sm' : 'text-base')}>{t.titulo}</p>
        <p className="text-2xs text-ink-soft tabular-nums">{[t.dolares, t.detalle].filter(Boolean).join(' · ')}</p>
      </div>
    );
  }
  if (uso.porcentaje === null) return null;
  const pct = Math.min(100, Math.max(0, uso.porcentaje));
  const numero = uso.porcentaje === 0 && uso.menos_de_uno ? '< 1' : String(uso.porcentaje);
  // 08/10 (Maxi): la barra más clara. El número grande a la derecha y una pista
  // más gruesa; violeta mientras sobra, ámbar cerca del tope y rojo en el tope.
  return (
    <div className={cn('flex flex-col gap-2', className)} data-uso-ia={uso.estado}>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className={cn('font-medium text-ink', compacta ? 'text-2sm' : 'text-base')}>IA incluida este mes</p>
          {t.dolares && (
            <p className="text-2xs text-ink-soft tabular-nums" data-uso-ia-dolares>
              {t.dolares}
            </p>
          )}
        </div>
        <p className={cn('shrink-0 font-semibold tracking-tight tabular-nums', compacta ? 'text-base' : 'text-xl', uso.estado === 'tope' ? 'text-rojo' : uso.estado === 'cerca' ? 'text-ambar' : 'text-ink')} aria-hidden>
          {numero}
          <span className="ms-0.5 text-2sm font-medium text-ink-soft">%</span>
        </p>
      </div>
      <div className={cn('overflow-hidden rounded-full bg-paper-3', compacta ? 'h-1.5' : 'h-2.5')} role="progressbar" aria-label={t.titulo} aria-valuenow={uso.porcentaje} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn('barra-avance h-full w-full rounded-full', colorUsoIA(uso.estado))} style={{ transform: `translateX(-${100 - Math.max(pct, 2)}%)` }} />
      </div>
      <p className="text-2xs leading-relaxed text-ink-soft">{t.detalle}</p>
    </div>
  );
}
