/**
 * Página pública para reservar una mesa (gastronomía; T2, Bloque 12). Es la
 * misma dirección que la de sacar turno (/reservar/:empresa): si el negocio
 * es un restaurante o un bar, se ve esta. El cliente dice cuántos son, elige
 * el día y la hora entre los que tienen mesa, deja sus datos y listo.
 */
import { formatoNegocio } from '@/lib/zona-negocio';
import { pasoListo } from '../pasos';
import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, CircleCheck, Clock, Loader2, MapPin, UtensilsCrossed, Users } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { ApiError, reservasPublicasApi, type turnosPublicosApi, type WhatsappParaReservar } from '@/lib/crm-api';
import { HalyonFirma } from '@/components/brand';
import { PieNegocio } from '../vidriera';
import { colores } from '@/lib/color-marca';
import { plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Portada } from '../portada';
import { MandarWhatsapp, MarcaDelNegocio } from './publica';

type Empresa = Awaited<ReturnType<typeof turnosPublicosApi.empresa>>;

const dfDia = new Intl.DateTimeFormat('es-AR', { weekday: 'short' });
const dfMes = new Intl.DateTimeFormat('es-AR', { month: 'short' });
const dfLargo = formatoNegocio('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
// 14/10: en la hora del negocio, aunque el cliente la abra desde otro país
const dfHora = formatoNegocio('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
const aFecha = (dia: string) => new Date(`${dia}T12:00:00`);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const DIAS_POR_TANDA = 10;

function Paso({ n, titulo, children, listo }: { n: number; titulo: string; children: React.ReactNode; listo?: boolean }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2.5 text-base font-semibold">
        <span className={cn('flex size-6 items-center justify-center rounded-full text-2xs tabular-nums', listo ? 'bg-verde text-white' : 'bg-paper-3 text-ink-soft')}>{listo ? <Check className="size-3.5" strokeWidth={3} /> : n}</span>
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/**
 * 10/10 (Maxi): la columna del restaurante, al lado de la reserva (en el celular, debajo):
 * la carta (si cargó el link), lo que conviene saber antes de reservar y cómo llegar.
 */
function ColumnaMesa({ e, hasta, className }: { e: Empresa; hasta: number; className?: string }) {
  const marca = colores(e.empresa.color);
  const p = e.pagina;
  // El aviso del negocio (ej. cuánto guardan la mesa), si no es el mismo texto de bienvenida
  const aviso = e.mensaje && e.mensaje !== p?.bienvenida ? e.mensaje : null;
  const renglones = [
    { icono: CircleCheck, texto: e.confirmacion === 'auto' ? 'La reserva queda confirmada al toque.' : 'Te confirmamos la reserva por WhatsApp.' },
    ...(aviso ? [{ icono: Clock, texto: aviso }] : []),
    { icono: Users, texto: `Mesas de hasta ${hasta} ${hasta === 1 ? 'persona' : 'personas'}. Si son más, escribinos.` },
    { icono: ArrowUpRight, texto: 'Si no podés venir, la cancelás o la cambiás desde el link que te llega.' },
  ];
  const fondo = `radial-gradient(120% 100% at 0% 0%, rgb(255 255 255 / 0.25), transparent 60%), linear-gradient(150deg, color-mix(in oklab, ${marca.fondo} 85%, white), ${marca.fondo} 55%, color-mix(in oklab, ${marca.fondo} 75%, black))`;
  return (
    <div className={cn('flex flex-col gap-4', className)} data-columna-mesa>
      {p?.carta && (
        <a href={p.carta} target="_blank" rel="noopener noreferrer" className="group relative flex items-center gap-4 overflow-hidden rounded-[22px] p-5 shadow-[0_10px_28px_-18px_rgb(20_20_15/0.45)] transition-transform duration-200 ease-out hover:-translate-y-0.5" style={{ background: fondo, color: marca.texto }} data-carta>
          <span className="pointer-events-none absolute -end-8 -top-10 size-32 rounded-full bg-current opacity-[0.08]" aria-hidden="true" />
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/18 ring-1 ring-white/25">
            <UtensilsCrossed className="size-6" strokeWidth={1.8} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-lg font-semibold">La carta</span>
            <span className="text-2sm opacity-85">Mirá qué hay antes de venir</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/90 px-3.5 py-2 text-2sm font-semibold text-tinta">
            Ver la carta <ArrowUpRight className="size-4" />
          </span>
        </a>
      )}
      <section className="flex flex-col gap-3 rounded-[22px] bg-panel p-5 shadow-[0_0_0_1px_rgb(20_20_15/0.05)]" aria-labelledby="antes-de-reservar">
        <h2 id="antes-de-reservar" className="text-lg font-semibold tracking-[-0.015em]">
          Antes de reservar
        </h2>
        <ul className="flex flex-col gap-2.5">
          {renglones.map((x) => (
            <li key={x.texto} className="flex items-start gap-3 text-sm">
              <x.icono className="mt-0.5 size-4 shrink-0" style={{ color: marca.fondo }} />
              <span>{x.texto}</span>
            </li>
          ))}
        </ul>
      </section>
      {p?.direccion && (
        <section className="flex items-center gap-4 rounded-[22px] bg-panel p-5 shadow-[0_0_0_1px_rgb(20_20_15/0.05)]" aria-label="Cómo llegar">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl" style={{ background: `color-mix(in oklab, ${marca.fondo} 14%, white)`, color: marca.fondo }}>
            <MapPin className="size-5" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-base font-semibold">Cómo llegar</span>
            <span className="truncate text-2sm text-ink-soft">{p.direccion}</span>
          </span>
          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.direccion)}`} target="_blank" rel="noopener noreferrer" className="shrink-0 text-2sm font-semibold underline decoration-current/30 underline-offset-4 hover:decoration-current" style={{ color: marca.fondo }}>
            Abrir el mapa
          </a>
        </section>
      )}
    </div>
  );
}

export function MesaPublica({ e, slug }: { e: Empresa; slug: string }) {
  const marca = colores(e.empresa.color);
  const [personas, setPersonas] = useState(2);
  // P1: "2" viene sugerido; el paso se tilda cuando la persona elige
  const [personasElegidas, setPersonasElegidas] = useState(false);
  const [desde, setDesde] = useState(0);
  const [dia, setDia] = useState<string | null>(null);
  const [libres, setLibres] = useState<{ inicio: string; hora: string }[] | null>(null);
  const [cerradoDia, setCerradoDia] = useState<string | null>(null);
  const [hasta, setHasta] = useState(8);
  const [hora, setHora] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [notas, setNotas] = useState('');
  const [trampa, setTrampa] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lista, setLista] = useState<{ token: string; inicio: string; personas: number; estado: string; whatsapp?: WhatsappParaReservar | null } | null>(null);

  useEffect(() => {
    document.title = `Reservá tu mesa · ${e.empresa.nombre}`;
  }, [e]);

  const dias = useMemo(() => {
    const hoy = new Date();
    const tope = e.dias_adelante ?? 30;
    return Array.from({ length: DIAS_POR_TANDA }, (_, i) => desde + i)
      .filter((n) => n <= tope)
      .map((n) => iso(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + n)));
  }, [desde, e.dias_adelante]);

  // Horarios con mesa para ese día y esa cantidad
  useEffect(() => {
    setHora(null);
    if (!dia) {
      setLibres(null);
      return;
    }
    setLibres(null);
    let vigente = true;
    reservasPublicasApi
      .libres(slug, dia, personas)
      .then((r) => {
        if (!vigente) return;
        setLibres(r.libres);
        setCerradoDia(r.cerrado ?? null);
        setHasta(Math.max(1, r.hasta));
      })
      .catch(() => vigente && setLibres([]));
    return () => {
      vigente = false;
    };
  }, [slug, dia, personas]);

  // Para saber hasta cuántos entran (la mesa más grande) antes de elegir el día
  useEffect(() => {
    reservasPublicasApi
      .libres(slug, iso(new Date()), 1)
      .then((r) => setHasta(Math.max(1, r.hasta)))
      .catch(() => {});
  }, [slug]);

  async function reservar(ev: React.FormEvent) {
    ev.preventDefault();
    if (!hora) return;
    setEnviando(true);
    setError(null);
    try {
      const r = await reservasPublicasApi.reservar(slug, { inicio: hora, personas, nombre: nombre.trim(), telefono: telefono.trim(), ...(notas.trim() ? { notas: notas.trim() } : {}), sitio: trampa });
      setLista(r);
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ocupado') {
        setError('Justo se reservó esa mesa. Elegí otro horario.');
        setHora(null);
        if (dia)
          reservasPublicasApi
            .libres(slug, dia, personas)
            .then((r) => setLibres(r.libres))
            .catch(() => {});
      } else setError((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  if (lista) {
    const inicio = new Date(lista.inicio);
    const confirmada = lista.estado === 'confirmed';
    return (
      <main className="min-h-dvh bg-paper">
        <div className="mx-auto flex max-w-[560px] flex-col gap-8 px-5 pt-10 pb-12 sm:pt-16">
          <MarcaDelNegocio e={e.empresa} bajada="Reservá tu mesa" />
          <section className="flex flex-col gap-4 rounded-2xl border border-line-soft bg-sheet p-6" data-reserva-lista>
            <span className="flex size-12 items-center justify-center rounded-full bg-verde text-white">
              <Check className="size-6" strokeWidth={3} />
            </span>
            <div>
              <h1 className="text-2xl leading-tight font-semibold tracking-[-0.01em]">{confirmada ? `¡Listo, ${nombre.trim().split(' ')[0]}!` : `¡Gracias, ${nombre.trim().split(' ')[0]}!`}</h1>
              <p className="mt-2 text-base text-ink-soft">
                {confirmada ? 'Los esperamos el ' : 'Pediste una mesa para el '}
                <span className="font-semibold text-ink">
                  {dfLargo.format(inicio)} a las {dfHora.format(inicio)}
                </span>
                , mesa para {plural(lista.personas, 'persona', 'personas')}.
              </p>
              {!confirmada && !lista.whatsapp && <p className="mt-2 text-base text-ink-soft">{e.empresa.nombre} te la va a confirmar.</p>}
            </div>
            {lista.whatsapp && <MandarWhatsapp whatsapp={lista.whatsapp} negocio={e.empresa.nombre} confirmada={confirmada} />}
            <Link to={`/reserva/${lista.token}`} className="inline-flex h-11 items-center justify-center self-start rounded-xl border border-line-strong px-4 text-base font-medium hover:bg-paper-2">
              Ver o cancelar mi reserva
            </Link>
            <p className="text-2xs text-ink-soft">Guardá este link para ver o cancelar tu reserva más adelante.</p>
          </section>
          <HalyonFirma />
        </div>
      </main>
    );
  }

  const mediodia = libres?.filter((h) => h.hora < '17:00') ?? [];
  const noche = libres?.filter((h) => h.hora >= '17:00') ?? [];
  const cantidades = Array.from({ length: Math.min(hasta, 12) }, (_, i) => i + 1);

  return (
    <main className="min-h-dvh bg-paper" style={{ ['--marca' as string]: marca.fondo, ['--marca-texto' as string]: marca.texto }}>
      {/* Tanda 2 (10/10): como la de turnos, en la compu dos columnas (el negocio y la reserva en una tarjeta) */}
      <Portada e={e.empresa} pagina={e.pagina} tipo="gastronomia" partes="foto" />
      <div className="mx-auto flex max-w-[560px] flex-col lg:grid lg:max-w-[1160px] lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:items-start lg:gap-14 lg:px-10">
      <div className="flex flex-col gap-6 lg:pb-12">
        <Portada e={e.empresa} pagina={e.pagina} tipo="gastronomia" partes="datos" />
        <ColumnaMesa e={e} hasta={hasta} className="hidden pt-4 lg:flex" />
      </div>
      <form onSubmit={reservar} className="flex flex-col gap-8 px-5 pt-8 pb-12 lg:sticky lg:top-6 lg:-mt-28 lg:mb-12 lg:rounded-[28px] lg:bg-panel lg:p-7 lg:shadow-[0_0_0_1px_rgb(20_20_15/0.05),0_2px_6px_rgb(20_20_15/0.05),0_30px_60px_-28px_rgb(20_20_15/0.3)]" data-mesa-publica>
        <p className="hidden text-xl font-semibold tracking-[-0.015em] lg:-mb-2 lg:block">Reservá tu mesa</p>
        <Paso n={1} titulo="Cuántos son" listo={pasoListo(personas, personasElegidas)}>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cuántos son">
            {cantidades.map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={personas === n}
                data-personas={n}
                onClick={() => {
                  setPersonas(n);
                  setPersonasElegidas(true);
                }}
                className={cn('h-11 min-w-11 rounded-full border px-4 text-base font-medium tabular-nums transition-colors', personas === n ? 'border-transparent bg-[var(--marca)] text-[var(--marca-texto)]' : 'border-line-strong bg-sheet hover:bg-paper-2')}
              >
                {n}
              </button>
            ))}
          </div>
          {hasta < 12 && <p className="text-2xs text-ink-soft">¿Son más de {hasta}? Escribinos y lo vemos.</p>}
        </Paso>

        <Paso n={2} titulo="Qué día" listo={!!dia}>
          <div className="flex items-center gap-1.5">
            <button type="button" disabled={!desde} onClick={() => setDesde((d) => Math.max(0, d - DIAS_POR_TANDA))} className="flex size-9 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 disabled:opacity-30" aria-label="Días anteriores">
              <ChevronLeft className="size-5" />
            </button>
            <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]" role="radiogroup" aria-label="Día">
              {dias.map((d) => {
                const f = aFecha(d);
                const elegido = dia === d;
                // P2: el día que no abre se ve, pero no se elige ("Los lunes no abre")
                const cerrado = e.dias_cerrados?.[d] ?? null;
                return (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={elegido}
                    aria-label={cerrado ? `${dfLargo.format(f)} (${cerrado})` : undefined}
                    title={cerrado ?? undefined}
                    disabled={!!cerrado}
                    data-dia={d}
                    data-dia-cerrado={cerrado ? 'si' : undefined}
                    onClick={() => setDia(d)}
                    className={cn('flex w-14 shrink-0 flex-col items-center rounded-xl border py-2 transition-colors', elegido ? 'border-transparent bg-[var(--marca)] text-[var(--marca-texto)]' : cerrado ? 'border-transparent bg-paper-2 text-ink-faint' : 'border-line-soft bg-sheet hover:border-line-strong')}
                  >
                    <span className="text-2xs capitalize opacity-80">{dfDia.format(f).replace('.', '')}</span>
                    <span className="text-lg leading-6 font-semibold tabular-nums">{f.getDate()}</span>
                    <span className="text-2xs capitalize opacity-70">{cerrado ? (cerrado.startsWith('Feriado') ? 'feriado' : 'cerrado') : dfMes.format(f).replace('.', '')}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              disabled={desde + DIAS_POR_TANDA > (e.dias_adelante ?? 30)}
              onClick={() => setDesde((d) => d + DIAS_POR_TANDA)}
              className="flex size-9 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 disabled:opacity-30"
              aria-label="Más días"
            >
              <ChevronRight className="size-5" />
            </button>
          </div>
        </Paso>

        {dia && (
          <Paso n={3} titulo={`A qué hora, el ${dfLargo.format(aFecha(dia))}`} listo={!!hora}>
            {libres === null ? (
              <Loader2 className="size-5 animate-spin text-ink-faint" aria-label="Buscando mesas" />
            ) : !libres.length ? (
              <p className="text-2sm text-ink-soft" role="status">
                {cerradoDia ? `${cerradoDia}. Probá otro día.` : `Ese día no nos queda mesa para ${plural(personas, 'persona', 'personas')}. Probá otro día.`}
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {(
                  [
                    ['Mediodía y tarde', mediodia],
                    ['Noche', noche],
                  ] as const
                ).map(([titulo, horas]) =>
                  horas.length ? (
                    <div key={titulo} className="flex flex-col gap-1.5">
                      <span className="text-2xs text-ink-soft">{titulo}</span>
                      <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5" role="radiogroup" aria-label={titulo}>
                        {horas.map((h) => (
                          <button
                            key={h.inicio}
                            type="button"
                            role="radio"
                            aria-checked={hora === h.inicio}
                            data-horario={h.hora}
                            onClick={() => setHora(h.inicio)}
                            className={cn('h-11 rounded-xl border text-base font-medium tabular-nums transition-colors', hora === h.inicio ? 'border-transparent bg-[var(--marca)] text-[var(--marca-texto)]' : 'border-line-soft bg-sheet hover:border-line-strong')}
                          >
                            {h.hora}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null,
                )}
              </div>
            )}
          </Paso>
        )}

        {hora && (
          <Paso n={4} titulo="Tus datos">
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-2sm font-medium">A nombre de</span>
                <input required autoComplete="name" value={nombre} onChange={(x) => setNombre(x.target.value)} data-nombre className="h-11 rounded-xl border border-line-strong bg-sheet px-3.5 text-base outline-none focus:border-ink focus-visible:ring-[3px] focus-visible:ring-ring/30" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-2sm font-medium">WhatsApp</span>
                <input
                  required
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="Ej: 249 412 3456"
                  value={telefono}
                  onChange={(x) => setTelefono(x.target.value)}
                  data-telefono
                  className="h-11 rounded-xl border border-line-strong bg-sheet px-3.5 text-base outline-none focus:border-ink focus-visible:ring-[3px] focus-visible:ring-ring/30"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-2sm font-medium">
                  Algo que quieras avisar <span className="font-normal text-ink-soft">(opcional)</span>
                </span>
                <textarea rows={2} maxLength={500} value={notas} onChange={(x) => setNotas(x.target.value)} placeholder="Ej: cumpleaños, silla para bebé, afuera si se puede" className="rounded-xl border border-line-strong bg-sheet px-3.5 py-2.5 text-base outline-none focus:border-ink focus-visible:ring-[3px] focus-visible:ring-ring/30" />
              </label>
              {/* Trampa para robots: una persona no la ve */}
              <input type="text" tabIndex={-1} autoComplete="off" value={trampa} onChange={(x) => setTrampa(x.target.value)} className="absolute -left-[9999px] h-0 w-0 opacity-0" aria-hidden="true" />
            </div>
          </Paso>
        )}

        {error && (
          <p className="rounded-xl bg-rojo-bg px-4 py-3 text-sm text-rojo" role="alert">
            {error}
          </p>
        )}

        {hora && (
          <button
            type="submit"
            disabled={enviando || nombre.trim().length < 2 || telefono.replace(/\D/g, '').length < 8}
            data-confirmar-reserva
            className="flex h-13 items-center justify-center gap-2 rounded-2xl px-5 text-base font-semibold transition-opacity disabled:opacity-40"
            style={{ background: marca.fondo, color: marca.texto }}
          >
            {enviando && <Loader2 className="size-5 animate-spin" />}
            Reservar · {dfDia.format(new Date(hora)).replace('.', '')} {new Date(hora).getDate()} a las {dfHora.format(new Date(hora))}
          </button>
        )}

      </form>
      {/* En el celular, la columna del restaurante va debajo de la reserva */}
      <ColumnaMesa e={e} hasta={hasta} className="px-5 pb-10 lg:hidden" />
      </div>
      <PieNegocio empresa={e.empresa} pagina={e.pagina} />
    </main>
  );
}
