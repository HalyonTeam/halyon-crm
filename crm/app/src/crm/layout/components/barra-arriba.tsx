/**
 * La barra de arriba (rediseño del 04/10, igual a las maquetas): la empresa a
 * la izquierda y, a la derecha, la campana y la persona. En la compu va arriba
 * del contenido (el menú lateral queda con el logo de Halyon); en el celular,
 * con el logo a la izquierda. Pipo está en el menú ("Preguntale a Pipo") y,
 * en el celular, en el medio de la barra de abajo (CV-153).
 */
import { FeedbackBeta } from '@/components/halyon/feedback-beta';
import { Building2, Check, ChevronDown, Layers, Search } from '@/components/iconos';
import { setBuscadorAbierto } from '@/crm/lib/buscador-store';
import { Link } from 'react-router-dom';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { HalyonLetras } from '@/components/brand';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { cn } from '@/lib/utils';
import { cambiarDeEmpresa, useMisEmpresas } from './mis-empresas';
import { Notifications } from './notifications';
import { ROL_NOMBRE, UserMenu } from './user-menu';
import { MARCA } from '@/lib/marca';

/** El nombre de la empresa con la que se trabaja, con el menú para cambiar de empresa o ir a sus datos. */
export function SelectorEmpresa({ className, compacto = false }: { className?: string; compacto?: boolean }) {
  const { workspace, role } = useWorkspace();
  const datos = useMisEmpresas();
  const nombre = workspace?.commercial_name || workspace?.name || '';
  const varias = !!datos && datos.empresas.length > 1;
  const gestion = role === 'owner' || role === 'admin';
  if (!nombre) return <span className={cn('h-8 w-32 rounded-md bg-paper-2', className)} />;
  // Sin otra empresa y sin datos para tocar: el nombre solo, sin flecha
  if (!varias && !gestion) {
    return (
      <span className={cn('flex min-w-0 items-center gap-2 text-sm font-medium', className)}>
        {!compacto && <MarcaEmpresa logo={workspace?.logo_url} />}
        <span className="truncate">{nombre}</span>
      </span>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          'flex h-9 min-w-0 items-center gap-2 rounded-md px-2 text-sm font-medium transition-colors hover:bg-paper-2 data-[state=open]:bg-paper-2',
          className,
        )}
      >
        {!compacto && <MarcaEmpresa logo={workspace?.logo_url} />}
        <span className="truncate">{nombre}</span>
        <ChevronDown className="size-4 shrink-0 text-ink-soft" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {varias && (
          <>
            <DropdownMenuLabel className="text-2xs font-medium text-ink-soft">Tus empresas</DropdownMenuLabel>
            {datos!.empresas.map((e) => (
              <DropdownMenuItem key={e.id} disabled={e.suspendida} onSelect={() => e.id !== datos!.actual && cambiarDeEmpresa(e.id)}>
                <MarcaEmpresa logo={e.logo_url} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{e.nombre}</span>
                  <span className="block truncate text-2xs text-ink-soft">{e.suspendida ? 'Suspendida' : (ROL_NOMBRE[e.rol] ?? e.rol)}</span>
                </span>
                {e.id === datos!.actual && <Check className="size-4" />}
              </DropdownMenuItem>
            ))}
            {gestion && <DropdownMenuSeparator />}
          </>
        )}
        {gestion && (
          <DropdownMenuItem asChild>
            <Link to="/crm/ajustes?seccion=empresa">
              <Building2 className="size-4" /> Datos de la empresa
            </Link>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** El logo de la empresa si lo cargó; si no, el ícono de capas de la maqueta. */
function MarcaEmpresa({ logo }: { logo?: string | null }) {
  return logo ? (
    <img src={logo} alt="" className="size-6 shrink-0 rounded-md border border-line-soft bg-sheet object-contain" />
  ) : (
    <Layers className="size-[18px] shrink-0 text-ink-soft" aria-hidden="true" />
  );
}

/**
 * 14/10 (Maxi): en el celular, el buscador va arriba, al lado del feedback (antes
 * solo estaba en "Más"). En la compu sigue en el menú lateral.
 */
function BotonBuscar() {
  return (
    <button
      type="button"
      onClick={() => setBuscadorAbierto(true)}
      aria-label="Buscar"
      title="Buscar"
      className="inline-flex h-11 shrink-0 items-center justify-center rounded-md px-3 text-ink-soft transition-colors hover:bg-paper-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violeta lg:hidden"
    >
      <Search className="size-[18px]" aria-hidden="true" />
    </button>
  );
}

/** Lo de la derecha de la barra: la campana y la persona (como en las maquetas). */
function Derecha() {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <BotonBuscar />
      <FeedbackBeta />
      <Notifications />
      <UserMenu variante="avatar" />
    </div>
  );
}

/** Compu: arriba del contenido, con la empresa a la izquierda. */
export function BarraArriba({ className }: { className?: string }) {
  return (
    <header data-barra-arriba-compu className={cn('h-14 items-center gap-3 border-b border-borde-suave px-6 xl:px-8', className)}>
      <SelectorEmpresa className="-ms-2" />
      <div className="ms-auto">
        <Derecha />
      </div>
    </header>
  );
}

/** Celular: el logo de Halyon, la campana y la persona (que tiene el cambio de empresa). Pipo, en la barra de abajo (CV-153). */
export function BarraArribaCelular({ className }: { className?: string }) {
  return (
    <header
      data-barra-arriba
      className={cn(
        'sticky top-[var(--barra-soporte,0px)] z-30 flex h-14 items-center gap-2 bg-lienzo/85 ps-4 pe-3 backdrop-blur-md backdrop-saturate-150',
        className,
      )}
    >
      <Link to="/crm/hoy" aria-label={`${MARCA.nombre}, ir a Hoy`} className="shrink-0">
        <HalyonLetras className="h-[13px]" />
      </Link>
      {/* CV-93 (06/10): sin el selector de empresa (apretaba la barra); se cambia de empresa tocando la persona */}
      <span className="flex-1" />
      <Derecha />
    </header>
  );
}
