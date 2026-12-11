/**
 * CV-02 y CV-01: partes de la configuración de turnos que salieron de
 * "Configurar turnos" a su lugar en Configuración: la página para sacar turno,
 * la fidelización (secciones propias) y el tipo de negocio (en Empresa).
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { turnosApi } from '@/lib/crm-api';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { Skeleton } from '@/components/ui/skeleton';
import { Bloque } from './piezas';
import { TuPagina } from './turnos-pagina';
import { Fidelizacion } from './turnos-fidelidad';
import { TIPOS } from '@/crm/lib/turnos-tipo';
import { TipoDeNegocio } from './turnos-tipo';

type Datos = Awaited<ReturnType<typeof turnosApi.config>>;

function useConfigTurnos() {
  const [d, setD] = useState<Datos | null>(null);
  useEffect(() => {
    turnosApi
      .config()
      .then(setD)
      .catch((e) => toast.error((e as Error).message));
  }, []);
  return [d, setD] as const;
}

/** Configuración → Tu página: la página pública para sacar turno, anotarse o reservar. */
export function PaginaDeTurnos() {
  const [d, setD] = useConfigTurnos();
  if (!d) return <Skeleton className="h-96 w-full rounded-xl" />;
  const mesas = d.config.tipo === 'gastronomia';
  const clases = d.config.tipo === 'clases';
  if (!d.link) return <p className="text-2sm text-ink-soft">Tu página va a tener su link cuando la empresa tenga un nombre corto. Escribinos y la dejamos lista.</p>;
  return (
    <Bloque
      titulo={mesas ? 'Tu página para reservar' : clases ? 'Tu página para anotarse' : 'Tu página para sacar turno'}
      ayuda={
        mesas
          ? 'Tus clientes eligen el día, la hora y cuántos son, y la reserva te entra sola. Ponela en tu Instagram, en Google y pasala por WhatsApp.'
          : clases
            ? 'Tus clientes eligen la clase y el día, ven los lugares que quedan y se anotan solos. Ponela en tu Instagram, en Google y pasala por WhatsApp.'
            : 'Tus clientes eligen el servicio, el día y la hora, y el turno te entra solo. Ponela en tu Instagram, en Google y pasala por WhatsApp.'
      }
    >
      <TuPagina d={d} alCambiar={setD} servicios={d.servicios} />
    </Bloque>
  );
}

/** Configuración → Fidelización: la tarjeta de sellos o puntos y las gift cards. */
export function FidelizacionSeccion() {
  return (
    <Bloque titulo="Fidelización" ayuda="Para que vuelvan: una tarjeta que suma con cada visita y gift cards para regalar. Los clientes que más vienen se ven en el menú, en Fidelización.">
      <Fidelizacion />
    </Bloque>
  );
}

/**
 * CV-01: el tipo de negocio, en Empresa. Queda fijo después de elegirlo; los
 * otros tipos aparecen apagados, con "Pedilo".
 */
export function TipoDeNegocioEmpresa() {
  const { hasAppointments } = useWorkspaceFeatures();
  const { workspace, refresh } = useWorkspace();
  const [d, setD] = useState<Datos | null>(null);
  useEffect(() => {
    if (!hasAppointments) return;
    turnosApi
      .config()
      .then(setD)
      .catch(() => setD(null));
  }, [hasAppointments]);
  if (!hasAppointments || !d) return null;
  const tipo = d.config.tipo;
  return (
    <Bloque titulo="Tipo de negocio" ayuda="Tu sección, tu página pública y el agente están armados para este tipo de negocio. Para sumar otro, pedilo.">
      <TipoDeNegocio
        tipo={tipo}
        elegido={d.tipo_elegido ?? true}
        puedeCambiar={!!d.puede_cambiar_tipo}
        empresa={workspace?.commercial_name || workspace?.name || 'mi negocio'}
        onCambio={async (nuevo) => {
          try {
            setD(await turnosApi.guardarConfig({ tipo: nuevo }));
            toast.success(`Listo: ${TIPOS[nuevo].titulo.toLowerCase()}`);
            refresh();
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      />
    </Bloque>
  );
}
