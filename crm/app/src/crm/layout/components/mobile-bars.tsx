import { useEffect, useRef, useState } from 'react';
import { esActivo, navCelular, type NavItem } from '@/crm/config/nav';
import { useGruposMenu } from '@/crm/hooks/use-nav';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { useAsistenteAbierto } from '@/crm/lib/asistente-store';
import { setBuscadorAbierto } from '@/crm/lib/buscador-store';
import { ChevronRight, CircleHelp, Download, House, LifeBuoy, LogOut, Menu, Moon, Search, Settings, ShieldCheck, Sun, UserRound, X } from '@/components/iconos';
import { appInstalada, instalarDirecto, puedeInstalarDirecto } from '@/lib/web-app';
import { MARCA } from '@/lib/marca';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/auth-context';
import { useTema } from '@/lib/tema';
import { cn } from '@/lib/utils';
import { HalyonLetras } from '@/components/brand';
import { PIPO } from '@/components/halyon/pipo';
import { CaraConOjos } from '@/components/halyon/pipo-flotante';
import { EmpresasEnHoja } from './mis-empresas';
import { Contador, useNavBadge } from './nav-badges';
import { Avatar, useGuia, useLinkTickets, useYo } from './user-menu';

/*
 * CV-110 · la barra de abajo del celular, flotante en píldora (como Tours).
 * CV-153 (11/10): el elegido es una píldora suave con su ícono y su nombre
 * (Maxi: con Pipo fuera del medio volvió a haber lugar); el resto, solo el
 * ícono (con su nombre para lectores de pantalla). Pipo va después de
 * Contactos, apenas más grande que los íconos.
 */
const TAB = 'relative flex h-12 min-w-11 touch-manipulation items-center justify-center gap-1.5 rounded-full text-sm font-semibold transition-[flex-grow,background-color,color,scale] duration-(--dur-media) ease-out select-none active:scale-[0.94]';
const TAB_ELEGIDO = 'grow-[2.2] bg-caja-2 px-3 text-tinta';
const TAB_SUELTO = 'grow text-tinta-3 active:bg-caja-2';

function Tab({ item, items, masAbierto, onTocar }: { item: NavItem; items: NavItem[]; masAbierto?: boolean; onTocar?: () => void }) {
  const badge = useNavBadge(item.id);
  // En la barra de abajo, Hoy es la casita (como en las maquetas)
  const Icon = item.id === 'hoy' ? House : item.icon;
  const { pathname } = useLocation();
  // Con "Más" abierto, el elegido es "Más"
  const isActive = !masAbierto && esActivo(pathname, item, items);
  const nombre = item.short ?? item.label;
  return (
    <Link
      to={item.path}
      onClick={onTocar}
      aria-current={isActive ? 'page' : undefined}
      aria-label={isActive ? undefined : `${nombre}${badge ? ` (${badge.n})` : ''}`}
      className={cn(TAB, isActive ? TAB_ELEGIDO : TAB_SUELTO)}
    >
      <span className="relative">
        <Icon className="size-[22px]" strokeWidth={isActive ? 2.1 : 1.75} />
        {badge && !isActive && <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-rojo-punto ring-2 ring-panel" aria-hidden="true" />}
      </span>
      {isActive && <span className="animar-entrada truncate">{nombre}</span>}
    </Link>
  );
}

/** CV-153: Pipo en la barra de abajo (antes estaba arriba): su carita, que abre el panel. */
function TabPipo({ onTocar }: { onTocar: () => void }) {
  const [abierto, setAbierto] = useAsistenteAbierto();
  return (
    <button
      type="button"
      onClick={() => {
        onTocar();
        setAbierto(!abierto);
      }}
      aria-label={`Preguntale a ${PIPO}`}
      aria-expanded={abierto}
      data-pipo-barra
      className={cn(TAB, 'grow')}
    >
      <CaraConOjos className="size-11 drop-shadow-[0_3px_6px_rgba(21,18,31,0.2)]" />
    </button>
  );
}

/** Una fila de "Más": ícono, nombre, el número rojo si hay algo y la flecha. */
function FilaMas({
  to,
  href,
  icon: Icon,
  children,
  onClick,
  activa,
  fin,
}: {
  to?: string;
  href?: string;
  icon: typeof Settings;
  children: React.ReactNode;
  onClick?: () => void;
  activa?: boolean;
  fin?: React.ReactNode;
}) {
  const cls = cn('flex h-12 w-full items-center gap-3.5 rounded-xl px-3 text-left text-[17px] transition-colors active:bg-paper-2', activa ? 'bg-sheet font-semibold text-ink' : 'text-ink');
  const cuerpo = (
    <>
      <Icon className="size-[22px] shrink-0 text-ink-soft" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {fin}
      <ChevronRight className="size-4 shrink-0 text-ink-faint" aria-hidden="true" />
    </>
  );
  if (href) {
    return (
      <a href={href} {...(href.startsWith('mailto:') ? {} : { target: '_blank', rel: 'noopener noreferrer' })} className={cls} onClick={onClick}>
        {cuerpo}
      </a>
    );
  }
  if (to) {
    return (
      <Link to={to} className={cls} onClick={onClick} aria-current={activa ? 'page' : undefined}>
        {cuerpo}
      </Link>
    );
  }
  return (
    <button type="button" className={cls} onClick={onClick}>
      {cuerpo}
    </button>
  );
}

function FilaSeccion({ item, items, onClick }: { item: NavItem; items: NavItem[]; onClick: () => void }) {
  const badge = useNavBadge(item.id);
  const { pathname } = useLocation();
  return (
    <FilaMas to={item.path} icon={item.icon} onClick={onClick} activa={esActivo(pathname, item, items)} fin={badge && <Contador n={badge.n} tono={badge.tono} latido={badge.latido} className="h-6 min-w-6 text-[12px]" />}>
      {item.label}
    </FilaMas>
  );
}

const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * "Más" en el celular (04/10, maqueta del menú agrupado): una pantalla con
 * los mismos grupos que el menú de la compu, un buscador de secciones,
 * Configuración, Ayuda y la persona. La barra de abajo queda a la vista, con
 * "Más" elegido. Se abre al instante, como cambiar de pestaña.
 */
function PantallaMas({ items, onCerrar }: { items: NavItem[]; onCerrar: () => void }) {
  const grupos = useGruposMenu(items);
  const { isSuperAdmin, soporteHalyon, workspace } = useWorkspace();
  const { signOut } = useAuth();
  const { oscuro, setTema } = useTema();
  const { nombre, email, foto, rolNombre } = useYo();
  const linkTickets = useLinkTickets();
  const guia = useGuia();
  const [buscar, setBuscar] = useState('');
  const [cuenta, setCuenta] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Esc cierra; el fondo no scrollea mientras está abierta
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', tecla);
    const raiz = document.documentElement;
    const antes = raiz.style.overflow;
    raiz.style.overflow = 'hidden';
    ref.current?.focus();
    return () => {
      document.removeEventListener('keydown', tecla);
      raiz.style.overflow = antes;
    };
  }, [onCerrar]);

  const q = sinTildes(buscar.trim());
  const filtrados = q ? grupos.map((g) => ({ ...g, items: g.items.filter((i) => sinTildes(i.label).includes(q)) })).filter((g) => g.items.length > 0) : grupos;

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Más secciones"
      // Hasta abajo de todo (la barra flotante queda encima): si no, debajo de la barra se asomaba la pantalla de atrás
      className="fixed inset-x-0 top-[var(--barra-soporte,0px)] bottom-0 z-40 flex flex-col bg-paper outline-none"
    >
      <header className="flex h-14 shrink-0 items-center gap-2 ps-4 pe-2">
        <HalyonLetras className="h-[13px] shrink-0" />
        <span className="h-5 w-px shrink-0 bg-line" aria-hidden="true" />
        {/* CV-93: el nombre solo; se cambia de empresa en "Tus empresas", más abajo */}
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{workspace?.commercial_name || workspace?.name}</span>
        <button type="button" onClick={onCerrar} aria-label="Cerrar" className="toque-44 flex size-10 items-center justify-center rounded-full text-ink-soft active:bg-paper-2">
          <X className="size-5" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(var(--barra-abajo)+env(safe-area-inset-bottom,0px)+1.5rem)]">
        <label className="mt-1 flex h-11 items-center gap-2.5 rounded-xl bg-sheet px-3.5 ring-1 ring-line-soft focus-within:ring-acento">
          <Search className="size-[18px] shrink-0 text-ink-faint" aria-hidden="true" />
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar en secciones…" aria-label="Buscar en secciones" className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-faint" />
        </label>

        {filtrados.map((g, n) => (
          <section key={g.id} className={cn('pt-4', n > 0 && 'mt-2')} aria-label={g.titulo}>
            <p className="px-3 pb-1 text-2sm text-ink-faint">{g.titulo}</p>
            {g.items.map((item) => (
              <FilaSeccion key={item.id} item={item} items={items} onClick={onCerrar} />
            ))}
          </section>
        ))}

        {q && (
          <div className="mt-2 pt-3">
            {filtrados.length === 0 && <p className="px-3 pb-2 text-sm text-ink-soft">Ninguna sección se llama así.</p>}
            {/* Para buscar personas, charlas o turnos está el buscador de siempre */}
            <FilaMas
              icon={Search}
              onClick={() => {
                onCerrar();
                setBuscadorAbierto(true);
              }}
            >
              Buscar “{buscar.trim()}” en clientes y charlas
            </FilaMas>
          </div>
        )}

        {!q && (
          <>
            <section className="mt-2 pt-3">
              <FilaMas to="/crm/ajustes" icon={Settings} onClick={onCerrar}>
                Configuración
              </FilaMas>
              {/* CV-157: instalar la app (donde el navegador deja, con un toque; si no, los pasos) */}
              {!appInstalada() && (
                <FilaMas
                  to={puedeInstalarDirecto() ? undefined : '/crm/ajustes?seccion=instalar'}
                  icon={Download}
                  onClick={() => {
                    if (puedeInstalarDirecto()) void instalarDirecto();
                    else onCerrar();
                  }}
                >
                  Instalar {MARCA.nombreCorto}
                </FilaMas>
              )}
            </section>

            {/* CV-93: cambiar de empresa (solo si tiene más de una) */}
            <section className="mt-2 pt-3 empty:hidden">
              <EmpresasEnHoja onElegir={onCerrar} />
            </section>

            <section className="mt-2 pt-3">
              <button type="button" onClick={() => setCuenta((v) => !v)} aria-expanded={cuenta} className="flex w-full items-center gap-3.5 rounded-xl px-3 py-2 text-left active:bg-paper-2">
                <Avatar nombre={nombre} foto={foto} className="size-11 text-base" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[17px] font-semibold">{nombre}</span>
                  <span className="block truncate text-2sm text-ink-soft">{rolNombre ?? email}</span>
                </span>
                <ChevronRight className={cn('size-4 shrink-0 text-ink-faint transition-transform duration-200', cuenta && 'rotate-90')} aria-hidden="true" />
              </button>
              {cuenta && (
                <div className="animar-entrada">
                  <FilaMas to="/crm/ajustes?seccion=cuenta" icon={UserRound} onClick={onCerrar}>
                    Mi cuenta
                  </FilaMas>
                  {isSuperAdmin && (
                    <FilaMas to="/super" icon={ShieldCheck} onClick={onCerrar}>
                      Super Admin
                    </FilaMas>
                  )}
                  {/* CV-19: el equipo de soporte entra a las empresas desde su panel */}
                  {soporteHalyon && (
                    <FilaMas to="/soporte" icon={LifeBuoy} onClick={onCerrar}>
                      Panel de soporte
                    </FilaMas>
                  )}
                  <FilaMas icon={oscuro ? Sun : Moon} onClick={() => setTema(oscuro ? 'claro' : 'oscuro')}>
                    {oscuro ? 'Modo claro' : 'Modo oscuro'}
                  </FilaMas>
                  {/* Como en la compu: la ayuda vive en el menú de la persona, no suelta en el menú */}
                  <FilaMas href={guia} icon={CircleHelp} onClick={onCerrar}>
                    Ayuda y guías
                  </FilaMas>
                  <FilaMas to={linkTickets} icon={LifeBuoy} onClick={onCerrar}>
                    Pedir ayuda
                  </FilaMas>
                  <FilaMas icon={LogOut} onClick={() => signOut()}>
                    Salir
                  </FilaMas>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Barra de abajo en el celular (04/10): la misma en todas las pantallas.
 * 12/10 (Maxi): Hoy, Chats, el centro del rubro (Embudo, Turnos, Clases…),
 * Pipo y "Más" (ahí van Contactos y el resto). Sin Pipo (sin IA o sin
 * permiso), Clientes también entra en la barra (ver navCelular).
 */
export function MobileTabBar({ items, className }: { items: NavItem[]; className?: string }) {
  const [abierto, setAbierto] = useState(false);
  const { hasAI, barra } = useWorkspaceFeatures();
  const { workspace, permisos } = useWorkspace();
  // Mientras carga la empresa, como la mayoría (con Pipo): si no, la barra saltaba de Chats a Pipo al terminar de cargar
  const conPipo = !workspace || (hasAI && permisos.asistente);
  const { principales } = navCelular(items, conPipo, barra);
  const { pathname } = useLocation();
  // Si se navega (por ejemplo, con un link de la campana), "Más" se cierra
  useEffect(() => setAbierto(false), [pathname]);
  const cerrarMas = () => setAbierto(false);

  return (
    <>
      {abierto && <PantallaMas items={items} onCerrar={cerrarMas} />}
      {/* CV-115 (10/10): la sombra en alta calidad, como Pipo flotante: un borde de un pelo y dos capas suaves */}
      <nav
        aria-label="Secciones"
        className={cn(
          'barra-abajo fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom,0px)+8px)] z-30 mx-auto max-w-[520px] rounded-full bg-panel/85 p-1.5 shadow-[0_0_0_0.5px_rgba(21,18,31,0.12),0_1px_2px_rgba(21,18,31,0.06),0_14px_36px_-10px_rgba(21,18,31,0.24),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-xl backdrop-saturate-150 dark:shadow-[0_0_0_1px_rgba(255,255,255,0.08),0_16px_40px_-12px_rgba(0,0,0,0.7)]',
          abierto && 'z-[41] bg-panel',
          className,
        )}
      >
        <div className="flex h-12 gap-1">
          {principales.map((item) => (
            <Tab key={item.id} item={item} items={items} masAbierto={abierto} onTocar={cerrarMas} />
          ))}
          {conPipo && <TabPipo onTocar={cerrarMas} />}
          <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} aria-label={abierto ? undefined : 'Más'} className={cn(TAB, abierto ? TAB_ELEGIDO : TAB_SUELTO)}>
            <Menu className="size-[22px]" strokeWidth={abierto ? 2.1 : 1.75} />
            {abierto && <span className="animar-entrada">Más</span>}
          </button>
        </div>
      </nav>
    </>
  );
}
