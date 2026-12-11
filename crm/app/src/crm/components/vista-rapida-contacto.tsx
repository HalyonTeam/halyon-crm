/**
 * "Ver rápido" de un contacto (CT1, Bloque 14): sus datos, lo que tiene
 * abierto y lo que viene, en un panel al costado (en el celular, una hoja
 * desde abajo), sin salir de la lista. Desde acá se puede editar rápido (si el
 * rol puede) o ir a la ficha completa.
 */
import { TEXTOS } from '@/crm/lib/textos';
import { useEffect, useState } from 'react';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { etapasDe } from '@/crm/lib/embudo';
import { mayuscula, useTextos } from '@/crm/lib/rubro';
import { Avatar } from '@/crm/layout/components/user-menu';
import { AtSign, Building2, CalendarDays, CheckSquare, ExternalLink, Globe, Instagram, MapPin, MessagesSquare, Pencil, Phone, Store } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { contactsApi, type ApiContact, type ApiFichaContacto } from '@/lib/crm-api';
import { cuando, diaRelativo, linkInstagram, linkWeb, linkWhatsapp, telefono } from '@/lib/formato';
import { useEsCompu } from '@/lib/pantalla';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { EtapaChip } from '@/components/halyon/embudo';
import { Dato } from '@/components/halyon/piezas';

export function VistaRapidaContacto({
  contactoId,
  onCerrar,
  onEditar,
  version = 0,
}: {
  contactoId: string | null;
  onCerrar: () => void;
  /** Si el rol puede editar: abre "Editar rápido" con los datos cargados. */
  onEditar?: (c: ApiContact) => void;
  /** Cambia cuando se guardó algo, para volver a cargar. */
  version?: number;
}) {
  const esCompu = useEsCompu();
  const t = useTextos();
  const { workspace, accesos } = useWorkspace();
  const etapas = etapasDe(workspace);
  const [ficha, setFicha] = useState<ApiFichaContacto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!contactoId) return;
    let vigente = true;
    setError(null);
    contactsApi
      .ficha(contactoId)
      .then((f) => vigente && setFicha(f))
      .catch((e) => vigente && setError((e as Error).message));
    return () => {
      vigente = false;
    };
  }, [contactoId, version]);

  useEffect(() => {
    if (!contactoId) setFicha(null);
  }, [contactoId]);

  const c = ficha?.contact.id === contactoId ? ficha.contact : null;
  const abiertas = c ? ficha!.leads.filter((l) => !l.cerrada_at) : [];
  const pendientes = c ? ficha!.tasks.filter((x) => x.status !== 'hecho') : [];
  const proxima = c
    ? ficha!.reuniones.filter((r) => r.estado === 'agendada' && new Date(r.inicio).getTime() >= Date.now()).sort((a, b) => a.inicio.localeCompare(b.inicio))[0]
    : null;

  return (
    <Sheet open={!!contactoId} onOpenChange={(v) => !v && onCerrar()}>
      <SheetContent
        side={esCompu ? 'right' : 'bottom'}
        className={cn('gap-0 overflow-y-auto p-0', esCompu ? 'w-full sm:max-w-md' : 'max-h-[88dvh] rounded-t-2xl border-line-soft pb-[env(safe-area-inset-bottom)]')}
        onOpenAutoFocus={(e) => e.preventDefault()}
        data-vista-rapida
      >
        {!esCompu && <span aria-hidden="true" className="mx-auto mt-2 block h-1 w-10 shrink-0 rounded-full bg-line-strong" />}
        <SheetTitle className="sr-only">{c ? c.name : `Ver ${t.contacto}`}</SheetTitle>
        <SheetDescription className="sr-only">Vista rápida, sin salir de la lista</SheetDescription>
        {error ? (
          <p className="p-6 text-2sm text-rojo">No pudimos abrirlo: {error}</p>
        ) : !c ? (
          <div className="flex flex-col gap-3 p-6">
            <Skeleton className="size-14 rounded-full" />
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          <div className="flex flex-col">
            <div className="flex items-center gap-3 border-b border-line-soft px-5 pt-5 pb-4 sm:px-6">
              <Avatar nombre={c.name} className="size-12 text-lg" />
              <div className="min-w-0 flex-1 pe-6">
                <p className="truncate text-lg leading-6 font-semibold">{c.name}</p>
                <p className="truncate text-2sm text-ink-soft">{[c.company !== c.name ? c.company : null, c.rubro, c.ciudad].filter(Boolean).join(', ') || `${mayuscula(t.contacto)} desde ${diaRelativo(c.created_at)}`}</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 border-b border-line-soft px-5 py-3 sm:px-6">
              <Button asChild size="sm" data-ir-a-ficha>
                <Link to={`/crm/contactos/${c.id}`}>
                  {TEXTOS.fichaCompleta} <ExternalLink />
                </Link>
              </Button>
              {onEditar && (
                <Button size="sm" variant="outline" onClick={() => onEditar(c)} data-editar-rapido>
                  <Pencil /> Editar
                </Button>
              )}
              {c.phone && accesos.charlas !== 'no' && (
                <Button asChild size="sm" variant="outline">
                  <Link to={`/crm/chats?contacto=${encodeURIComponent(c.phone)}`}>
                    <MessagesSquare /> Escribir
                  </Link>
                </Button>
              )}
            </div>

            <section className="flex flex-col px-5 py-3 sm:px-6" aria-label="Datos">
              <div className="divide-y divide-line-soft">
                {c.phone && <Dato icon={Phone} etiqueta="WhatsApp" href={linkWhatsapp(c.phone)}>{telefono(c.phone)}</Dato>}
                {c.email && <Dato icon={AtSign} etiqueta="Mail" href={`mailto:${c.email}`}>{c.email}</Dato>}
                {c.company && <Dato icon={Building2} etiqueta="Negocio">{c.company}</Dato>}
                {c.rubro && <Dato icon={Store} etiqueta="Rubro">{c.rubro}</Dato>}
                {c.ciudad && <Dato icon={MapPin} etiqueta="Ciudad">{c.ciudad}</Dato>}
                {c.instagram && <Dato icon={Instagram} etiqueta="Instagram" href={linkInstagram(c.instagram)}>@{c.instagram.replace(/^@/, '')}</Dato>}
                {c.website && <Dato icon={Globe} etiqueta="Web" href={linkWeb(c.website)}>{c.website.replace(/^https?:\/\//, '')}</Dato>}
              </div>
              {!c.phone && !c.email && !c.company && <p className="py-2 text-2sm text-ink-soft">Todavía no tiene WhatsApp ni mail cargados.</p>}
              {c.notes && <p className="mt-2 rounded-md bg-paper-2 px-3 py-2 text-2sm whitespace-pre-wrap text-ink-soft">{c.notes}</p>}
            </section>

            {(abiertas.length > 0 || proxima || pendientes.length > 0) && (
              <section className="flex flex-col gap-2.5 border-t border-line-soft px-5 py-4 sm:px-6" aria-label="Lo que tiene abierto">
                {abiertas.slice(0, 3).map((l) => (
                  <div key={l.id} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate text-sm">{l.title}</span>
                    <EtapaChip etapa={l.stage} etapas={etapas} />
                  </div>
                ))}
                {proxima && (
                  <p className="flex items-center gap-2 text-2sm">
                    <CalendarDays className="size-4 shrink-0 text-ink-faint" />
                    <span className="min-w-0 truncate">
                      {mayuscula(t.reunion)} {cuando(proxima.inicio)}
                    </span>
                  </p>
                )}
                {pendientes.length > 0 && (
                  <p className="flex items-center gap-2 text-2sm">
                    <CheckSquare className="size-4 shrink-0 text-ink-faint" />
                    {pendientes.length === 1 ? `Una tarea pendiente: ${pendientes[0]!.title}` : `${pendientes.length} tareas pendientes`}
                  </p>
                )}
              </section>
            )}
            <p className="border-t border-line-soft px-5 py-3 text-2xs text-ink-soft sm:px-6">
              {mayuscula(t.contacto)} desde {diaRelativo(c.created_at)}
            </p>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
