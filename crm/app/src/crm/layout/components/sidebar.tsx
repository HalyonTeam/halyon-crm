import { useEffect, useState } from 'react';
import { esActivo, type NavItem } from '@/crm/config/nav';
import { useGruposMenu } from '@/crm/hooks/use-nav';
import { PanelLeft, Search, Settings } from '@/components/iconos';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { HalyonLetras, HalyonMark } from '@/components/brand';
import { cn } from '@/lib/utils';
import { Contador, useNavBadge } from './nav-badges';
import { SearchTrigger } from './search-palette';
import { useBuscador } from '@/crm/lib/buscador-store';
import { UserMenu } from './user-menu';
import { MARCA } from '@/lib/marca';

/*
 * CV-110 (09/10, estilo nuevo): el menú va sobre el lienzo, sin borde. Lo
 * elegido es una píldora blanca apoyada, con sombra suave (Taskify); el resto,
 * gris, con un fondo apenas más oscuro al pasar el mouse.
 */
const FILA = 'group relative flex h-9 items-center gap-2.5 rounded-full px-3 text-sm font-medium transition-[background-color,color,box-shadow] duration-(--dur-toque)';
const ELEGIDA = 'bg-elegido text-tinta shadow-apoyado';
const SUELTA = 'text-tinta-2 hover:bg-caja-2/70 hover:text-tinta';

function Item({ item, items, chico }: { item: NavItem; items: NavItem[]; chico?: boolean }) {
  const badge = useNavBadge(item.id);
  const Icon = item.icon;
  const { pathname } = useLocation();
  // Fidelización vive adentro de Turnos: se marca uno solo
  const isActive = esActivo(pathname, item, items);
  return (
    <Link
      to={item.path}
      aria-current={isActive ? 'page' : undefined}
      aria-label={chico ? item.label : undefined}
      title={chico ? item.label : undefined}
      className={cn(FILA, isActive ? ELEGIDA : SUELTA, chico && 'size-10 justify-center px-0')}
    >
      <Icon className={cn('size-[18px] shrink-0', isActive ? 'text-tinta' : 'text-tinta-3 group-hover:text-tinta')} />
      {!chico && <span className="flex-1 truncate">{item.label}</span>}
      {badge &&
        (chico ? (
          // CV-142: con el menú chico, el número queda como un puntito sobre el ícono
          <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-rojo-punto ring-2 ring-lienzo" aria-label={`${badge.n} sin ver`} />
        ) : (
          <Contador n={badge.n} tono={badge.tono} latido={badge.latido} className="h-5 min-w-5 text-[11px]" />
        ))}
    </Link>
  );
}

function LinkSecundario({ to, href, icon: Icon, children, chico }: { to?: string; href?: string; icon: typeof Settings; children: React.ReactNode; chico?: boolean }) {
  const contenido = (
    <>
      <Icon className="size-[18px] shrink-0 text-tinta-3 group-hover:text-tinta" />
      {chico ? <span className="sr-only">{children}</span> : children}
    </>
  );
  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cn(FILA, SUELTA)} data-link-guia>
        {contenido}
      </a>
    );
  }
  return (
    <NavLink to={to!} title={chico ? String(children) : undefined} className={({ isActive }) => cn(FILA, isActive ? ELEGIDA : SUELTA, chico && 'size-10 justify-center px-0')}>
      {contenido}
    </NavLink>
  );
}

/**
 * Menú lateral (compu), por secciones según el rubro (04/10): "Tu día", el
 * trabajo de todos los días ("Seguimiento", "Turnos y clientes"…) y "Tu
 * negocio". Abajo, Configuración y la persona (Ayuda, Super
 * Admin y soporte en su menú). Va sobre el papel, sin tarjeta. La empresa y
 * la campana están en la barra de arriba.
 */
/** CV-142: el menú chico (solo íconos) se recuerda en este navegador. */
const CLAVE_CHICO = 'halyon:menu-chico';
function useMenuChico(): [boolean, (v: boolean) => void] {
  const [chico, setChico] = useState(() => {
    try {
      return localStorage.getItem(CLAVE_CHICO) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_CHICO, chico ? '1' : '0');
    } catch {
      /* sin almacenamiento: queda solo por esta vez */
    }
  }, [chico]);
  return [chico, setChico];
}

/** El botón que achica o agranda el menú. */
function BotonAchicar({ chico, onCambio }: { chico: boolean; onCambio: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onCambio(!chico)}
      aria-label={chico ? 'Agrandar el menú' : 'Achicar el menú'}
      aria-pressed={chico}
      title={chico ? 'Agrandar el menú' : 'Achicar el menú (quedan solo los íconos)'}
      data-achicar-menu
      className="flex size-8 shrink-0 items-center justify-center rounded-full text-tinta-3 transition-colors duration-(--dur-toque) hover:bg-caja-2/70 hover:text-tinta"
    >
      <PanelLeft className="size-[18px]" />
    </button>
  );
}

/** El buscador como un círculo, para el menú chico. */
function BuscarChico() {
  const [, setAbierto] = useBuscador();
  return (
    <button type="button" onClick={() => setAbierto(true)} aria-label="Buscar" title="Buscar (⌘K)" className="flex size-10 items-center justify-center rounded-full bg-caja-2 text-tinta-3 transition-colors duration-(--dur-toque) hover:bg-presionado hover:text-tinta-2">
      <Search className="size-4" />
    </button>
  );
}

/**
 * Menú lateral (compu), por secciones según el rubro (04/10): "Tu día", el
 * trabajo de todos los días ("Seguimiento", "Turnos y clientes"…) y "Tu
 * negocio". Abajo, Configuración y la persona (Ayuda, Super
 * Admin y soporte en su menú). Va sobre el papel, sin tarjeta. La empresa y
 * la campana están en la barra de arriba.
 * CV-142 (11/10): se puede achicar a una columna de íconos para ganar lugar.
 */
export function Sidebar({ items, className }: { items: NavItem[]; className?: string }) {
  const grupos = useGruposMenu(items);
  const [chico, setChico] = useMenuChico();
  if (chico) {
    return (
      <aside
        className={cn('sticky top-[var(--barra-soporte,0px)] h-[calc(100dvh-var(--barra-soporte,0px))] w-[72px] shrink-0 flex-col items-center bg-lienzo px-2 pt-5 pb-3', className)}
        aria-label="Menú principal"
        data-menu-chico
      >
        <Link to="/crm/hoy" aria-label={`${MARCA.nombre}, ir a Hoy`} className="flex h-8 items-center justify-center">
          <HalyonMark size={26} />
        </Link>
        <span className="mt-3">
          <BotonAchicar chico onCambio={setChico} />
        </span>
        <span className="mt-3">
          <BuscarChico />
        </span>
        <nav className="mt-4 flex min-h-0 flex-col items-center gap-4 overflow-y-auto pb-2 [scrollbar-width:none]" aria-label="Secciones">
          {grupos.map((g) => (
            <div key={g.id} role="group" aria-label={g.titulo} className="flex flex-col items-center gap-0.5">
              {g.items.map((item) => (
                <Item key={item.id} item={item} items={items} chico />
              ))}
            </div>
          ))}
        </nav>
        <div className="mt-auto flex flex-col items-center gap-1.5 pt-3">
          <LinkSecundario to="/crm/ajustes" icon={Settings} chico>
            Configuración
          </LinkSecundario>
          <UserMenu variante="avatar" />
        </div>
      </aside>
    );
  }
  return (
    <aside
      className={cn(
        'sticky top-[var(--barra-soporte,0px)] h-[calc(100dvh-var(--barra-soporte,0px))] w-[232px] shrink-0 flex-col bg-lienzo px-3 pt-5 pb-3 xl:w-[248px]',
        className,
      )}
      aria-label="Menú principal"
    >
      <div className="flex h-8 items-center justify-between">
        <Link to="/crm/hoy" aria-label={`${MARCA.nombre}, ir a Hoy`} className="flex h-8 items-center ps-3">
          <HalyonLetras className="h-[17px]" />
        </Link>
        <BotonAchicar chico={false} onCambio={setChico} />
      </div>
      <SearchTrigger className="mt-5" />

      <nav className="-mx-3 mt-5 flex min-h-0 flex-col gap-5 overflow-y-auto px-3 pb-2 [scrollbar-width:none]" aria-label="Secciones">
        {grupos.map((g) => (
          <div key={g.id} role="group" aria-labelledby={`menu-${g.id}`}>
            <p id={`menu-${g.id}`} className="px-3 pb-1.5 text-2sm text-tinta-3">
              {g.titulo}
            </p>
            <div className="flex flex-col gap-0.5">
              {g.items.map((item) => (
                <Item key={item.id} item={item} items={items} />
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-0.5 pt-3">
        {/* Pipo flota abajo a la derecha y "Ayuda y guías" está en el menú de la persona (Maxi, 04/10: más lugar para las secciones) */}
        <LinkSecundario to="/crm/ajustes" icon={Settings}>
          Configuración
        </LinkSecundario>
        <UserMenu />
      </div>
    </aside>
  );
}
