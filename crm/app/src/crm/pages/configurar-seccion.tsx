/**
 * Configurar una sección desde adentro de ella (FB-G11): las etapas del
 * embudo, de los proyectos (o propiedades) y los servicios y horarios de
 * turnos ya no están en Configuración, sino en un ⚙️ de cada sección. Solo
 * dueños y administradores; el resto vuelve a la sección.
 */
import { useEffect } from 'react';
import { ArrowLeft, Settings2 } from '@/components/iconos';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { useTextos } from '@/crm/lib/rubro';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { Button } from '@/components/ui/button';
import { Turnos } from './ajustes/turnos';
import { EmbudoTab } from './settings/embudo-tab';
import { EmbudoOpciones } from './settings/embudo-opciones';
import { EntradaAlEmbudo } from './settings/embudo-entrada';
import { ProjectsTab } from './settings/proyectos-tab';
import { tituloDePagina } from '@/lib/marca';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { TurnosPage } from './turnos/page';

type Seccion = 'embudo' | 'proyectos' | 'turnos';

/** Etapas, y debajo las opciones y los datos (V5, Bloque 11) y si las consultas entran solas (CV-175). */
function EmbudoCompleto() {
  return (
    <div className="flex flex-col gap-12">
      <EmbudoTab />
      <EmbudoOpciones />
      <EntradaAlEmbudo />
    </div>
  );
}

export function ConfigurarSeccion({ seccion }: { seccion: Seccion }) {
  const { role, loading } = useWorkspace();
  const features = useWorkspaceFeatures();
  const t = useTextos();
  // Turnos, Clases o Reservas, según el tipo de negocio (T1, Bloque 12)
  const { tipo, textos: deTurnos } = useTipoNegocio();
  const datos = {
    embudo: {
      titulo: `Configurar ${t.embudo.toLowerCase()}`,
      volver: t.embudo,
      // CV-88: una sola explicación corta; el resto está en cada parte
      ayuda: `Por dónde pasa cada ${t.oportunidad}, de la primera charla al cierre. Los cambios se guardan solos.`,
      Componente: EmbudoCompleto,
      activa: features.hasSales,
    },
    proyectos: {
      titulo: `Configurar ${t.proyectos.toLowerCase()}`,
      volver: t.proyectos,
      // I2: dice lo que hay (las etapas y lo que se prepara en cada una), sin prometer "tipos"
      ayuda: `Las etapas de cada ${t.proyecto} y lo que pasa en cada una. Los cambios se guardan solos.`,
      Componente: ProjectsTab,
      activa: features.hasSales,
    },
    turnos: {
      titulo: `Configurar ${deTurnos.varios}`,
      volver: deTurnos.seccion,
      ayuda:
        // CV-02: en pestañas (horarios, lo que se atiende y reglas); la página y la fidelización tienen su sección en Configuración
        tipo === 'gastronomia'
          ? 'En qué horarios se reserva (con feriados y vacaciones), tus mesas y las reglas de las reservas.'
          : tipo === 'clases'
            ? 'En qué horarios atendés (con feriados y vacaciones), tus clases con su cupo, quién las da y las reglas para anotarse.'
            : 'En qué horarios atendés (con feriados y vacaciones), qué servicios das, quiénes atienden, las reglas y los recordatorios.',
      Componente: Turnos,
      activa: features.hasAppointments,
    },
  }[seccion];

  useEffect(() => {
    document.title = tituloDePagina(`${datos.titulo}`);
  }, [datos.titulo]);

  // Mientras carga todavía no se sabe el rol: no se redirige antes de tiempo
  if (loading || !role) return null;
  if (!(role === 'owner' || role === 'admin') || !datos.activa) return <Navigate to={`/crm/${seccion}`} replace />;
  const { Componente } = datos;
  // Maxi (11/10): la de Turnos, en una ventana encima de la agenda (con el estilo de las ventanas nuevas)
  if (seccion === 'turnos') return <VentanaConfigTurnos titulo={datos.titulo} ayuda={datos.ayuda} />;
  return (
    <div className="container-fluid flex max-w-[960px] flex-col gap-5 pt-6 pb-12 lg:pt-8">
      <Link to={`/crm/${seccion}`} className="inline-flex items-center gap-1 self-start text-2sm font-medium text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> {datos.volver}
      </Link>
      <div>
        <h1 className="sr-only">{datos.titulo}</h1>
        <p className="mt-1 max-w-prose text-2sm text-ink-soft">{datos.ayuda}</p>
      </div>
      <Componente />
    </div>
  );
}

/**
 * La configuración de Turnos en una ventana grande, con la agenda de fondo. La
 * dirección sigue siendo /crm/turnos/configurar (los links de la ayuda, de
 * Configuración y de "Cargar servicios" llegan acá). Al cerrar, vuelve a donde
 * estaba (o a Turnos, si entró directo).
 */
function VentanaConfigTurnos({ titulo, ayuda }: { titulo: string; ayuda: string }) {
  const navigate = useNavigate();
  const cerrar = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/crm/turnos', { replace: true });
  };
  return (
    <>
      <TurnosPage />
      <Dialog open onOpenChange={(v) => !v && cerrar()}>
        <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl" data-ventana-config-turnos>
          <header className="flex items-center gap-2 border-b border-line-soft px-5 py-3.5 pe-12">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-paper-2 text-ink-soft">
              <Settings2 className="size-4" />
            </span>
            <DialogTitle className="text-base font-semibold">{titulo}</DialogTitle>
            <DialogDescription className="sr-only">{ayuda}</DialogDescription>
          </header>
          <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5 max-sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            <p className="max-w-prose text-2sm text-ink-soft">{ayuda}</p>
            <Turnos />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Botón ⚙️ para el encabezado de la sección (solo dueños y administradores).
 * conTexto (Turnos, Bloque 15): dice "Configurar" para que se encuentre.
 */
export function BotonConfigurar({ seccion, conTexto = false, soloIcono = false }: { seccion: Seccion; conTexto?: boolean; soloIcono?: boolean }) {
  const { role } = useWorkspace();
  if (!(role === 'owner' || role === 'admin')) return null;
  // 06/10: en el celular estaba escondido; ahí va el ícono solo, al lado del botón principal
  if (soloIcono) {
    return (
      <Button variant="outline" size="icon" asChild>
        <Link to={`/crm/${seccion}/configurar`} aria-label="Configurar" title="Configurar" data-configurar-seccion>
          <Settings2 className="size-4" />
        </Link>
      </Button>
    );
  }
  if (conTexto) {
    return (
      <Button variant="outline" asChild className="ms-2">
        <Link to={`/crm/${seccion}/configurar`} data-configurar-seccion>
          <Settings2 className="size-4" /> Configurar
        </Link>
      </Button>
    );
  }
  // U2: el ícono solo no se entendía; en la compu también lleva el texto
  return (
    <Button variant="ghost" asChild>
      <Link to={`/crm/${seccion}/configurar`} data-configurar-seccion>
        <Settings2 className="size-4" /> Configurar
      </Link>
    </Button>
  );
}
