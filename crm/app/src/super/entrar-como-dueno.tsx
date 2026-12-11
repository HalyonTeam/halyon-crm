/**
 * CV-178: en las empresas donde el Super Admin también es parte (Halyon
 * Team), se entra con su cuenta, como dueño, y no como soporte (sin el cartel
 * de arriba ni las confirmaciones). Y "Volver a mi CRM" queda a la vista.
 */
import { ArrowLeft, UserRound } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { cambiarDeEmpresa, useMisEmpresas } from '@/crm/layout/components/mis-empresas';
import { ROL_NOMBRE } from '@/crm/layout/components/user-menu';
import { cn } from '@/lib/utils';

/** Mi lugar en esa empresa, si soy parte. */
export function useMiLugarEn(id: string) {
  return useMisEmpresas()?.empresas.find((e) => e.id === id && !e.suspendida) ?? null;
}

export function EntrarComoDueno({ id, corto = false, className }: { id: string; corto?: boolean; className?: string }) {
  const mia = useMiLugarEn(id);
  if (!mia) return null;
  const como = mia.rol === 'owner' ? 'dueño' : (ROL_NOMBRE[mia.rol] ?? 'parte del equipo').toLowerCase();
  return (
    <Button size={corto ? 'sm' : undefined} className={className} data-entrar-dueno={id} title={`Entrar a ${mia.nombre} como ${como}`} onClick={() => cambiarDeEmpresa(id)}>
      <UserRound /> {corto ? 'Entrar' : `Entrar como ${como}`}
    </Button>
  );
}

/** En la barra de Super Admin: vuelve al CRM de su empresa (la primera, o la que tenía elegida). */
export function VolverAMiCrm({ className }: { className?: string }) {
  const mias = useMisEmpresas();
  const e = mias?.empresas.find((x) => x.id === mias.actual) ?? mias?.empresas[0];
  if (!e) return null;
  return (
    <button
      type="button"
      data-volver-crm
      onClick={() => cambiarDeEmpresa(e.id)}
      className={cn(
        'flex h-10 items-center gap-3 rounded-full px-3 text-base text-ink-soft transition-colors duration-(--dur-toque) hover:bg-caja-2/70 hover:text-ink',
        className,
      )}
    >
      <ArrowLeft className="size-[18px] shrink-0" strokeWidth={1.8} />
      <span className="truncate">Volver a {e.nombre}</span>
    </button>
  );
}
