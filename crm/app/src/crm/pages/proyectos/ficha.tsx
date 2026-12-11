import { useCallback, useEffect, useRef, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { ElegirFecha } from '@/components/halyon/fecha';
import { QuienesLaBuscan } from '@/crm/components/coincidencias';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { refrescarAlertas } from '@/crm/lib/alertas-store';
import { avance, etapaProyecto, nombreServicio } from '@/crm/lib/proyectos';
import { esInmobiliaria, mayuscula, useTextos } from '@/crm/lib/rubro';
import { useEquipo } from '@/crm/pages/conversaciones/panel-lateral';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Link2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  projectsApi,
  reunionesApi,
  tasksApi,
  type ApiReunion,
  type ApiProject,
  type CambioProyecto,
  type EtapaProyecto,
} from '@/lib/crm-api';
import {
  cuando,
  diaRelativo,
  hace,
  leerNumero,
  monto,
  numeroParaEditar,
} from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  EstadoGuardadoAviso,
  useGuardado,
} from '@/components/halyon/estado-guardado';
import { Segmentado } from '@/components/halyon/pestanas';
import { FotosPropiedad } from './fotos';
import { useLugar } from './mapa';
import type { Moneda } from '@/lib/monedas';
import { OPCIONES_MONEDA } from '@/lib/monedas';
import {
  DatosPropiedad,
  DescripcionAviso,
  EnMiPagina,
  PortalesPropiedad,
  UbicacionPropiedad,
} from './propiedad';

type Ficha = Awaited<ReturnType<typeof projectsApi.get>>;
type PestanaFicha = 'aviso' | 'seguimiento' | 'dueno';

/** Cómo se dice el paso siguiente en el botón (propiedades; el resto, "Pasar a …"). */
const TEXTO_PASO: Record<string, string> = {
  tasacion: 'Pasar a tasación',
  publicada: 'Marcar como publicada',
  reservada: 'Marcar como reservada',
  cerrada: 'Marcar como vendida o alquilada',
};

/** El paso que sigue a la etapa actual (una pausada vuelve a publicarse). */
function pasoSiguiente(
  etapa: EtapaProyecto,
  etapas: EtapaProyecto[],
): { etapa: EtapaProyecto; texto: string } | null {
  if (etapa.tipo !== 'activa') {
    const publicada = etapas.find((e) => e.id === 'publicada');
    return etapa.id === 'pausada' && publicada
      ? { etapa: publicada, texto: 'Volver a publicar' }
      : null;
  }
  const activas = etapas.filter((e) => e.tipo === 'activa');
  const sig =
    activas[activas.findIndex((e) => e.id === etapa.id) + 1] ??
    etapas.find((e) => e.tipo === 'terminada');
  if (!sig) return null;
  return {
    etapa: sig,
    texto:
      TEXTO_PASO[sig.id] ??
      (sig.tipo === 'terminada'
        ? `Marcar como ${sig.nombre.toLowerCase()}`
        : `Pasar a ${sig.nombre.toLowerCase()}`),
  };
}

/**
 * La etapa, en palabras: "Etapa: Publicada ⌄" (se elige de la lista, cada una
 * con lo que significa), qué quiere decir, y el botón del paso siguiente.
 */
function ControlEtapa({
  etapa,
  etapas,
  soloLectura,
  onCambio,
}: {
  etapa: EtapaProyecto;
  etapas: EtapaProyecto[];
  soloLectura: boolean;
  onCambio: (e: EtapaProyecto) => void;
}) {
  const paso = pasoSiguiente(etapa, etapas);
  const punto =
    etapa.id === 'pausada'
      ? 'bg-ink-faint'
      : etapa.tipo === 'terminada'
        ? 'bg-verde'
        : 'bg-violeta';
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild disabled={soloLectura}>
            <button
              type="button"
              className="inline-flex h-9 items-center gap-2 rounded-md border border-line bg-sheet px-3 text-sm transition-colors hover:border-line-strong disabled:opacity-100 lg:h-8"
              aria-label={`Etapa: ${etapa.nombre}. Cambiar la etapa`}
              data-etapa-actual={etapa.id}
            >
              <span className="text-ink-soft">Etapa:</span>
              <span className={cn('size-2 rounded-full', punto)} aria-hidden="true" />
              <span className="font-medium">{etapa.nombre}</span>
              {!soloLectura && <ChevronDown className="size-4 text-ink-soft" />}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-72">
            {etapas.map((e) => (
              <DropdownMenuItem
                key={e.id}
                onClick={() => e.id !== etapa.id && onCambio(e)}
                className="items-start gap-2.5 py-2"
                data-etapa={e.id}
              >
                <Check
                  className={cn('mt-0.5 size-4 shrink-0', e.id !== etapa.id && 'invisible')}
                />
                <span className="flex flex-col">
                  <span className="text-sm font-medium">{e.nombre}</span>
                  {e.ayuda && <span className="text-2xs text-ink-soft">{e.ayuda}</span>}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {!soloLectura && paso && (
          <Button variant="outline" onClick={() => onCambio(paso.etapa)} data-paso-siguiente>
            {paso.texto} <ArrowRight />
          </Button>
        )}
      </div>
      {etapa.ayuda && <p className="text-2sm text-ink-soft">{etapa.ayuda}</p>}
    </div>
  );
}

function Bloque({
  titulo,
  children,
  accion,
}: {
  titulo: string;
  children: React.ReactNode;
  accion?: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5 border-t border-line-soft px-5 py-4 sm:px-6">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h3 className="text-2sm font-semibold">{titulo}</h3>
        {accion}
      </div>
      {children}
    </section>
  );
}

/**
 * I4 (09/10): las visitas a esta propiedad (las que vienen y las últimas 3),
 * con quién y quién va. Se agendan desde la consulta o la agenda.
 */
function VisitasDeLaPropiedad({ id }: { id: string }) {
  const [visitas, setVisitas] = useState<ApiReunion[] | null>(null);
  useEffect(() => {
    setVisitas(null);
    reunionesApi
      .list({ project_id: id })
      .then(setVisitas)
      .catch(() => setVisitas([]));
  }, [id]);
  if (visitas === null) return <Skeleton className="h-10 w-full" />;
  const ahora = Date.now();
  const activas = visitas.filter((r) => r.estado !== 'cancelada');
  const proximas = activas.filter((r) => new Date(r.fin).getTime() >= ahora);
  const pasadas = activas.filter((r) => new Date(r.fin).getTime() < ahora).reverse().slice(0, 3);
  if (!proximas.length && !pasadas.length) {
    return <p className="text-2sm text-ink-soft">Todavía no hay visitas. Se agendan desde la consulta de quien la quiere ver.</p>;
  }
  return (
    <ul className="flex flex-col gap-1.5" data-visitas-propiedad>
      {[...proximas, ...pasadas].map((r) => {
        const pasada = new Date(r.fin).getTime() < ahora;
        return (
          <li key={r.id} className={cn('flex items-center gap-2 text-sm', pasada && 'text-ink-soft')}>
            <span className="min-w-0 flex-1 truncate">
              {r.contact ? (
                <Link to={`/crm/contactos/${r.contact.id}`} className="font-medium hover:underline">
                  {r.contact.name}
                </Link>
              ) : (
                r.titulo
              )}
              {r.responsable && <span className="text-2xs text-ink-soft"> · va {r.responsable.name}</span>}
            </span>
            <span className="shrink-0 text-2xs text-ink-soft">{cuando(r.inicio)}</span>
          </li>
        );
      })}
    </ul>
  );
}

const numero = (v: string) => {
  const n = v.trim() ? leerNumero(v) : null;
  return n === null || Number.isFinite(n) ? n : NaN;
};

/**
 * CV-165 (proyectos): "Copiar" copia el link con su código, así se sabe cuándo
 * lo abrió quien lo recibió (el equipo mirándolo desde acá no cuenta).
 */
function CopiarLinkCliente({ id, link, quien }: { id: string; link: string; quien: string }) {
  const [envio, setEnvio] = useState<{ codigo: string | null; abierto: { ultima_at: string; veces: number } | null } | null>(null);
  useEffect(() => {
    let vivo = true;
    projectsApi
      .envio(id)
      .then((r) => vivo && setEnvio({ codigo: r.codigo, abierto: r.abierto }))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [id, link]);
  const conCodigo = envio?.codigo ? `${link}?e=${envio.codigo}` : link;
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(conCodigo).then(() => toast.success('Link copiado'))}>
        <Copy /> Copiar
      </Button>
      {envio?.abierto && (
        <span className="basis-full text-2xs text-ink-soft" data-link-abierto>
          {quien} lo abrió {hace(envio.abierto.ultima_at)}
          {envio.abierto.veces > 1 ? ` · ${envio.abierto.veces} veces` : ''}
        </span>
      )}
    </>
  );
}

export function FichaProyecto({
  id,
  etapas,
  soloLectura,
  gestion,
  onCerrar,
  onCambio,
}: {
  id: string | null;
  etapas: EtapaProyecto[];
  soloLectura: boolean;
  gestion: boolean;
  onCerrar: () => void;
  onCambio: (p: ApiProject | null) => void;
}) {
  const equipo = useEquipo();
  const { workspace } = useWorkspace();
  const t = useTextos();
  const inmo = esInmobiliaria(workspace);
  const [f, setF] = useState<Ficha | null>(null);
  const [nombre, setNombre] = useState('');
  const [editandoNombre, setEditandoNombre] = useState(false);
  const [nuevoEntregable, setNuevoEntregable] = useState('');
  const [montoTxt, setMontoTxt] = useState('');
  const [cobradoTxt, setCobradoTxt] = useState('');
  const [notas, setNotas] = useState('');
  const [tarea, setTarea] = useState(false);
  const [pestana, setPestana] = useState<PestanaFicha>('aviso');
  const cabeceraRef = useRef<HTMLElement>(null);

  const cerrarRef = useRef(onCerrar);
  cerrarRef.current = onCerrar;
  const [guardado, guardar] = useGuardado();
  const cargar = useCallback(async () => {
    if (!id) return;
    try {
      const d = await projectsApi.get(id);
      setF(d);
      setNombre(d.project.name);
      setMontoTxt(numeroParaEditar(d.project.monto));
      setCobradoTxt(d.project.cobrado ? String(d.project.cobrado) : '');
      setNotas(d.project.notes ?? '');
    } catch (e) {
      toast.error((e as Error).message);
      cerrarRef.current();
    }
  }, [id]);

  useEffect(() => {
    setF(null);
    setTarea(false);
    setEditandoNombre(false);
    setPestana('aviso');
    cargar();
  }, [cargar]);

  /** Guarda un cambio; el aviso de arriba dice si se guardó o si falló (EXP-04). */
  async function cambiar(c: CambioProyecto, aviso?: string) {
    if (!f) return;
    const proyectoId = f.project.id;
    const hecho = await guardar(Object.keys(c).sort().join(','), async () => {
      const p = await projectsApi.update(proyectoId, c);
      setF((x) => (x ? { ...x, project: p } : x));
      onCambio(p);
      // Los datos de la propiedad cambian quiénes la buscan
      if (c.rubro_data || c.stage) cargar();
      return p;
    });
    if (hecho && aviso) toast.success(aviso);
  }

  const p = f?.project;
  const lugar = useLugar(p);
  const etapa = p ? etapaProyecto(p.stage, etapas) : null;
  const pct = p ? avance(p.entregables) : null;
  const linkPublico =
    p?.share_enabled && p.share_token
      ? `${window.location.origin}/p/${p.share_token}`
      : null;
  const vencida =
    p?.delivery_date &&
    etapa?.tipo === 'activa' &&
    new Date(`${p.delivery_date}T23:59:59`) < new Date();

  const datosAviso = p && {
    p,
    soloLectura,
    onCambio: (rubro_data: CambioProyecto['rubro_data']) => cambiar({ rubro_data }),
    onProyecto: (nuevo: ApiProject) => {
      setF((x) => (x ? { ...x, project: nuevo } : x));
      onCambio(nuevo);
    },
  };
  /** En una inmobiliaria la ficha va en pestañas; en el resto, todo seguido. */
  const ver = (pes: PestanaFicha) => !inmo || pestana === pes;
  const bloqueComision = p && etapa && (
    gestion && (
              <Bloque titulo={inmo ? 'Comisión' : 'Plata'}>
                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-2xs font-medium text-ink-soft">
                      {inmo ? 'Comisión esperada' : 'Precio'}
                    </span>
                    <div className="flex gap-1.5">
                      <select
                        value={p.moneda}
                        onChange={(e) =>
                          cambiar({ moneda: e.target.value as Moneda })
                        }
                        className="h-9 rounded-md border border-line bg-sheet px-2 text-sm lg:h-8"
                        aria-label="Moneda"
                      >
                        {OPCIONES_MONEDA.map((o) => (
                          <option key={o.valor} value={o.valor}>
                            {o.nombre}
                          </option>
                        ))}
                      </select>
                      <Input
                        inputMode="decimal"
                        value={montoTxt}
                        onChange={(e) => setMontoTxt(e.target.value)}
                        onBlur={() => {
                          const n = numero(montoTxt);
                          if (Number.isNaN(n))
                            return toast.error(
                              'El precio tiene que ser un número',
                            );
                          if (n !== (p.monto ?? null)) cambiar({ monto: n });
                        }}
                        className="h-9"
                        placeholder={inmo ? 'Sin cargar' : 'Sin precio'}
                      />
                    </div>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-2xs font-medium text-ink-soft">
                      Cobrado
                    </span>
                    <Input
                      inputMode="decimal"
                      value={cobradoTxt}
                      onChange={(e) => setCobradoTxt(e.target.value)}
                      onBlur={() => {
                        const n = numero(cobradoTxt) ?? 0;
                        if (Number.isNaN(n))
                          return toast.error(
                            'Lo cobrado tiene que ser un número',
                          );
                        if (n !== Number(p.cobrado)) cambiar({ cobrado: n });
                      }}
                      className="h-9"
                      placeholder="0"
                    />
                  </label>
                </div>
                {p.monto != null && (
                  <p
                    className={cn(
                      'text-2sm',
                      Number(p.cobrado) >= Number(p.monto)
                        ? 'text-verde'
                        : 'text-ink-soft',
                    )}
                  >
                    {Number(p.cobrado) >= Number(p.monto)
                      ? 'Cobrado completo'
                      : `Falta cobrar ${monto(Number(p.monto) - Number(p.cobrado), p.moneda)}`}
                  </p>
                )}
              </Bloque>
            )
  );
  const bloqueNotas = p && (
    <Bloque titulo="Notas del equipo">
              <Textarea
                rows={3}
                value={notas}
                disabled={soloLectura}
                onChange={(e) => setNotas(e.target.value)}
                onBlur={() =>
                  (notas.trim() || null) !== (p.notes ?? null) &&
                  cambiar({ notes: notas.trim() || null })
                }
                placeholder={
                  inmo
                    ? 'Llaves, horarios de visita, lo que pidió el dueño… (el dueño no lo ve)'
                    : 'Accesos, pedidos del cliente, lo que quedó pendiente… (el cliente no lo ve)'
                }
              />
              <p className="text-2xs text-ink-soft">
                Empezó {diaRelativo(p.created_at)}
                {p.terminado_at && ` · terminó ${diaRelativo(p.terminado_at)}`}
              </p>
            </Bloque>
  );

  return (
    <Sheet open={!!id} onOpenChange={(v) => !v && onCerrar()}>
      <SheetContent
        side="right"
        close={false}
        className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[520px]"
      >
        <SheetTitle className="sr-only">
          {p?.name ?? mayuscula(t.proyecto)}
        </SheetTitle>
        {!p || !etapa ? (
          <div className="flex flex-col gap-3 p-6">
            <Skeleton className="h-7 w-3/4" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          <>
            <header ref={cabeceraRef} className="sticky top-0 z-10 flex flex-col gap-3 border-b border-line-soft bg-sheet/95 px-5 pt-4 pb-4 backdrop-blur sm:px-6">
              <div className="flex items-start gap-2">
                {editandoNombre && !soloLectura ? (
                  <Input
                    autoFocus
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    onBlur={() => {
                      setEditandoNombre(false);
                      if (nombre.trim() && nombre.trim() !== p.name)
                        cambiar({ name: nombre.trim() });
                      else setNombre(p.name);
                    }}
                    onKeyDown={(e) =>
                      e.key === 'Enter' && (e.target as HTMLInputElement).blur()
                    }
                    className="h-9 flex-1 text-lg font-semibold"
                    aria-label={`Nombre de ${t.proyecto === 'propiedad' ? 'la propiedad' : `el ${t.proyecto}`}`}
                  />
                ) : (
                  <h2 className="flex-1 text-lg leading-snug font-semibold">
                    <button
                      type="button"
                      disabled={soloLectura}
                      onClick={() => setEditandoNombre(true)}
                      className="text-left decoration-line-strong underline-offset-4 hover:underline"
                    >
                      {p.name}
                    </button>
                  </h2>
                )}
                <EstadoGuardadoAviso estado={guardado} className="mt-1" />
                {gestion && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Más opciones"
                      >
                        <MoreHorizontal className="size-5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        className="text-rojo"
                        onClick={async () => {
                          if (
                            !await preguntar(
                              `¿Borrar ${inmo ? 'la propiedad' : `el ${t.proyecto}`}? Su link para el cliente deja de andar.`,
                            )
                          )
                            return;
                          await projectsApi.remove(p.id);
                          toast.success(
                            inmo ? 'Propiedad borrada' : `${t.proyecto.charAt(0).toUpperCase()}${t.proyecto.slice(1)} borrado`,
                          );
                          onCambio(null);
                          onCerrar();
                        }}
                      >
                        <Trash2 /> Borrar{' '}
                        {inmo ? 'la propiedad' : `el ${t.proyecto}`}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onCerrar}
                  aria-label="Cerrar"
                >
                  <X className="size-5" />
                </Button>
              </div>
              <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-2sm">
                {p.contact ? (
                  <Link
                    to={`/crm/contactos/${p.contact.id}`}
                    className="font-medium hover:underline"
                  >
                    {p.client_name || p.contact.company || p.contact.name}
                  </Link>
                ) : (
                  p.client_name && (
                    <span className="font-medium">{p.client_name}</span>
                  )
                )}
                {p.servicio && !inmo && (
                  <span className="text-ink-soft">
                    {nombreServicio(p.servicio, workspace)}
                  </span>
                )}
                {p.lead && (
                  <Link
                    to={`/crm/embudo?oportunidad=${p.lead.id}`}
                    className="text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
                  >
                    Ver la{' '}
                    {t.oportunidad === 'oportunidad' ? 'venta' : t.oportunidad}
                  </Link>
                )}
              </div>
              <ControlEtapa
                etapa={etapa}
                etapas={etapas}
                soloLectura={soloLectura}
                onCambio={(e) =>
                  cambiar(
                    { stage: e.id },
                    e.tipo === 'terminada' ? `¡${e.nombre}!` : `Pasó a ${e.nombre}`,
                  )
                }
              />
              {inmo && (
                <Segmentado
                  opciones={[
                    { id: 'aviso', nombre: 'Aviso' },
                    {
                      id: 'seguimiento',
                      nombre: 'Seguimiento',
                      cantidad: f.tareas.filter((x) => x.status !== 'hecho').length,
                    },
                    { id: 'dueno', nombre: gestion ? 'Dueño y comisión' : 'Dueño' },
                  ]}
                  actual={pestana}
                  onCambio={(id) => {
                    setPestana(id);
                    cabeceraRef.current?.parentElement?.scrollTo({ top: 0 });
                  }}
                  etiqueta="Partes de la ficha"
                  rol="tab"
                  ancho
                  className="mt-1"
                />
              )}
            </header>

            {inmo && pestana === 'aviso' && (
              <>
                <Bloque titulo="En tu página">
                  <EnMiPagina {...datosAviso!} terminada={etapa.tipo === 'terminada'} />
                </Bloque>
                <Bloque titulo="Fotos">
                  <FotosPropiedad
                    p={p}
                    soloLectura={soloLectura}
                    onCambio={(nuevo) => {
                      setF((x) => (x ? { ...x, project: nuevo } : x));
                      onCambio(nuevo);
                    }}
                  />
                </Bloque>
                <Bloque titulo="La propiedad">
                  <DatosPropiedad {...datosAviso!} />
                </Bloque>
                <Bloque titulo="Ubicación">
                  <UbicacionPropiedad {...datosAviso!} />
                </Bloque>
                <Bloque titulo="Descripción del aviso">
                  <DescripcionAviso {...datosAviso!} />
                </Bloque>
                <Bloque titulo="Publicada en">
                  <PortalesPropiedad {...datosAviso!} />
                </Bloque>
              </>
            )}

            {ver('seguimiento') && (
            <Bloque titulo={inmo ? 'Quién la lleva' : 'Entrega'}>
              <div className="grid grid-cols-2 gap-3">
                {!inmo && (
                  <label className="flex flex-col gap-1">
                    <span className="text-2xs font-medium text-ink-soft">
                      Fecha de entrega
                    </span>
                    <ElegirFecha
                      value={p.delivery_date ?? ''}
                      disabled={soloLectura}
                      borrable
                      placeholder="Sin fecha"
                      onChange={(f) => cambiar({ delivery_date: f || null })}
                      className={cn(vencida && '[&_button]:border-rojo [&_button]:text-rojo')}
                    />
                    {p.delivery_date && etapa.tipo === 'activa' && (
                      <span
                        className={cn(
                          'text-2xs',
                          vencida ? 'font-semibold text-rojo' : 'text-ink-soft',
                        )}
                      >
                        {vencida
                          ? 'Atrasada'
                          : diaRelativo(`${p.delivery_date}T12:00:00`)}
                      </span>
                    )}
                  </label>
                )}
                <label className="flex flex-col gap-1">
                  <span className="text-2xs font-medium text-ink-soft">
                    {inmo ? 'Agente' : 'Quién lo lleva'}
                  </span>
                  <select
                    value={p.assigned_to ?? ''}
                    disabled={soloLectura}
                    onChange={(e) =>
                      cambiar({ assigned_to: e.target.value || null })
                    }
                    className="h-9 rounded-md border border-line bg-sheet px-2 text-sm lg:h-8"
                  >
                    <option value="">Nadie</option>
                    {equipo.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name || m.email}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </Bloque>
            )}

            {inmo && ver('seguimiento') && (
              <Bloque titulo="Visitas">
                <VisitasDeLaPropiedad id={p.id} />
              </Bloque>
            )}

            {inmo && f.interesados && ver('seguimiento') && (
              <Bloque titulo="Quiénes la buscan">
                <QuienesLaBuscan
                  lista={f.interesados}
                  ubicacion={
                    lugar
                      ? {
                          nombre: p.name,
                          direccion: p.rubro_data?.direccion ?? lugar,
                          lugar,
                        }
                      : null
                  }
                />
              </Bloque>
            )}

            {ver('seguimiento') && (
            <Bloque
              titulo={`${inmo ? 'Preparación de la publicación' : 'Entregables'}${pct !== null ? ` · ${pct}%` : ''}`}
            >
              {inmo && (
                <p className="-mt-1 text-2xs text-ink-soft">
                  Lo que falta para publicarla (fotos, tasación, papeles). No es
                  la chance de venderla.
                </p>
              )}
              {pct !== null && (
                <div
                  className="h-1.5 overflow-hidden rounded-full bg-paper-3"
                  aria-hidden="true"
                >
                  <div
                    className="barra-avance h-full w-full rounded-full bg-verde"
                    style={{ transform: `translateX(-${100 - pct}%)` }}
                  />
                </div>
              )}
              <ul className="flex flex-col">
                {p.entregables.map((e) => (
                  <li
                    key={e.id}
                    className="group flex items-center gap-2.5 py-1.5"
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={e.hecho}
                      disabled={soloLectura}
                      onClick={() =>
                        cambiar({
                          entregables: p.entregables.map((x) =>
                            x.id === e.id ? { ...x, hecho: !x.hecho } : x,
                          ),
                        })
                      }
                      className={cn(
                        'flex size-5 shrink-0 items-center justify-center rounded-md border',
                        e.hecho
                          ? 'border-verde bg-verde text-white'
                          : 'border-line-strong hover:border-ink',
                      )}
                      aria-label={`${e.hecho ? 'Desmarcar' : 'Marcar'}: ${e.texto}`}
                    >
                      {e.hecho && (
                        <Check className="size-3.5" strokeWidth={3} />
                      )}
                    </button>
                    <span
                      className={cn(
                        'flex-1 text-sm',
                        e.hecho && 'text-ink-soft line-through',
                      )}
                    >
                      {e.texto}
                    </span>
                    {!soloLectura && (
                      <button
                        type="button"
                        onClick={() =>
                          cambiar({
                            entregables: p.entregables.filter(
                              (x) => x.id !== e.id,
                            ),
                          })
                        }
                        className="rounded-md p-1 text-ink-faint opacity-0 group-hover:opacity-100 hover:text-rojo focus:opacity-100"
                        aria-label={`Sacar ${e.texto}`}
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {!soloLectura && (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!nuevoEntregable.trim()) return;
                    cambiar({
                      entregables: [
                        ...p.entregables,
                        {
                          id: `e${Date.now()}`,
                          texto: nuevoEntregable.trim(),
                          hecho: false,
                        },
                      ],
                    });
                    setNuevoEntregable('');
                  }}
                >
                  <Input
                    value={nuevoEntregable}
                    onChange={(e) => setNuevoEntregable(e.target.value)}
                    placeholder={
                      inmo ? 'Agregar un paso' : 'Agregar un entregable'
                    }
                    className="h-9"
                    aria-label={inmo ? 'Nuevo paso' : 'Nuevo entregable'}
                  />
                  <Button
                    type="submit"
                    size="icon"
                    variant="outline"
                    disabled={!nuevoEntregable.trim()}
                    aria-label="Agregar"
                  >
                    <Plus className="size-4" />
                  </Button>
                </form>
              )}
              <p className="text-2xs text-ink-soft">
                {inmo
                  ? 'El dueño ve estos pasos en su link.'
                  : 'El cliente ve estos entregables en su link.'}
              </p>
            </Bloque>
            )}

            {!inmo && bloqueComision}

            {ver('seguimiento') && (
            <Bloque
              titulo="Tareas"
              accion={
                !soloLectura && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setTarea((v) => !v)}
                  >
                    <Plus /> Tarea
                  </Button>
                )
              }
            >
              {tarea && (
                <TareaRapidaProyecto
                  proyectoId={p.id}
                  contactId={p.contact_id}
                  nombre={p.client_name ?? p.name}
                  onListo={() => {
                    setTarea(false);
                    cargar();
                  }}
                />
              )}
              {f.tareas.length ? (
                <ul className="flex flex-col gap-1.5">
                  {f.tareas.map((t) => (
                    <li
                      key={t.id}
                      className="flex items-center gap-2.5 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={t.status === 'hecho'}
                        disabled={soloLectura}
                        onChange={async () => {
                          await tasksApi.update(t.id, {
                            status:
                              t.status === 'hecho' ? 'pendiente' : 'hecho',
                          });
                          refrescarAlertas();
                          cargar();
                        }}
                        className="size-4 accent-[var(--ink)]"
                        aria-label={`Hecha: ${t.title}`}
                      />
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate',
                          t.status === 'hecho' && 'text-ink-soft line-through',
                        )}
                      >
                        {t.title}
                      </span>
                      {t.due_date && (
                        <span className="shrink-0 text-2xs text-ink-soft">
                          {cuando(t.due_date)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                !tarea && <p className="text-2sm text-ink-soft">Sin tareas.</p>
              )}
            </Bloque>
            )}

            {inmo && pestana === 'seguimiento' && bloqueNotas}

            {ver('dueno') && (
            <Bloque
              titulo={inmo ? 'Link para el dueño' : 'Link para el cliente'}
            >
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>
                  {inmo
                    ? 'El dueño ve cómo va la venta o el alquiler (sin comisión ni notas)'
                    : 'El cliente ve cómo va (sin precios ni notas)'}
                  <span className="block text-2xs text-ink-soft">
                    Mandale el link por WhatsApp.
                  </span>
                </span>
                <Switch
                  checked={p.share_enabled}
                  disabled={soloLectura}
                  onCheckedChange={async (v) => {
                    const r = v
                      ? await projectsApi.enableShare(p.id)
                      : await projectsApi.disableShare(p.id);
                    setF((x) =>
                      x
                        ? {
                            ...x,
                            project: {
                              ...x.project,
                              share_enabled: r.share_enabled,
                              share_token:
                                'share_token' in r
                                  ? (r.share_token as string)
                                  : x.project.share_token,
                            },
                          }
                        : x,
                    );
                  }}
                  aria-label={
                    inmo ? 'Link para el dueño' : 'Link para el cliente'
                  }
                />
              </label>
              {linkPublico && (
                <div className="flex flex-wrap items-center gap-2">
                  <code data-link-visible className="min-w-0 flex-1 basis-52 rounded-md bg-paper-2 px-2.5 py-1.5 font-mono text-2xs break-all select-all">
                    {linkPublico}
                  </code>
                  <CopiarLinkCliente id={p.id} link={linkPublico} quien={inmo ? 'El dueño' : 'El cliente'} />
                  <Button size="sm" variant="ghost" asChild>
                    <a
                      href={linkPublico}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink /> Ver
                    </a>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="El link anterior deja de andar"
                    onClick={async () => {
                      if (
                        !await preguntar(
                          '¿Cambiar el link? El que ya mandaste deja de andar.',
                        )
                      )
                        return;
                      const r = await projectsApi.regenerateShare(p.id);
                      setF((x) =>
                        x
                          ? {
                              ...x,
                              project: {
                                ...x.project,
                                share_token: r.share_token,
                                share_enabled: true,
                              },
                            }
                          : x,
                      );
                      toast.success('Link nuevo listo');
                    }}
                  >
                    <RefreshCw /> Cambiar
                  </Button>
                </div>
              )}
              {!p.share_enabled && (
                <p className="flex items-center gap-1.5 text-2xs text-ink-soft">
                  <Link2 className="size-3.5" /> Apagado: nadie de afuera lo
                  puede ver.
                </p>
              )}
              {p.share_enabled && !soloLectura && (
                <OpcionesLink p={p} inmo={inmo} onCambio={cambiar} />
              )}
            </Bloque>
            )}
            {inmo && pestana === 'dueno' && bloqueComision}


            {!inmo && bloqueNotas}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** Qué ve el cliente en el link y hasta cuándo anda. */
function OpcionesLink({
  p,
  inmo,
  onCambio,
}: {
  p: ApiProject;
  inmo: boolean;
  onCambio: (c: CambioProyecto, aviso?: string) => void;
}) {
  const campos = {
    entregables: true,
    entrega: true,
    cliente: true,
    propiedad: false,
    ...(p.share_campos ?? {}),
  };
  const opciones: [keyof typeof campos, string][] = [
    ['entregables', inmo ? 'Los pasos para publicarla' : 'Lo que incluye'],
    ...(inmo
      ? []
      : ([['entrega', 'La fecha de entrega']] as [
          keyof typeof campos,
          string,
        ][])),
    ['cliente', inmo ? 'El nombre del dueño' : 'El nombre del cliente'],
    ...(inmo
      ? ([['propiedad', 'Los datos de la propiedad']] as [
          keyof typeof campos,
          string,
        ][])
      : []),
  ];
  const vence = p.share_vence_at ? new Date(p.share_vence_at) : null;
  const vencido = !!vence && vence < new Date();
  return (
    <div className="flex flex-col gap-3 border-t border-line-soft pt-3">
      <div className="flex flex-col gap-1.5">
        <span className="text-2xs font-medium text-ink-soft">Qué ve</span>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {opciones.map(([k, nombre]) => (
            <label key={k} className="flex items-center gap-2 text-2sm">
              <input
                type="checkbox"
                checked={campos[k]}
                onChange={(e) =>
                  onCambio({ share_campos: { [k]: e.target.checked } })
                }
                className="size-4 accent-[var(--ink)]"
              />
              {nombre}
            </label>
          ))}
        </div>
        <span className="text-2xs text-ink-soft">
          Nunca ve precios, cobros ni notas.
        </span>
      </div>
      <label className="flex flex-wrap items-center gap-2 text-2sm">
        <span className="text-2xs font-medium text-ink-soft">Vence</span>
        <select
          value=""
          onChange={(e) => {
            const dias = Number(e.target.value);
            onCambio(
              {
                share_vence_at: dias
                  ? new Date(Date.now() + dias * 86_400_000).toISOString()
                  : null,
              },
              dias ? `El link vence en ${dias} días` : 'El link no vence',
            );
          }}
          className="h-9 rounded-md border border-line bg-sheet px-2 text-2sm lg:h-8"
          aria-label="Cuándo vence el link"
        >
          <option value="" disabled>
            {vence
              ? vencido
                ? 'Venció: elegí de nuevo'
                : `El ${vence.toLocaleDateString('es-AR')}`
              : 'Nunca'}
          </option>
          <option value="0">Nunca</option>
          <option value="7">En 7 días</option>
          <option value="30">En 30 días</option>
          <option value="90">En 3 meses</option>
        </select>
        {vencido && (
          <span className="text-2xs font-medium text-rojo">
            El link ya no anda
          </span>
        )}
      </label>
    </div>
  );
}

function TareaRapidaProyecto({
  proyectoId,
  contactId,
  nombre,
  onListo,
}: {
  proyectoId: string;
  contactId: string | null;
  nombre: string;
  onListo: () => void;
}) {
  const [titulo, setTitulo] = useState('');
  const [dias, setDias] = useState(1);
  return (
    <form
      className="flex flex-col gap-2 rounded-md border border-line bg-sheet p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!titulo.trim()) return;
        const d = new Date();
        d.setDate(d.getDate() + dias);
        d.setHours(dias ? 10 : Math.min(d.getHours() + 2, 20), 0, 0, 0);
        try {
          await tasksApi.create({
            title: titulo.trim(),
            project_id: proyectoId,
            contact_id: contactId,
            due_date: d.toISOString(),
            status: 'pendiente',
            priority: 'media',
          });
          refrescarAlertas();
          toast.success('Tarea creada');
          onListo();
        } catch (err) {
          toast.error((err as Error).message);
        }
      }}
    >
      <Input
        autoFocus
        value={titulo}
        onChange={(e) => setTitulo(e.target.value)}
        placeholder={`Ej: Pedirle las fotos a ${nombre}`}
        aria-label="Tarea"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {[
            ['Hoy', 0],
            ['Mañana', 1],
            ['En 3 días', 3],
          ].map(([n, v]) => (
            <button
              key={n}
              type="button"
              onClick={() => setDias(v as number)}
              className={cn(
                'inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium transition-colors lg:h-7',
                dias === v ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft',
              )}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onListo}>
            Cancelar
          </Button>
          <Button type="submit" size="sm" disabled={!titulo.trim()}>
            Crear
          </Button>
        </div>
      </div>
    </form>
  );
}
