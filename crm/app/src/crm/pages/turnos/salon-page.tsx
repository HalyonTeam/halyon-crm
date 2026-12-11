/**
 * Reservas (T2, Bloque 12): para los negocios de gastronomía. El salón con
 * sus mesas a la hora que se elija (libre, reservada, en la mesa) y la lista
 * de reservas del día. Tocar una mesa libre la reserva; tocar una ocupada
 * abre su reserva.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ACTUALIZAR_VIVO_MS } from '@/crm/lib/intervalos';
import { Armchair, CalendarRange, Copy, ExternalLink, LayoutGrid, Plus, Settings2, Users, UtensilsCrossed } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { salonApi, turnosApi, type Mesa, type ReservaMesa, type Salon, type TuDia } from '@/lib/crm-api';
import { BotonConfigurar } from '@/crm/pages/configurar-seccion';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { NuevosSinVer } from '@/crm/components/entrantes';
import { useRecargarAlEntrar } from '@/crm/lib/entrantes-store';
import { hora, plural } from '@/lib/formato';
import { useEsCompu } from '@/lib/pantalla';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Chip, Vacio } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { GrillaDia } from './grilla-dia';
import { AtajosDelCelular, ParaVolver } from './para-volver';
import { NuevaReserva } from './reserva-dialog';
import { ESTADO_RESERVA, OCUPA_MESA, ReservaSheet } from './reserva-sheet';
import { MoverSemana, TiraDeDias, useDiaElegido } from './semana';
import { configDelSalon, deDiaISO, diaISO, estadoDelDia, minutos, proximoDiaAbierto, resumenDelDia } from './util';
import { tituloDePagina } from '@/lib/marca';
import { BotonSemana } from './semana';
import { respaldo, useAlCambiar } from '@/lib/tiempo-real';

const dfLargo = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
const aHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Las horas del día en que el negocio atiende, de a un intervalo. */
export function horasDelSalon(horarios: Salon['config']['horarios'], dow: number, intervalo: number): string[] {
  const out: string[] = [];
  for (const [a, b] of horarios[String(dow)] ?? []) {
    for (let m = minutos(a); m < minutos(b); m += intervalo) out.push(aHHMM(m));
  }
  return [...new Set(out)].sort();
}

/** La hora para mirar el salón al entrar: ahora (si es hoy y está abierto) o la primera con reservas. */
/** M5: cuánto correr la tira para que el botón quede en el medio (nunca negativo). */
export function centrarEnTira(izquierda: number, ancho: number, anchoTira: number): number {
  return Math.max(0, Math.round(izquierda + ancho / 2 - anchoTira / 2));
}

export function horaInicial(horas: string[], reservas: ReservaMesa[], esHoy: boolean, ahora = new Date()): string | null {
  if (!horas.length) return null;
  if (esHoy) {
    const m = ahora.getHours() * 60 + ahora.getMinutes();
    const actual = [...horas].reverse().find((h) => minutos(h) <= m);
    if (actual && m < minutos(horas[horas.length - 1]) + 60) return actual;
  }
  const primera = reservas.filter((r) => OCUPA_MESA.includes(r.estado)).map((r) => hora(r.inicio)).sort()[0];
  return (primera && [...horas].reverse().find((h) => h <= primera)) ?? horas[0];
}

/** Qué pasa con una mesa a esa hora: la reserva que la ocupa, o la próxima del día. */
export function estadoDeMesa(mesa: Mesa, reservas: ReservaMesa[], momento: Date): { ocupa: ReservaMesa | null; proxima: ReservaMesa | null } {
  const suyas = reservas.filter((r) => r.mesa_id === mesa.id && OCUPA_MESA.includes(r.estado)).sort((a, b) => a.inicio.localeCompare(b.inicio));
  const t = momento.getTime();
  return {
    ocupa: suyas.find((r) => new Date(r.inicio).getTime() <= t && t < new Date(r.fin).getTime()) ?? null,
    proxima: suyas.find((r) => new Date(r.inicio).getTime() > t) ?? null,
  };
}

function MesaDelSalon({ mesa, reservas, momento, soloLectura, onLibre, onReserva }: { mesa: Mesa; reservas: ReservaMesa[]; momento: Date; soloLectura: boolean; onLibre: () => void; onReserva: (r: ReservaMesa) => void }) {
  const { ocupa, proxima } = estadoDeMesa(mesa, reservas, momento);
  const est = ocupa ? ESTADO_RESERVA[ocupa.estado] : null;
  return (
    <button
      type="button"
      disabled={!ocupa && (soloLectura || !mesa.activa)}
      onClick={() => (ocupa ? onReserva(ocupa) : onLibre())}
      data-mesa={mesa.nombre}
      data-estado={ocupa ? ocupa.estado : 'libre'}
      className={cn(
        'flex min-h-[104px] flex-col gap-1 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-3 text-left transition-colors hover:border-line-strong disabled:cursor-default disabled:hover:border-line-soft',
        !mesa.activa && 'opacity-50',
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-semibold">{mesa.nombre}</span>
        <span className="flex shrink-0 items-center gap-1 text-2xs text-ink-soft tabular-nums">
          <Users className="size-3" /> {mesa.capacidad}
        </span>
      </span>
      {ocupa && est ? (
        <>
          <span className="flex items-center gap-1.5">
            <span className={cn('size-2 shrink-0 rounded-full', est.barra)} aria-hidden="true" />
            <span className="truncate text-sm font-medium">{ocupa.a_nombre_de || ocupa.nombre}</span>
          </span>
          <span className="text-2xs text-ink-soft tabular-nums">
            {hora(ocupa.inicio)} · {plural(ocupa.personas, 'persona', 'personas')}
          </span>
          <span className="mt-auto">
            <Chip tono={est.tono}>{est.nombre}</Chip>
          </span>
        </>
      ) : (
        <>
          <span className="text-2sm text-verde">{mesa.activa ? 'Libre' : 'No se reserva'}</span>
          {proxima && <span className="mt-auto text-2xs text-ink-soft tabular-nums">Reservada a las {hora(proxima.inicio)}</span>}
        </>
      )}
    </button>
  );
}

export function SalonPage() {
  const { role } = useWorkspace();
  const soloLectura = role === 'viewer';
  const gestion = role === 'owner' || role === 'admin';
  const esCompu = useEsCompu();
  const { params, diaTxt, dia, lunes, ir, esHoy } = useDiaElegido();
  const abiertaId = params.get('reserva');

  const [salon, setSalon] = useState<Salon | null>(null);
  // 04/10 (Maxi): "Calendario | Mesas". El calendario es el mismo de Hoy y Turnos (una fila por mesa); en el celular, las mesas
  const [calendario, setCalendario] = useState<TuDia | null>(null);
  const vista: 'calendario' | 'mesas' = esCompu && params.get('vista') !== 'mesas' ? 'calendario' : 'mesas';
  const [horaElegida, setHoraElegida] = useState<string | null>(null);
  // CV-28: "Reservar" desde la ficha de un cliente llega con ?nueva=1&contacto=…
  const [nueva, setNueva] = useState<{ mesaId: string; inicio: string; personas: number } | true | null>(() => (params.get('nueva') === '1' ? true : null));

  useEffect(() => {
    document.title = tituloDePagina('Reservas');
  }, []);

  const cargar = useCallback(async () => {
    try {
      const [s, cal] = await Promise.all([salonApi.ver(diaTxt), turnosApi.dia(diaTxt).catch(() => null)]);
      setSalon(s);
      setCalendario(cal);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, [diaTxt]);

  useEffect(() => {
    setHoraElegida(null);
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

  const horas = useMemo(() => (salon ? horasDelSalon(salon.config.horarios, dia.getDay(), salon.config.intervalo) : []), [salon, dia]);
  const horaVista = horaElegida ?? (salon ? horaInicial(horas, salon.reservas, esHoy) : null);
  const momento = useMemo(() => (horaVista ? new Date(`${diaTxt}T${horaVista}:00`) : null), [diaTxt, horaVista]);
  // M5: en el celular, la hora elegida queda a la vista (la tira se corre hasta ponerla en el medio)
  const tiraHoras = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tira = tiraHoras.current;
    const boton = horaVista ? tira?.querySelector<HTMLElement>(`[data-hora="${horaVista}"]`) : null;
    if (!tira || !boton) return;
    tira.scrollTo({ left: centrarEnTira(boton.offsetLeft, boton.offsetWidth, tira.clientWidth), behavior: 'smooth' });
  }, [horaVista, horas]);

  const delDia = (salon?.reservas ?? []).filter((r) => r.estado !== 'cancelled').sort((a, b) => a.inicio.localeCompare(b.inicio));
  const personas = delDia.filter((r) => r.estado !== 'no_show').reduce((s, r) => s + r.personas, 0);
  const abierta = (salon?.reservas ?? []).find((r) => r.id === abiertaId) ?? (salon?.por_confirmar ?? []).find((r) => r.id === abiertaId) ?? null;
  const sinMesas = salon && !salon.mesas.length;
  // P3: la API manda la dirección completa, la misma que en Configurar (antes se le pegaba la del navegador)
  const link = salon?.link ?? null;
  const ocupadas = salon && momento ? salon.mesas.filter((m) => estadoDeMesa(m, salon.reservas, momento).ocupa).length : 0;

  const pendientesParaConfirmar = (
    <>
  {!!salon?.por_confirmar.length && (
    <section>
      <h2 className="text-base font-semibold">
        Para confirmar <span className="ms-1.5 text-ink-soft tabular-nums">{salon!.por_confirmar.length}</span>
      </h2>
      <ul className="mt-2 flex flex-col">
        {salon!.por_confirmar.slice(0, 8).map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => ir({ dia: diaISO(new Date(r.inicio)), reserva: r.id }, false)} className="-mx-2 flex w-[calc(100%+1rem)] flex-col rounded-md px-2 py-1.5 text-left hover:bg-paper-2">
              <span className="truncate text-sm font-medium">
                {r.nombre} · {r.personas}
              </span>
              <span className="text-2xs text-ink-soft first-letter:uppercase">
                {dfLargo.format(new Date(r.inicio))}, {hora(r.inicio)}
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
            <h1 className="sr-only">Reservas</h1>
            <BotonConfigurar seccion="turnos" conTexto />
            {/* CV-06: la semana (lo que antes era Agenda) */}
            <BotonSemana />
          </div>
          <p className="text-lg font-medium leading-snug tracking-[-0.02em] text-ink first-letter:uppercase" data-resumen-dia>
            {salon === null ? 'Cargando…' : `${esHoy ? 'hoy' : dfLargo.format(dia)}: ${resumenDelDia(delDia.length ? `${plural(delDia.length, 'reserva', 'reservas')} · ${plural(personas, 'persona', 'personas')}` : null, estadoDelDia(configDelSalon(salon), dia), 'sin reservas')}`}
            {(salon?.por_confirmar.length ?? 0) > 0 && <span className="text-ambar"> · {salon!.por_confirmar_total ?? salon!.por_confirmar.length} para confirmar en total</span>}
          </p>
        </div>
        <MoverSemana dia={dia} lunes={lunes} esHoy={esHoy} conAlgo={new Set(Object.keys(salon?.por_dia ?? {}))} onDia={(d) => ir({ dia: d })} />
        {!soloLectura && (
          <Button onClick={() => setNueva(true)} disabled={!salon || !!sinMesas} data-nueva-reserva-boton>
            <Plus /> Reserva
          </Button>
        )}
      </div>

      <NuevosSinVer className="mx-4 mb-3 lg:mx-6" />

      <div className="container-fluid pb-3">
        <TiraDeDias
          lunes={lunes}
          diaTxt={diaTxt}
          uno="reserva"
          varios="reservas"
          cuenta={(iso) => (salon === null ? null : (salon.por_dia[iso]?.reservas ?? 0))}
          cerrado={(d) => !estadoDelDia(configDelSalon(salon), d).abierto}
          onDia={(iso) => ir({ dia: iso })}
        />
      </div>

      <div className="container-fluid flex flex-col gap-5 pb-24 lg:pb-8">
        <div className="flex min-w-0 flex-col gap-5">
          {salon === null ? (
            <Skeleton className="h-[45vh] w-full rounded-xl" />
          ) : sinMesas ? (
            <Vacio
              icon={UtensilsCrossed}
              titulo="Primero cargá tus mesas"
              texto="Cada mesa con su nombre, para cuántas personas es y dónde está. Con eso se arman los horarios con lugar y tu página para que reserven solos."
              accion={
                gestion && (
                  <Button asChild>
                    <Link to="/crm/turnos/configurar?pestana=servicios">Cargar mesas</Link>
                  </Button>
                )
              }
            />
          ) : (
            <>
              {esCompu && (
                <Segmentado
                  etiqueta="Cómo ver el día"
                  className="self-start"
                  opciones={[
                    { id: 'calendario', nombre: 'Calendario', icono: CalendarRange },
                    { id: 'mesas', nombre: 'Mesas', icono: LayoutGrid },
                  ]}
                  actual={vista}
                  onCambio={(v) => ir({ vista: v === 'mesas' ? 'mesas' : null })}
                />
              )}
              {vista === 'calendario' ? (
                calendario?.dia === diaTxt ? (
                  calendario.cerrado || !calendario.filas.length ? (
                    <Vacio compacto titulo={calendario.cerrado ?? 'Este día no se atiende'} />
                  ) : (
                    <div className="rounded-2xl border border-borde-suave bg-panel shadow-apoyado px-4 pt-2 pb-1" data-calendario-dia>
                      <GrillaDia
                        td={calendario}
                        ahora={new Date()}
                        puedeAgendar={!soloLectura}
                        onBloque={(b) => ir({ reserva: b.id }, false)}
                        onHueco={(h, fila) => {
                          const mesa = salon.mesas.find((m) => m.id === fila.id);
                          if (mesa) setNueva({ mesaId: mesa.id, inicio: new Date(`${diaTxt}T${h}:00`).toISOString(), personas: Math.min(2, mesa.capacidad) });
                        }}
                      />
                    </div>
                  )
                ) : (
                  <Skeleton className="h-[45vh] w-full rounded-xl" />
                )
              ) : (
              <>
              <section className="flex flex-col gap-3" data-salon>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg font-semibold">
                    El salón {horaVista && <span className="font-medium text-ink-soft">a las {horaVista}</span>}
                  </h2>
                  {momento && (
                    <span className="text-2sm text-ink-soft tabular-nums" data-ocupacion>
                      {ocupadas} de {plural(salon.mesas.length, 'mesa ocupada', 'mesas ocupadas')}
                    </span>
                  )}
                </div>
                {horas.length > 0 ? (
                  <div ref={tiraHoras} className="relative -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Hora" style={{ scrollbarWidth: 'none' }}>
                    {horas.map((h) => {
                      const hay = salon.reservas.some((r) => OCUPA_MESA.includes(r.estado) && hora(r.inicio) === h);
                      return (
                        <button
                          key={h}
                          type="button"
                          role="tab"
                          aria-selected={h === horaVista}
                          data-hora={h}
                          onClick={() => setHoraElegida(h)}
                          className={cn(
                            'relative inline-flex h-8 shrink-0 items-center rounded-full px-3 text-2sm font-medium tabular-nums lg:h-7',
                            h === horaVista ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink',
                          )}
                        >
                          {h}
                          {hay && <span className={cn('absolute end-1 top-1 size-1.5 rounded-full', h === horaVista ? 'bg-acento' : 'bg-verde')} aria-label="Hay reservas a esta hora" />}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-2sm text-ink-soft">Este día no se atiende.</p>
                )}
                {momento &&
                  salon.zonas.map((z) => (
                    <div key={z} className="flex flex-col gap-1.5">
                      <h3 className="text-2xs font-medium tracking-wide text-ink-soft uppercase">{z}</h3>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                        {salon.mesas
                          .filter((m) => m.zona === z)
                          .map((m) => (
                            <MesaDelSalon
                              key={m.id}
                              mesa={m}
                              reservas={salon.reservas}
                              momento={momento}
                              soloLectura={soloLectura}
                              onLibre={() => setNueva({ mesaId: m.id, inicio: momento.toISOString(), personas: Math.min(2, m.capacidad) })}
                              onReserva={(r) => ir({ reserva: r.id }, false)}
                            />
                          ))}
                      </div>
                    </div>
                  ))}
              </section>

              <section className="flex flex-col gap-2" data-reservas-del-dia>
                <h2 className="text-lg font-semibold">
                  Reservas del día {delDia.length > 0 && <span className="ms-1 font-medium text-ink-soft tabular-nums">{delDia.length}</span>}
                </h2>
                {delDia.length ? (
                  <ul className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
                    {delDia.map((r) => {
                      const est = ESTADO_RESERVA[r.estado];
                      return (
                        <li key={r.id}>
                          <button type="button" onClick={() => ir({ reserva: r.id }, false)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper-2">
                            <span className="w-12 shrink-0 text-base font-semibold tabular-nums">{hora(r.inicio)}</span>
                            <span className={cn('h-9 w-[3px] shrink-0 rounded-full', est.barra)} />
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="truncate text-base font-medium">{r.nombre}</span>
                              <span className="flex items-center gap-1 truncate text-2xs text-ink-soft">
                                <Users className="size-3" /> {r.personas} · <Armchair className="size-3" /> {r.mesa?.nombre ?? 'sin mesa'}
                                {r.notas ? ` · ${r.notas}` : ''}
                              </span>
                            </span>
                            {r.estado !== 'confirmed' && <Chip tono={est.tono}>{est.nombre}</Chip>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <Vacio compacto titulo="Sin reservas este día" texto={!soloLectura ? 'Tocá "Reserva" o una mesa libre para cargar una.' : undefined} />
                )}
              </section>
              </>
              )}
            </>
          )}
          {/* 14/10: en el celular también (Hoy dice "Por confirmar N" y lleva acá) */}
          {!esCompu && !!salon?.por_confirmar.length && <div className="mt-4 grid divide-y divide-line-soft rounded-2xl border border-borde-suave bg-panel shadow-apoyado [&>section]:p-4">{pendientesParaConfirmar}</div>}
          <AtajosDelCelular />
        </div>

        {esCompu && salon && (
          <aside className="grid divide-y divide-line-soft rounded-2xl border border-borde-suave bg-panel shadow-apoyado empty:hidden [&>section]:p-4 xl:auto-cols-fr xl:grid-flow-col xl:divide-x xl:divide-y-0">
            {pendientesParaConfirmar}
            <ParaVolver className="" />
            {link && (
              <section>
                <h2 className="text-base font-semibold">Tu página para reservar</h2>
                <p className="mt-1 text-2sm text-ink-soft">Compartila en Instagram, en Google o por WhatsApp: las reservas entran solas.</p>
                <code data-link-visible className="mt-2 block rounded-md bg-paper-2 px-2.5 py-1.5 font-mono text-2xs break-all select-all">{link}</code>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Button variant="outline" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success('Link copiado'))}>
                    <Copy /> Copiar
                  </Button>
                  <Button variant="ghost" asChild>
                    <a href={link} target="_blank" rel="noopener noreferrer">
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

      <NuevaReserva
        open={nueva !== null}
        onOpenChange={(v) => !v && setNueva(null)}
        // M2: abre en el próximo día abierto (no un lunes cerrado)
        diaInicial={diaISO(proximoDiaAbierto(configDelSalon(salon), deDiaISO(diaTxt < diaISO(new Date()) ? diaISO(new Date()) : diaTxt)))}
        inicial={nueva && nueva !== true ? nueva : null}
        contactoId={params.get('contacto')}
        onCreada={(r) => {
          const d = diaISO(new Date(r.inicio));
          if (d !== diaTxt) ir({ dia: d });
          else cargar();
        }}
      />
      <ReservaSheet reserva={abierta} soloLectura={soloLectura} onCerrar={() => ir({ reserva: null }, false)} onCambio={cargar} />
    </div>
  );
}
