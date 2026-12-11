import { Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ScreenLoader } from '@/components/screen-loader';
import { LoginPage } from '@/auth/login-page';
import { AccountBlockedPage } from '@/auth/account-blocked-page';
import { CompletarRegistroPage } from '@/auth/completar-registro-page';
import { CrearContrasenaPage } from '@/auth/crear-contrasena-page';
import { VerificarDispositivoPage } from '@/auth/verificar-dispositivo-page';
import { PrivacidadPage, TerminosPage } from '@/auth/legales-page';
import { RegistroPage } from '@/auth/registro-page';
import { useAuth } from '@/lib/auth-context';
import { onAuthBlocked, propiedadesPublicasApi, type AuthBlockCode } from '@/lib/crm-api';
import { aDondeVaEnElSubdominio, negocioDelDominio } from '@/lib/pagina-propia';
import { lazyConReintento as lazy, useActualizacionSilenciosa } from '@/lib/version';

const LazyCrmModule = lazy(() => import('@/crm'));
const LazyBookingPage = lazy(() =>
  import('@/calendar/pages/booking-page').then((m) => ({ default: m.BookingPage }))
);
const LazyTurnoPage = lazy(() =>
  import('@/calendar/pages/turno-page').then((m) => ({ default: m.TurnoPublicoPage }))
);
const LazySharedProjectPage = lazy(() =>
  import('@/calendar/pages/share-project-page').then((m) => ({ default: m.SharedProjectPage }))
);
// Sprint 10 — Super Admin module (solo Maxi)
const LazySuperAdminModule = lazy(() => import('@/super'));
// CV-19: el panel del equipo de soporte (solo Empresas y "Entrar")
const LazyPanelSoporte = lazy(() => import('@/super/soporte'));
// Turnos y reservas (Bloque 12): la reserva de mesa, la tarjeta de fidelidad y la gift card
const LazyTiendaPage = lazy(() => import('@/calendar/pages/tienda-page').then((m) => ({ default: m.TiendaPublicaPage })));
const LazyPedidoPage = lazy(() => import('@/calendar/pages/pedido-page').then((m) => ({ default: m.PedidoPublicoPage })));
const LazyReservaPage = lazy(() => import('@/calendar/pages/reserva-page').then((m) => ({ default: m.ReservaPublicaPage })));
const LazyTarjetaPage = lazy(() => import('@/calendar/pages/tarjeta-page').then((m) => ({ default: m.TarjetaPublicaPage })));
const LazyRegaloPage = lazy(() => import('@/calendar/pages/tarjeta-page').then((m) => ({ default: m.RegaloPublicoPage })));
// Clases fijas (CL1, Bloque 17 bis): el link del alumno para ver sus días, avisar que falta o darse de baja
const LazyFijoPage = lazy(() => import('@/calendar/pages/fijo-page').then((m) => ({ default: m.FijoPublicoPage })));
// Producto público (V1, Bloque 11): el link que se manda desde el chat
const LazyProductoPage = lazy(() => import('@/calendar/pages/producto-page').then((m) => ({ default: m.ProductoPublicoPage })));
// Propiedades (inmobiliaria, 04/10): el catálogo y el aviso de cada propiedad
const LazyCatalogoPage = lazy(() => import('@/propiedades/catalogo-page'));
const LazyAvisoPage = lazy(() => import('@/propiedades/aviso-page'));
// Demos para clientes (05/10): la presentación para arrancar la reunión, a pantalla completa

/**
 * La dirección propia de un negocio (negocio.tudominio.com) muestra la página de
 * su rubro: una inmobiliaria, su catálogo y sus avisos; el resto, la de turnos.
 */
function PaginaDelNegocio({ negocio, turnos }: { negocio: string; turnos: React.ReactNode }) {
  const [tipo, setTipo] = useState<'propiedades' | 'turnos' | 'tienda' | null>(null);
  const [conTienda, setConTienda] = useState(false);
  useEffect(() => {
    propiedadesPublicasApi
      .negocio(negocio)
      .then((r) => {
        setTipo(r.tipo);
        setConTienda(!!r.tienda);
      })
      .catch(() => setTipo('turnos'));
  }, [negocio]);
  if (!tipo) return <ScreenLoader />;
  // CV-176: un negocio de turnos o reservas que además tiene tienda: /tienda la abre y un botón la ofrece
  if (tipo === 'turnos' && conTienda) {
    return (
      <Suspense fallback={<ScreenLoader />}>
        <Routes>
          <Route path="/tienda" element={<LazyTiendaPage slugPropio={negocio} />} />
          <Route path="/pedido/:token" element={<LazyPedidoPage />} />
          <Route
            path="*"
            element={
              <>
                {turnos}
                <a href="/tienda" className="fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-40 inline-flex h-12 items-center gap-2 rounded-full bg-tinta px-5 text-sm font-semibold text-panel shadow-flotante transition-transform active:scale-[0.97]" data-hacer-pedido>
                  Hacer un pedido
                </a>
              </>
            }
          />
        </Routes>
      </Suspense>
    );
  }
  if (tipo === 'turnos') return <>{turnos}</>;
  // CV-170: la tienda o el menú web (y el link para seguir un pedido)
  if (tipo === 'tienda') {
    return (
      <Suspense fallback={<ScreenLoader />}>
        <Routes>
          <Route path="/" element={<LazyTiendaPage slugPropio={negocio} />} />
          <Route path="/pedido/:token" element={<LazyPedidoPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    );
  }
  return (
    <Suspense fallback={<ScreenLoader />}>
      <Routes>
        <Route path="/" element={<LazyCatalogoPage slugPropio={negocio} />} />
        <Route path="/propiedad/:propiedad" element={<LazyAvisoPage slugPropio={negocio} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export function ModulesProvider() {
  useActualizacionSilenciosa();
  const { user, loading, paso } = useAuth();
  const location = useLocation();
  const path = location.pathname;

  // S.1 — Estado global: ¿el backend rechazó la cuenta?
  const [blockCode, setBlockCode] = useState<AuthBlockCode | null>(null);

  useEffect(() => {
    const off = onAuthBlocked((code) => setBlockCode(code));
    return () => { off(); };
  }, []);

  // Si el user se desloguea (o cambia), reseteamos el bloqueo.
  useEffect(() => {
    if (!user) setBlockCode(null);
  }, [user]);

  // Lo que ve el cliente con su link (Bloque 12): su reserva, su tarjeta y su gift card
  const conCarga = (pagina: React.ReactNode) => <Suspense fallback={<ScreenLoader />}>{pagina}</Suspense>;
  const rutasDelCliente = (
    <>
      <Route path="/reserva/:token" element={conCarga(<LazyReservaPage />)} />
      {/* CV-170: el cliente sigue su pedido */}
      <Route path="/pedido/:token" element={conCarga(<LazyPedidoPage />)} />
      <Route path="/tarjeta/:token" element={conCarga(<LazyTarjetaPage />)} />
      <Route path="/regalo/:token" element={conCarga(<LazyRegaloPage />)} />
      <Route path="/fijo/:token" element={conCarga(<LazyFijoPage />)} />
    </>
  );

  // Dirección propia de un negocio (negocio.tudominio.com): solo su página de turnos
  const negocio = negocioDelDominio();
  const alCrm = negocio ? aDondeVaEnElSubdominio(`${path}${window.location.search}`) : null;
  if (alCrm) {
    window.location.replace(alCrm);
    return <ScreenLoader />;
  }
  if (negocio) {
    const pagina = (
      <Suspense fallback={<ScreenLoader />}>
        <LazyBookingPage slugPropio={negocio} />
      </Suspense>
    );
    const turnos = (
      <Routes>
        <Route path="/" element={pagina} />
        <Route
          path="/turno/:token"
          element={
            <Suspense fallback={<ScreenLoader />}>
              <LazyTurnoPage />
            </Suspense>
          }
        />
        {rutasDelCliente}
        <Route path="/:servicio" element={pagina} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
    return <PaginaDelNegocio negocio={negocio} turnos={turnos} />;
  }

  // Mientras Firebase resuelve el estado de sesión mostramos el loader
  if (loading) return <ScreenLoader />;

  // Login nuevo: con la sesión abierta, antes de la app puede faltar crear la
  // contraseña (volvió del link del mail) o el código de dos pasos (dispositivo
  // nuevo). Las páginas públicas (turnos, reservas, tarjetas) no lo piden.
  const publica = ['/terminos', '/privacidad'].includes(path) || /^\/(reservar|turno|reserva|tarjeta|regalo|fijo|producto|p|propiedades)\//.test(path);
  if (user && !publica) {
    if (paso === 'revisando') return <ScreenLoader />;
    if (paso === 'contrasena') return <CrearContrasenaPage />;
    if (paso === 'codigo') return <VerificarDispositivoPage />;
  }

  // Términos y privacidad: públicas (Bloque 8)
  if (path === '/terminos' || path === '/privacidad') {
    return (
      <Routes>
        <Route path="/terminos" element={<TerminosPage />} />
        <Route path="/privacidad" element={<PrivacidadPage />} />
      </Routes>
    );
  }

  // Entró (Google o link del mail) pero no tiene empresa: completa su registro y se la creamos (Bloque 8)
  if (user && blockCode === 'user_not_registered') {
    return <CompletarRegistroPage />;
  }

  // Cuenta bloqueada por el backend (inactiva / empresa suspendida) → pantalla dedicada.
  if (user && blockCode) {
    return <AccountBlockedPage code={blockCode} />;
  }

  // Registro propio: pública (Bloque 8). Con sesión, sigue adentro (si no tiene empresa, completa el registro).
  if (path === '/registro') {
    if (user) return <Navigate to="/crm/hoy" replace />;
    return (
      <Routes>
        <Route path="/registro" element={<RegistroPage />} />
      </Routes>
    );
  }

  // Sacar turno y ver o cancelar un turno: públicas (sin login)
  if (path.startsWith('/reservar/') || path.startsWith('/turno/')) {
    const reservar = (
      <Suspense fallback={<ScreenLoader />}>
        <LazyBookingPage />
      </Suspense>
    );
    return (
      <Routes>
        <Route path="/reservar/:empresa" element={reservar} />
        <Route path="/reservar/:empresa/:servicio" element={reservar} />
        <Route
          path="/turno/:token"
          element={
            <Suspense fallback={<ScreenLoader />}>
              <LazyTurnoPage />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // CV-170: la tienda o el menú web de un negocio, pública
  if (path.startsWith('/tienda/')) {
    return (
      <Suspense fallback={<ScreenLoader />}>
        <Routes>
          <Route path="/tienda/:empresa" element={<LazyTiendaPage />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
    );
  }

  // Propiedades de una inmobiliaria (04/10): el catálogo y cada aviso, públicos
  if (path.startsWith('/propiedades/')) {
    return (
      <Suspense fallback={<ScreenLoader />}>
        <Routes>
          <Route path="/propiedades/:empresa" element={<LazyCatalogoPage />} />
          <Route path="/propiedades/:empresa/:propiedad" element={<LazyAvisoPage />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
    );
  }

  // La reserva, la tarjeta y la gift card del cliente (Bloque 12): públicas
  if (path.startsWith('/reserva/') || path.startsWith('/tarjeta/') || path.startsWith('/regalo/') || path.startsWith('/fijo/') || path.startsWith('/pedido/')) {
    return (
      <Routes>
        {rutasDelCliente}
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // Página pública de un producto (V1, Bloque 11) — sin login
  if (path.startsWith('/producto/')) {
    return (
      <Routes>
        <Route
          path="/producto/:token"
          element={
            <Suspense fallback={<ScreenLoader />}>
              <LazyProductoPage />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // Share link público de proyecto (Maxi 2026-05-21) — sin auth
  if (path.startsWith('/p/')) {
    return (
      <Routes>
        <Route
          path="/p/:token"
          element={
            <Suspense fallback={<ScreenLoader />}>
              <LazySharedProjectPage />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // Login: ruta pública
  if (path === '/login') {
    // Si ya está autenticado, redirigir al dashboard
    if (user) return <Navigate to="/crm/hoy" replace />;
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
      </Routes>
    );
  }

  // Resto de rutas → requieren auth
  if (!user) return <Navigate to="/login" replace />;

  if (path.startsWith('/super')) {
    return (
      <Routes>
        <Route
          path="/super/*"
          element={
            <Suspense fallback={<ScreenLoader />}>
              <LazySuperAdminModule />
            </Suspense>
          }
        />
      </Routes>
    );
  }

  if (path === '/soporte' || path.startsWith('/soporte/')) {
    return (
      <Routes>
        <Route
          path="/soporte/*"
          element={
            <Suspense fallback={<ScreenLoader />}>
              <LazyPanelSoporte />
            </Suspense>
          }
        />
      </Routes>
    );
  }

  if (path.startsWith('/crm')) {
    return (
      <Routes>
        <Route
          path="/crm/*"
          element={
            <Suspense fallback={<ScreenLoader />}>
              <LazyCrmModule />
            </Suspense>
          }
        />
      </Routes>
    );
  }
  if (path.startsWith('/mensajes')) {
    return <Navigate to="/crm/chats" replace />;
  }
  if (path.startsWith('/calendar')) {
    return <Navigate to="/crm/agenda" replace />;
  }
  if (path.startsWith('/ai')) {
    // Módulo /ai eliminado — el asistente vive solo en el FAB del CRM
    return <Navigate to="/crm/hoy" replace />;
  }
  return <Navigate to="/crm/hoy" replace />;
}
