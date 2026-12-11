/**
 * Clases (T1, Bloque 12): para los negocios que dan clases con cupo. Cada
 * clase del día con sus lugares y sus anotados; desde acá se anota gente, se
 * marca quién vino y se ve qué clase está por llenarse. Los turnos de una
 * persona (una clase particular, un masaje) van abajo, como siempre.
 */
import { useCallback, useEffect, useState } from 'react';
import { ACTUALIZAR_VIVO_MS } from '@/crm/lib/intervalos';
import { CalendarClock, ClipboardCheck, Copy, ExternalLink, GraduationCap, MoreHorizontal, Plus, Repeat, Settings2, Users, XCircle } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { fijasApi, turnosApi, type ApiTurno, type ClaseDelDia, type ConfigTurnos, type Feriado, type FijoEnClase, type InscripcionFija, type PersonaTurno, type ServicioTurno, type TuDia } from '@/lib/crm-api';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { BotonConfigurar } from '@/crm/pages/configurar-seccion';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { NuevosSinVer } from '@/crm/components/entrantes';
import { useRecargarAlEntrar } from '@/crm/lib/entrantes-store';
import { anotadosAClases, seAnotaEn } from '@/crm/lib/turnos-tipo';
import { hora, plural } from '@/lib/formato';
import { useEsCompu } from '@/lib/pantalla';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Chip, Vacio } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { NuevoTurno } from './nuevo-turno';
import { PasarLista } from './pasar-lista';
import { AtajosDelCelular, ParaVolver } from './para-volver';
import { MoverSemana, TiraDeDias, useDiaElegido } from './semana';
import { TurnoSheet } from './turno-sheet';
import { GrillaDia } from './grilla-dia';
import { AlumnosFijos, SesionDialog } from './fijos';
import { diaISO, ESTADO, estadoDelDia, nombreEnAgenda, PENDIENTE, resumenDelDia, sumarDias } from './util';
import { tituloDePagina } from '@/lib/marca';
import { BotonSemana } from './semana';
import { respaldo, useAlCambiar } from '@/lib/tiempo-real';

type Config = { config: ConfigTurnos; servicios: ServicioTurno[]; equipo: PersonaTurno[]; link: string | null; feriados?: Feriado[] };

/** K2: en el celular, cuántos alumnos se ven antes de "Ver más". */
const PRIMEROS_EN_CELULAR = 6;

const dfLargo = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });

/** Una clase del día: cuántos van, cuántos entran y quiénes son. */
function Clase({
  clase,
  anotados,
  soloLectura,
  onAnotar,
  onTurno,
  onFijo,
  onSesion,
  onRecargar,
}: {
  clase: ClaseDelDia;
  anotados: ApiTurno[];
  soloLectura: boolean;
  onAnotar: () => void;
  onTurno: (t: ApiTurno) => void;
  onFijo: (f: FijoEnClase) => void;
  onSesion: (accion: 'cancelar' | 'mover') => void;
  onRecargar: () => void;
}) {
  const van = clase.cupo - clase.lugares;
  const llena = clase.lugares === 0;
  const pasada = new Date(clase.fin).getTime() < Date.now();
  const fijos = clase.fijos ?? [];
  // K2: en el celular se ven los primeros y "Ver todos" (si no, cada clase es larguísima)
  const [verTodos, setVerTodos] = useState(false);
  // C3: pasar lista, desde que empezó la clase
  const [lista, setLista] = useState(false);
  const empezo = new Date(clase.inicio).getTime() <= Date.now();
  const total = fijos.length + anotados.length;
  const escondido = (i: number) => !verTodos && i >= PRIMEROS_EN_CELULAR && 'max-sm:hidden';
  // AU-50: la clase se canceló o se movió entera: se ve igual, con lo que pasó
  if (clase.sesion) {
    return (
      <article className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 text-ink-soft sm:p-5" data-clase={clase.nombre} data-hora={clase.hora} data-sesion={clase.sesion.estado}>
        <span className="w-14 shrink-0 text-xl leading-7 font-semibold tabular-nums line-through">{clase.hora}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold">{clase.nombre}</span>
          <span className="text-2sm">
            {clase.sesion.estado === 'cancelada' ? 'Se canceló esta clase' : `Se pasó al ${new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric' }).format(new Date(clase.sesion.nuevo_inicio!))} a las ${hora(clase.sesion.nuevo_inicio!)}`}
            {clase.sesion.motivo ? ` · ${clase.sesion.motivo}` : ''}
          </span>
        </span>
      </article>
    );
  }
  return (
    <article className={cn('flex flex-col gap-3 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5', pasada && 'opacity-70')} data-clase={clase.nombre} data-hora={clase.hora}>
      <header className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <span className="w-14 shrink-0 text-xl leading-7 font-semibold tabular-nums">{clase.hora}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base leading-7 font-semibold">{clase.nombre}</h3>
          <p className="text-2xs text-ink-soft tabular-nums">
            hasta las {hora(clase.fin)}
            {clase.movida_de ? ` · se pasó de las ${hora(clase.movida_de)}` : ''}
          </p>
        </div>
        {/* En el celular va en su propio renglón: si no, le come el lugar al nombre de la clase */}
        <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-between">
          {/* K1 (auditoría): el cupo ya se ve en la barra ("8 de 15"); el aviso, solo cuando está por llenarse */}
          {llena ? <Chip tono="ambar">Completa</Chip> : clase.lugares <= 2 ? <Chip tono="ambar">{clase.lugares === 1 ? 'Queda 1 lugar' : `Quedan ${clase.lugares} lugares`}</Chip> : null}
          <div className="flex items-center gap-1">
            {!soloLectura && empezo && fijos.length + anotados.length > 0 && (
              <Button variant={pasada ? 'primary' : 'outline'} onClick={() => setLista(true)} data-pasar-lista-boton>
                <ClipboardCheck /> Pasar lista
              </Button>
            )}
            {!soloLectura && seAnotaEn(clase) && (
              <Button variant="outline" onClick={onAnotar} data-anotar>
                <Plus /> Anotar
              </Button>
            )}
            {!soloLectura && !pasada && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon" variant="ghost" aria-label={`Más opciones de ${clase.nombre} de las ${clase.hora}`} data-menu-clase>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => onSesion('mover')} data-mover-clase>
                    <CalendarClock /> Cambiar el horario de esta clase
                  </DropdownMenuItem>
                  <DropdownMenuItem className="text-rojo" onSelect={() => onSesion('cancelar')} data-cancelar-clase>
                    <XCircle /> Cancelar esta clase
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </header>
      <div className="flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-paper-2" aria-hidden="true">
          <div className={cn('h-full rounded-full', llena ? 'bg-amarillo' : 'bg-verde')} style={{ width: `${Math.min(100, (van / clase.cupo) * 100)}%` }} />
        </div>
        <span className="flex shrink-0 items-center gap-1 text-2sm font-medium tabular-nums" data-van>
          <Users className="size-3.5 text-ink-faint" /> {van} de {clase.cupo}
        </span>
      </div>
      {anotados.length > 0 || fijos.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {/* CL1: los que vienen fijos, con su lugar ya tomado */}
          {fijos.map((f, i) => (
            <li key={`fijo-${f.inscripcion_id}`} className={cn(escondido(i))}>
              <button
                type="button"
                onClick={() => onFijo(f)}
                disabled={soloLectura}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-paper-2 px-3 text-2sm hover:bg-paper-3 disabled:cursor-default lg:h-7"
                title={f.plan ? `Viene fijo · ${f.plan}` : 'Viene fijo'}
                data-fijo={f.nombre}
              >
                <Repeat className="size-3 text-violeta" aria-hidden="true" />
                {f.nombre}
                {f.estado === 'pendiente' ? <span className="text-2xs text-ambar">para confirmar</span> : <span className="text-2xs text-ink-soft">fijo</span>}
              </button>
            </li>
          ))}
          {/* T19: sin punto de color en cada alumno; solo se marca lo que se sale de lo normal, con texto */}
          {anotados.map((t, j) => {
            return (
              <li key={t.id} className={cn(escondido(fijos.length + j))}>
                <button
                  type="button"
                  onClick={() => onTurno(t)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-full bg-paper-2 px-3 text-2sm hover:bg-paper-3 lg:h-7',
                    (t.status === 'completed' || t.status === 'no_show') && 'text-ink-soft',
                    t.status === 'no_show' && 'line-through',
                  )}
                >
                  {t.inscripcion_id && <Repeat className="size-3 text-violeta" aria-label="Viene fijo" />}
                  {nombreEnAgenda(t)}
                  {PENDIENTE.includes(t.status) && <span className="text-2xs text-ambar">para confirmar</span>}
                  {t.status === 'completed' && <span className="text-2xs text-verde">vino</span>}
                  {t.status === 'no_show' && <span className="inline-block text-2xs text-rojo">no vino</span>}
                </button>
              </li>
            );
          })}
          {!verTodos && total > PRIMEROS_EN_CELULAR && (
            <li className="sm:hidden">
              <button type="button" onClick={() => setVerTodos(true)} className="inline-flex h-8 items-center rounded-md px-3 text-2sm font-medium text-ink underline decoration-line-strong underline-offset-4 toque-44" data-ver-todos>
                Ver {total === PRIMEROS_EN_CELULAR + 1 ? 'uno más' : `${total - PRIMEROS_EN_CELULAR} más`}
              </button>
            </li>
          )}
        </ul>
      ) : (
        <p className="text-2sm text-ink-soft">Todavía no se anotó nadie.</p>
      )}
      {lista && <PasarLista clase={clase} anotados={anotados} abierto={lista} onCerrar={() => setLista(false)} onListo={onRecargar} />}
    </article>
  );
}

export function ClasesPage() {
  const { role } = useWorkspace();
  const soloLectura = role === 'viewer';
  const gestion = role === 'owner' || role === 'admin';
  const esCompu = useEsCompu();
  const { params, diaTxt, dia, lunes, ir, esHoy } = useDiaElegido();
  const abiertoId = params.get('turno');

  const [cfg, setCfg] = useState<Config | null>(null);
  const [turnos, setTurnos] = useState<ApiTurno[] | null>(null);
  const [clases, setClases] = useState<ClaseDelDia[] | null>(null);
  // 04/10: el calendario del día (una fila por tipo de clase) y la clase elegida en él
  const [calendario, setCalendario] = useState<TuDia | null>(null);
  const [elegida, setElegida] = useState<string | null>(null);
  const [porConfirmar, setPorConfirmar] = useState<ApiTurno[]>([]);
  // Desde la ficha del cliente (T3): ?nuevo=1&contacto=… abre "Anotar" con esa persona
  const [nuevo, setNuevo] = useState<{ servicioId: string; inicio: string } | true | null>(() => (params.get('nuevo') === '1' ? true : null));
  // CL1: "Alumnos fijos" (?vista=fijos) y los pedidos de clases fijas que falta confirmar
  const vistaFijos = params.get('vista') === 'fijos';
  const [fijasPendientes, setFijasPendientes] = useState<InscripcionFija[]>([]);
  // AU-50: mover o cancelar una clase entera
  const [sesion, setSesion] = useState<{ clase: ClaseDelDia; accion: 'cancelar' | 'mover' } | null>(null);

  useEffect(() => {
    document.title = tituloDePagina('Clases');
    turnosApi
      .config()
      .then(setCfg)
      .catch((e) => toast.error((e as Error).message));
  }, []);

  const cargar = useCallback(async () => {
    try {
      const [semana, futuros, delDia, pedidos, cal] = await Promise.all([
        turnosApi.list({ desde: lunes.toISOString(), hasta: sumarDias(lunes, 7).toISOString() }),
        turnosApi.list({ desde: new Date().toISOString() }),
        turnosApi.clases(diaTxt),
        fijasApi.listar({ ver: 'pendientes' }).catch(() => ({ fijas: [] as InscripcionFija[] })),
        turnosApi.dia(diaTxt).catch(() => null),
      ]);
      setCalendario(cal);
      setTurnos(semana);
      setPorConfirmar(futuros.filter((t) => PENDIENTE.includes(t.status)));
      setClases(delDia);
      setFijasPendientes(pedidos.fijas);
    } catch (e) {
      toast.error((e as Error).message);
      setTurnos((x) => x ?? []);
      setClases((x) => x ?? []);
    }
  }, [lunes, diaTxt]);

  useEffect(() => {
    cargar();
    // Menos consultas (05/10): con el tiempo real, esto es respaldo cada 4 vueltas (60 s)
    const toca = respaldo(4);
    const t = setInterval(() => document.visibilityState === 'visible' && toca() && cargar(), ACTUALIZAR_VIVO_MS);
    return () => clearInterval(t);
  }, [cargar]);
  // CV-30: lo que cambia se ve al instante (con el canal andando)
  useAlCambiar(['turnos'], () => cargar());
  // Lo que entra por la página o el agente aparece enseguida (T11)
  useRecargarAlEntrar(cargar);

  const vivos = (turnos ?? []).filter((t) => t.status !== 'cancelled');
  const proxima = (clases ?? []).find((c) => new Date(c.fin).getTime() > Date.now()) ?? (clases ?? [])[(clases ?? []).length - 1];
  const claves = (clases ?? []).map((c) => `${c.servicio_id}|${c.inicio}`);
  const claveElegida = elegida && claves.includes(elegida) ? elegida : proxima ? `${proxima.servicio_id}|${proxima.inicio}` : null;
  const delDia = vivos.filter((t) => diaISO(new Date(t.start_at)) === diaTxt).sort((a, b) => a.start_at.localeCompare(b.start_at));
  const enClases = new Set((clases ?? []).flatMap((c) => c.turnos));
  const deAUno = delDia.filter((t) => !enClases.has(t.id) && (t.service?.cupo ?? 0) <= 1);
  // Los fijos cuentan como anotados (CL1)
  const anotadosHoy = anotadosAClases(delDia) + (clases ?? []).reduce((n, c) => n + (c.fijos?.length ?? 0), 0);

  /** CL1: tocar a un fijo abre su clase como turno (para marcar vino, no vino o que avisó que falta). */
  async function abrirFijo(clase: ClaseDelDia, f: FijoEnClase) {
    try {
      const t = await fijasApi.clase(f.inscripcion_id, { inicio: clase.inicio });
      await cargar();
      ir({ turno: t.id }, false);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  const abierto = (turnos ?? []).find((t) => t.id === abiertoId) ?? porConfirmar.find((t) => t.id === abiertoId) ?? null;
  const sinClases = cfg && !cfg.servicios.some((s) => s.active);

  const pendientesParaConfirmar = (
    <>
  {fijasPendientes.length > 0 && (
    <section data-fijas-para-confirmar>
      <h2 className="text-base font-semibold">
        Clases fijas para confirmar <span className="ms-1.5 text-ink-soft tabular-nums">{fijasPendientes.length}</span>
      </h2>
      <ul className="mt-2 flex flex-col">
        {fijasPendientes.slice(0, 6).map((f) => (
          <li key={f.id}>
            <button type="button" onClick={() => ir({ vista: 'fijos', fija: f.id })} className="-mx-2 flex w-[calc(100%+1rem)] flex-col rounded-md px-2 py-1.5 text-left hover:bg-paper-2">
              <span className="truncate text-sm font-medium">{f.nombre}</span>
              <span className="text-2xs text-ink-soft first-letter:uppercase">{f.texto}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )}
  {porConfirmar.length > 0 && (
    <section>
      <h2 className="text-base font-semibold">
        Para confirmar <span className="ms-1.5 text-ink-soft tabular-nums">{porConfirmar.length}</span>
      </h2>
      <ul className="mt-2 flex flex-col">
        {porConfirmar.slice(0, 8).map((t) => (
          <li key={t.id}>
            <button type="button" onClick={() => ir({ dia: diaISO(new Date(t.start_at)), turno: t.id }, false)} className="-mx-2 flex w-[calc(100%+1rem)] flex-col rounded-md px-2 py-1.5 text-left hover:bg-paper-2">
              <span className="truncate text-sm font-medium">{nombreEnAgenda(t)}</span>
              <span className="text-2xs text-ink-soft first-letter:uppercase">
                {t.service?.name} · {dfLargo.format(new Date(t.start_at))}, {hora(t.start_at)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )}
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="container-fluid flex flex-wrap items-center gap-x-4 gap-y-3 py-3.5 lg:py-4">
        <div className="me-auto flex min-w-0 flex-col gap-2">
          <div className="order-2 flex items-center gap-1">
            <h1 className="sr-only">Clases</h1>
            <BotonConfigurar seccion="turnos" conTexto />
            {/* CV-06: la semana (lo que antes era Agenda) */}
            <BotonSemana />
          </div>
          <p className="text-lg font-medium leading-snug tracking-[-0.02em] text-ink first-letter:uppercase" data-resumen-dia>
            {clases === null ? 'Cargando…' : `${esHoy ? 'hoy' : dfLargo.format(dia)}: ${resumenDelDia(clases.length ? `${plural(clases.length, 'clase', 'clases')} · ${plural(anotadosHoy, 'anotado', 'anotados')}` : null, estadoDelDia(cfg, dia), 'sin clases')}`}
            {porConfirmar.length + fijasPendientes.length > 0 && <span className="text-ambar"> · {porConfirmar.length + fijasPendientes.length} para confirmar en total</span>}
          </p>
        </div>
        {/* CL1: por día o los alumnos fijos */}
        <Segmentado
          etiqueta="Ver"
          rol="tab"
          actual={vistaFijos ? 'fijos' : 'dia'}
          onCambio={(v) => ir({ vista: v === 'fijos' ? 'fijos' : null, fija: null })}
          opciones={[
            { id: 'dia', nombre: 'Por día' },
            {
              id: 'fijos',
              icono: Repeat,
              nombre: (
                <>
                  Alumnos fijos
                  {fijasPendientes.length > 0 && <span className="grid size-5 place-items-center rounded-full bg-ambar-bg text-2xs font-semibold text-ambar tabular-nums">{fijasPendientes.length}</span>}
                </>
              ),
            },
          ]}
        />
        {!vistaFijos && <MoverSemana dia={dia} lunes={lunes} esHoy={esHoy} conAlgo={new Set(vivos.map((x) => diaISO(new Date(x.start_at))))} onDia={(d) => ir({ dia: d })} />}
        {!soloLectura && !vistaFijos && (
          <Button onClick={() => setNuevo(true)} disabled={!cfg || !!sinClases} data-nuevo-anotado>
            <Plus /> Anotar
          </Button>
        )}
      </div>

      <NuevosSinVer className="mx-4 mb-3 lg:mx-6" />

      {vistaFijos ? (
        <div className="container-fluid flex min-h-0 flex-1 flex-col gap-3 pb-24 lg:pb-8">
          <AlumnosFijos soloLectura={soloLectura} gestion={gestion} abierta={params.get('fija')} />
        </div>
      ) : (
      <>
      <div className="container-fluid pb-3">
        <TiraDeDias
          lunes={lunes}
          diaTxt={diaTxt}
          uno="anotado"
          varios="anotados"
          cuenta={(iso) => (turnos === null ? null : anotadosAClases(vivos.filter((t) => diaISO(new Date(t.start_at)) === iso)))}
          cerrado={(d) => !estadoDelDia(cfg, d).abierto}
          onDia={(iso) => ir({ dia: iso })}
        />
      </div>

      <div className="container-fluid flex flex-col gap-5 pb-24 lg:pb-8">
        <div className="flex min-w-0 flex-col gap-3">
          {clases === null || !cfg ? (
            <Skeleton className="h-[45vh] w-full rounded-xl" />
          ) : sinClases ? (
            <Vacio
              icon={GraduationCap}
              titulo="Primero cargá tus clases"
              texto="Qué clase es, cuántos lugares tiene y en qué días y horas se da. Con eso tus alumnos ven los lugares que quedan y se anotan solos."
              accion={
                gestion && (
                  <Button asChild>
                    <Link to="/crm/turnos/configurar?pestana=servicios">Cargar clases</Link>
                  </Button>
                )
              }
            />
          ) : (
            <>
              {/* Compu: el calendario del día y, debajo, la clase elegida con sus alumnos */}
              {esCompu && clases.length > 0 && calendario?.dia === diaTxt && calendario.filas.length > 0 && (
                <div className="rounded-2xl border border-borde-suave bg-panel shadow-apoyado px-4 pt-2 pb-1" data-calendario-dia>
                  <GrillaDia td={calendario} ahora={new Date()} puedeAgendar={false} onBloque={(b) => setElegida(b.id)} elegido={claveElegida} />
                </div>
              )}
              {clases.length ? (
                (esCompu ? clases.filter((c) => `${c.servicio_id}|${c.inicio}` === claveElegida) : clases).map((c) => (
                  <Clase
                    key={`${c.servicio_id}-${c.inicio}`}
                    clase={c}
                    anotados={delDia.filter((t) => c.turnos.includes(t.id))}
                    soloLectura={soloLectura}
                    onAnotar={() => setNuevo({ servicioId: c.servicio_id, inicio: c.inicio })}
                    onTurno={(t) => ir({ turno: t.id }, false)}
                    onFijo={(f) => abrirFijo(c, f)}
                    onRecargar={cargar}
                    onSesion={(accion) => setSesion({ clase: c, accion })}
                  />
                ))
              ) : (
                <Vacio compacto titulo="Este día no hay clases" texto={gestion ? 'Los días y las horas de cada clase se cargan en ⚙️ Configurar.' : undefined} />
              )}
              {deAUno.length > 0 && (
                <section className="mt-2 flex flex-col gap-2">
                  <h2 className="text-lg font-semibold">
                    Turnos de una persona <span className="ms-1 font-medium text-ink-soft tabular-nums">{deAUno.length}</span>
                  </h2>
                  <ul className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
                    {deAUno.map((t) => (
                      <li key={t.id}>
                        <button type="button" onClick={() => ir({ turno: t.id }, false)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper-2">
                          <span className="w-12 shrink-0 text-base font-semibold tabular-nums">{hora(t.start_at)}</span>
                          <span className={cn('h-9 w-[3px] shrink-0 rounded-full', ESTADO[t.status].barra)} />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-base font-medium">{nombreEnAgenda(t)}</span>
                            <span className="truncate text-2xs text-ink-soft">{[t.service?.name, t.staff?.name].filter(Boolean).join(' · ')}</span>
                          </span>
                          {t.status !== 'confirmed' && <Chip tono={ESTADO[t.status].tono}>{ESTADO[t.status].nombre}</Chip>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
          {/* 14/10: en el celular también (Hoy dice "Por confirmar N" y lleva acá) */}
          {!esCompu && fijasPendientes.length + porConfirmar.length > 0 && <div className="mt-4 grid divide-y divide-line-soft rounded-2xl border border-borde-suave bg-panel shadow-apoyado [&>section]:p-4">{pendientesParaConfirmar}</div>}
          <AtajosDelCelular />
        </div>

        {esCompu && cfg && (
          <aside className="grid divide-y divide-line-soft rounded-2xl border border-borde-suave bg-panel shadow-apoyado empty:hidden [&>section]:p-4 xl:auto-cols-fr xl:grid-flow-col xl:divide-x xl:divide-y-0">
            {pendientesParaConfirmar}
            <ParaVolver className="" />
            {cfg.link && (
              <section>
                <h2 className="text-base font-semibold">Tu página para anotarse</h2>
                <p className="mt-1 text-2sm text-ink-soft">Compartila en Instagram, en Google o por WhatsApp: ven los lugares que quedan y se anotan solos.</p>
                <code data-link-visible className="mt-2 block rounded-md bg-paper-2 px-2.5 py-1.5 font-mono text-2xs break-all select-all">{cfg.link}</code>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Button variant="outline" onClick={() => navigator.clipboard.writeText(cfg.link!).then(() => toast.success('Link copiado'))}>
                    <Copy /> Copiar
                  </Button>
                  <Button variant="ghost" asChild>
                    <a href={cfg.link} target="_blank" rel="noopener noreferrer">
                      <ExternalLink /> Ver
                    </a>
                  </Button>
                  {gestion && (
                    <Button variant="ghost" asChild>
                      <Link to="/crm/ajustes?seccion=pagina">
                        <Settings2 /> Ajustar
                      </Link>
                    </Button>
                  )}
                </div>
              </section>
            )}
          </aside>
        )}
      </div>

      </>
      )}

      {sesion && <SesionDialog clase={sesion.clase} accion={sesion.accion} onCerrar={() => setSesion(null)} onListo={() => cargar()} />}

      {cfg && (
        <NuevoTurno
          open={nuevo !== null}
          onOpenChange={(v) => !v && setNuevo(null)}
          servicios={cfg.servicios}
          equipo={cfg.equipo}
          diaInicial={diaTxt < diaISO(new Date()) ? diaISO(new Date()) : diaTxt}
          inicial={nuevo && nuevo !== true ? nuevo : null}
          contactoId={params.get('contacto')}
          onCreado={(t) => {
            const d = diaISO(new Date(t.start_at));
            if (d !== diaTxt) ir({ dia: d });
            else cargar();
          }}
        />
      )}
      <TurnoSheet
        turno={abierto}
        equipo={cfg?.equipo ?? []}
        soloLectura={soloLectura}
        onCerrar={() => ir({ turno: null }, false)}
        onCambio={() => cargar()}
      />
    </div>
  );
}
