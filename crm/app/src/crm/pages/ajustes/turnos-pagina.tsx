import { Segmentado } from '@/components/halyon/pestanas';
import { useEffect, useRef, useState } from 'react';
import { Portada, TITULO_POR_TIPO } from '@/calendar/portada';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { Copy, ExternalLink, ImagePlus, Palette, Trash2 } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  registroApi,
  turnosApi,
  urlApi,
  type PaginaTurnos,
  type ServicioTurno,
} from '@/lib/crm-api';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { pastilla } from './estilos';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { DOMINIO_PAGINAS, PAGINAS_CON_SUBDOMINIO } from '@/lib/pagina-propia';

type Datos = Awaited<ReturnType<typeof turnosApi.config>>;

/** Achica la foto en el navegador (1600 px, JPG) para que la página cargue rápido. */
export async function achicar(archivo: File): Promise<string> {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new Error('No se pudo leer la imagen'));
      i.src = url;
    });
    const escala = Math.min(1, 1600 / img.width);
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(img.width * escala);
    lienzo.height = Math.round(img.height * escala);
    lienzo.getContext('2d')!.drawImage(img, 0, 0, lienzo.width, lienzo.height);
    for (const calidad of [0.82, 0.7, 0.6]) {
      const dato = lienzo.toDataURL('image/jpeg', calidad);
      if (dato.length < 1_100_000) return dato;
    }
    throw new Error('La foto es muy pesada. Probá con otra.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** CV-68: cambiar la dirección de la página. La vieja sigue llevando a la nueva. */
export function CambiarDireccion({
  actual,
  dominio,
  onCambio,
  guardar = turnosApi.cambiarDireccion,
}: {
  actual: string;
  dominio: string;
  onCambio: () => void;
  /** Propiedades guarda por su ruta; Turnos, por la suya */
  guardar?: (direccion: string) => Promise<{ link: string }>;
}) {
  const [abierto, setAbierto] = useState(false);
  const [valor, setValor] = useState(actual);
  const [estado, setEstado] = useState<{ libre: boolean; error: string | null } | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    if (!abierto || !valor || valor === actual) return setEstado(null);
    const t = setTimeout(() => {
      registroApi
        .direccion({ direccion: valor })
        .then((r) => setEstado({ libre: r.libre, error: r.error }))
        .catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [valor, abierto, actual]);
  if (!abierto)
    return (
      <button type="button" onClick={() => setAbierto(true)} className="self-start text-2sm text-ink underline decoration-line-strong underline-offset-2" data-cambiar-direccion>
        Cambiar la dirección
      </button>
    );
  return (
    <div className="flex flex-col gap-2 border-t border-line-soft pt-3" data-editar-direccion>
      <div className="flex items-center gap-1.5">
        <Input value={valor} onChange={(e) => setValor(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 50))} className="min-w-0 flex-1 font-mono" aria-label="Dirección nueva" />
        {PAGINAS_CON_SUBDOMINIO && <span className="shrink-0 font-mono text-2sm text-ink-soft">.{dominio}</span>}
      </div>
      {estado && <span className={cn('text-2xs', estado.libre ? 'text-verde' : 'text-rojo')}>{estado.libre ? 'Está libre' : (estado.error ?? 'No está disponible')}</span>}
      <p className="text-2xs text-ink-soft">La dirección de ahora sigue andando y lleva a la nueva: los links y QR que ya compartiste no se rompen.</p>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={guardando || !valor || valor === actual || estado?.libre === false}
          onClick={async () => {
            setGuardando(true);
            try {
              const r = await guardar(valor);
              toast.success(`Tu página ahora es ${r.link.replace(/^https?:\/\//, '')}`);
              setAbierto(false);
              onCambio();
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setGuardando(false);
            }
          }}
        >
          {guardando ? 'Guardando…' : 'Guardar la dirección'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => (setAbierto(false), setValor(actual))}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

export function Enlace({ titulo, link }: { titulo: string; link: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-2xs text-ink-soft">{titulo}</span>
      <div className="flex flex-wrap items-center gap-2">
        <code data-link-visible className="min-w-0 flex-1 basis-52 rounded-md bg-paper-2 px-3 py-2 font-mono text-2sm break-all select-all">
          {link}
        </code>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            navigator.clipboard
              .writeText(link)
              .then(() => toast.success('Link copiado'))
          }
        >
          <Copy /> Copiar
        </Button>
        <Button variant="ghost" size="sm" asChild>
          <a href={link} target="_blank" rel="noopener noreferrer">
            <ExternalLink /> Ver
          </a>
        </Button>
      </div>
    </div>
  );
}

/**
 * Vista previa en vivo (P23): el mismo encabezado que ve el cliente, con lo
 * que se está escribiendo (antes de guardar) y los primeros servicios.
 */
function VistaPrevia({
  p,
  servicios,
  slug,
}: {
  p: PaginaTurnos;
  servicios: ServicioTurno[];
  slug: string;
}) {
  const { workspace } = useWorkspace();
  const { tipo } = useTipoNegocio();
  const destacados = [...servicios].sort(
    (a, b) =>
      Number(p.destacados.includes(b.slug ?? '')) -
      Number(p.destacados.includes(a.slug ?? '')),
  );
  return (
    <div className="mx-auto w-full max-w-[320px] overflow-hidden rounded-[28px] border-[6px] border-ink/85 bg-paper shadow-pop">
      <div className="max-h-[560px] overflow-y-auto pb-4 [scrollbar-width:thin]">
        <Portada
          chica
          tipo={tipo}
          e={{
            nombre:
              workspace?.commercial_name || workspace?.name || 'Tu negocio',
            slug,
            logo_url: workspace?.logo_url ?? null,
            color: workspace?.brand_color ?? null,
          }}
          pagina={{
            titulo: p.titulo || null,
            bienvenida: p.bienvenida || null,
            direccion: p.direccion || null,
            whatsapp: p.whatsapp.replace(/\D/g, '') || null,
            instagram: p.instagram.replace(/^@/, '') || null,
            horarios: null,
            portada: p.portada
              ? `/api/public/turnos/${slug}/portada?v=${p.portada_version ?? 1}`
              : null,
          }}
        />
        <div className="mt-4 flex flex-col gap-2 px-5">
          <p className="text-sm font-semibold">Qué necesitás</p>
          {destacados.slice(0, 3).map((s) => (
            <div
              key={s.id}
              className="rounded-xl border border-line-soft bg-sheet px-3 py-2.5"
            >
              <p className="flex items-center gap-2 text-sm font-medium">
                {s.name}
                {p.destacados.includes(s.slug ?? '') && (
                  <span className="rounded-full bg-paper-2 px-2 py-0.5 text-2xs font-semibold text-ink-soft">
                    Más pedido
                  </span>
                )}
              </p>
              {p.mostrar_precios && s.price != null && (
                <p className="text-2xs text-ink-soft tabular-nums">
                  {monto(s.price)}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Tu página para sacar turno: dirección, portada, textos, datos y destacados. */
export function TuPagina({
  d,
  alCambiar,
  servicios,
}: {
  d: Datos;
  alCambiar: (x: Datos) => void;
  servicios: ServicioTurno[];
}) {
  const inicial = {
    ...d.pagina,
    bienvenida: d.pagina.bienvenida || d.config.mensaje || '',
  };
  const [p, setP] = useState<PaginaTurnos>(inicial);
  const { tipo } = useTipoNegocio();
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const archivo = useRef<HTMLInputElement>(null);
  const online = servicios.filter((s) => s.active && s.reserva_online);
  const cambio = (
    [
      'titulo',
      'bienvenida',
      'direccion',
      'whatsapp',
      'instagram',
      'telefono',
      'mail',
      'mostrar_precios',
      'mostrar_horarios',
      'destacados',
      'carta',
    ] as const
  ).some((k) => JSON.stringify(p[k]) !== JSON.stringify(inicial[k]));

  async function guardar() {
    setGuardando(true);
    try {
      const x = await turnosApi.guardarPagina({
        titulo: p.titulo.trim(),
        bienvenida: p.bienvenida.trim(),
        direccion: p.direccion.trim(),
        whatsapp: p.whatsapp.trim(),
        instagram: p.instagram.trim(),
        telefono: (p.telefono ?? '').trim(),
        mail: (p.mail ?? '').trim(),
        mostrar_precios: p.mostrar_precios,
        mostrar_horarios: p.mostrar_horarios,
        destacados: p.destacados,
        ...(tipo === 'gastronomia' ? { carta: (p.carta ?? '').trim() } : {}),
      });
      alCambiar(x);
      setP({
        ...x.pagina,
        bienvenida: x.pagina.bienvenida || x.config.mensaje || '',
      });
      toast.success('Tu página quedó guardada');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  async function portada(nueva: File | null) {
    setSubiendo(true);
    try {
      const x = await turnosApi.guardarPortada(
        nueva ? await achicar(nueva) : null,
      );
      alCambiar(x);
      setP((v) => ({
        ...v,
        portada: x.pagina.portada,
        portada_version: x.pagina.portada_version,
      }));
      toast.success(nueva ? 'Portada lista' : 'Sacaste la portada');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSubiendo(false);
      if (archivo.current) archivo.current.value = '';
    }
  }

  const slug = d.link?.split('/').pop() ?? '';
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-col gap-3">
          {/* CV-63: una sola dirección (la propia del negocio si está; si no, la de la app) */}
          {(d.link_propio || d.link) && (
            <Enlace
              titulo="Tu dirección (para Instagram y WhatsApp)"
              link={(d.link_propio || d.link)!}
            />
          )}
          {slug && (
            <CambiarDireccion
              actual={slug}
              dominio={d.link_propio ? new URL(d.link_propio).hostname.split('.').slice(1).join('.') : DOMINIO_PAGINAS}
              onCambio={() => turnosApi.config().then(alCambiar).catch(() => {})}
            />
          )}
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-2sm font-medium">Foto de portada</span>
          <div className="relative h-32 overflow-hidden rounded-xl border border-line-soft bg-paper-2 sm:h-40">
            {p.portada ? (
              <img
                src={urlApi(
                  `/api/public/turnos/${slug}/portada?v=${p.portada_version ?? 1}`,
                )}
                alt="Portada"
                className="size-full object-cover"
              />
            ) : (
              <span className="flex size-full items-center justify-center px-6 text-center text-2sm text-ink-soft">
                Sin foto: se usa el color de tu marca. Una foto del local o de
                tu trabajo queda mejor.
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <input
              ref={archivo}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) =>
                e.target.files?.[0] && portada(e.target.files[0])
              }
            />
            <Button
              variant="outline"
              size="sm"
              disabled={subiendo}
              onClick={() => archivo.current?.click()}
            >
              <ImagePlus /> {p.portada ? 'Cambiar foto' : 'Subir foto'}
            </Button>
            {p.portada && (
              <Button
                variant="ghost"
                size="sm"
                disabled={subiendo}
                onClick={() => portada(null)}
              >
                <Trash2 /> Sacar
              </Button>
            )}
          </div>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-2sm font-medium">Título</span>
          <Input
            value={p.titulo}
            maxLength={80}
            onChange={(e) => setP({ ...p, titulo: e.target.value })}
            placeholder={TITULO_POR_TIPO[tipo]}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-2sm font-medium">Bienvenida</span>
          <Textarea
            rows={3}
            value={p.bienvenida}
            maxLength={600}
            onChange={(e) => setP({ ...p, bienvenida: e.target.value })}
            placeholder={
              tipo === 'gastronomia'
                ? 'Ej.: ¡Hola! Elegí el día, el horario y para cuántos son. Guardamos la mesa 15 minutos.'
                : tipo === 'clases'
                  ? 'Ej.: ¡Hola! Elegí la clase y el horario. Si no podés venir, liberá tu lugar para otra persona.'
                  : 'Ej.: ¡Hola! Elegí el servicio y el horario. Si llegás más de 15 minutos tarde, perdés el turno.'
            }
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-2sm font-medium">Dirección</span>
            <Input
              value={p.direccion}
              maxLength={160}
              onChange={(e) => setP({ ...p, direccion: e.target.value })}
              placeholder="Ej.: Pinto 520, Tandil"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">
              WhatsApp para consultas
            </span>
            <Input
              value={p.whatsapp}
              maxLength={40}
              inputMode="tel"
              onChange={(e) => setP({ ...p, whatsapp: e.target.value })}
              placeholder="Ej.: 54 9 249 412 3456"
            />
          </label>
          {/* 10/10 (Maxi): restaurantes, la carta en la página (un link: PDF, Instagram o su web) */}
          {tipo === 'gastronomia' && (
            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="text-2sm font-medium">
                Link a tu carta <span className="font-normal text-ink-soft">(un PDF, tu Instagram o tu web)</span>
              </span>
              <Input value={p.carta ?? ''} maxLength={400} inputMode="url" onChange={(e) => setP({ ...p, carta: e.target.value })} placeholder="https://…" data-carta-pagina />
            </label>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Instagram</span>
            <Input
              value={p.instagram}
              maxLength={60}
              onChange={(e) => setP({ ...p, instagram: e.target.value })}
              placeholder="@tunegocio"
            />
          </label>
          {/* CL1: "Escribinos" usa el WhatsApp conectado; si no hay, este teléfono o este mail */}
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">
              Teléfono de contacto <span className="font-normal text-ink-soft">(si no hay WhatsApp)</span>
            </span>
            <Input value={p.telefono ?? ''} maxLength={40} inputMode="tel" onChange={(e) => setP({ ...p, telefono: e.target.value })} placeholder="Ej.: 249 442 1234" data-telefono-pagina />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">
              Mail de contacto <span className="font-normal text-ink-soft">(si no hay WhatsApp ni teléfono)</span>
            </span>
            <Input value={p.mail ?? ''} maxLength={200} type="email" onChange={(e) => setP({ ...p, mail: e.target.value })} placeholder="hola@tunegocio.com" data-mail-pagina />
          </label>
        </div>

        {online.length > 1 && (
          <div className="flex flex-col gap-2">
            <span className="text-2sm font-medium">{tipo === 'clases' ? 'Clases destacadas' : 'Servicios destacados'}</span>
            <span className="-mt-1 text-2xs text-ink-soft">
              Van primero, con la etiqueta “Más pedido”.
            </span>
            <div className="flex flex-wrap gap-2">
              {online.map((s) => {
                const on = p.destacados.includes(s.slug ?? '');
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() =>
                      setP({
                        ...p,
                        destacados: on
                          ? p.destacados.filter((x) => x !== s.slug)
                          : [...p.destacados, s.slug ?? ''],
                      })
                    }
                    className={pastilla(on)}
                  >
                    {s.foto_url && <img src={s.foto_url} alt="" className="-ms-1.5 size-5 rounded-full object-cover" />}
                    {s.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 10/10: "Lo más pedido" de la página: cuántos se muestran (los destacados primero) */}
        {online.length > 1 && (
          <div className="flex flex-col gap-2" data-vidriera-cantidad>
            <span className="text-2sm font-medium">Cuántos mostrar en “{tipo === 'clases' ? 'Nuestras clases' : 'Lo más pedido'}”</span>
            <span className="-mt-1 text-2xs text-ink-soft">
              En la compu, al costado de la reserva, en tarjetas con su foto.{' '}
              {online.some((s) => !s.foto_url) && (
                <>
                  Las fotos se cargan en{' '}
                  <Link to="/crm/turnos/configurar?pestana=servicios" className="font-medium text-ink underline underline-offset-2">
                    {tipo === 'clases' ? 'cada clase' : 'cada servicio'}
                  </Link>
                  .
                </>
              )}
            </span>
            <Segmentado
              etiqueta="Cuántos mostrar"
              opciones={[0, 2, 3, 4, 6, 8].filter((n) => n <= Math.max(2, online.length) || n === 0).map((n) => ({ id: String(n), nombre: n === 0 ? 'Ninguno' : String(n) }))}
              actual={String(Math.min(p.vidriera ?? 4, Math.max(2, online.length)))}
              onCambio={(v) => setP({ ...p, vidriera: Number(v) })}
            />
          </div>
        )}

        <label className="flex items-center justify-between gap-3 text-sm">
          Mostrar los precios
          <Switch
            checked={p.mostrar_precios}
            onCheckedChange={(v) => setP({ ...p, mostrar_precios: v })}
          />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          Mostrar los horarios de atención
          <Switch
            checked={p.mostrar_horarios}
            onCheckedChange={(v) => setP({ ...p, mostrar_horarios: v })}
          />
        </label>

        <p className="flex items-start gap-2 rounded-md bg-paper-2 px-3 py-2.5 text-2sm text-ink-soft">
          <Palette className="mt-0.5 size-4 shrink-0" />
          <span>
            El logo y el color de la página salen de{' '}
            <Link
              to="/crm/ajustes?seccion=empresa"
              className="font-medium text-ink underline underline-offset-2"
            >
              Configuración → Empresa
            </Link>
            . Los horarios, de{' '}
            {/* A25: el link va directo (antes decía "más abajo" y no estaban ahí) */}
            <Link to="/crm/ajustes?seccion=empresa&pestana=horarios" className="font-medium text-ink underline underline-offset-2">
              Configuración → Empresa → Horarios
            </Link>
            .
          </span>
        </p>

        <Button
          className="self-start"
          disabled={!cambio || guardando}
          onClick={guardar}
        >
          {guardando
            ? 'Guardando…'
            : cambio
              ? 'Guardar mi página'
              : 'Página guardada'}
        </Button>
      </div>

      {/* Vista previa: al costado en la compu, desplegable en el celular */}
      <aside className="hidden xl:sticky xl:top-[calc(var(--carteles-arriba,0px)+1.5rem)] xl:block">
        <p className="mb-2 text-center text-2xs font-medium text-ink-soft">
          Así la ven tus clientes
        </p>
        <VistaPrevia p={p} servicios={online} slug={slug} />
      </aside>
      <details className="xl:hidden">
        <summary className="cursor-pointer text-2sm font-medium text-ink">
          Ver cómo queda
        </summary>
        <div className="mt-3">
          <VistaPrevia p={p} servicios={online} slug={slug} />
        </div>
      </details>
    </div>
  );
}
