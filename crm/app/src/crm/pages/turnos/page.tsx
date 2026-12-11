import { useCallback, useEffect, useMemo, useState } from 'react';
import { ACTUALIZAR_VIVO_MS } from '@/crm/lib/intervalos';
import { Calendario } from '@/components/halyon/fecha';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { BotonConfigurar } from '@/crm/pages/configurar-seccion';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import {
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Plus,
  Settings2,
} from '@/components/iconos';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  turnosApi,
  type ApiTurno,
  type ConfigTurnos,
  type Feriado,
  type PersonaTurno,
  type ServicioTurno,
  type TuDia,
} from '@/lib/crm-api';
import { hora, monto, plural } from '@/lib/formato';
import { useEsCompu } from '@/lib/pantalla';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Chip, Vacio } from '@/components/halyon/piezas';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { NuevosSinVer } from '@/crm/components/entrantes';
import { useRecargarAlEntrar } from '@/crm/lib/entrantes-store';
import { ClasesPage } from './clases-page';
import { NuevoTurno } from './nuevo-turno';
import { AtajosDelCelular, ParaVolver } from './para-volver';
import { SalonPage } from './salon-page';
import { TurnoSheet } from './turno-sheet';
import {
  cierreDelDia,
  estadoDelDia,
  resumenDelDia,
  deDiaISO,
  diaISO,
  esDiaISO,
  ESTADO,
  nombreEnAgenda,
  PENDIENTE,
  sumarDias,
} from './util';
import { tituloDePagina } from '@/lib/marca';
import { BotonSemana } from './semana';
import { GrillaDia } from './grilla-dia';
import { respaldo, useAlCambiar } from '@/lib/tiempo-real';

type Config = {
  config: ConfigTurnos;
  servicios: ServicioTurno[];
  equipo: PersonaTurno[];
  link: string | null;
  feriados?: Feriado[];
};

const dfCorto = new Intl.DateTimeFormat('es-AR', { weekday: 'short' });
const dfLargo = new Intl.DateTimeFormat('es-AR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

function lunesDe(d: Date) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}


// ─── Día en lista (celular) ──────────────────────────────────────────────────

function Lista({
  turnos,
  onTurno,
}: {
  turnos: ApiTurno[];
  onTurno: (t: ApiTurno) => void;
}) {
  return (
    <ul className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
      {turnos.map((t) => {
        const est = ESTADO[t.status];
        return (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => onTurno(t)}
              className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper-2"
            >
              <span
                className={cn(
                  'w-12 shrink-0 text-base font-semibold tabular-nums',
                  t.status === 'cancelled' && 'text-ink-faint line-through',
                )}
              >
                {hora(t.start_at)}
              </span>
              <span
                className={cn('h-9 w-[3px] shrink-0 rounded-full', est.barra)}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span
                  className={cn(
                    'truncate text-base font-medium',
                    t.status === 'cancelled' && 'text-ink-faint line-through',
                  )}
                >
                  {nombreEnAgenda(t)}
                </span>
                <span className="truncate text-2xs text-ink-soft">
                  {[t.service?.name, t.staff?.name].filter(Boolean).join(' · ')}
                </span>
              </span>
              {t.status !== 'confirmed' && (
                <Chip tono={est.tono}>{est.nombre}</Chip>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────

/** Turnos, Clases o Reservas: cada tipo de negocio tiene su pantalla (T1, Bloque 12). */
export function TurnosPage() {
  const { loading } = useWorkspace();
  const { tipo } = useTipoNegocio();
  // Hasta saber qué tipo de negocio es, no se muestra una pantalla que después cambia
  if (loading) return <Skeleton className="m-6 h-[60vh] rounded-xl" />;
  if (tipo === 'gastronomia') return <SalonPage />;
  if (tipo === 'clases') return <ClasesPage />;
  return <TurnosDeAUno />;
}

function TurnosDeAUno() {
  const { role } = useWorkspace();
  const soloLectura = role === 'viewer';
  const gestion = role === 'owner' || role === 'admin';
  const esCompu = useEsCompu();
  const [params, setParams] = useSearchParams();
  const diaTxt = esDiaISO(params.get('dia'))
    ? params.get('dia')!
    : diaISO(new Date());
  const dia = useMemo(() => deDiaISO(diaTxt), [diaTxt]);
  const lunes = useMemo(() => lunesDe(dia), [dia]);
  const abiertoId = params.get('turno');

  const [cfg, setCfg] = useState<Config | null>(null);
  const [turnos, setTurnos] = useState<ApiTurno[] | null>(null);
  // 04/10: el calendario del día, el mismo de Hoy (una fila por profesional)
  const [calendario, setCalendario] = useState<TuDia | null>(null);
  const [irA, setIrA] = useState(false);
  const [porConfirmar, setPorConfirmar] = useState<ApiTurno[]>([]);
  // Desde la ficha del cliente (T3): /crm/turnos?nuevo=1&contacto=… abre "Turno" con esa persona
  const [nuevo, setNuevo] = useState(() => params.get('nuevo') === '1');
  // CV-72: desde "Tu día" en Hoy, un hueco abre "Turno" a esa hora y con esa persona (&hora=10:30&persona=…)
  const [hueco, setHueco] = useState<{ hora: string; persona: string | null } | null>(() => {
    const h = params.get('hora');
    return params.get('nuevo') === '1' && h && /^([01]\d|2[0-3]):[0-5]\d$/.test(h) ? { hora: h, persona: params.get('persona') } : null;
  });

  useEffect(() => {
    document.title = tituloDePagina('Turnos');
    turnosApi
      .config()
      .then(setCfg)
      .catch((e) => toast.error((e as Error).message));
  }, []);

  const cargar = useCallback(async () => {
    try {
      const [semana, futuros, delDia] = await Promise.all([
        turnosApi.list({
          desde: lunes.toISOString(),
          hasta: sumarDias(lunes, 7).toISOString(),
        }),
        turnosApi.list({ desde: new Date().toISOString() }),
        turnosApi.dia(diaTxt).catch(() => null),
      ]);
      setTurnos(semana);
      setCalendario(delDia);
      setPorConfirmar(futuros.filter((t) => PENDIENTE.includes(t.status)));
    } catch (e) {
      toast.error((e as Error).message);
      setTurnos((x) => x ?? []);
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

  function ir(cambio: Record<string, string | null>) {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambio)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    setParams(p, { replace: 'turno' in cambio === false });
  }

  const delDia = (turnos ?? [])
    .filter((t) => diaISO(new Date(t.start_at)) === diaTxt)
    .sort((a, b) => a.start_at.localeCompare(b.start_at));
  const visibles = delDia.filter((t) => t.status !== 'cancelled');
  const abierto =
    (turnos ?? []).find((t) => t.id === abiertoId) ??
    porConfirmar.find((t) => t.id === abiertoId) ??
    null;
  const sinServicios = cfg && !cfg.servicios.some((s) => s.active);
  const estimado = visibles
    .filter((t) => t.status !== 'no_show')
    .reduce(
      (s, t) =>
        s + (t.service?.currency !== 'USD' ? Number(t.service?.price ?? 0) : 0),
      0,
    );
  const esHoy = diaTxt === diaISO(new Date());

  function reemplazar(t: ApiTurno | null, id: string) {
    setTurnos((xs) =>
      xs
        ? t
          ? xs.map((x) => (x.id === id ? t : x))
          : xs.filter((x) => x.id !== id)
        : xs,
    );
    setPorConfirmar((xs) =>
      t && PENDIENTE.includes(t.status)
        ? xs.map((x) => (x.id === id ? t : x))
        : xs.filter((x) => x.id !== id),
    );
  }

  const seccionParaConfirmar = (
  <section>
    <h2 className="text-base font-semibold">
      Para confirmar
      {porConfirmar.length > 0 && (
        <span className="ms-1.5 text-ink-soft tabular-nums">
          {porConfirmar.length}
        </span>
      )}
    </h2>
    {porConfirmar.length ? (
      <ul className="mt-2 flex flex-col">
        {porConfirmar.slice(0, 8).map((t) => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() =>
                ir({ dia: diaISO(new Date(t.start_at)), turno: t.id })
              }
              className="-mx-2 flex w-[calc(100%+1rem)] flex-col rounded-md px-2 py-1.5 text-left hover:bg-paper-2"
            >
              <span className="truncate text-sm font-medium">
                {nombreEnAgenda(t)}
              </span>
              <span className="text-2xs text-ink-soft first-letter:uppercase">
                {dfLargo.format(new Date(t.start_at))},{' '}
                {hora(t.start_at)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    ) : (
      <p className="mt-1 text-2sm text-ink-soft">Nada pendiente.</p>
    )}
  </section>
  );

  return (
    <div className="flex flex-1 flex-col">
      <div className="container-fluid flex flex-wrap items-center gap-x-4 gap-y-3 py-3.5 lg:py-4">
        <div className="me-auto flex min-w-0 flex-col gap-2">
          <div className="order-2 flex items-center gap-1">
            <h1 className="sr-only">Turnos</h1>
            <BotonConfigurar seccion="turnos" conTexto />
            {/* CV-06: la semana (lo que antes era Agenda) */}
            <BotonSemana />
          </div>
          <p className="text-lg font-medium leading-snug tracking-[-0.02em] text-ink first-letter:uppercase">
            {turnos === null
              ? 'Cargando…'
              : `${esHoy ? 'hoy' : dfLargo.format(dia)}: ${resumenDelDia(visibles.length ? plural(visibles.length, 'turno', 'turnos') : null, estadoDelDia(cfg, dia), 'sin turnos')}`}
            {porConfirmar.length > 0 && (
              <span className="text-ambar">
                {' '}
                ·{' '}
                {/* AU-47: cuenta todos los días que vienen, no solo el que se mira */}
                {porConfirmar.length} para confirmar en total
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => ir({ dia: diaISO(sumarDias(lunes, -7)) })}
            aria-label="Semana anterior"
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            onClick={() => ir({ dia: null })}
            disabled={esHoy}
          >
            Hoy
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => ir({ dia: diaISO(sumarDias(lunes, 7)) })}
            aria-label="Semana siguiente"
          >
            <ChevronRight />
          </Button>
          {/* El mismo calendario que en Agenda y en los formularios (A9.1) */}
          <Popover open={irA} onOpenChange={setIrA}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Ir a otra fecha" data-ir-a-fecha>
                <CalendarDays />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-[296px] p-3">
              <Calendario
                valor={diaISO(dia)}
                conAlgo={new Set((turnos ?? []).filter((x) => !['cancelled', 'no_show'].includes(x.status)).map((x) => diaISO(new Date(x.start_at))))}
                onElegir={(f) => {
                  ir({ dia: f });
                  setIrA(false);
                }}
              />
            </PopoverContent>
          </Popover>
        </div>
        {!soloLectura && (
          <Button
            onClick={() => {
            setHueco(null);
            setNuevo(true);
          }}
            disabled={!cfg || !!sinServicios}
          >
            <Plus /> Turno
          </Button>
        )}
      </div>

      <NuevosSinVer className="mx-4 mb-3 lg:mx-6" />

      {/* Semana */}
      <div className="container-fluid pb-3">
        <div
          className="grid grid-cols-7 gap-1 sm:gap-1.5"
          role="tablist"
          aria-label="Días de la semana"
        >
          {Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)).map((d) => {
            const iso = diaISO(d);
            const n = (turnos ?? []).filter(
              (t) =>
                diaISO(new Date(t.start_at)) === iso &&
                t.status !== 'cancelled',
            ).length;
            const elegido = iso === diaTxt;
            // T3: sin horario ese día, o feriado, cierre o vacaciones (la misma cuenta que la Semana y la Lista)
            const estado = estadoDelDia(cfg, d);
            const cierre = !estado.abierto && estado.motivo === 'feriado' ? 'feriado' : cierreDelDia(cfg, iso);
            const cerrado = !estado.abierto;
            return (
              <button
                key={iso}
                type="button"
                role="tab"
                aria-selected={elegido}
                onClick={() => ir({ dia: iso })}
                className={cn(
                  // CV-110 (Tours): píldoras de día; la elegida, negra
                  'flex flex-col items-center rounded-2xl border px-1 py-2.5 transition-[background-color,border-color,color] duration-(--dur-toque)',
                  elegido
                    ? 'border-primario bg-primario text-primario-texto shadow-apoyado'
                    : 'border-borde-suave bg-panel shadow-apoyado hover:border-borde-fuerte',
                  cerrado && !elegido && 'bg-caja text-tinta-3 shadow-none',
                )}
              >
                <span
                  className={cn(
                    'text-2xs capitalize',
                    elegido ? 'text-primario-texto/70' : 'text-tinta-3',
                  )}
                >
                  {dfCorto.format(d).replace('.', '')}
                </span>
                <span className="text-lg leading-6 font-semibold tabular-nums">
                  {d.getDate()}
                </span>
                <span
                  className={cn(
                    'h-4 text-2xs tabular-nums',
                    elegido ? 'text-primario-texto/70' : 'text-tinta-3',
                  )}
                >
                  {turnos === null ? (
                    ''
                  ) : n ? (
                    <>
                      <span className="sm:hidden">{n}</span>
                      <span className="hidden sm:inline">
                        {plural(n, 'turno', 'turnos')}
                      </span>
                    </>
                  ) : cerrado ? (
                    cierre === 'feriado' ? 'feriado' : 'cerrado'
                  ) : (
                    ''
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 04/10: el calendario a todo el ancho (como en Hoy) y lo de al lado, abajo en columnas */}
      <div className="container-fluid flex flex-col gap-5 pb-24 lg:pb-8">
        <div className="flex min-w-0 flex-col">
          {turnos === null || !cfg ? (
            <Skeleton className="h-[55vh] w-full rounded-xl" />
          ) : sinServicios ? (
            <Vacio
              icon={CalendarClock}
              titulo="Primero cargá tus servicios"
              texto="Qué se atiende, cuánto dura y cuánto sale. Con eso se arman los horarios libres y tu página para que los clientes saquen turno solos."
              accion={
                gestion && (
                  <Button asChild>
                    <Link to="/crm/turnos/configurar?pestana=servicios">
                      Cargar servicios
                    </Link>
                  </Button>
                )
              }
            />
          ) : esCompu ? (
            calendario && calendario.dia === diaTxt && !calendario.cerrado && calendario.filas.length > 0 ? (
              <div className="rounded-2xl border border-borde-suave bg-panel shadow-apoyado px-4 pt-2 pb-1" data-calendario-dia>
                <GrillaDia
                  td={calendario}
                  ahora={new Date()}
                  puedeAgendar={!soloLectura}
                  onBloque={(b) => ir({ turno: b.id })}
                  onHueco={(hora, fila) => {
                    setHueco({ hora, persona: fila.id });
                    setNuevo(true);
                  }}
                />
              </div>
            ) : calendario?.dia === diaTxt ? (
              <Vacio compacto titulo={calendario.cerrado ?? 'Este día no se atiende'} texto={!soloLectura ? 'Tocá "Turno" para agendar uno igual.' : undefined} />
            ) : (
              <Skeleton className="h-[55vh] w-full rounded-xl" />
            )
          ) : delDia.length ? (
            <Lista turnos={delDia} onTurno={(t) => ir({ turno: t.id })} />
          ) : (
            <Vacio
              compacto
              titulo={(() => {
                const e = estadoDelDia(cfg, dia);
                return e.abierto ? 'Sin turnos este día' : e.texto;
              })()}
              texto={
                !soloLectura ? 'Tocá "Turno" para agendar uno.' : undefined
              }
            />
          )}
          {/* 14/10: en el celular también (Hoy dice "Por confirmar N" y lleva acá) */}
          {!esCompu && porConfirmar.length > 0 && <div className="mt-4 rounded-2xl border border-borde-suave bg-panel p-4 shadow-apoyado [&>section]:p-0">{seccionParaConfirmar}</div>}
          {!esCompu && <div className="mt-4"><AtajosDelCelular /></div>}
        </div>

        {esCompu && cfg && (
          <aside className="grid divide-y divide-line-soft rounded-2xl border border-borde-suave bg-panel shadow-apoyado [&>section]:p-4 xl:auto-cols-fr xl:grid-flow-col xl:divide-x xl:divide-y-0">
            {seccionParaConfirmar}

            <ParaVolver className="" />


            {gestion && estimado > 0 && (
              <section>
                <h2 className="text-2sm text-ink-soft">
                  {esHoy ? 'Lo de hoy' : 'Lo de ese día'}, a precio de lista
                </h2>
                <p className="mt-0.5 text-lg font-semibold tabular-nums">
                  {monto(estimado)}
                </p>
              </section>
            )}

            {cfg.link && (
              <section>
                <h2 className="text-base font-semibold">
                  Tu página para sacar turno
                </h2>
                <p className="mt-1 text-2sm text-ink-soft">
                  Compartila en Instagram, en Google o por WhatsApp: los turnos
                  entran solos.
                </p>
                <code data-link-visible className="mt-2 block rounded-md bg-paper-2 px-2.5 py-1.5 font-mono text-2xs break-all select-all">
                  {cfg.link}
                </code>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Button
                    variant="outline"
                    onClick={() =>
                      navigator.clipboard
                        .writeText(cfg.link!)
                        .then(() => toast.success('Link copiado'))
                    }
                  >
                    <Copy /> Copiar
                  </Button>
                  <Button variant="ghost" asChild>
                    <a
                      href={cfg.link}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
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

      {cfg && (
        <NuevoTurno
          open={nuevo}
          onOpenChange={(v) => {
            setNuevo(v);
            if (!v) setHueco(null);
          }}
          horaPreferida={hueco?.hora ?? null}
          personaInicial={hueco?.persona ?? null}
          servicios={cfg.servicios}
          equipo={cfg.equipo}
          diaInicial={diaTxt < diaISO(new Date()) ? diaISO(new Date()) : diaTxt}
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
        onCerrar={() => ir({ turno: null })}
        onCambio={(t, id) => {
          reemplazar(t, id);
          if (t && diaISO(new Date(t.start_at)) !== diaTxt) cargar();
        }}
      />
    </div>
  );
}
