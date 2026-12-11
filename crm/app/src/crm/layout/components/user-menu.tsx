import { BookOpen, ChevronRight, LifeBuoy, LogOut, Monitor, Moon, Settings, ShieldCheck, Sparkles, Sun, UserRound } from '@/components/iconos';
import { verRecorridoDeNuevo } from '@/crm/components/recorrido';
import { Link, useLocation } from 'react-router-dom';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useAuth } from '@/lib/auth-context';
import { useTema, type Tema } from '@/lib/tema';
import { cn } from '@/lib/utils';
import { guiaDePantalla, linkAyudaPorMail } from '@/crm/lib/ayuda';
import { esInmobiliaria } from '@/crm/lib/rubro';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { NOMBRE_ROL, rolDe } from '@/crm/lib/roles';
import { EmpresasEnMenu } from './mis-empresas';
import { iniciales } from './workspace-badge';

/** Los nombres de siempre de los roles, iguales en todas las pantallas (Bloque 17). */
export const ROL_NOMBRE: Record<string, string> = NOMBRE_ROL;

/** CV-58: la guía de la pantalla en la que está la persona. Vacío si la instalación no tiene sitio de ayuda. */
export function useGuia() {
  const { workspace } = useWorkspace();
  const { tipo } = useTipoNegocio();
  const { pathname, search } = useLocation();
  return guiaDePantalla(pathname, search, tipo, esInmobiliaria(workspace));
}

/** CV-171: "Pedir ayuda" abre los tickets (Configuración → Ayuda) y anota desde qué pantalla se pidió. */
export function useLinkTickets() {
  const { pathname } = useLocation();
  return `/crm/ajustes?seccion=ayuda${pathname.startsWith('/crm/ajustes') ? '' : `&desde=${encodeURIComponent(pathname)}`}`;
}

/** Link de "Pedir ayuda por mail" con la empresa, la persona y la pantalla actual. */
export function useLinkAyuda() {
  const { workspace } = useWorkspace();
  const { nombre } = useYo();
  const { pathname } = useLocation();
  return linkAyudaPorMail({ empresa: workspace?.commercial_name || workspace?.name, persona: nombre, pantalla: pathname });
}

export function Avatar({ nombre, foto, className }: { nombre: string | null | undefined; foto?: string | null; className?: string }) {
  if (foto) return <img src={foto} alt="" className={cn('size-8 shrink-0 rounded-full object-cover', className)} />;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-full bg-paper-3 text-2xs font-semibold text-ink',
        className,
      )}
    >
      {iniciales(nombre)}
    </span>
  );
}

export function useYo() {
  const { user } = useAuth();
  const { me, role, workspace, soporte, soporteDemo } = useWorkspace();
  const nombre = me?.name || user?.displayName || user?.email?.split('@')[0] || '';
  // El nombre del rol: el propio ("Cadete") o el de siempre. Halyon adentro de otra empresa: "Soporte" (B2); en una demo, su dueño
  const rolNombre = soporteDemo ? 'Dueño (demo, como soporte)' : soporte ? 'Soporte (permisos de dueño)' : (me?.rol_nombre ?? (role ? rolDe(role, workspace?.plantillas, workspace?.tipo_negocio).nombre : null));
  return { nombre, email: me?.email || user?.email || '', foto: me?.avatar_url || user?.photoURL || null, rol: role, rolNombre };
}

export function TemaOpciones() {
  const { tema, setTema } = useTema();
  return (
    <DropdownMenuRadioGroup value={tema} onValueChange={(v) => setTema(v as Tema)}>
      <DropdownMenuRadioItem value="claro">
        <Sun className="size-4" /> Claro
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="oscuro">
        <Moon className="size-4" /> Oscuro
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="sistema">
        <Monitor className="size-4" /> Como el sistema
      </DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  );
}

/**
 * Menú de la persona: su cuenta, el tema, ayuda y salir. "fila" es la del pie
 * del menú lateral (nombre, rol y flecha); "avatar", el círculo de la barra de
 * arriba.
 */
export function UserMenu({ className, variante = 'fila' }: { className?: string; variante?: 'fila' | 'avatar' }) {
  const { signOut } = useAuth();
  // CV-19: quien es del equipo de soporte ve "Panel de soporte" en su menú
  const { soporteHalyon, isSuperAdmin, workspace } = useWorkspace();
  const { nombre, email, foto, rolNombre } = useYo();
  const linkTickets = useLinkTickets();
  const guia = useGuia();

  return (
    <DropdownMenu>
      {variante === 'avatar' ? (
        <DropdownMenuTrigger
          aria-label={`Tu cuenta: ${nombre}`}
          className={cn('toque-44 flex size-9 shrink-0 items-center justify-center rounded-full transition-[scale] duration-(--dur-toque) active:scale-[0.96]', className)}
        >
          <Avatar nombre={nombre} foto={foto} className="size-8 text-2sm" />
        </DropdownMenuTrigger>
      ) : (
        <DropdownMenuTrigger
          className={cn(
            'flex w-full min-w-0 items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-paper-2 data-[state=open]:bg-paper-2',
            className,
          )}
        >
          <Avatar nombre={nombre} foto={foto} className="size-9 text-sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{nombre}</span>
            <span className="block truncate text-2sm text-ink-soft">{rolNombre ?? email}</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-ink-faint" aria-hidden="true" />
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent side={variante === 'avatar' ? 'bottom' : 'top'} align={variante === 'avatar' ? 'end' : 'start'} className="w-64">
        <DropdownMenuLabel className="font-normal">
          <div className="truncate text-2sm font-medium">{nombre}</div>
          <div className="truncate text-2xs text-ink-soft">{email}</div>
          {/* CV-93: en el celular la empresa ya no está en la barra: acá se ve en cuál estás */}
          {(workspace?.commercial_name || workspace?.name) && <div className="mt-1 truncate text-2xs text-ink-soft">En {workspace?.commercial_name || workspace?.name}</div>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <EmpresasEnMenu />
        <DropdownMenuItem asChild>
          <Link to="/crm/ajustes?seccion=cuenta">
            <UserRound className="size-4" /> Mi cuenta
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/crm/ajustes">
            <Settings className="size-4" /> Configuración
          </Link>
        </DropdownMenuItem>
        {isSuperAdmin && (
          <DropdownMenuItem asChild>
            <Link to="/super">
              <ShieldCheck className="size-4" /> Super Admin
            </Link>
          </DropdownMenuItem>
        )}
        {soporteHalyon && (
          <DropdownMenuItem asChild>
            <Link to="/soporte" data-panel-soporte-link>
              <LifeBuoy className="size-4" /> Panel de soporte
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Sun className="size-4" /> Apariencia
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <TemaOpciones />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {/* CV-138: el recorrido por el menú, de nuevo (en la compu) */}
        <DropdownMenuItem onSelect={() => verRecorridoDeNuevo()} className="hidden lg:flex" data-ver-recorrido>
          <Sparkles className="size-4" /> Ver el recorrido
        </DropdownMenuItem>
        {guia && (
          <DropdownMenuItem asChild>
            <a href={guia} target="_blank" rel="noopener noreferrer" data-link-guia>
              <BookOpen className="size-4" /> Ayuda y guías
            </a>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link to={linkTickets} data-pedir-ayuda>
            <LifeBuoy className="size-4" /> Pedir ayuda
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => signOut()}>
          <LogOut className="size-4" /> Salir
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
