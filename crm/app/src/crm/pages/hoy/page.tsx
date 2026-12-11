import { useCallback, useEffect, useMemo, useState } from 'react';
import { ACTUALIZAR_VIVO_MS } from '@/crm/lib/intervalos';
import { linkEsperan } from '@/crm/lib/link-esperan';
import { ProximoPaso } from '@/crm/components/proximo-paso';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { Avatar, useYo } from '@/crm/layout/components/user-menu';
import { refrescarAlertas } from '@/crm/lib/alertas-store';
import { nombreCharla } from '@/crm/pages/conversaciones/util';
import { ofrecerTodoElEquipo } from '@/crm/lib/tareas-visibles';
import { etapaPorId, etapasDe } from '@/crm/lib/embudo';
import { useTextos } from '@/crm/lib/rubro';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import {
  ArrowRight,
  CalendarClock,
  Check,
  Hand,
  MessagesSquare,
  Plus,
  Search,
  Video,
} from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  hoyApi,
  tasksApi,
  type DatosHoy,
  type HoyTarea,
  type OportunidadHoy,
  type TurnoHoy,
} from '@/lib/crm-api';
import {
  cuando,
  hace,
  hora,
  monto,
  plural,
} from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EtapaChip, SemaforoPunto } from '@/components/halyon/embudo';
import { Chip, Panel, Seccion, TiraDeAvisos, Vacio, type Aviso } from '@/components/halyon/piezas';
import { EncabezadoHoy } from './comun';
import { HoyTurnos, ProximoTurno, proximoTurnoDe } from './hoy-turnos';
import { HoyClases } from './hoy-clases';
import { HoyMesas } from './hoy-mesas';
import { HoyInmobiliaria, HoyVentas } from './hoy-ventas';
import { esInmobiliaria } from '@/crm/lib/rubro';
import { ESTADO, PENDIENTE } from '../turnos/util';
import { NuevaTareaRapida } from './nueva-tarea';
import { PanelDelDia } from './panel';
import { PlataDeLaSemana } from './plata';
import { TuDia } from './tu-dia';
import { PrimerosPasos } from './primeros-pasos';
import { TeAsignaron } from './te-asignaron';
import { AvisoBeta, AvisoPrueba } from './aviso-prueba';
import { PipoManana } from './pipo-manana';
import { OportunidadesParaRecuperar } from './recuperar';
import { cosasDelDia, titularDelDia } from './saludo';
import { numerosDeHoy } from './numeros';
import { NumerosDeHoy } from './numeros-hoy';
import { PedidosDeHoy } from './pedidos-hoy';
import { LinkVisible } from '@/components/halyon/link-visible';
import { NuevosSinVer } from '@/crm/components/entrantes';
import { useRecargarAlEntrar } from '@/crm/lib/entrantes-store';
import { tituloDePagina } from '@/lib/marca';
import { respaldo, useAlCambiar } from '@/lib/tiempo-real';

const INTERVALO_MS = ACTUALIZAR_VIVO_MS;

// ─── Charlas que esperan ─────────────────────────────────────────────────────

function Espera({ c }: { c: DatosHoy['esperan'][number] }) {
  // A5: el mismo nombre que en Chats (nunca "ig:…" ni "fb:…")
  const nombre = nombreCharla(c);
  const horas = c.esperando_desde
    ? (Date.now() - new Date(c.esperando_desde).getTime()) / 3_600_000
    : 0;
  return (
    <li>
      <Link
        to={`/crm/chats?charla=${c.id}`}
        className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-paper-2"
      >
        <Avatar nombre={nombre} className="size-9" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-baseline gap-2">
            <span className="truncate text-sm font-semibold">{nombre}</span>
            {c.contact?.company && (
              <span className="hidden truncate text-2xs text-ink-soft sm:inline">
                {c.contact.company}
              </span>
            )}
          </span>
          <span className="truncate text-2sm text-ink-soft">
            {c.derivada ? (
              <span className="inline-flex items-center gap-1 font-medium text-ambar">
                <Hand className="size-3.5" /> Pide una persona
              </span>
            ) : (
              c.ultimo_mensaje_texto || 'Archivo'
            )}
          </span>
        </span>
        {c.esperando_desde && (
          <span
            className={cn(
              'shrink-0 text-2xs tabular-nums',
              horas >= 24
                ? 'font-semibold text-rojo'
                : horas >= 1
                  ? 'font-medium text-ambar'
                  : 'text-ink-soft',
            )}
          >
            {hace(c.esperando_desde)}
          </span>
        )}
        <ArrowRight className="size-4 shrink-0 text-ink-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ink" />
      </Link>
    </li>
  );
}

// ─── Tareas ──────────────────────────────────────────────────────────────────

function Tarea({ t, onHecha }: { t: HoyTarea; onHecha: (id: string) => void }) {
  const [hecha, setHecha] = useState(false);
  const atrasada = new Date(t.due_date) < new Date();
  return (
    <li
      className={cn(
        'flex items-start gap-3 px-4 py-3 transition-opacity',
        hecha && 'opacity-40',
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={hecha}
        aria-label={`Marcar como hecha: ${t.title}`}
        onClick={async () => {
          setHecha(true);
          try {
            await tasksApi.update(t.id, { status: 'hecho' });
            refrescarAlertas();
            toast.success('Tarea hecha', {
              action: {
                label: 'Deshacer',
                onClick: async () => {
                  await tasksApi.update(t.id, { status: 'pendiente' });
                  refrescarAlertas();
                  setHecha(false);
                },
              },
            });
            setTimeout(() => onHecha(t.id), 600);
          } catch (e) {
            setHecha(false);
            toast.error((e as Error).message);
          }
        }}
        className={cn(
          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors',
          hecha
            ? 'border-verde bg-verde text-white'
            : 'border-line-strong hover:border-ink',
        )}
      >
        {hecha && <Check className="size-3.5" strokeWidth={3} />}
      </button>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className={cn('text-sm leading-snug', hecha && 'line-through')}
        >
          {t.title}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 text-2xs text-ink-soft">
          <span className={cn(atrasada && 'font-semibold text-rojo')}>
            {atrasada ? `Venció ${cuando(t.due_date)}` : cuando(t.due_date)}
          </span>
          {t.contact && (
            <Link
              to={`/crm/contactos/${t.contact.id}`}
              className="hover:text-ink hover:underline"
            >
              {t.contact.name}
            </Link>
          )}
        </span>
      </span>
    </li>
  );
}

// ─── Oportunidades ───────────────────────────────────────────────────────────

function Oportunidad({
  o,
  motivo,
  onCambio,
}: {
  o: OportunidadHoy;
  motivo: 'atrasada' | 'sin_paso' | 'quieta';
  onCambio: () => void;
}) {
  const { workspace } = useWorkspace();
  const etapas = etapasDe(workspace);
  const [editar, setEditar] = useState(false);
  const razon =
    motivo === 'atrasada'
      ? `Paso atrasado: ${o.proxima_accion}`
      : motivo === 'sin_paso'
        ? 'Sin próximo paso'
        : `Hace ${plural(o.dias_en_etapa, 'día', 'días')} en ${etapaPorId(o.stage, etapas).nombre}`;
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex items-start gap-3">
        <SemaforoPunto valor={o.semaforo} className="mt-1.5" />
        <div className="min-w-0 flex-1">
          <Link
            to={`/crm/embudo?oportunidad=${o.id}`}
            className="block truncate text-sm font-semibold hover:underline"
          >
            {o.title}
          </Link>
          <p className="truncate text-2xs text-ink-soft">
            {[o.contact?.name, o.contact?.company].filter(Boolean).join(' · ')}
            {o.monto != null && (
              <span className="tabular-nums">
                {' '}
                · {monto(o.monto, o.moneda ?? 'ARS')}
              </span>
            )}
          </p>
          <p
            className={cn(
              'mt-1 text-2sm',
              motivo === 'atrasada' ? 'text-rojo' : 'text-ambar',
            )}
          >
            {razon}
            {motivo === 'atrasada' && o.proxima_accion_at && (
              <span className="text-ink-soft">
                {' '}
                · {cuando(o.proxima_accion_at)}
              </span>
            )}
          </p>
        </div>
        <div className="hidden shrink-0 sm:block">
          <EtapaChip etapa={o.stage} etapas={etapas} />
        </div>
      </div>
      {editar ? (
        <div className="ps-5">
          <ProximoPaso
            leadId={o.id}
            accion={motivo === 'sin_paso' ? null : o.proxima_accion}
            fecha={o.proxima_accion_at}
            onGuardado={() => {
              setEditar(false);
              onCambio();
            }}
          />
        </div>
      ) : (
        <div className="flex gap-2 ps-5">
          <Button size="sm" variant="outline" onClick={() => setEditar(true)}>
            {motivo === 'sin_paso'
              ? 'Definir próximo paso'
              : 'Actualizar el paso'}
          </Button>
          {o.contact && (
            <Button size="sm" variant="ghost" asChild>
              <Link to={`/crm/contactos/${o.contact.id}`}>Ver ficha</Link>
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

// ─── Turnos ──────────────────────────────────────────────────────────────────

function TurnosDeHoy({ turnos }: { turnos: TurnoHoy[] }) {
  const ahora = Date.now();
  // CV-67: "Turnos", "Clases" o "Reservas" de hoy, según el negocio
  const { tipo, textos } = useTipoNegocio();
  const siguiente = turnos.find(
    (t) =>
      new Date(t.end_at).getTime() > ahora &&
      !['completed', 'no_show'].includes(t.status),
  );
  return (
    <Seccion
      titulo={tipo === 'clases' ? 'Anotados de hoy' : `${textos.seccion} de hoy`}
      cantidad={turnos.length}
      accion={
        <Link
          to="/crm/turnos"
          className="text-2sm font-medium text-ink-soft hover:text-ink"
        >
          Ver todos
        </Link>
      }
    >
      {turnos.length ? (
        <Panel className="mt-2 overflow-hidden">
          <ul className="divide-y divide-line-soft">
            {turnos.map((t) => {
              const pasado = new Date(t.end_at).getTime() <= ahora;
              const est = ESTADO[t.status];
              const esSiguiente = t.id === siguiente?.id;
              return (
                <li key={t.id}>
                  <Link
                    to={t.reserva ? `/crm/turnos?reserva=${t.id}` : `/crm/turnos?turno=${t.id}`}
                    className={cn(
                      'flex items-center gap-3 px-4 py-3 transition-colors hover:bg-paper-2',
                      esSiguiente && 'bg-paper-2/60',
                    )}
                  >
                    <span
                      className={cn(
                        'w-12 shrink-0 text-base font-semibold tabular-nums',
                        pasado && 'text-ink-faint',
                      )}
                    >
                      {hora(t.start_at)}
                    </span>
                    <span
                      className={cn(
                        'h-8 w-[3px] shrink-0 rounded-full',
                        est.barra,
                      )}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span
                        className={cn(
                          'truncate text-sm font-medium',
                          pasado && 'text-ink-soft',
                        )}
                      >
                        {t.a_nombre_de ||
                          t.contact?.name ||
                          t.contact_name_snapshot ||
                          'Sin nombre'}
                      </span>
                      <span className="truncate text-2xs text-ink-soft">
                        {[t.service?.name, t.staff?.name]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    {esSiguiente ? (
                      <Chip>Siguiente</Chip>
                    ) : PENDIENTE.includes(t.status) ||
                      t.status === 'no_show' ||
                      t.status === 'completed' ? (
                      <Chip tono={est.tono}>{est.nombre}</Chip>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : (
        <Vacio
          compacto
          icon={CalendarClock}
          titulo={`Sin ${textos.varios} hoy`}
          texto={
            tipo === 'gastronomia'
              ? 'Las que tomes vos o hagan tus clientes online aparecen acá.'
              : tipo === 'clases'
                ? 'Los anotados que sumes vos o se anoten online aparecen acá.'
                : 'Los que agendes vos o saquen tus clientes online aparecen acá.'
          }
        />
      )}
    </Seccion>
  );
}

// ─── Reuniones ───────────────────────────────────────────────────────────────

function ReunionesDeHoy({
  reuniones,
  className,
}: {
  reuniones: DatosHoy['reuniones'];
  className?: string;
}) {
  const t = useTextos();
  return (
    <Seccion
      titulo={`${t.reuniones} de hoy`}
      cantidad={reuniones.length}
      className={className}
    >
      {reuniones.length ? (
        <ol className="mt-2 flex flex-col">
          {reuniones.map((r) => {
            const ahora = Date.now();
            const enCurso =
              new Date(r.inicio).getTime() <= ahora &&
              new Date(r.fin).getTime() > ahora;
            const pronto =
              !enCurso && new Date(r.inicio).getTime() - ahora < 15 * 60_000;
            return (
              <li
                key={r.id}
                className="relative flex gap-3 pb-5 ps-1 last:pb-0"
              >
                <span
                  className="absolute top-2 bottom-0 left-[9px] w-px bg-line [li:last-child>&]:hidden"
                  aria-hidden="true"
                />
                <span
                  className={cn(
                    'relative mt-1.5 size-[11px] shrink-0 rounded-full border-2',
                    enCurso
                      ? 'border-primario bg-primario'
                      : 'border-line-strong bg-paper',
                  )}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-2sm tabular-nums text-ink-soft">
                    {hora(r.inicio)} a {hora(r.fin)}
                    {enCurso && (
                      <span className="ms-2 font-semibold text-ink">
                        Ahora
                      </span>
                    )}
                  </p>
                  <p className="truncate text-sm font-medium">{r.titulo}</p>
                  {r.contact && (
                    <Link
                      to={`/crm/contactos/${r.contact.id}`}
                      className="text-2xs text-ink-soft hover:underline"
                    >
                      {[r.contact.name, r.contact.company]
                        .filter(Boolean)
                        .join(' · ')}
                    </Link>
                  )}
                  {r.meet_url && (enCurso || pronto) && (
                    <Button asChild size="sm" className="mt-2">
                      <a
                        href={r.meet_url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Video /> Entrar a Meet
                      </a>
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <Vacio
          compacto
          titulo={`Sin ${t.reuniones.toLowerCase()} hoy`}
          texto={
            t.reunion === 'reunión'
              ? 'Las que agende el agente o el equipo aparecen acá con su link de Meet.'
              : 'Las que agende el agente o el equipo aparecen acá.'
          }
        />
      )}
    </Seccion>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────

/** Laboratorio de Pipo → Cómo responde, donde se revisa lo que aprendió (05/10). */
const LINK_APRENDIZAJE = '/crm/ajustes?seccion=laboratorio&pestana=instrucciones';

export function HoyPage() {
  const { nombre } = useYo();
  const { role, workspace, permisos, veEquipo } = useWorkspace();
  const gestion = role === 'owner' || role === 'admin';
  const [todo, setTodo] = useState(false);
  const [d, setD] = useState<DatosHoy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tareaNueva, setTareaNueva] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setD(await hoyApi.get(todo));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [todo]);
  // Un turno o una reserva que entra se ve enseguida en Hoy (T13)
  useRecargarAlEntrar(cargar);

  useEffect(() => {
    document.title = tituloDePagina('Hoy');
    cargar();
    // Menos consultas (05/10): con el tiempo real, esto es respaldo cada 4 vueltas (60 s)
    const toca = respaldo(4);
    const t = setInterval(() => document.visibilityState === 'visible' && toca() && cargar(), INTERVALO_MS);
    return () => clearInterval(t);
  }, [cargar]);
  // CV-30: lo que cambia se ve al instante (con el canal andando)
  useAlCambiar(['turnos', 'charlas', 'tareas', 'avisos', 'pedidos'], () => cargar());

  const tareas = useMemo(
    () => (d ? [...d.tareas.vencidas, ...d.tareas.hoy] : []),
    [d],
  );
  const oportunidades = useMemo(
    () =>
      d
        ? [
            ...d.oportunidades.atrasadas.map((o) => ({
              o,
              motivo: 'atrasada' as const,
            })),
            ...d.oportunidades.sin_paso.map((o) => ({
              o,
              motivo: 'sin_paso' as const,
            })),
            ...d.oportunidades.quietas.map((o) => ({
              o,
              motivo: 'quieta' as const,
            })),
          ]
        : [],
    [d],
  );
  const primerNombre = nombre.split(' ')[0];
  const t = useTextos();
  const vende = d?.perfil?.ventas ?? true;
  const { tipo, textos: deTurnos } = useTipoNegocio();
  const cosas = useMemo(() => (d ? cosasDelDia(d, { ...t, turno: deTurnos.uno, turnos: deTurnos.varios }) : []), [d, t, deTurnos]);
  const conReuniones = vende || (d?.reuniones.length ?? 0) > 0;
  // Primeros pasos: siempre en una línea con el que sigue, y se despliegan (Maxi, 04/10: acordeón)

  // 04/10: el Hoy rediseñado de ventas e inmobiliaria, igual a las maquetas de Maxi
  if (d && vende) {
    const inmo = esInmobiliaria(workspace);
    // CV-144: esperan, vencidas y sin seguimiento van en las tarjetas de arriba; en la tira queda el resto
    const numeros = numerosDeHoy(d, { rubro: inmo ? 'inmobiliaria' : 'ventas', linkEsperan: linkEsperan(d.esperan), equipo: d.alcance === 'equipo' });
    const avisos: Aviso[] = [];
    // 05/10: lo que Pipo aprendió de las charlas espera que el dueño lo revise (nunca se aplica solo)
    if (d.aprendizaje_nuevas) avisos.push({ tono: 'ambar', texto: `Pipo aprendió ${d.aprendizaje_nuevas === 1 ? 'algo' : `${d.aprendizaje_nuevas} cosas`} de tus últimas charlas: revisalo`, to: LINK_APRENDIZAJE });
    // CV-170: los pedidos por confirmar y los atrasados ya van en las tarjetas de arriba y en "Pedidos en curso"
    const quitarTarea = (id: string) => setD((x) => (x ? { ...x, tareas: { vencidas: x.tareas.vencidas.filter((y) => y.id !== id), hoy: x.tareas.hoy.filter((y) => y.id !== id) } } : x));
    return (
      <div className="flex w-full flex-col gap-6 px-4 pt-4 pb-6 sm:px-6 lg:px-8 lg:pt-6">
        {/* CV-155 (Maxi, 11/10): los primeros pasos van en una tarjeta chica al lado de "Tu agenda" (TarjetaPasos), no arriba */}
        <EncabezadoHoy nombre={primerNombre} todo={todo} onTodo={setTodo} conAlcance={ofrecerTodoElEquipo({ veEquipo, personas: d.equipo ?? 1 })} />
        <NumerosDeHoy numeros={numeros} />
        <PipoManana equipo={todo} />
        {avisos.length > 0 && <TiraDeAvisos titulo="Para atender" avisos={avisos} />}
        {/* Tanda 16: lo que otra persona le pasó y sigue pendiente */}
        <TeAsignaron items={d.te_asignaron} />
        {workspace?.en_beta ? <AvisoBeta /> : workspace?.prueba && <AvisoPrueba prueba={workspace.prueba} />}
        {/* Hoy con Pedidos (Maxi, 12/10): los pedidos en curso, siempre a la vista */}
        {d.pedidos && <PedidosDeHoy pedidos={d.pedidos} />}
        {inmo ? (
          <HoyInmobiliaria d={d} textos={t} conReportes={gestion || !!permisos.reportes} />
        ) : (
          <HoyVentas d={d} textos={t} onTareaHecha={quitarTarea} conReportes={gestion || !!permisos.reportes} />
        )}
      </div>
    );
  }

  // 04/10: el Hoy rediseñado de los rubros de turnos, igual a las maquetas de Maxi
  const rediseno = !!d && !vende && d.perfil?.turnos;
  if (rediseno && d) {
    const ahora = new Date();
    const clases = tipo === 'clases';
    const mesas = tipo === 'gastronomia';
    // CV-144: por confirmar, esperan y vencidas van en las tarjetas de arriba; en la tira queda el resto
    const numeros = numerosDeHoy(d, { rubro: 'turnos', linkEsperan: linkEsperan(d.esperan), uno: deTurnos.uno, varios: deTurnos.varios, equipo: d.alcance === 'equipo' });
    const avisos: Aviso[] = [];
    // 05/10: lo que Pipo aprendió de las charlas espera que el dueño lo revise (nunca se aplica solo)
    if (d.aprendizaje_nuevas) avisos.push({ tono: 'ambar', texto: `Pipo aprendió ${d.aprendizaje_nuevas === 1 ? 'algo' : `${d.aprendizaje_nuevas} cosas`} de tus últimas charlas: revisalo`, to: LINK_APRENDIZAJE });
    // CV-176: con Pedidos, la tarjeta de tareas vencidas le deja el lugar a los pedidos y el aviso pasa a la tira
    const vencidas = d.tareas.vencidas.length;
    if (d.pedidos && vencidas) avisos.push({ tono: 'rojo', texto: vencidas === 1 ? '1 tarea vencida' : `${vencidas} tareas vencidas`, to: '/crm/tareas?filtro=vencidas' });
    return (
      <div className="flex w-full flex-col gap-6 px-4 pt-4 pb-6 sm:px-6 lg:px-8 lg:pt-6">
        {/* CV-155 (Maxi, 11/10): los primeros pasos van en una tarjeta chica al lado de "Tu agenda" (TarjetaPasos), no arriba */}
        <EncabezadoHoy
          nombre={primerNombre}
          todo={todo}
          onTodo={setTodo}
          conAlcance={!clases && !mesas && ofrecerTodoElEquipo({ veEquipo, personas: d.equipo ?? 1 })}
          accion={
            role !== 'viewer' && (
              <Button asChild className={cn(!clases && !mesas && 'hidden lg:inline-flex')}>
                <Link to="/crm/turnos?nuevo=1">
                  <Plus /> {deTurnos.uno.charAt(0).toUpperCase() + deTurnos.uno.slice(1)}
                </Link>
              </Button>
            )
          }
        />
        <NumerosDeHoy numeros={numeros} />
        <PipoManana equipo={todo} />
        {(avisos.length > 0 || (!clases && !mesas && !!proximoTurnoDe(d.turnos?.hoy ?? [], ahora.getTime()))) && (
          <TiraDeAvisos titulo="Para atender" avisos={avisos} extra={!clases && !mesas && avisos.length <= 2 && proximoTurnoDe(d.turnos?.hoy ?? [], ahora.getTime()) ? <ProximoTurno turnos={d.turnos?.hoy ?? []} ahora={ahora.getTime()} /> : undefined} />
        )}
        <NuevosSinVer enHoy />
        {/* Tanda 16: lo que otra persona le pasó y sigue pendiente */}
        <TeAsignaron items={d.te_asignaron} />
        {workspace?.en_beta ? <AvisoBeta /> : workspace?.prueba && <AvisoPrueba prueba={workspace.prueba} />}
        {/* CV-176: un restaurante de reservas (o turnos, o clases) con Pedidos */}
        {d.pedidos && <PedidosDeHoy pedidos={d.pedidos} />}
        {clases ? (
          <HoyClases d={d} onCambio={cargar} />
        ) : mesas ? (
          <HoyMesas d={d} onCambio={cargar} />
        ) : (
          <HoyTurnos d={d} ahora={ahora} puedeAgendar={role !== 'viewer'} conReportes={gestion || !!permisos.reportes} onCambio={cargar} textos={deTurnos} />
        )}
      </div>
    );
  }

  return (
    <div className="container-fluid flex max-w-[1180px] flex-col gap-8 pt-6 pb-10 lg:pt-10">
      <header className="flex flex-col gap-3">
        <EncabezadoHoy nombre={primerNombre} todo={todo} onTodo={setTodo} conAlcance={ofrecerTodoElEquipo({ veEquipo, personas: d?.equipo ?? 1 })} />
        {/* P6: Pipo a la mañana, con lo más importante del día */}
        <PipoManana equipo={todo} />
        <h2 className="max-w-[34ch] text-2xl leading-[1.2] font-semibold tracking-[-0.025em] text-balance">
          {d ? (
            titularDelDia(cosas, { pasos: d.primeros_pasos, ventas: d.perfil?.ventas, tipo })
          ) : (
            <span
              className="inline-block h-9 w-3/4 animate-pulse rounded-md bg-paper-2"
              aria-label="Cargando"
            />
          )}
        </h2>
        {cosas.length > 0 && (
          <ul className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Lo que necesita tu atención">
            {cosas.map((c) => (
              <li key={c.id}>
                <Link to={c.link} className="group inline-flex items-center gap-2 text-base text-ink" data-tono={c.tono}>
                  {c.tono === 'gris' ? (
                    <CalendarClock className="size-4 shrink-0 text-ink-soft" aria-hidden="true" />
                  ) : (
                    <span className={cn('size-2.5 shrink-0 rounded-full', c.tono === 'rojo' ? 'bg-rojo-punto' : 'bg-ambar')} aria-hidden="true" />
                  )}
                  <span className={cn('group-hover:underline underline-offset-2', c.tono === 'gris' && 'text-ink-soft')}>{c.texto}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </header>

      {error && !d ? (
        <Vacio
          titulo="No pudimos cargar tu día"
          texto={error}
          accion={
            <Button variant="outline" onClick={cargar}>
              Probar de nuevo
            </Button>
          }
        />
      ) : !d ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex flex-col gap-4">
            <Skeleton className="h-40 w-full rounded-xl" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
          <Skeleton className="h-60 w-full rounded-xl" />
        </div>
      ) : (
        <>
          {/* T13: lo que entró por la página o el agente y nadie vio, bien arriba */}
          <NuevosSinVer enHoy />
          {/* Tanda 16: lo que otra persona le pasó y sigue pendiente */}
          <TeAsignaron items={d.te_asignaron} />
          {workspace?.en_beta ? <AvisoBeta /> : workspace?.prueba && <AvisoPrueba prueba={workspace.prueba} />}
          {/* Una cuenta nueva ve los primeros pasos abiertos, como primera acción; con movimiento, en una línea */}
          {d.primeros_pasos && workspace && <PrimerosPasos datos={d.primeros_pasos} workspaceId={workspace.id} compacto />}
          {/* CV-72: la pieza principal, el día entero de un vistazo */}
          <TuDia d={d} puedeAgendar={role !== 'viewer'} />
          <PanelDelDia d={d} t={t} vende={vende} />
          {vende && <OportunidadesParaRecuperar todo={todo} conIA={!!workspace?.ai_features_enabled && permisos.asistente} textoOportunidades={t.oportunidades} />}
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-8">
              {d.reuniones.length > 0 && (
                <ReunionesDeHoy reuniones={d.reuniones} className="lg:hidden" />
              )}
              {/* CV-72: esperan y tareas, lado a lado en la compu */}
              <div className={cn('grid min-w-0 grid-cols-1 items-start gap-8', d.esperan.length > 0 && 'xl:grid-cols-2')}>
              {/* Charlas (CV-72: si nadie espera, ya lo dice la línea de arriba) */}
              {d.esperan.length > 0 && (
              <Seccion
                titulo="Esperan tu respuesta"
                cantidad={d.esperan.length}
                accion={
                  <Link
                    to={linkEsperan(d.esperan)}
                    className="text-2sm font-medium text-ink-soft hover:text-ink"
                  >
                    Ver todas
                  </Link>
                }
              >
                {d.esperan.length ? (
                  <Panel className="mt-2 overflow-hidden">
                    <ul className="divide-y divide-line-soft">
                      {d.esperan.slice(0, 8).map((c) => (
                        <Espera key={c.id} c={c} />
                      ))}
                    </ul>
                    {d.esperan.length > 8 && (
                      <Link
                        to={linkEsperan(d.esperan)}
                        className="block border-t border-line-soft px-4 py-2.5 text-2sm font-medium text-ink-soft hover:bg-paper-2 hover:text-ink"
                      >
                        Y{' '}
                        {plural(
                          d.esperan.length - 8,
                          'charla más',
                          'charlas más',
                        )}
                      </Link>
                    )}
                  </Panel>
                ) : (
                  <Vacio
                    compacto
                    icon={MessagesSquare}
                    titulo="Nadie espera respuesta"
                    texto="Respondiste todo. Si escribe alguien nuevo, aparece acá."
                  />
                )}
              </Seccion>
              )}

              {/* Tareas */}
              <Seccion
                titulo="Tareas"
                cantidad={tareas.length}
                accion={
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setTareaNueva(true)}
                  >
                    <Plus /> Tarea
                  </Button>
                }
              >
                {tareaNueva && (
                  <NuevaTareaRapida
                    className="mt-2"
                    onListo={(creada) => {
                      setTareaNueva(false);
                      if (creada) cargar();
                    }}
                  />
                )}
                {tareas.length ? (
                  <Panel className="mt-2 overflow-hidden">
                    <ul className="divide-y divide-line-soft">
                      {tareas.map((t) => (
                        <Tarea
                          key={t.id}
                          t={t}
                          onHecha={(id) =>
                            setD((x) =>
                              x
                                ? {
                                    ...x,
                                    tareas: {
                                      vencidas: x.tareas.vencidas.filter(
                                        (y) => y.id !== id,
                                      ),
                                      hoy: x.tareas.hoy.filter(
                                        (y) => y.id !== id,
                                      ),
                                    },
                                  }
                                : x,
                            )
                          }
                        />
                      ))}
                    </ul>
                  </Panel>
                ) : (
                  !tareaNueva && (
                    <Vacio
                      compacto
                      titulo="No hay tareas para hoy"
                      texto="Las que agendes para hoy o que se atrasen aparecen acá."
                    />
                  )
                )}
              </Seccion>
              </div>

              {d.turnos && <TurnosDeHoy turnos={d.turnos.hoy} />}

              {/* Oportunidades */}
              {vende && (
                <Seccion
                  titulo={`${t.oportunidades} para mover`}
                  cantidad={oportunidades.length}
                  accion={
                    <Link
                      to="/crm/embudo"
                      className="text-2sm font-medium text-ink-soft hover:text-ink"
                    >
                      Ir a {t.embudo.toLowerCase()}
                    </Link>
                  }
                >
                  <p className="text-2sm text-ink-soft">
                    Cada {t.oportunidad} abierta necesita un próximo paso con
                    fecha. Si no, se enfría.
                  </p>
                  {oportunidades.length ? (
                    <Panel className="mt-2 overflow-hidden">
                      <ul className="divide-y divide-line-soft">
                        {oportunidades.slice(0, 10).map(({ o, motivo }) => (
                          <Oportunidad
                            key={o.id}
                            o={o}
                            motivo={motivo}
                            onCambio={cargar}
                          />
                        ))}
                      </ul>
                    </Panel>
                  ) : (
                    <Vacio
                      compacto
                      titulo="Todo en movimiento"
                      texto={`Todas las ${t.oportunidades.toLowerCase()} tienen un próximo paso al día.`}
                    />
                  )}
                </Seccion>
              )}
            </div>

            {/* Columna del día */}
            <aside className="flex min-w-0 flex-col gap-8 lg:sticky lg:top-[calc(var(--carteles-arriba,0px)+1.5rem)]">
              {d.plata && <PlataDeLaSemana plata={d.plata} conReportes={gestion || permisos.reportes} />}
              {conReuniones && (
                <ReunionesDeHoy
                  reuniones={d.reuniones}
                  className="hidden lg:flex"
                />
              )}
              <Seccion
                titulo={
                  d.alcance === 'equipo'
                    ? 'El equipo esta semana'
                    : 'Esta semana'
                }
              >
                {/* H4: con todo en cero, una línea en vez de una tarjeta llena de ceros */}
                {(d.turnos && vende ? (d.numeros.turnos_semana ?? 0) + (d.numeros.atendidos_semana ?? 0) + (d.numeros.no_vinieron_semana ?? 0) : 0) +
                  (d.numeros.charlas_semana ?? 0) +
                  (conReuniones ? (d.numeros.reuniones_semana ?? 0) : 0) ===
                0 ? (
                  <p className="mt-2 rounded-2xl border border-borde-suave bg-panel shadow-apoyado px-4 py-3 text-2sm text-ink-soft" data-semana-vacia>
                    {d.turnos && vende
                      ? 'Esta semana todavía no hubo turnos ni charlas nuevas.'
                      : conReuniones
                        ? `Esta semana no entraron charlas nuevas ni hay ${t.reuniones.toLowerCase()} agendadas.`
                        : 'Esta semana no entraron charlas nuevas.'}
                  </p>
                ) : (
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-4 rounded-2xl border border-borde-suave bg-panel shadow-apoyado px-4 py-4">
                  {d.turnos && vende && (
                    <>
                      <div>
                        <dt className="text-2xs text-ink-soft">Turnos</dt>
                        <dd className="text-xl font-semibold tabular-nums">
                          {d.numeros.turnos_semana ?? 0}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-2xs text-ink-soft">Vinieron</dt>
                        <dd className="text-xl font-semibold tabular-nums">
                          {d.numeros.atendidos_semana ?? 0}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-2xs text-ink-soft">No vinieron</dt>
                        <dd
                          className={cn(
                            'text-xl font-semibold tabular-nums',
                            (d.numeros.no_vinieron_semana ?? 0) > 0 &&
                              'text-rojo',
                          )}
                        >
                          {d.numeros.no_vinieron_semana ?? 0}
                        </dd>
                      </div>
                    </>
                  )}
                  <div>
                    <dt className="text-2xs text-ink-soft">Charlas nuevas</dt>
                    <dd className="text-xl font-semibold tabular-nums">
                      {d.numeros.charlas_semana}
                    </dd>
                  </div>
                  {conReuniones && (
                    <div>
                      <dt className="text-2xs text-ink-soft">
                        {t.reuniones} agendadas
                      </dt>
                      <dd className="text-xl font-semibold tabular-nums">
                        {d.numeros.reuniones_semana}
                      </dd>
                    </div>
                  )}
                </dl>
                )}
                {(gestion || permisos.reportes) && (
                  <Link
                    to="/crm/reportes?periodo=7d"
                    className="mt-2 inline-flex items-center gap-1 text-2sm font-medium text-ink-soft hover:text-ink"
                  >
                    Ver reportes <ArrowRight className="size-3.5" />
                  </Link>
                )}
              </Seccion>

              {d.turnos?.link && (
                <Panel className="flex flex-col gap-2 px-4 py-4">
                  <p className="text-sm font-semibold">
                    {tipo === 'gastronomia' ? 'Tu página para reservar mesa' : tipo === 'clases' ? 'Tu página para anotarse a las clases' : 'Tu página para sacar turno'}
                  </p>
                  <p className="text-2sm text-ink-soft">
                    Pasala por WhatsApp o ponela en tu Instagram: {tipo === 'gastronomia' ? 'las reservas entran solas.' : tipo === 'clases' ? 'los alumnos se anotan solos.' : 'los turnos entran solos.'}
                  </p>
                  <LinkVisible link={d.turnos!.link!} />
                </Panel>
              )}

              {vende && !d.esperan.length && !tareas.length && (
                <Panel className="flex flex-col gap-2 px-4 py-4">
                  <p className="text-sm font-semibold">¿Un rato libre?</p>
                  <p className="text-2sm text-ink-soft">
                    Buen momento para cargar contactos nuevos o escribirle a
                    quien quedó en seguimiento.
                  </p>
                  <Button
                    asChild
                    size="sm"
                    variant="outline"
                    className="self-start"
                  >
                    <Link to="/crm/contactos?nuevo=1">
                      <Search /> Cargar un contacto
                    </Link>
                  </Button>
                </Panel>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
