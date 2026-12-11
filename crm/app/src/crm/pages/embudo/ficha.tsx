import { useCallback, useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { PropiedadesQueSirven } from '@/crm/components/coincidencias';
import { ProximoPaso } from '@/crm/components/proximo-paso';
import { ReunionForm } from '@/crm/components/reunion-form';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { textoActividad } from '@/crm/lib/actividad';
import { refrescarAlertas } from '@/crm/lib/alertas-store';
import {
  destinosDesde,
  etapaPorId,
  SEMAFORO,
  type Etapa,
} from '@/crm/lib/embudo';
import {
  camposDe,
  esInmobiliaria,
  mayuscula,
  necesidadesDe,
  useTextos,
} from '@/crm/lib/rubro';
import {
  TareaRapida,
  useEquipo,
} from '@/crm/pages/conversaciones/panel-lateral';
import {
  ArrowRight,
  CalendarCheck,
  CalendarPlus,
  CheckSquare,
  MessageCircle,
  MoreHorizontal,
  RotateCcw,
  Trash2,
  Trophy,
  Video,
  X,
  XCircle,
} from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  leadsApi,
  notasApi,
  tasksApi,
  type ApiLead,
  type CambioOportunidad,
  type FichaOportunidad,
  type Semaforo,
} from '@/lib/crm-api';
import {
  cuando,
  hace,
  leerNumero,
  linkWhatsapp,
  numeroParaEditar,
  plural,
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
import { Textarea } from '@/components/ui/textarea';
import { Eleccion } from '@/components/halyon/eleccion';
import {
  EstadoGuardadoAviso,
  useGuardado,
} from '@/components/halyon/estado-guardado';
import { frio } from './util';
import { OPCIONES_MONEDA } from '@/lib/monedas';

const ORIGEN: Record<string, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook',
  landing: 'La web',
  email: 'Mail',
  referido: 'Recomendación',
  directo: 'Contacto directo',
  otro: 'Otro',
};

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

function Opciones<T extends string>({
  valor,
  opciones,
  onCambio,
  etiqueta,
  deshabilitado,
}: {
  valor: T | null | undefined;
  opciones: Record<T, string>;
  onCambio: (v: T | null) => void;
  etiqueta: string;
  deshabilitado?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={etiqueta}>
      {(Object.keys(opciones) as T[]).map((k) => (
        <button
          key={k}
          type="button"
          disabled={deshabilitado}
          aria-pressed={valor === k}
          onClick={() => onCambio(valor === k ? null : k)}
          className={cn(
            'inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium transition-colors disabled:opacity-60 lg:h-7',
            valor === k
              ? 'pastilla-elegida'
              : 'bg-paper-2 text-ink-soft hover:text-ink',
          )}
        >
          {opciones[k]}
        </button>
      ))}
    </div>
  );
}

/** Texto que se guarda al salir del campo. */
function TextoEditable({
  valor,
  onGuardar,
  placeholder,
  etiqueta,
  deshabilitado,
  corto,
}: {
  valor: string | null | undefined;
  onGuardar: (v: string | null) => void;
  placeholder: string;
  etiqueta: string;
  deshabilitado?: boolean;
  /** Dato de una línea (zona, presupuesto…). */
  corto?: boolean;
}) {
  const [texto, setTexto] = useState(valor ?? '');
  const guardar = () =>
    (texto.trim() || null) !== (valor ?? null) &&
    onGuardar(texto.trim() || null);
  useEffect(() => {
    setTexto(valor ?? '');
  }, [valor]);
  return (
    <label className="flex flex-col gap-1">
      <span className="text-2xs font-medium text-ink-soft">{etiqueta}</span>
      {corto ? (
        <Input
          value={texto}
          disabled={deshabilitado}
          onChange={(e) => setTexto(e.target.value)}
          onBlur={guardar}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          placeholder={placeholder}
        />
      ) : (
        <Textarea
          rows={2}
          value={texto}
          disabled={deshabilitado}
          onChange={(e) => setTexto(e.target.value)}
          onBlur={guardar}
          placeholder={placeholder}
          className="min-h-0 resize-none"
        />
      )}
    </label>
  );
}

/** Ejemplos para los campos extra que traen las plantillas. */
const PISTAS: Record<string, string> = {
  zona: 'Ej: Centro, cerca del lago',
  presupuesto: 'Ej: hasta USD 90.000',
  ambientes: 'Ej: 3 ambientes, 2 dormitorios',
};

export function FichaOportunidadSheet({
  id,
  etapas,
  soloLectura,
  onCerrar,
  onCambio,
  onMover,
  version = 0,
}: {
  id: string | null;
  etapas: Etapa[];
  soloLectura: boolean;
  onCerrar: () => void;
  onCambio: (l: ApiLead | null) => void;
  /** Mover de etapa (el tablero pide el motivo o el monto si hace falta). */
  onMover: (l: ApiLead, etapa: string) => void;
  /** Cambia cuando se agendó algo desde afuera (I3): la ficha se vuelve a cargar. */
  version?: number;
}) {
  const equipo = useEquipo();
  const { workspace, role, permisos } = useWorkspace();
  // Borrar es de dueños y administradores (ventas la da por perdida)
  const gestion = role === 'owner' || role === 'admin';

  async function borrar(id: string) {
    if (
      !(await preguntar(
        `¿Eliminar esta ${textos.oportunidad}? Sale del embudo y de los reportes, y no se puede deshacer.`,
        { si: 'Eliminar' },
      ))
    )
      return;
    try {
      await leadsApi.delete(id);
      toast.success(`${mayuscula(textos.oportunidad)} eliminada`);
      onCambio(null);
      onCerrar();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  const textos = useTextos();
  const necesidades = necesidadesDe(workspace);
  const campos = camposDe(workspace);
  const inmo = esInmobiliaria(workspace);
  const [f, setF] = useState<FichaOportunidad | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [titulo, setTitulo] = useState('');
  const [editandoTitulo, setEditandoTitulo] = useState(false);
  const [tarea, setTarea] = useState(false);
  const [reunion, setReunion] = useState(false);
  const [nota, setNota] = useState('');
  const [monto, setMonto] = useState('');
  const [guardado, guardar] = useGuardado();

  const cargar = useCallback(async () => {
    if (!id) return;
    try {
      const d = await leadsApi.get(id);
      setF(d);
      setTitulo(d.lead.title);
      setMonto(numeroParaEditar(d.lead.monto));
      setError(null);
      return d.lead;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, [id]);

  useEffect(() => {
    setF(null);
    setTarea(false);
    setNota('');
    setEditandoTitulo(false);
    cargar();
  }, [cargar]);

  // I3: se agendó una visita desde el tablero (al pasar a "Visita agendada")
  useEffect(() => {
    if (version) cargar();
  }, [version, cargar]);

  /** Guarda un cambio; el aviso de arriba dice si se guardó o si falló. */
  async function cambiar(c: CambioOportunidad, aviso?: string) {
    if (!f) return;
    const leadId = f.lead.id;
    const hecho = await guardar(Object.keys(c).sort().join(','), async () => {
      const l = await leadsApi.update(leadId, c);
      setF((x) => (x ? { ...x, lead: { ...x.lead, ...l } } : x));
      onCambio(l);
      cargar();
      return l;
    });
    if (hecho && aviso) toast.success(aviso);
  }

  const l = f?.lead;
  const etapa = l ? etapaPorId(l.stage, etapas) : null;
  const abiertas = etapas.filter((e) => e.tipo === 'abierta');
  const ganada = etapas.find((e) => e.tipo === 'ganada');
  const perdida = etapas.find((e) => e.tipo === 'perdida');
  const indice = etapa ? abiertas.findIndex((e) => e.id === etapa.id) : -1;
  const wa = l?.contact?.phone ? linkWhatsapp(l.contact.phone) : null;
  const siguiente = l ? destinosDesde(l.stage, etapas).siguiente : null;

  return (
    <Sheet open={!!id} onOpenChange={(v) => !v && onCerrar()}>
      <SheetContent
        side="right"
        close={false}
        className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[520px]"
      >
        <SheetTitle className="sr-only">
          {l?.title ?? mayuscula(textos.oportunidad)}
        </SheetTitle>
        {error && !f ? (
          <div className="p-6">
            <p className="text-base font-medium">
              No pudimos abrir la {textos.oportunidad}
            </p>
            <p className="text-2sm text-ink-soft">{error}</p>
          </div>
        ) : !l || !etapa ? (
          <div className="flex flex-col gap-3 p-6">
            <Skeleton className="h-7 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          <>
            {/* Encabezado */}
            <header className="sticky top-0 z-10 flex flex-col gap-3 border-b border-line-soft bg-sheet/95 px-5 pt-4 pb-4 backdrop-blur sm:px-6">
              <div className="flex items-start gap-2">
                {editandoTitulo && !soloLectura ? (
                  <Input
                    autoFocus
                    value={titulo}
                    onChange={(e) => setTitulo(e.target.value)}
                    onBlur={() => {
                      setEditandoTitulo(false);
                      if (titulo.trim() && titulo.trim() !== l.title)
                        cambiar({ title: titulo.trim() });
                      else setTitulo(l.title);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter')
                        (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') {
                        setTitulo(l.title);
                        setEditandoTitulo(false);
                      }
                    }}
                    className="h-9 flex-1 text-lg font-semibold"
                    aria-label={`Título de la ${textos.oportunidad}`}
                  />
                ) : (
                  <h2 className="flex-1 text-lg leading-snug font-semibold">
                    <button
                      type="button"
                      onClick={() => setEditandoTitulo(true)}
                      className="text-left hover:underline decoration-line-strong underline-offset-4"
                      disabled={soloLectura}
                    >
                      {l.title}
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
                        onClick={() => borrar(l.id)}
                      >
                        <Trash2 /> Eliminar la {textos.oportunidad}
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
              {l.contact && (
                <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-2sm">
                  <Link
                    to={`/crm/contactos/${l.contact.id}`}
                    className="font-medium hover:underline"
                  >
                    {l.contact.name}
                  </Link>
                  {(l.company || l.contact.company) && (
                    <span className="text-ink-soft">
                      {l.company || l.contact.company}
                    </span>
                  )}
                  {f.charla ? (
                    <Link
                      to={`/crm/chats?charla=${f.charla.id}`}
                      className="inline-flex items-center gap-1 text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
                    >
                      <MessageCircle className="size-3.5" /> Ver la charla
                    </Link>
                  ) : (
                    wa && (
                      <a
                        href={wa}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
                      >
                        <MessageCircle className="size-3.5" /> WhatsApp
                      </a>
                    )
                  )}
                </div>
              )}

              {/* Etapas */}
              {etapa.tipo === 'abierta' ? (
                <div className="flex flex-col gap-2">
                  <div className="flex gap-1" role="group" aria-label="Etapa">
                    {abiertas.map((e, i) => (
                      <button
                        key={e.id}
                        type="button"
                        disabled={soloLectura}
                        onClick={() => e.id !== l.stage && onMover(l, e.id)}
                        title={`${e.nombre}${e.terminadoCuando ? `: pasa a la siguiente cuando ${e.terminadoCuando.charAt(0).toLowerCase()}${e.terminadoCuando.slice(1)}` : ''}`}
                        aria-current={e.id === l.stage ? 'step' : undefined}
                        className={cn(
                          'h-2 flex-1 rounded-full transition-colors',
                          i < indice
                            ? 'bg-ink/35'
                            : i === indice
                              ? 'bg-ink'
                              : 'bg-paper-3 hover:bg-line-strong',
                        )}
                      >
                        <span className="sr-only">{e.nombre}</span>
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-2sm">
                      <span className="font-semibold">{etapa.nombre}</span>
                      <span className="text-ink-soft">
                        {frio(l, etapa).dias === 0
                          ? ' · desde hoy'
                          : ` · hace ${plural(frio(l, etapa).dias, 'día', 'días')}`}
                      </span>
                    </p>
                  </div>
                  {!soloLectura && (
                    <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
                      {siguiente && (
                        <Button
                          size="sm"
                          className="col-span-2"
                          onClick={() => onMover(l, siguiente.id)}
                        >
                          Pasar a {siguiente.nombre} <ArrowRight />
                        </Button>
                      )}
                      {ganada && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onMover(l, ganada.id)}
                        >
                          <Trophy /> {ganada.nombre}
                        </Button>
                      )}
                      {perdida && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onMover(l, perdida.id)}
                        >
                          <XCircle /> Descartar
                        </Button>
                      )}
                    </div>
                  )}
                  {etapa.terminadoCuando && (
                    <p className="text-2xs text-ink-soft">
                      Pasa a la siguiente etapa cuando:{' '}
                      {etapa.terminadoCuando.charAt(0).toLowerCase() +
                        etapa.terminadoCuando.slice(1)}
                    </p>
                  )}
                </div>
              ) : (
                <div
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-2 rounded-md px-3 py-2',
                    etapa.tipo === 'ganada' ? 'bg-verde-bg' : 'bg-rojo-bg',
                  )}
                >
                  <p
                    className={cn(
                      'text-2sm',
                      etapa.tipo === 'ganada' ? 'text-verde' : 'text-rojo',
                    )}
                  >
                    <span className="font-semibold">{etapa.nombre}</span>
                    {l.cerrada_at && <span> {hace(l.cerrada_at)}</span>}
                    {l.motivo_descarte && etapa.tipo === 'perdida' && (
                      <span className="text-ink-soft">
                        : {l.motivo_descarte}
                      </span>
                    )}
                  </p>
                  <div className="flex items-center gap-1">
                    {!soloLectura && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          // Vuelve a la etapa en la que estaba antes de cerrarse
                          const cierre = f.actividad.find(
                            (a) =>
                              a.tipo === 'etapa' &&
                              (a.detalle as { a?: string }).a === l.stage,
                          );
                          const antes = (
                            cierre?.detalle as { de?: string } | undefined
                          )?.de;
                          onMover(
                            l,
                            abiertas.find((e) => e.id === antes)?.id ??
                              abiertas[0]!.id,
                          );
                        }}
                      >
                        <RotateCcw /> Reabrir
                      </Button>
                    )}
                    {/* CV-91: la descartada se puede eliminar del todo, a la vista (dueños y administradores) */}
                    {gestion && etapa.tipo === 'perdida' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-rojo hover:text-rojo"
                        onClick={() => borrar(l.id)}
                      >
                        <Trash2 /> Eliminar
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </header>

            {etapa.tipo === 'abierta' && (
              <Bloque titulo="Próximo paso">
                {soloLectura ? (
                  <p className="text-sm">
                    {l.proxima_accion ?? 'Sin definir'}
                  </p>
                ) : (
                  <ProximoPaso
                    leadId={l.id}
                    accion={l.proxima_accion ?? null}
                    fecha={l.proxima_accion_at ?? null}
                    onGuardado={cargar}
                  />
                )}
                {!soloLectura && (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setTarea((v) => !v)}
                    >
                      <CheckSquare /> Tarea
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setReunion(true)}
                    >
                      <CalendarPlus /> {mayuscula(textos.reunion)}
                    </Button>
                  </div>
                )}
                {tarea && (
                  <TareaRapida
                    contactId={l.contact_id}
                    leadId={l.id}
                    nombre={l.contact?.name ?? l.title}
                    onListo={() => {
                      setTarea(false);
                      cargar();
                    }}
                  />
                )}
              </Bloque>
            )}

            <Bloque titulo="Semáforo">
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label="Semáforo"
              >
                {(Object.keys(SEMAFORO) as Semaforo[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={soloLectura}
                    aria-pressed={l.semaforo === s}
                    title={SEMAFORO[s].ayuda}
                    onClick={() =>
                      cambiar({ semaforo: l.semaforo === s ? null : s })
                    }
                    className={cn(
                      'inline-flex h-8 items-center gap-2 rounded-full px-3 text-2sm font-medium transition-colors lg:h-7',
                      l.semaforo === s
                        ? SEMAFORO[s].clase + ' ring-1 ring-current/30'
                        : 'bg-paper-2 text-ink-soft hover:text-ink',
                    )}
                  >
                    <span
                      className={cn('size-2.5 rounded-full', SEMAFORO[s].punto)}
                    />
                    {SEMAFORO[s].corto}
                  </button>
                ))}
              </div>
              {l.semaforo && (
                <p className="text-2xs text-ink-soft">
                  {SEMAFORO[l.semaforo].ayuda}
                </p>
              )}
            </Bloque>

            <Bloque titulo={inmo ? 'Qué busca' : 'Qué necesita'}>
              {necesidades.length > 0 && (
                <Opciones
                  etiqueta="Necesidad"
                  valor={l.necesidad}
                  opciones={Object.fromEntries(
                    necesidades.map((n) => [n.id, n.nombre]),
                  )}
                  onCambio={(v) => cambiar({ necesidad: v })}
                  deshabilitado={soloLectura}
                />
              )}
              {campos.map((c) =>
                c.tipo === 'dominio' ? (
                  <div key={c.id} className="flex flex-col gap-1">
                    <span className="text-2xs font-medium text-ink-soft">
                      {c.nombre}
                    </span>
                    <Opciones
                      etiqueta={c.nombre}
                      valor={l.dominio}
                      opciones={
                        {
                          si: 'Tiene',
                          no: 'No tiene',
                          no_sabe: 'No sabe',
                        } as Record<NonNullable<ApiLead['dominio']>, string>
                      }
                      onCambio={(v) => cambiar({ dominio: v })}
                      deshabilitado={soloLectura}
                    />
                  </div>
                ) : (
                  <TextoEditable
                    key={c.id}
                    corto
                    etiqueta={c.nombre}
                    valor={
                      typeof l.campos?.[c.id] === 'string'
                        ? (l.campos[c.id] as string)
                        : null
                    }
                    placeholder={PISTAS[c.id] ?? ''}
                    onGuardar={(v) =>
                      cambiar({ campos: { ...(l.campos ?? {}), [c.id]: v } })
                    }
                    deshabilitado={soloLectura}
                  />
                ),
              )}
              <TextoEditable
                etiqueta={inmo ? 'Qué le importa' : 'Problema que detectaste'}
                valor={l.problema}
                placeholder={
                  inmo
                    ? 'Ej: que tenga patio y esté cerca de la escuela'
                    : 'Ej: pierde consultas porque tarda en responder'
                }
                onGuardar={(v) => cambiar({ problema: v })}
                deshabilitado={soloLectura}
              />
              <TextoEditable
                etiqueta="Qué respondió"
                valor={l.respuesta}
                placeholder={
                  inmo
                    ? 'Ej: le gustó la del centro, quiere verla el sábado'
                    : `Ej: le interesa, pide que le mandemos ${textos.proyecto === 'proyecto' ? 'una propuesta' : 'opciones'}`
                }
                onGuardar={(v) => cambiar({ respuesta: v })}
                deshabilitado={soloLectura}
              />
            </Bloque>

            {f.propiedades && (
              <Bloque titulo="Propiedades que le pueden servir">
                <PropiedadesQueSirven
                  lista={f.propiedades}
                  telefono={l.contact?.phone}
                  nombre={l.contact?.name}
                />
              </Bloque>
            )}

            <Bloque titulo="Datos">
              <div className="grid grid-cols-2 gap-3">
                {/* Sin permiso de montos (P49) el campo no aparece */}
                {permisos.montos && (
                <label className="col-span-2 flex flex-col gap-1 sm:col-span-1">
                  <span className="text-2xs font-medium text-ink-soft">
                    Monto
                  </span>
                  <div className="flex gap-1.5">
                    <Eleccion
                      valor={l.moneda ?? 'ARS'}
                      deshabilitado={soloLectura}
                      onCambio={(v) => v && cambiar({ moneda: v })}
                      etiqueta="Moneda"
                      className="w-[84px] shrink-0"
                      opciones={OPCIONES_MONEDA}
                    />
                    <Input
                      inputMode="decimal"
                      value={monto}
                      disabled={soloLectura}
                      onChange={(e) => setMonto(e.target.value)}
                      onBlur={() => {
                        const n = monto.trim() ? leerNumero(monto) : null;
                        if (n !== null && !Number.isFinite(n))
                          return toast.error(
                            'El monto tiene que ser un número',
                          );
                        if (n !== (l.monto ?? null)) cambiar({ monto: n });
                      }}
                      placeholder="Sin monto"
                    />
                  </div>
                </label>
                )}
                <label className="col-span-2 flex flex-col gap-1 sm:col-span-1">
                  <span className="text-2xs font-medium text-ink-soft">
                    Responsable
                  </span>
                  <Eleccion
                    valor={l.assigned_to}
                    deshabilitado={soloLectura}
                    onCambio={(v) => cambiar({ assigned_to: v })}
                    etiqueta="Responsable"
                    vacio="Sin asignar"
                    opciones={equipo.map((m) => ({
                      valor: m.id,
                      nombre: m.name || m.email,
                    }))}
                  />
                </label>
                <label className="col-span-2 flex flex-col gap-1 sm:col-span-1">
                  <span className="text-2xs font-medium text-ink-soft">
                    Cómo llegó
                  </span>
                  <Eleccion
                    valor={l.channel}
                    deshabilitado={soloLectura}
                    onCambio={(v) => cambiar({ channel: v })}
                    etiqueta="Cómo llegó"
                    vacio="Sin dato"
                    opciones={Object.entries(ORIGEN).map(([k, v]) => ({
                      valor: k,
                      nombre: v,
                    }))}
                  />
                </label>
                <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
                  <span className="text-2xs font-medium text-ink-soft">
                    Creada
                  </span>
                  <span className="flex h-9 items-center text-sm lg:h-8">
                    {cuando(l.created_at)}
                  </span>
                </div>
              </div>
            </Bloque>

            {(f.tareas.length > 0 || f.reuniones.length > 0) && (
              <Bloque titulo={`Tareas y ${textos.reuniones.toLowerCase()}`}>
                <ul className="flex flex-col gap-1.5">
                  {f.reuniones.map((r) => (
                    <li
                      key={r.id}
                      className="flex items-center gap-2.5 text-sm"
                    >
                      {r.meet_url ? (
                        <Video className="size-4 shrink-0 text-ink-soft" />
                      ) : (
                        <CalendarCheck className="size-4 shrink-0 text-ink-soft" />
                      )}
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">{r.titulo}</span>
                        {/* I4: a qué propiedad es y quién va */}
                        {(r.propiedad || r.responsable) && (
                          <span className="truncate text-2xs text-ink-soft" data-visita-propiedad>
                            {[r.propiedad?.nombre, r.responsable ? `va ${r.responsable.name}` : null].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-2xs text-ink-soft">
                        {cuando(r.inicio)}
                      </span>
                      {r.meet_url && r.estado === 'agendada' && (
                        <a
                          href={r.meet_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-2xs font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
                        >
                          Meet
                        </a>
                      )}
                    </li>
                  ))}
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
              </Bloque>
            )}

            <Bloque titulo="Notas e historial">
              {!soloLectura && (
                <form
                  className="flex flex-col gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!nota.trim()) return;
                    try {
                      await notasApi.create({
                        texto: nota.trim(),
                        lead_id: l.id,
                        contact_id: l.contact_id ?? null,
                      });
                      setNota('');
                      cargar();
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                >
                  <Textarea
                    rows={2}
                    value={nota}
                    onChange={(e) => setNota(e.target.value)}
                    placeholder="Anotá lo que te dijo, lo que quedó pendiente…"
                  />
                  {nota.trim() && (
                    <Button type="submit" size="sm" className="self-end">
                      Guardar nota
                    </Button>
                  )}
                </form>
              )}
              <ol className="flex flex-col gap-3">
                {[
                  ...f.notas.map((n) => ({
                    clave: `n${n.id}`,
                    fecha: n.created_at,
                    nota: n,
                    act: null,
                  })),
                  ...f.actividad
                    .filter((a) => a.tipo !== 'nota')
                    .map((a) => ({
                      clave: `a${a.id}`,
                      fecha: a.created_at,
                      nota: null,
                      act: a,
                    })),
                ]
                  .sort(
                    (a, b) =>
                      new Date(b.fecha).getTime() - new Date(a.fecha).getTime(),
                  )
                  .map((e) =>
                    e.nota ? (
                      <li
                        key={e.clave}
                        className="rounded-md border border-dashed border-line-strong bg-paper-2 px-3 py-2"
                      >
                        <p className="text-sm whitespace-pre-wrap">
                          {e.nota.texto}
                        </p>
                        <p className="mt-1 text-2xs text-ink-soft">
                          {e.nota.autor_nombre ?? 'Nota'}, {hace(e.fecha)}
                        </p>
                      </li>
                    ) : (
                      <li key={e.clave} className="text-2sm">
                        {textoActividad(e.act!, [l], etapas, textos)}
                        <span className="text-2xs text-ink-soft">
                          {' '}
                          ·{' '}
                          {e.act!.autor_nombre
                            ? `${e.act!.autor_nombre}, `
                            : ''}
                          {hace(e.fecha)}
                        </span>
                      </li>
                    ),
                  )}
              </ol>
            </Bloque>

            <ReunionForm
              open={reunion}
              onOpenChange={setReunion}
              contactId={l.contact_id}
              leadId={l.id}
              nombre={l.contact?.name ?? null}
              email={l.contact?.email ?? null}
              origen="oportunidad"
              propiedadesSugeridas={(f.propiedades ?? []).map((p) => ({ id: p.id, nombre: p.nombre }))}
              responsableSugerido={l.assigned_to ?? null}
              // I3: agendarla puede pasar la consulta a "Visita agendada": el tablero se entera
              onCreada={() => void cargar().then((nuevo) => nuevo && nuevo.stage !== l.stage && onCambio(nuevo))}
            />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
