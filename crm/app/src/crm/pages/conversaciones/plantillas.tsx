import { useEffect, useMemo, useState } from 'react';
import { useCanales } from '@/crm/hooks/use-canales';
import { Avatar } from '@/crm/layout/components/user-menu';
import { ArrowLeft, FileText, Search } from '@/components/iconos';
import {
  contactsApi,
  conversacionesApi,
  type ApiContact,
  type Conversacion,
  type Plantilla,
} from '@/lib/crm-api';
import { telefono as formatoTelefono } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Vacio } from '@/components/halyon/piezas';

export interface PlantillaElegida {
  nombre: string;
  idioma: string;
  parametros: string[];
  texto: string;
}

// Una por WhatsApp: cada número tiene sus plantillas aprobadas
const cache = new Map<string, { plantillas: Plantilla[]; conectado: boolean }>();

function usePlantillas(abierto: boolean, cuenta: string | null = null) {
  const guardado = cache.get(cuenta ?? '');
  const [estado, setEstado] = useState<{
    cargando: boolean;
    plantillas: Plantilla[];
    conectado: boolean;
    error: string | null;
  }>({
    cargando: !guardado,
    plantillas: guardado?.plantillas ?? [],
    conectado: guardado?.conectado ?? true,
    error: null,
  });
  useEffect(() => {
    if (!abierto) return;
    conversacionesApi
      .plantillas(cuenta)
      .then((r) => {
        cache.set(cuenta ?? '', { plantillas: r.plantillas, conectado: r.conectado });
        setEstado({
          cargando: false,
          plantillas: r.plantillas,
          conectado: r.conectado,
          error: null,
        });
      })
      .catch((e: Error) =>
        setEstado((s) => ({ ...s, cargando: false, error: e.message })),
      );
  }, [abierto, cuenta]);
  return estado;
}

const CATEGORIA: Record<string, string> = {
  MARKETING: 'Promoción',
  UTILITY: 'Aviso',
  AUTHENTICATION: 'Código',
};

function nombreLindo(n: string) {
  const t = n.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function rellenar(texto: string, params: string[]) {
  return texto.replace(
    /\{\{\s*(\d+)\s*\}\}/g,
    (_, n) => params[Number(n) - 1] || '…',
  );
}

/** Texto de la plantilla con los lugares a completar marcados. */
function ConHuecos({ texto }: { texto: string }) {
  const partes = texto.split(/(\{\{\s*\d+\s*\}\})/g);
  return (
    <>
      {partes.map((p, i) =>
        /^\{\{/.test(p) ? (
          <span key={i} className="rounded bg-paper-3 px-1 text-ink">
            dato {p.replace(/\D/g, '')}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

/** Lista de plantillas aprobadas + completar sus datos. */
function Selector({
  nombreContacto,
  onElegir,
  enviando,
  cuenta = null,
}: {
  nombreContacto: string;
  onElegir: (p: PlantillaElegida) => void;
  enviando: boolean;
  /** De qué WhatsApp (clave de la charla o id de la cuenta); sin cuenta, el principal. */
  cuenta?: string | null;
}) {
  const { cargando, plantillas, conectado, error } = usePlantillas(true, cuenta);
  const [elegida, setElegida] = useState<Plantilla | null>(null);
  const [params, setParams] = useState<string[]>([]);

  useEffect(() => {
    if (elegida)
      setParams(
        Array.from({ length: elegida.parametros }, (_, i) =>
          i === 0 ? (nombreContacto.split(' ')[0] ?? '') : '',
        ),
      );
  }, [elegida, nombreContacto]);

  if (cargando) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }
  if (error)
    return (
      <Vacio
        compacto
        titulo="No pudimos traer las plantillas"
        texto="Probá de nuevo en un rato."
      />
    );
  if (!conectado)
    return (
      <Vacio
        compacto
        titulo="WhatsApp no está conectado"
        texto="Conectá el número en Configuración para poder escribir."
      />
    );
  if (!plantillas.length) {
    return (
      <Vacio
        compacto
        icon={FileText}
        titulo="Todavía no hay plantillas aprobadas"
        texto="WhatsApp solo deja escribir primero (o después de 24 h sin respuesta) con un mensaje aprobado. Las plantillas se piden desde Configuración y WhatsApp las aprueba en minutos o en un día. Pedíselo a quien administra el CRM."
      />
    );
  }

  if (elegida) {
    const listo = params.every((p) => p.trim());
    return (
      <div className="flex flex-col gap-4">
        <button
          type="button"
          onClick={() => setElegida(null)}
          className="inline-flex items-center gap-1.5 self-start text-2sm text-ink-soft hover:text-ink"
        >
          <ArrowLeft className="size-4" /> Otras plantillas
        </button>
        <div className="rounded-2xl rounded-tr-md bg-[color-mix(in_oklab,var(--violet-ink)_11%,var(--sheet))] px-3.5 py-2.5 text-sm whitespace-pre-wrap">
          {rellenar(elegida.texto, params)}
        </div>
        {params.map((p, i) => (
          <label key={i} className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">
              {params.length === 1 ? 'Dato para completar' : `Dato ${i + 1}`}
            </span>
            <Input
              value={p}
              onChange={(e) =>
                setParams((ps) =>
                  ps.map((x, j) => (j === i ? e.target.value : x)),
                )
              }
              placeholder={i === 0 ? 'Ej: el nombre' : ''}
            />
          </label>
        ))}
        <Button
          disabled={!listo || enviando}
          onClick={() =>
            onElegir({
              nombre: elegida.nombre,
              idioma: elegida.idioma,
              parametros: params.map((p) => p.trim()),
              texto: rellenar(elegida.texto, params),
            })
          }
        >
          {enviando ? 'Mandando…' : 'Mandar plantilla'}
        </Button>
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {plantillas.map((p) => (
        <li key={`${p.nombre}-${p.idioma}`}>
          <button
            type="button"
            onClick={() =>
              p.parametros
                ? setElegida(p)
                : onElegir({
                    nombre: p.nombre,
                    idioma: p.idioma,
                    parametros: [],
                    texto: p.texto,
                  })
            }
            disabled={enviando}
            className="flex w-full flex-col gap-1 rounded-xl border border-line-soft px-3.5 py-3 text-left transition-colors hover:border-line-strong hover:bg-paper-2"
          >
            <span className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">
                {nombreLindo(p.nombre)}
              </span>
              <span className="text-2xs text-ink-soft">
                {CATEGORIA[p.categoria] ?? p.categoria}
              </span>
            </span>
            <span className="line-clamp-3 text-2sm text-ink-soft">
              <ConHuecos texto={p.texto} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Diálogo para mandar una plantilla en una charla con la ventana cerrada. */
export function PlantillaDialog({
  open,
  onOpenChange,
  nombreContacto,
  onEnviar,
  cuenta = null,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  nombreContacto: string;
  onEnviar: (p: PlantillaElegida) => Promise<void>;
  /** El WhatsApp de la charla (su clave): las plantillas son de ese número. */
  cuenta?: string | null;
}) {
  const [enviando, setEnviando] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" aria-labelledby={undefined}>
        <DialogTitle className="text-lg font-semibold">
          Mandar una plantilla
        </DialogTitle>
        <DialogDescription className="-mt-1 text-2sm text-ink-soft">
          Pasaron más de 24 horas desde su último mensaje. Cuando responda,
          vuelve a quedar abierta la charla por 24 horas.
        </DialogDescription>
        <div className="mt-4">
          {open && (
            <Selector
              cuenta={cuenta}
              nombreContacto={nombreContacto}
              enviando={enviando}
              onElegir={async (p) => {
                setEnviando(true);
                await onEnviar(p);
                setEnviando(false);
              }}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Charla nueva ─────────────────────────────────────────────────────────────

function normalizar(t: string) {
  const d = t.replace(/[^\d]/g, '');
  if (!d) return '';
  if (t.trim().startsWith('+')) return `+${d}`;
  // Número argentino escrito como se habla: 249 400-0123 o 11 4567 8901
  if (d.length === 10) return `+549${d}`;
  if (d.startsWith('549')) return `+${d}`;
  if (d.startsWith('54')) return `+549${d.slice(2)}`;
  return `+${d}`;
}

export function NuevaCharlaDialog({
  open,
  onOpenChange,
  charlas,
  onAbrir,
  telefonoInicial,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  charlas: Conversacion[];
  onAbrir: (id: string) => void;
  /** Número con el que arranca (desde la ficha de un contacto). */
  telefonoInicial?: string | null;
}) {
  const [contactos, setContactos] = useState<ApiContact[] | null>(null);
  const [q, setQ] = useState('');
  const [destino, setDestino] = useState<{
    telefono: string;
    nombre: string;
    contactId: string | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Desde qué WhatsApp (1.6): si hay más de uno conectado, se elige
  const { deChat } = useCanales();
  const whatsapps = deChat.filter((c) => c.canal === 'whatsapp' && c.estado === 'conectada');
  const [desde, setDesde] = useState<string>('');
  const cuenta = whatsapps.find((c) => c.id === desde) ?? whatsapps[0] ?? null;

  useEffect(() => {
    if (!open) {
      setQ('');
      setDestino(null);
      setError(null);
      setDesde('');
      return;
    }
    contactsApi
      .paraElegir()
      .then(setContactos)
      .catch(() => setContactos([]));
    if (telefonoInicial) setQ(telefonoInicial);
  }, [open, telefonoInicial]);

  const conTelefono = useMemo(
    () => (contactos ?? []).filter((c) => c.phone),
    [contactos],
  );
  const filtrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    const digitos = t.replace(/\D/g, '');
    const lista = t
      ? conTelefono.filter(
          (c) =>
            c.name.toLowerCase().includes(t) ||
            c.company?.toLowerCase().includes(t) ||
            (digitos.length >= 3 &&
              c.phone!.replace(/\D/g, '').includes(digitos)),
        )
      : conTelefono;
    return lista.slice(0, 8);
  }, [q, conTelefono]);
  const numeroEscrito = normalizar(q);
  const pareceNumero = q.replace(/\D/g, '').length >= 8;

  function elegir(tel: string, nombre: string, contactId: string | null) {
    // La charla con ese número desde el WhatsApp elegido (cada número tiene la suya)
    const existente = charlas.find(
      (c) => c.canal === 'whatsapp' && c.contacto_ref === tel && (!cuenta || c.cuenta === cuenta.clave),
    );
    if (existente?.ventana_abierta) {
      onOpenChange(false);
      onAbrir(existente.id);
      return;
    }
    setDestino({ telefono: tel, nombre, contactId });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" aria-labelledby={undefined}>
        <DialogTitle className="text-lg font-semibold">
          Charla nueva
        </DialogTitle>
        <DialogDescription className="-mt-1 text-2sm text-ink-soft">
          {destino
            ? `Para escribirle primero a ${destino.nombre}, WhatsApp pide un mensaje aprobado (plantilla).`
            : 'Elegí un contacto o escribí un número de WhatsApp.'}
        </DialogDescription>

        <div className="mt-4">
          {destino ? (
            <>
              <button
                type="button"
                onClick={() => setDestino(null)}
                className="mb-3 inline-flex items-center gap-1.5 text-2sm text-ink-soft hover:text-ink"
              >
                <ArrowLeft className="size-4" /> Cambiar a quién
              </button>
              {whatsapps.length > 1 && (
                <label className="mb-3 flex items-center gap-2 text-2sm">
                  <span className="shrink-0 text-ink-soft">Desde</span>
                  <select
                    value={cuenta?.id ?? ''}
                    onChange={(e) => setDesde(e.target.value)}
                    className="h-9 min-w-0 flex-1 rounded-md border border-line bg-sheet px-2 text-sm lg:h-8"
                    aria-label="Desde qué WhatsApp"
                  >
                    {whatsapps.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                        {c.detalle ? ` · ${c.detalle}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Selector
                key={cuenta?.id ?? 'principal'}
                cuenta={cuenta?.id ?? null}
                nombreContacto={destino.nombre}
                enviando={enviando}
                onElegir={async (p) => {
                  setEnviando(true);
                  setError(null);
                  try {
                    const conv = await conversacionesApi.nueva(
                      destino.telefono,
                      p,
                      destino.contactId,
                      cuenta?.id ?? null,
                    );
                    onOpenChange(false);
                    onAbrir(conv.id);
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setEnviando(false);
                  }
                }}
              />
              {error && <p className="mt-3 text-2sm text-rojo">{error}</p>}
            </>
          ) : (
            <>
              <label className="relative block">
                <span className="sr-only">
                  Buscar contacto o escribir número
                </span>
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
                <Input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Nombre o número (ej: 249 400-0123)"
                  className="rounded-full border-transparent bg-caja-2 hover:bg-presionado/70 focus:bg-panel ps-9"
                />
              </label>
              <ul className="mt-2 flex max-h-80 flex-col overflow-y-auto">
                {pareceNumero && (
                  <li>
                    <button
                      type="button"
                      onClick={() =>
                        elegir(
                          numeroEscrito,
                          formatoTelefono(numeroEscrito),
                          conTelefono.find((c) => c.phone === numeroEscrito)
                            ?.id ?? null,
                        )
                      }
                      className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-paper-2"
                    >
                      <span className="flex size-9 items-center justify-center rounded-full bg-acento-suave text-violeta">
                        +
                      </span>
                      <span className="flex flex-col">
                        <span className="text-sm font-medium">
                          Escribirle a {formatoTelefono(numeroEscrito)}
                        </span>
                        <span className="text-2xs text-ink-soft">
                          Si no es contacto, se crea cuando responda
                        </span>
                      </span>
                    </button>
                  </li>
                )}
                {contactos === null ? (
                  <li className="p-2">
                    <Skeleton className="h-10 w-full" />
                  </li>
                ) : (
                  filtrados.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => elegir(c.phone!, c.name, c.id)}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-paper-2',
                        )}
                      >
                        <Avatar nombre={c.name} className="size-9" />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate text-sm font-medium">
                            {c.name}
                          </span>
                          <span className="truncate text-2xs text-ink-soft">
                            {[formatoTelefono(c.phone), c.company]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))
                )}
                {contactos !== null && !filtrados.length && !pareceNumero && (
                  <li className="px-2 py-3 text-2sm text-ink-soft">
                    No hay contactos con ese nombre. Escribí el número completo.
                  </li>
                )}
              </ul>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
