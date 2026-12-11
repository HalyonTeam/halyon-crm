import { HalyonLetras, HalyonMark } from '@/components/brand';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { cn } from '@/lib/utils';
import { iniciales as inicialesDe } from '@/lib/iniciales';

/** Iniciales para el avatar de la empresa o de una persona (A6: solo letras; sin letras, "·"). */
export function iniciales(nombre: string | null | undefined) {
  return inicialesDe(nombre) || '·';
}

/**
 * La marca del negocio que usa el CRM: su logo con su nombre. Mientras la
 * empresa no cargó su logo, va el logo de letras de Halyon (y, si no es
 * Halyon, el nombre de la empresa abajo). En la empresa de Halyon va siempre
 * el logo de letras, aunque tenga cargado uno viejo.
 */
export function WorkspaceBadge({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { workspace, loading } = useWorkspace();
  const nombre = workspace?.commercial_name || workspace?.name || '';
  const esHalyon = workspace?.slug === 'halyon';

  if (loading) {
    return (
      <div className={cn('flex min-w-0 items-center gap-2.5', className)}>
        <span className="size-8 shrink-0 rounded-md bg-paper-2" />
      </div>
    );
  }

  if (!workspace?.logo_url || esHalyon) {
    if (compact) return <HalyonMark size={32} className={className} />;
    return (
      <div className={cn('flex min-w-0 flex-col justify-center gap-1 leading-tight', className)}>
        <HalyonLetras className="h-[15px]" />
        {!esHalyon && nombre && <div className="truncate text-2xs text-ink-soft">{nombre}</div>}
      </div>
    );
  }

  return (
    <div className={cn('flex min-w-0 items-center gap-2.5', className)}>
      <img
        src={workspace.logo_url}
        alt=""
        className="size-8 shrink-0 rounded-md border border-line-soft bg-sheet object-contain"
      />
      {!compact && (
        <div className="min-w-0 truncate text-base leading-tight font-semibold tracking-[-0.02em]">{nombre}</div>
      )}
    </div>
  );
}
