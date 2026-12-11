import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { PieHalyon } from '@/components/brand';
import { Asistente } from '@/crm/components/asistente';
import { dejaLugarAPipo, PipoFlotante } from '@/components/halyon/pipo-flotante';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { VigiaEntrantes } from '@/crm/components/entrantes';
import { AvisosDeLaApp, SinConexion } from '@/crm/components/avisos-app';
import { PrimerIngreso } from '@/crm/components/primer-ingreso';
import { BienvenidaBeta } from '@/crm/components/bienvenida-beta';
import { Recorrido } from '@/crm/components/recorrido';
import { CartelConfirmarMail } from '@/components/halyon/confirmar-mail';
import { useNav } from '@/crm/hooks/use-nav';
import { subirArriba } from '@/lib/subir-arriba';
import { cn } from '@/lib/utils';
import { useYo } from './user-menu';
import { invalidateWorkspaceCache, useWorkspace } from '@/crm/hooks/use-workspace';
import { soporteActivo, superApi } from '@/lib/crm-api';
import { AltaEnPasos } from '@/auth/alta-pasos';
import { BORRADOR_VACIO } from '@/lib/registro';
import { BarraSoporte, ConfirmarSoporte } from './barra-soporte';
import { CartelBorrado } from '@/crm/pages/ajustes/borrar-empresa';
import { BarraArriba, BarraArribaCelular } from './barra-arriba';
import { MobileTabBar } from './mobile-bars';
import { SearchPalette } from './search-palette';
import { Sidebar } from './sidebar';
import { detenerTiempoReal, iniciarTiempoReal } from '@/lib/tiempo-real';

/**
 * Armazón de la app: menú lateral en compu (≥1024 px) y, en celular, barra
 * de arriba + barra de abajo como una app.
 */
export function AppShell() {
  const items = useNav();
  const { workspace, role, permisos, soporteDemo, me } = useWorkspace();
  const yo = useYo();
  // CV-108: la bienvenida a la beta se cierra una vez (la API la marca como vista)
  const [bienvenidaCerrada, setBienvenidaCerrada] = useState(false);
  // CV-109: al terminar el último paso se cierra enseguida (sin esperar a que vuelva la empresa)
  const [primerListo, setPrimerListo] = useState(false);
  const enSoporte = !!soporteActivo();
  const { hasAI } = useWorkspaceFeatures();
  const { pathname } = useLocation();
  // CV-30: el canal de avisos al instante, uno por empresa (se reabre al cambiar de empresa)
  const empresaId = workspace?.id;
  useEffect(() => {
    if (!empresaId) return;
    iniciarTiempoReal();
    return () => detenerTiempoReal();
  }, [empresaId]);
  // 09/10: el Super Admin revisa el onboarding de esta empresa (Super Admin → la empresa → Revisar):
  // las preguntas de Pipo (vista previa), el primer canal y la bienvenida, en orden
  const [revision, setRevision] = useState<'alta' | 'primer' | 'bienvenida' | null>(null);
  const revisar = !!workspace?.revisar_onboarding && enSoporte;
  useEffect(() => {
    if (revisar) setRevision((r) => r ?? 'alta');
  }, [revisar]);
  if (revisar && revision === 'alta') {
    return <AltaEnPasos inicial={{ ...BORRADOR_VACIO, acepta: true, nombre: yo.nombre }} email={me?.email ?? null} diasPrueba={0} beta vistaPrevia={() => setRevision('primer')} />;
  }
  // La primera vez, el dueño elige su primer canal (Halyon en soporte no; en una demo sí, como su dueño).
  // CV-109: es una ventana encima del CRM de verdad (antes, una página aparte)
  const primerIngreso =
    (revisar && revision === 'primer') ||
    (workspace?.primer_ingreso === 'pendiente' && (role === 'owner' || role === 'admin') && (!enSoporte || soporteDemo) && !primerListo);
  const conPipoFlotante = permisos.asistente && hasAI && !primerIngreso;
  return (
    <div
      data-app-shell
      // Tanda 2 (10/10): en la compu el armazón mide justo la pantalla y scrollea el panel blanco
      className={cn('flex min-h-dvh w-full lg:h-dvh lg:overflow-hidden', enSoporte && 'pt-9')}
      style={enSoporte ? ({ '--barra-soporte': '2.25rem' } as React.CSSProperties) : undefined}
    >
      <BarraSoporte />
      {enSoporte && <ConfirmarSoporte />}
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-sheet focus:px-3 focus:py-2 focus:shadow-pop"
      >
        Saltar al contenido
      </a>
      <Sidebar items={items} className="hidden lg:flex" />
      {/* CV-89: con Pipo abierto, en la compu la página se achica y Pipo queda al costado */}
      {/* CV-110: en la compu, el contenido va en un panel blanco redondeado, apoyado sobre el lienzo (Taskify, Microdose) */}
      <div className="flex min-w-0 flex-1 flex-col lg:min-h-0 lg:py-2 lg:pe-2">
        <BarraArribaCelular className="lg:hidden" />
        <main id="contenido" className={cn('flex min-w-0 flex-1 flex-col pb-[calc(var(--barra-abajo)+2rem+env(safe-area-inset-bottom,0px))] lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:rounded-2xl lg:border lg:border-borde-suave lg:bg-panel lg:shadow-panel', conPipoFlotante && dejaLugarAPipo(pathname) ? 'lg:pb-24' : 'lg:pb-0')}>
          <SubirAlCambiar />
          {/* Bot-5: lo que mide este bloque lo descuentan las pantallas de alto completo (Chats, Correo…) */}
          {/* 04/10 (Maxi): la barra de arriba de la compu (empresa, campana y persona) queda fija al scrollear.
              Tanda 2 (10/10): el panel tiene su propio desplazamiento, así la barra queda adentro y las
              esquinas redondas no se pierden (el plan A). CartelesArriba suma su alto. */}
          <BarraArriba className="sticky top-0 z-30 hidden bg-panel/85 backdrop-blur-md backdrop-saturate-150 lg:flex" />
          <CartelesArriba>
            {/* CV-159: la empresa se borra en unos días (el dueño lo puede cancelar) */}
            <CartelBorrado />
            <SinConexion />
            {/* CV-108: quien se registró con mail y contraseña lo confirma acá, con el código */}
            {workspace?.mail_sin_confirmar && !enSoporte && <CartelConfirmarMail email={me?.email ?? null} onListo={invalidateWorkspaceCache} />}
            {/* Como soporte no se reciben avisos (B2): no se ofrece prenderlos. En una demo sí (Halyon es su dueño) */}
            {(!enSoporte || soporteDemo) && <AvisosDeLaApp />}
          </CartelesArriba>
          <Outlet />
          <Pie />
        </main>
      </div>
      <MobileTabBar items={items} className="lg:hidden" />
      <SearchPalette />
      {/* Lo que entra en Turnos, Clases o Reservas avisa solo, sin recargar (T11) */}
      <VigiaEntrantes />
      {/* El dueño puede sacarle el asistente a un rol (P49) */}
      {permisos.asistente && <Asistente />}
      {/* Pipo flotando abajo a la derecha, en la compu (como en la landing) */}
      {conPipoFlotante && <PipoFlotante />}
      {/* CV-138: la primera vez, un recorrido corto por el menú (se puede saltar) */}
      {!primerIngreso && !enSoporte && me?.email && <Recorrido persona={me.email} />}
      {primerIngreso && <PrimerIngreso vistaPrevia={revision === 'primer'} alTerminar={() => (revision === 'primer' ? setRevision('bienvenida') : setPrimerListo(true))} />}
      {/* CV-108: la primera vez que el dueño entra con todo listo, en la beta (una sola vez por persona) */}
      {workspace?.bienvenida_beta && role === 'owner' && !enSoporte && !bienvenidaCerrada && !primerIngreso && <BienvenidaBeta onCerrada={() => setBienvenidaCerrada(true)} />}
      {revision === 'bienvenida' && (
        <BienvenidaBeta
          vistaPrevia
          onCerrada={() => {
            setRevision(null);
            if (workspace?.id) void superApi.revisionOnboardingLista(workspace.id).then(invalidateWorkspaceCache).catch(() => {});
          }}
        />
      )}
    </div>
  );
}

/**
 * Tanda 2 (10/10): en la compu scrollea el panel (no la ventana). Al cambiar de
 * pantalla vuelve arriba, como cuando scrolleaba la ventana.
 */
function SubirAlCambiar() {
  const { pathname } = useLocation();
  useEffect(() => {
    subirArriba();
  }, [pathname]);
  return null;
}

/**
 * Bot-5: los carteles de arriba (sin conexión, avisos apagados) empujan el
 * contenido. Las pantallas que miden justo la pantalla (Chats, Correo, Turnos,
 * Embudo, Proyectos, Agenda) descuentan su alto con --carteles-arriba; si no,
 * el pie (el cuadro para escribir) quedaba tapado unos 40 px.
 */
function CartelesArriba({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const raiz = document.documentElement;
    // La barra de arriba de la compu va aparte (fija) pero también se descuenta
    const barra = document.querySelector<HTMLElement>('[data-barra-arriba-compu]');
    const medir = () => raiz.style.setProperty('--carteles-arriba', `${el.offsetHeight + (barra?.offsetHeight ?? 0)}px`);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    if (barra) ro.observe(barra);
    return () => {
      ro.disconnect();
      raiz.style.removeProperty('--carteles-arriba');
    };
  }, []);
  return <div ref={ref}>{children}</div>;
}

/**
 * 06/10 (Maxi): "Desarrollado por Halyon Team · Hecho en Argentina" va solo al
 * pie de Configuración, con poco espacio arriba. En el resto de las pantallas
 * del CRM no va (el login y las páginas públicas del negocio siguen con la firma).
 */
function Pie() {
  const { pathname } = useLocation();
  if (pathname.replace(/\/$/, '') !== '/crm/ajustes') return null;
  // En la compu deja lugar a la derecha para Pipo flotante
  return <PieHalyon className="container-fluid pt-2 pb-6 sm:justify-start lg:px-8" />;
}
