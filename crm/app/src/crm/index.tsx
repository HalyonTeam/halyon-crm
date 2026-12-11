import { Suspense } from 'react';
import { Lock } from '@/components/iconos';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { useTextos } from '@/crm/lib/rubro';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { Vacio } from '@/components/halyon/piezas';
import type { SeccionAcceso } from '@/lib/crm-api';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { lazyConReintento as lazy } from '@/lib/version';
import { DefaultLayout } from './layout';
import { HoyPage } from './pages/hoy/page';
import { esGestion } from '@/crm/config/nav';

// Hoy entra con la app; el resto se baja recién cuando se abre (la primera
// carga en el celular pesa mucho menos).
const CorreoPage = lazy(() =>
  import('./pages/correo/page').then((m) => ({ default: m.CorreoPage })),
);
const ConversacionesPage = lazy(() =>
  import('./pages/conversaciones/page').then((m) => ({
    default: m.ConversacionesPage,
  })),
);
const EmbudoPage = lazy(() =>
  import('./pages/embudo/page').then((m) => ({ default: m.EmbudoPage })),
);
const ContactsPage = lazy(() => import('./pages/contacts/page'));
const ContactDetailPage = lazy(() =>
  import('./pages/contacts/detail-page').then((m) => ({
    default: m.ContactDetailPage,
  })),
);
const AgendaPage = lazy(() =>
  import('./pages/agenda/page').then((m) => ({ default: m.AgendaPage })),
);
const TareasPage = lazy(() =>
  import('./pages/tareas/page').then((m) => ({ default: m.TareasPage })),
);
const CocinaPage = lazy(() =>
  import('./pages/pedidos/cocina').then((m) => ({ default: m.CocinaPage })),
);
// CV-192 (12/10): el POS, con su entrada en el menú
const PosPage = lazy(() =>
  import('./pages/pos/page').then((m) => ({ default: m.PosPage })),
);
const PedidosPage = lazy(() =>
  import('./pages/pedidos/page').then((m) => ({ default: m.PedidosPage })),
);
const ProyectosPage = lazy(() =>
  import('./pages/proyectos/page').then((m) => ({ default: m.ProyectosPage })),
);
const ReportesPage = lazy(() =>
  import('./pages/reportes/page').then((m) => ({ default: m.ReportesPage })),
);
const TurnosPage = lazy(() =>
  import('./pages/turnos/page').then((m) => ({ default: m.TurnosPage })),
);
// Turnos y reservas (Bloque 12): la tarjeta de fidelidad y las gift cards
const FidelidadPage = lazy(() => import('./pages/turnos/fidelidad-page').then((m) => ({ default: m.FidelidadPage })));
const ProductosPage = lazy(() =>
  import('./pages/productos/page').then((m) => ({ default: m.ProductosPage })),
);
const Muestrario = lazy(() => import('./pages/dev/muestrario').then((m) => ({ default: m.Muestrario })));
const ConfigurarSeccion = lazy(() => import('./pages/configurar-seccion').then((m) => ({ default: m.ConfigurarSeccion })));
const AjustesPage = lazy(() =>
  import('./pages/ajustes/page').then((m) => ({ default: m.AjustesPage })),
);

function Cargando() {
  return (
    <div
      className="container-fluid flex flex-col gap-4 py-6 lg:py-10"
      aria-label="Cargando"
    >
      <Skeleton className="h-8 w-48 rounded-lg" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

const con = (pagina: React.ReactNode, seccion?: SeccionAcceso) => (
  <Suspense fallback={<Cargando />}>{seccion ? <ConAcceso seccion={seccion}>{pagina}</ConAcceso> : pagina}</Suspense>
);

/**
 * Si el rol no ve esta sección (FB-G4), un aviso claro en vez de la pantalla
 * vacía (la API igual la bloquea). Pasa si alguien entra por un link directo.
 */
function ConAcceso({ seccion, children }: { seccion: SeccionAcceso; children: React.ReactNode }) {
  const { accesos, workspace } = useWorkspace();
  const t = useTextos();
  const { textos: tipo } = useTipoNegocio();
  // Hasta saber el rol no se abre la sección (así no pide datos que después rebota)
  const f = useWorkspaceFeatures();
  if (!workspace) return <Cargando />;
  // 10/10: una empresa sin turnos que entra por un link a Turnos va a Hoy. Antes la pantalla pedía
  // datos que la API rebotaba, y cada error dejaba un aviso escondido acumulado (8 por visita).
  // CV-186: Fidelización cuelga de Turnos, pero un comercio con Pedidos también la usa (en el POS)
  if (seccion === 'turnos' && !f.hasAppointments && !(f.pedidos && window.location.pathname.startsWith('/crm/turnos/fidelidad'))) return <Navigate to="/crm/hoy" replace />;
  if (accesos[seccion] !== 'no') return <>{children}</>;
  const nombre = { charlas: 'Chats y Correo', contactos: t.contactos, embudo: t.embudo, proyectos: t.proyectos, agenda: 'Agenda', tareas: 'Tareas', turnos: tipo.seccion }[seccion];
  return (
    <div className="container-fluid py-10">
      <Vacio icon={Lock} titulo={`Tu rol no tiene acceso a ${nombre}`} texto="Si lo necesitás para tu trabajo, pedíselo a quien administra el CRM." />
    </div>
  );
}

/** CV-06: en un negocio que solo da turnos, Agenda es la semana de Turnos. */
function AgendaOSemana() {
  const f = useWorkspaceFeatures();
  const { workspace } = useWorkspace();
  const { search } = useLocation();
  if (!workspace) return <Cargando />;
  if (f.hasAppointments && !f.hasSales) return <Navigate to={`/crm/turnos/semana${search}`} replace />;
  return <>{con(<AgendaPage />, 'agenda')}</>;
}

/** Redirige una ruta vieja a la nueva conservando los parámetros. */
function Mover({ to }: { to: string }) {
  const { search } = useLocation();
  return <Navigate to={`${to}${search}`} replace />;
}

/** Pantallas que son solo de dueños y administradores (como en el menú): si alguien entra por el link, se le explica. */
function SoloGestion({ titulo, texto, children }: { titulo: string; texto: string; children: React.ReactNode }) {
  const { role, workspace } = useWorkspace();
  if (!workspace) return <Cargando />;
  if (esGestion(role)) return <>{children}</>;
  return (
    <div className="container-fluid py-10" data-solo-gestion>
      <Vacio icon={Lock} titulo={titulo} texto={texto} />
    </div>
  );
}

export default function CrmModule() {
  return (
    <Routes>
      <Route element={<DefaultLayout />}>
        <Route index element={<Navigate to="hoy" replace />} />
        <Route path="hoy" element={<HoyPage />} />
        {import.meta.env.DEV && <Route path="piezas" element={con(<Muestrario />)} />}
        <Route path="chats" element={con(<ConversacionesPage />, 'charlas')} />
        <Route path="correo" element={con(<CorreoPage />, 'charlas')} />
        <Route path="embudo" element={con(<EmbudoPage />, 'embudo')} />
        <Route path="embudo/configurar" element={con(<ConfigurarSeccion seccion="embudo" />)} />
        <Route path="contactos" element={con(<ContactsPage />, 'contactos')} />
        <Route
          path="contactos/:contactId"
          element={con(<ContactDetailPage />, 'contactos')}
        />
        <Route path="agenda" element={<AgendaOSemana />} />
        <Route path="turnos/semana" element={con(<AgendaPage enTurnos />, 'turnos')} />
        <Route path="tareas" element={con(<TareasPage />, 'tareas')} />
        <Route path="pedidos" element={con(<PedidosPage />, 'proyectos')} />
        <Route path="pedidos/cocina" element={con(<CocinaPage />, 'proyectos')} />
        <Route path="cocina" element={con(<CocinaPage />, 'proyectos')} />
        <Route path="pos" element={con(<PosPage />, 'proyectos')} />
        <Route path="proyectos" element={con(<ProyectosPage />, 'proyectos')} />
        <Route path="proyectos/configurar" element={con(<ConfigurarSeccion seccion="proyectos" />)} />
        <Route path="reportes" element={con(<ReportesPage />)} />
        <Route path="turnos" element={con(<TurnosPage />, 'turnos')} />
        <Route path="turnos/configurar" element={con(<ConfigurarSeccion seccion="turnos" />)} />
        <Route path="turnos/fidelidad" element={con(<FidelidadPage />, 'turnos')} />
        {/* La pantalla vieja de Reservas la reemplazó el salón (Bloque 12): las reservas de mesa están en Turnos */}
        <Route path="reservas" element={<Mover to="/crm/turnos" />} />
        <Route path="productos" element={con(<SoloGestion titulo="El catálogo lo carga quien administra el CRM" texto="Vos podés mandar los productos desde cualquier chat, con el botón del cubo."><ProductosPage /></SoloGestion>)} />
        <Route path="ajustes" element={con(<AjustesPage />)} />

        {/* Rutas viejas */}
        <Route path="dashboard" element={<Mover to="/crm/hoy" />} />
        <Route path="mensajes" element={<Mover to="/crm/chats" />} />
        <Route path="conversaciones" element={<Mover to="/crm/chats" />} />
        <Route path="pipeline" element={<Mover to="/crm/embudo" />} />
        <Route
          path="pipeline/analisis"
          element={<Mover to="/crm/reportes" />}
        />
        <Route path="contacts" element={<Mover to="/crm/contactos" />} />
        <Route path="calendario" element={<Mover to="/crm/agenda" />} />
        <Route path="projects" element={<Mover to="/crm/proyectos" />} />
        <Route path="settings" element={<Mover to="/crm/ajustes" />} />
        <Route
          path="perfil"
          element={<Navigate to="/crm/ajustes?seccion=cuenta" replace />}
        />
        <Route path="*" element={<Navigate to="/crm/hoy" replace />} />
      </Route>
    </Routes>
  );
}
