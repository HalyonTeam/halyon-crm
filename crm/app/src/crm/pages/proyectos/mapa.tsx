/**
 * Mapa de la propiedad (P27): Google Maps con la dirección, y botones para
 * abrirlo, copiar la ubicación o mandarla por WhatsApp.
 */
import { useWorkspace } from '@/crm/hooks/use-workspace';
import {
  linkMapa,
  lugarDePropiedad,
  mapaEmbebido,
  textoUbicacion,
} from '@/crm/lib/mapas';
import { Copy, ExternalLink, MapPin, MessageCircle } from '@/components/iconos';
import { toast } from 'sonner';
import type { ApiProject } from '@/lib/crm-api';
import { Button } from '@/components/ui/button';

/** Lugar de la propiedad para Google Maps (con la ciudad de la empresa si falta). */
export function useLugar(p: ApiProject | null | undefined) {
  const { workspace } = useWorkspace();
  const d = (p?.rubro_data ?? {}) as { direccion?: string; localidad?: string };
  return lugarDePropiedad(d, workspace?.negocio?.ciudad);
}

export function MapaPropiedad({ p }: { p: ApiProject }) {
  const lugar = useLugar(p);
  const direccion =
    (p.rubro_data as { direccion?: string } | undefined)?.direccion ?? '';
  if (!lugar)
    return (
      <p className="flex items-center gap-2 rounded-md bg-paper-2 px-3 py-2.5 text-2sm text-ink-soft">
        <MapPin className="size-4 shrink-0" /> Cargá la dirección y aparece el
        mapa para mandarle la ubicación a los clientes.
      </p>
    );
  const texto = textoUbicacion({ nombre: p.name, direccion, lugar });
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-xl border border-line-soft bg-paper-2">
        <iframe
          title={`Mapa: ${lugar}`}
          src={mapaEmbebido(lugar)}
          className="aspect-[16/10] w-full"
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Button asChild size="sm" variant="outline">
          <a href={linkMapa(lugar)} target="_blank" rel="noopener noreferrer">
            <ExternalLink /> Abrir en Google Maps
          </a>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            navigator.clipboard
              .writeText(texto)
              .then(() => toast.success('Ubicación copiada'))
              .catch(() => toast.error('No se pudo copiar'))
          }
        >
          <Copy /> Copiar ubicación
        </Button>
        <Button asChild size="sm" variant="ghost">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(texto)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle /> Mandar por WhatsApp
          </a>
        </Button>
      </div>
    </div>
  );
}
