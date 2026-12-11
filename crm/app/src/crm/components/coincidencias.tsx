/**
 * Inmobiliaria: el cruce entre consultas y propiedades. En la ficha de una
 * consulta, las propiedades que le pueden servir; en la de una propiedad,
 * quiénes buscan algo así. Cada una dice por qué (zona, ambientes, precio).
 */
import { textoUbicacion } from '@/crm/lib/mapas';
import { sufijoDelPeriodo } from '@/crm/lib/precio-propiedad';
import { Check, MapPin, MessageCircle } from '@/components/iconos';
import { Link } from 'react-router-dom';
import type { ConsultaInteresada, PropiedadQueSirve } from '@/lib/crm-api';
import { linkWhatsapp, monto } from '@/lib/formato';
import { Button } from '@/components/ui/button';
import { CopiarLink } from '@/components/halyon/link-visible';

function Razones({ razones, avisos }: { razones: string[]; avisos: string[] }) {
  if (!razones.length && !avisos.length) return null;
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-2xs">
      {razones.map((r) => (
        <span key={r} className="inline-flex items-center gap-1 text-verde">
          <Check className="size-3" aria-hidden="true" />
          {r}
        </span>
      ))}
      {avisos.map((a) => (
        <span key={a} className="text-ambar">
          {a}
        </span>
      ))}
    </p>
  );
}

export function PropiedadesQueSirven({
  lista,
  telefono,
  nombre,
}: {
  lista: PropiedadQueSirve[];
  /** Del cliente, para mandarle el link por WhatsApp. */
  telefono?: string | null;
  nombre?: string | null;
}) {
  if (!lista.length)
    return (
      <p className="text-2sm text-ink-soft">
        Ninguna propiedad en cartera coincide todavía. Cuando cargues una que le
        sirva, aparece acá.
      </p>
    );
  return (
    <ul className="flex flex-col divide-y divide-line-soft border-y border-line-soft">
      {lista.map((p) => {
        const url = p.link ? `${window.location.origin}${p.link}` : null;
        const wa = url
          ? linkWhatsapp(
              telefono,
              `Hola${nombre ? ` ${nombre.split(' ')[0]}` : ''}, te paso una propiedad que te puede interesar: ${url}`,
            )
          : null;
        return (
          <li key={p.id} className="flex flex-col gap-1 py-2.5">
            <div className="flex items-start justify-between gap-2">
              <Link
                to={`/crm/proyectos?proyecto=${p.id}`}
                className="min-w-0 text-sm font-medium hover:underline"
              >
                {p.nombre}
              </Link>
              {p.precio != null && (
                <span className="shrink-0 text-2sm tabular-nums">
                  {monto(p.precio, p.moneda)}
                  {p.periodo && <span className="text-ink-soft"> {sufijoDelPeriodo(p.periodo)}</span>}
                </span>
              )}
            </div>
            <p className="truncate text-2xs text-ink-soft">
              {[p.direccion, p.etapa].filter(Boolean).join(' · ')}
            </p>
            <Razones razones={p.razones} avisos={p.avisos} />
            {url && (
              <div className="mt-1 flex flex-wrap gap-1.5">
                {wa && (
                  <Button asChild size="sm" variant="outline">
                    <a href={wa} target="_blank" rel="noopener noreferrer">
                      <MessageCircle /> Mandársela
                    </a>
                  </Button>
                )}
                <CopiarLink link={url} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function QuienesLaBuscan({
  lista,
  ubicacion,
}: {
  lista: ConsultaInteresada[];
  /** Si la propiedad tiene dirección: botón para mandarle la ubicación (P27). */
  ubicacion?: { nombre: string; direccion: string; lugar: string } | null;
}) {
  if (!lista.length)
    return (
      <p className="text-2sm text-ink-soft">
        Por ahora ninguna consulta abierta busca algo así.
      </p>
    );
  return (
    <ul className="flex flex-col divide-y divide-line-soft border-y border-line-soft">
      {lista.map((c) => (
        <li key={c.id} className="flex flex-col gap-1 py-2.5">
          <Link
            to={`/crm/embudo?oportunidad=${c.id}`}
            className="text-sm font-medium hover:underline"
          >
            {c.titulo}
          </Link>
          <Razones razones={c.razones} avisos={c.avisos} />
          {ubicacion && c.telefono && (
            <Button
              asChild
              size="sm"
              variant="outline"
              className="mt-1 self-start"
            >
              <Link
                to={`/crm/chats?contacto=${encodeURIComponent(c.telefono)}&texto=${encodeURIComponent(
                  textoUbicacion({ ...ubicacion, saludo: c.contacto }),
                )}`}
              >
                <MapPin /> Mandarle la ubicación
              </Link>
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
