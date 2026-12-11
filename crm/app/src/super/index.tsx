/**
 * Super Admin (solo Halyon, por SUPER_ADMIN_UID en la API). CV-71: cinco
 * lugares con la misma gráfica del CRM (barra lateral en compu, barra de
 * abajo en el celular): Inicio · Empresas · Planes · Pedidos · Tickets · Sistema.
 * "Equipo de Halyon" y "Mi seguridad" van en el menú de la persona, y Pipo
 * contesta preguntas sobre todo (CV-74).
 */
import { FeedbackBeta } from '@/components/halyon/feedback-beta';
import { useEffect, useState } from 'react';
import { ArrowLeft, Building2, Home, Inbox, Layers, LifeBuoy, LogOut, Presentation, Server, ShieldCheck, Sun, UserRound, Users } from '@/components/iconos';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/auth-context';
import { superApi } from '@/lib/crm-api';
import { MARCA } from '@/lib/marca';
import { cn } from '@/lib/utils';
import { subirArriba } from '@/lib/subir-arriba';
import { HalyonFirma } from '@/components/brand';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Avatar, TemaOpciones } from '@/crm/layout/components/user-menu';
import { SeguridadDeCuenta } from '@/crm/pages/ajustes/seguridad';
import { Demos } from './pages/demos';
import { Empresa } from './pages/empresa';
import { Empresas } from './pages/empresas';
import { EquipoHalyon } from './pages/equipo-halyon';
import { Inicio } from './pages/inicio';
import { Planes } from './pages/planes';
import { numeroDePedidos, Pedidos } from './pages/pedidos';
import { Sistema } from './pages/sistema';
import { Tickets, ticketsPorResponder } from './pages/tickets';
import { PreguntarleAPipo } from './pipo-super';
import { VolverAMiCrm } from './entrar-como-dueno';

const NAV = [
  { to: '/super/inicio', label: 'Inicio', icon: Home },
  { to: '/super/empresas', label: 'Empresas', icon: Building2 },
  { to: '/super/planes', label: 'Planes', icon: Layers },
  { to: '/super/pedidos', label: 'Pedidos', icon: Inbox },
  // CV-171: los pedidos de ayuda de las empresas
  { to: '/super/tickets', label: 'Tickets', icon: LifeBuoy },
  { to: '/super/sistema', label: 'Sistema', icon: Server },
] as const;

/** true si esta persona es solo Super Admin (sin empresa propia): lo marca la API con "solo_super". */
function esSoloSuper() {
  try {
    return sessionStorage.getItem('halyon:solo-super') === '1';
  } catch {
    return false;
  }
}

async function cerrarSesion(signOut: () => Promise<void>) {
  try {
    sessionStorage.removeItem('halyon:solo-super');
  } catch {
    /* nada */
  }
  await signOut();
  window.location.assign('/login');
}

/** Cuántos pedidos esperan (altas para habilitar + pedidos de acceso): el número del menú. */
function usePedidosEsperando() {
  const [n, setN] = useState(0);
  const { pathname } = useLocation();
  useEffect(() => {
    let vivo = true;
    superApi
      .resumen()
      .then((r) => vivo && setN(numeroDePedidos(r.altas_esperando?.length ?? 0, r.solicitudes_pendientes)))
      .catch(() => {});
    return () => {
      vivo = false;
    };
    // Se vuelve a contar al cambiar de sección (por ejemplo, después de habilitar un alta)
  }, [pathname]);
  return n;
}

/** CV-171: cuántos tickets esperan respuesta (se vuelve a contar al cambiar de sección). */
function useTicketsPorResponder() {
  const [n, setN] = useState(0);
  const { pathname } = useLocation();
  useEffect(() => {
    let vivo = true;
    void ticketsPorResponder().then((x) => vivo && setN(x));
    return () => {
      vivo = false;
    };
  }, [pathname]);
  return n;
}

function Numerito({ n, activo }: { n: number; activo?: boolean }) {
  if (!n) return null;
  return (
    <span
      className={cn(
        'flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-2xs font-semibold tabular-nums',
        activo ? 'bg-ink text-sheet' : 'bg-violeta text-white',
      )}
    >
      {n > 99 ? '99+' : n}
    </span>
  );
}

/** El menú de la persona: Equipo de Halyon, Mi seguridad, apariencia, volver al CRM y salir. */
function MenuPersona({ className, arriba = true }: { className?: string; arriba?: boolean }) {
  const { user, signOut } = useAuth();
  const soloSuper = esSoloSuper();
  const nombre = user?.displayName || user?.email?.split('@')[0] || '';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          'flex min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-paper-2 data-[state=open]:bg-paper-2',
          className,
        )}
        data-menu-persona
      >
        <Avatar nombre={nombre} foto={user?.photoURL} />
        <span className="min-w-0 flex-1 leading-tight max-lg:sr-only">
          <span className="block truncate text-2sm font-medium">{nombre}</span>
          <span className="block truncate text-2xs text-ink-soft">Super Admin</span>
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={arriba ? 'top' : 'bottom'} align={arriba ? 'start' : 'end'} className="w-64">
        <DropdownMenuLabel className="font-normal">
          <div className="truncate text-2sm font-medium">{nombre}</div>
          <div className="truncate text-2xs text-ink-soft">{user?.email}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/super/equipo">
            <Users className="size-4" /> Equipo de {MARCA.nombreCorto}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/super/demos" data-ir-demos>
            <Presentation className="size-4" /> Demos para clientes
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/super/seguridad">
            <UserRound className="size-4" /> Mi seguridad
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Sun className="size-4" /> Apariencia
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <TemaOpciones />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {/* Sin empresa propia no hay CRM al que volver: se entra a las empresas con "Entrar como soporte" */}
        {!soloSuper && (
          <DropdownMenuItem asChild>
            <Link to="/crm/hoy">
              <ArrowLeft className="size-4" /> Volver a mi CRM
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => cerrarSesion(signOut)} data-cerrar-sesion>
          <LogOut className="size-4" /> Cerrar sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Marca() {
  return (
    <div className="flex items-center gap-2 ps-1.5">
      <span className="flex size-8 items-center justify-center rounded-md bg-ink text-sheet">
        <ShieldCheck className="size-[18px]" strokeWidth={2} />
      </span>
      <span className="leading-tight">
        <span className="block text-sm font-semibold">Super Admin</span>
        <span className="block text-2xs text-ink-soft">{MARCA.nombre}</span>
      </span>
    </div>
  );
}

/** Menú lateral (compu), igual que el del CRM. */
function BarraLateral({ numeros }: { numeros: Record<string, number> }) {
  return (
    // Tanda 2 (10/10): el mismo marco que el CRM: menú sobre el lienzo, lo elegido en píldora blanca
    <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col bg-lienzo px-3 pt-4 pb-3 lg:flex" aria-label="Menú del Super Admin">
      <Marca />
      <nav className="mt-6 flex flex-col gap-0.5" aria-label="Secciones">
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              cn(
                'group relative flex h-10 items-center gap-3 rounded-full px-3 text-base transition-[background-color,color,box-shadow] duration-(--dur-toque)',
                isActive ? 'bg-elegido text-tinta shadow-apoyado' : 'text-ink-soft hover:bg-caja-2/70 hover:text-ink',
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon className={cn('size-[18px] shrink-0', isActive ? 'text-ink' : 'text-ink-soft group-hover:text-ink')} strokeWidth={isActive ? 2.2 : 1.8} />
                <span className="flex-1 truncate">{label}</span>
                <Numerito n={numeros[to] ?? 0} />
              </>
            )}
          </NavLink>
        ))}
      </nav>
      {/* CV-74: preguntarle en lenguaje natural ("¿cómo venimos?", "¿qué problemas hay?") */}
      <PreguntarleAPipo className="mt-5 self-start" />
      <FeedbackBeta className="self-start" />
      <div className="mt-auto flex flex-col gap-0.5 pt-4">
        {/* CV-178: volver al CRM de su empresa, a la vista (antes solo dentro del menú) */}
        {!esSoloSuper() && <VolverAMiCrm />}
        <div className="my-2 h-px bg-line-soft" />
        <MenuPersona className="w-full" />
      </div>
    </aside>
  );
}

/** Celular: barra de arriba con la marca y la persona, y abajo las cinco secciones. */
function BarrasCelular({ numeros }: { numeros: Record<string, number> }) {
  return (
    <>
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line-soft bg-paper/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <Marca />
        <div className="flex items-center gap-2">
          <PreguntarleAPipo etiqueta="Pipo" />
          <FeedbackBeta compacto />
          <MenuPersona arriba={false} />
        </div>
      </header>
      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line-soft bg-paper/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur lg:hidden"
        aria-label="Secciones"
      >
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) => cn('relative flex flex-1 flex-col items-center gap-0.5 pt-2 pb-1.5 text-2xs', isActive ? 'font-semibold text-ink' : 'text-ink-soft')}
          >
            {({ isActive }) => (
              <>
                <Icon className="size-5" strokeWidth={isActive ? 2.2 : 1.8} />
                {label}
                {(numeros[to] ?? 0) > 0 && (
                  <span className="absolute top-1 left-[calc(50%+6px)]">
                    <Numerito n={numeros[to]!} />
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </>
  );
}

/** Al cambiar de pantalla, el panel vuelve arriba (scrollea el panel, no la ventana). */
function SubirAlCambiarSuper() {
  const { pathname } = useLocation();
  useEffect(() => {
    subirArriba();
  }, [pathname]);
  return null;
}

export default function SuperAdminModule() {
  const pedidos = usePedidosEsperando();
  const tickets = useTicketsPorResponder();
  const numeros = { '/super/pedidos': pedidos, '/super/tickets': tickets };
  return (
    <div className="flex min-h-dvh w-full bg-lienzo lg:h-dvh lg:overflow-hidden">
      <BarraLateral numeros={numeros} />
      <div className="flex min-w-0 flex-1 flex-col lg:min-h-0 lg:py-2 lg:pe-2">
        <BarrasCelular numeros={numeros} />
        <SubirAlCambiarSuper />
        {/* En la compu, el contenido en el panel blanco redondeado que scrollea solo (como el CRM) */}
        <main id="contenido" className="flex-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:rounded-2xl lg:border lg:border-borde-suave lg:bg-panel lg:shadow-panel">
        <div className="mx-auto w-full max-w-[1120px] px-4 py-6 pb-28 sm:px-6 lg:px-8 lg:py-8 lg:pb-10">
          <Routes>
            <Route index element={<Navigate to="/super/inicio" replace />} />
            <Route path="/inicio" element={<Inicio />} />
            <Route path="/empresas" element={<Empresas />} />
            <Route path="/empresas/:id" element={<Empresa />} />
            <Route path="/planes" element={<Planes />} />
            <Route path="/pedidos" element={<Pedidos />} />
            <Route path="/tickets" element={<Tickets />} />
            <Route path="/sistema" element={<Sistema />} />
            {/* CV-19: quién es Soporte (solo el Super Admin; la API también lo exige) */}
            <Route path="/equipo" element={<EquipoHalyon />} />
            <Route path="/demos" element={<Demos />} />
            {/* La contraseña y los dos pasos del Super Admin (también sin empresa propia) */}
            <Route
              path="/seguridad"
              element={
                <div className="mx-auto max-w-[720px]">
                  <SeguridadDeCuenta />
                </div>
              }
            />
            {/* Direcciones viejas (CV-71: Resumen pasó a Inicio; Solicitudes a Pedidos; Canales y Actividad a Sistema) */}
            <Route path="/resumen" element={<Navigate to="/super/inicio" replace />} />
            <Route path="/metricas" element={<Navigate to="/super/inicio" replace />} />
            <Route path="/solicitudes" element={<Navigate to="/super/pedidos" replace />} />
            <Route path="/canales" element={<Navigate to="/super/sistema?pestana=canales" replace />} />
            <Route path="/actividad" element={<Navigate to="/super/sistema?pestana=actividad" replace />} />
            <Route path="/workspaces/:id" element={<Navigate to="/super/empresas" replace />} />
            <Route path="*" element={<Navigate to="/super/inicio" replace />} />
          </Routes>
          <footer className="mt-10">
            <HalyonFirma />
          </footer>
        </div>
        </main>
      </div>
    </div>
  );
}
