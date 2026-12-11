import { useEffect } from 'react';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { ShoppingBag,
  BookOpen,
  Bot,
  Building2,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FlaskConical,
  Globe,
  LifeBuoy,
  LayoutGrid,
  MessagesSquare,
  Plug,
  Stamp,
  User,
  Users,
  type LucideIcon,
} from '@/components/iconos';
import { Navigate, useSearchParams } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useGuia } from '@/crm/layout/components/user-menu';
import { Automatizaciones } from './automatizaciones';
import { TuMenu } from './menu';
import { VerComo } from './ver-como';
import { Canales } from './canales';
import { Conexiones } from './conexiones';
import { Cuenta } from './cuenta';
import { Empresa } from './empresa';
import { EquipoYPermisos } from './equipo-y-permisos';
import { LaboratorioPipo } from './laboratorio-pipo';
import { InstalarApp } from './notificaciones';
import { AyudaTickets } from './ayuda-tickets';
import { FidelizacionSeccion, PaginaDeTurnos } from './turnos-secciones';
import { PaginaDePropiedades } from './propiedades-pagina';
import { esInmobiliaria } from '@/crm/lib/rubro';
import { idDeSeccion, LINK_PLAN, redireccionRoles } from './secciones';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { MARCA, tituloDePagina } from '@/lib/marca';
import { subirArriba } from '@/lib/subir-arriba';

interface Seccion {
  id: string;
  nombre: string;
  ayuda: string;
  icon: LucideIcon;
  /** Solo dueños y administradores. */
  gestion?: boolean;
  cuando?: (f: ReturnType<typeof useWorkspaceFeatures>) => boolean;
  /** Solo para la plantilla Inmobiliaria (la página de propiedades). */
  soloInmobiliaria?: boolean;
  /** CV-223: solo el dueño de Halyon Team o de su empresa de pruebas. */
  soloVerComo?: boolean;
  Componente: () => React.ReactElement;
}

/**
 * Configuración (Bloque 3 de la etapa 4, FB-G1 a FB-G11): Mi cuenta ·
 * Empresa · Equipo y permisos (CF1) · Canales · Automatizaciones · Laboratorio
 * de Pipo (Bloque 16) · Conexiones. Las
 * respuestas rápidas se manejan desde Chats, y las etapas del embudo, los
 * proyectos y los turnos, desde el ⚙️ de cada sección.
 */
const SECCIONES: Seccion[] = [
  { id: 'cuenta', nombre: 'Mi cuenta', ayuda: 'Tu nombre, tu contraseña, tus avisos y tu plan', icon: User, Componente: Cuenta },
  // CV-223: la empresa de pruebas de Halyon (cualquier rubro, función y plan)
  { id: 'ver-como', nombre: 'Ver como', ayuda: 'Revisá cualquier rubro y función en tu empresa de pruebas', icon: Eye, soloVerComo: true, Componente: VerComo },
  { id: 'empresa', nombre: 'Empresa', ayuda: 'Datos, logo y horarios', icon: Building2, gestion: true, Componente: Empresa },
  // CV-219 (12/10 noche): qué secciones van en el menú y en la barra del celular
  { id: 'menu', nombre: 'Tu menú', ayuda: 'Qué secciones ves y cuáles van abajo en el celular', icon: LayoutGrid, gestion: true, Componente: TuMenu },
  // CF1: Equipo y Roles juntos, en dos pestañas
  { id: 'equipo', nombre: 'Equipo y permisos', ayuda: 'Quiénes usan el CRM y qué ve cada rol', icon: Users, gestion: true, Componente: EquipoYPermisos },
  { id: 'canales', nombre: 'Canales', ayuda: 'WhatsApp, Instagram y Facebook', icon: MessagesSquare, gestion: true, Componente: Canales },
  { id: 'automatizaciones', nombre: 'Automatizaciones', ayuda: 'Prender o apagar la IA y el agente', icon: Bot, gestion: true, Componente: Automatizaciones },
  // P4 (Bloque 16): practicar, para todos; afinar el agente, solo dueños y administradores (adentro)
  { id: 'laboratorio', nombre: 'Laboratorio de Pipo', ayuda: 'Practicar charlas y probar el agente', icon: FlaskConical, Componente: LaboratorioPipo },
  { id: 'conexiones', nombre: 'Conexiones', ayuda: 'Google Calendar y la casilla de mail', icon: Plug, gestion: true, Componente: Conexiones },
  // T1 (Bloque 15): la configuración de turnos, a la vista también desde acá (lleva a ⚙️ de la sección)
  { id: 'turnos', nombre: 'Turnos', ayuda: 'Horarios, feriados, lo que ofrecés y las reglas', icon: CalendarClock, gestion: true, cuando: (f) => f.hasAppointments, Componente: () => <Navigate to="/crm/turnos/configurar" replace /> },
  // CV-02: la página pública y la fidelización, cada una en su lugar
  { id: 'pagina', nombre: 'Tu página', ayuda: 'El link de tu página: foto, textos y qué se muestra', icon: Globe, gestion: true, cuando: (f) => f.hasAppointments, Componente: PaginaDeTurnos },
  // Propiedades (04/10): una inmobiliaria tiene su catálogo público en vez de la página de turnos
  { id: 'pagina', nombre: 'Tu página', ayuda: 'Tu catálogo de propiedades: foto, textos y contactos', icon: Globe, gestion: true, soloInmobiliaria: true, Componente: PaginaDePropiedades },
  // CV-200 (12/10): la tienda web de quien usa Pedidos (portada, textos, contactos; los destacados, en Productos)
  { id: 'tienda', nombre: 'Tu tienda', ayuda: 'Tu tienda online: portada, textos, WhatsApp y redes', icon: ShoppingBag, gestion: true, cuando: (f) => !!f.pedidos && !f.propiedades, Componente: PaginaDePropiedades },
  // CV-157 (11/10): instalar la app a la vista (antes estaba al final de Notificaciones)
  { id: 'instalar', nombre: `Instalar ${MARCA.nombreCorto}`, ayuda: 'Con su ícono en el celular o la compu', icon: Download, Componente: InstalarApp },
  // CV-171: tickets de ayuda (el mail sigue abajo)
  { id: 'ayuda', nombre: 'Ayuda', ayuda: 'Pedí ayuda y mirá en qué está', icon: LifeBuoy, Componente: AyudaTickets },
  { id: 'fidelizacion', nombre: 'Fidelización', ayuda: 'Tarjeta de sellos o puntos y gift cards', icon: Stamp, gestion: true, cuando: (f) => f.hasAppointments || !!f.pedidos, Componente: FidelizacionSeccion },
];

/** Lo que salió de Configuración y ahora vive dentro de su sección. */
const MUDADAS: Record<string, string> = {
  respuestas: '/crm/chats?respuestas=1',
  plantillas: '/crm/chats?respuestas=1',
  embudo: '/crm/embudo/configurar',
  pipeline: '/crm/embudo/configurar',
  proyectos: '/crm/proyectos/configurar',
  turnos: '/crm/turnos/configurar',
  'turnos-servicios': '/crm/turnos/configurar',
  'turnos-eventos': '/crm/turnos/configurar',
  servicios: '/crm/turnos/configurar',
  'reservas-online': '/crm/turnos/configurar',
};

export function AjustesPage() {
  const { role, workspace } = useWorkspace();
  const inmo = esInmobiliaria(workspace);
  const features = useWorkspaceFeatures();
  const [params, setParams] = useSearchParams();
  const guia = useGuia();
  const gestion = role === 'owner' || role === 'admin';
  const { textos: deTurnos } = useTipoNegocio();
  // Turnos, Clases o Reservas, según el tipo de negocio
  const visibles = SECCIONES.filter((s) => (!s.gestion || gestion) && (!s.cuando || s.cuando(features)) && (!s.soloInmobiliaria || inmo) && (!s.soloVerComo || !!workspace?.ver_como) && !(s.id === 'pagina' && !s.soloInmobiliaria && inmo)).map((s) => (s.id === 'turnos' ? { ...s, nombre: deTurnos.seccion, icon: deTurnos.icono } : s));
  const pedida = params.get('seccion') ?? params.get('tab');
  const idPedido = idDeSeccion(pedida);
  const actual = visibles.find((s) => s.id === idPedido) ?? null;
  const enCompu =
    typeof window !== 'undefined' &&
    window.matchMedia('(min-width: 1024px)').matches;
  const mostrada = actual ?? (enCompu ? visibles[0] : null);

  useEffect(() => {
    document.title = tituloDePagina(`${mostrada ? `${mostrada.nombre} · ` : ''}Configuración`);
  }, [mostrada]);

  function ir(id: string | null) {
    const p = new URLSearchParams(params);
    p.delete('tab');
    p.delete('pestana');
    if (id) p.set('seccion', id);
    else p.delete('seccion');
    setParams(p, { replace: !!actual && !!id });
    subirArriba();
  }

  if (pedida && MUDADAS[pedida]) return <Navigate to={MUDADAS[pedida]} replace />;
  // 10/10: el plan pasó de Empresa a Mi cuenta (los mails ya mandados llevan el link viejo)
  if (idPedido === 'empresa' && params.get('pestana') === 'plan') return <Navigate to={LINK_PLAN} replace />;
  // CF1: la dirección vieja de Roles lleva a Equipo y permisos → Roles y permisos
  const aRoles = redireccionRoles(pedida);
  if (aRoles) return <Navigate to={aRoles} replace />;

  return (
    // 08/10 (Maxi): Tu plan va más ancha (las tarjetas de los planes no entran en 1080)
    <div className={cn('container-fluid flex flex-col gap-6 pt-6 pb-6 lg:flex-row lg:gap-10 lg:pt-10', mostrada?.id === 'cuenta' && params.get('pestana') === 'plan' ? 'max-w-[1320px]' : 'max-w-[1080px]')}>
      <nav
        aria-label="Secciones de configuración"
        className={cn(
          'lg:w-60 lg:shrink-0',
          mostrada && !actual ? '' : actual ? 'hidden lg:block' : '',
        )}
      >
        {/* 10/10 (Maxi): "Configuración" a la vista y más grande que el título de cada sección (20 px) */}
        <h1 className="mb-4 px-1 font-titulo text-[1.75rem] leading-tight font-bold tracking-[-0.02em] lg:px-3.5">
          Configuración
        </h1>
        <ul className="flex flex-col overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado lg:gap-0.5 lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent lg:shadow-none">
          {visibles.map((s) => {
            const Icono = s.icon;
            const activa = mostrada?.id === s.id;
            return (
              <li
                key={s.id}
                className="border-b border-borde-suave last:border-0 lg:border-0"
              >
                <button
                  type="button"
                  onClick={() => ir(s.id)}
                  aria-current={activa ? 'page' : undefined}
                  className={cn(
                    // CV-110 (Manus): renglones de 40; lo elegido, en gris (en píldora, como el resto: tanda 2)
                    'flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors duration-(--dur-toque) lg:h-10 lg:rounded-full lg:px-3.5 lg:py-0',
                    activa
                      ? 'lg:bg-caja-2 lg:text-tinta'
                      : 'hover:bg-caja lg:text-tinta-2 lg:hover:text-tinta',
                  )}
                >
                  <Icono className={cn('size-[18px] shrink-0', activa ? 'text-tinta' : 'text-tinta-3')} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span
                      className={cn(
                        'text-base lg:text-[15px]',
                        activa && 'font-medium',
                      )}
                    >
                      {s.nombre}
                    </span>
                    <span className="truncate text-2xs text-ink-soft lg:hidden">
                      {s.ayuda}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-ink-faint lg:hidden" />
                </button>
              </li>
            );
          })}
        </ul>
        {/* CV-58: la guía de la sección que está mirando */}
        <a href={guia} target="_blank" rel="noopener noreferrer" className="mt-6 flex items-center gap-2 px-2.5 text-2sm font-medium text-ink-soft hover:text-ink" data-link-guia>
          <BookOpen className="size-4" /> Ayuda y guías
        </a>
      </nav>

      {mostrada && (
        <main className={cn('min-w-0 flex-1', !actual && 'hidden lg:block')}>
          <button
            type="button"
            onClick={() => ir(null)}
            className="mb-3 inline-flex items-center gap-1 text-2sm font-medium text-ink-soft hover:text-ink lg:hidden"
          >
            <ChevronLeft className="size-4" /> Configuración
          </button>
          <h2 className="mb-5 text-xl leading-tight font-semibold tracking-[-0.02em]">
            {mostrada.nombre}
          </h2>
          <mostrada.Componente />
        </main>
      )}
    </div>
  );
}
