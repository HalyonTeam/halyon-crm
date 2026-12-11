/**
 * Página pública para sacar turno (/reservar/:empresa[/:servicio], o en la
 * dirección propia negocio.tudominio.com). Cada negocio la personaliza: portada,
 * título, bienvenida, dirección, horarios, WhatsApp, Instagram y destacados.
 * El cliente elige servicio, (con quién), día y hora, deja sus datos y listo.
 * Sin login. Los horarios libres los calcula el servidor.
 */
import { formatoNegocio, hoyNegocio } from '@/lib/zona-negocio';
import { estadoDiaPublico, etiquetaDiaPublico, pasoListo } from '../pasos';
import { AgendaNoDisponible, type WhatsappParaReservar } from '@/lib/crm-api';
import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Loader2, Users } from '@/components/iconos';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ApiError,
  turnosPublicosApi,
  type EmpresaPublica,
  type HorarioLibre,
  type ServicioPublico,
} from '@/lib/crm-api';
import { rutaReserva, urlConDireccionNueva } from '@/lib/pagina-propia';
import { monto } from '@/lib/formato';
import { colores } from '@/lib/color-marca';
import { cn } from '@/lib/utils';
import { HalyonFirma } from '@/components/brand';
import { Portada } from '../portada';
import { PieNegocio, Vidriera } from '../vidriera';
import { MesaPublica } from './mesa-page';
import { MandarWhatsapp } from './publica';
import { InscribirseFijo } from './fijo-page';
import { usarIconoDelNegocio } from '@/lib/icono-del-negocio';

type Empresa = Awaited<ReturnType<typeof turnosPublicosApi.empresa>>;

const dfDia = new Intl.DateTimeFormat('es-AR', { weekday: 'short' });
/** Hoy en el negocio (AAAA-MM-DD), no en UTC ni en el navegador: de noche, UTC ya es mañana. */
const hoyAr = () => hoyNegocio();
const dfLargo = new Intl.DateTimeFormat('es-AR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
// 14/10: en la hora del negocio, aunque el cliente la abra desde otro país
const dfHora = formatoNegocio('es-AR', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const aFecha = (dia: string) => new Date(`${dia}T12:00:00`);

function duracion(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} h ${min % 60}` : `${h} h`;
}

function Encabezado({ e, bajada = 'Sacá tu turno' }: { e: EmpresaPublica; bajada?: string }) {
  const marca = colores(e.color);
  return (
    <header className="flex items-center gap-3">
      {e.logo_url ? (
        <img
          src={e.logo_url}
          alt=""
          className="size-12 rounded-2xl border border-line-soft bg-sheet object-contain"
        />
      ) : (
        <span
          className="flex size-12 items-center justify-center rounded-2xl text-lg font-semibold"
          style={{ background: marca.fondo, color: marca.texto }}
        >
          {e.nombre.charAt(0)}
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate text-lg font-semibold">{e.nombre}</p>
        <p className="text-2sm text-ink-soft">{bajada}</p>
      </div>
    </header>
  );
}

function Paso({
  n,
  titulo,
  children,
  listo,
}: {
  n: number;
  titulo: string;
  children: React.ReactNode;
  listo?: boolean;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2.5 text-base font-semibold">
        <span
          className={cn(
            'flex size-6 items-center justify-center rounded-full text-2xs tabular-nums',
            listo ? 'bg-verde text-white' : 'bg-paper-3 text-ink-soft',
          )}
        >
          {listo ? <Check className="size-3.5" strokeWidth={3} /> : n}
        </span>
        {titulo}
      </h2>
      {children}
    </section>
  );
}

export function BookingPage({ slugPropio }: { slugPropio?: string } = {}) {
  const params = useParams<{
    empresa: string;
    servicio?: string;
  }>();
  const slug = slugPropio ?? params.empresa ?? '';
  const servicioSlug = params.servicio;
  const navegar = useNavigate();
  // CL1: con planes por semana, la página ofrece anotarse fijo (?fijo=1 abre esa pestaña)
  const [busqueda, setBusqueda] = useSearchParams();
  const fijo = busqueda.get('fijo') === '1';
  const [e, setE] = useState<Empresa | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [persona, setPersona] = useState<string | null>(null);
  // P1: qué eligió la persona (lo preelegido no se tilda)
  const [quienElegido, setQuienElegido] = useState(false);
  const [diaElegido, setDiaElegido] = useState(false);
  const [desde, setDesde] = useState<string | undefined>(undefined);
  const [dias, setDias] = useState<{ dia: string; libres: number; cerrado?: string }[] | null>(
    null,
  );
  const [dia, setDia] = useState<string | null>(null);
  const [libres, setLibres] = useState<HorarioLibre[] | null>(null);
  const [avisoAgenda, setAvisoAgenda] = useState<string | null>(null);
  const [hora, setHora] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [email, setEmail] = useState('');
  const [notas, setNotas] = useState('');
  // CV-220: el cupón (se ve el descuento antes; se usa al confirmar el turno)
  const [cupon, setCupon] = useState<{ codigo: string; descuento: number } | null>(null);
  const [codigoCupon, setCodigoCupon] = useState<string | null>(null);
  const [errorCupon, setErrorCupon] = useState<string | null>(null);
  const [trampa, setTrampa] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState<{
    token: string;
    inicio: string;
    estado: string;
    servicio: string;
    whatsapp?: WhatsappParaReservar | null;
  } | null>(null);

  const servicio: ServicioPublico | null = useMemo(
    () =>
      e?.servicios.find((s) => s.slug === servicioSlug) ??
      (e?.servicios.length === 1 ? e.servicios[0] : null) ??
      null,
    [e, servicioSlug],
  );
  // 05/10: si la persona elegida no hace el servicio nuevo, vuelve a "Me da igual"
  useEffect(() => {
    const p = persona && servicio ? e?.equipo.find((x) => x.id === persona) : null;
    if (p?.servicios && servicio && !p.servicios.includes(servicio.slug)) setPersona(null);
  }, [e, servicio, persona]);
  const marca = colores(e?.empresa.color ?? null);

  useEffect(() => {
    turnosPublicosApi
      .empresa(slug)
      .then((x) => {
        // CV-68: entró por la dirección vieja → a la nueva
        if (x.empresa.slug && slug && x.empresa.slug !== slug) {
          window.location.replace(urlConDireccionNueva(slug, x.empresa.slug));
          return;
        }
        setE(x);
        document.title = `${x.tipo === 'clases' ? 'Anotate a una clase' : x.tipo === 'gastronomia' ? 'Reservá tu mesa' : 'Sacá tu turno'} · ${x.empresa.nombre}`;
        // CV-14: el ícono de la pestaña (y al guardarla en el celular) es el logo del negocio
        usarIconoDelNegocio(x.empresa.logo_url);
      })
      .catch((err) => setError((err as Error).message));
  }, [slug]);

  // Días con lugar del servicio elegido
  useEffect(() => {
    setDia(null);
    setDiaElegido(false);
    setHora(null);
    if (!servicio) return;
    setDias(null);
    let vigente = true;
    turnosPublicosApi
      .dias(slug, servicio.slug, { desde, persona, cuantos: diasHastaFinDeMes(desde ?? hoyAr()) })
      .then((d) => {
        if (!vigente) return;
        setDias(d);
        // CV-17: se elige solo el primer día con lugar del mes que se mira
        const primero = d.find((x) => x.libres > 0);
        if (primero) setDia(primero.dia);
      })
      .catch(() => vigente && setDias([]));
    return () => {
      vigente = false;
    };
  }, [slug, servicio, persona, desde]);

  // Horarios del día elegido
  useEffect(() => {
    setHora(null);
    if (!servicio || !dia) {
      setLibres(null);
      return;
    }
    setLibres(null);
    let vigente = true;
    turnosPublicosApi
      .libres(slug, servicio.slug, dia, persona)
      .then((l) => {
        if (!vigente) return;
        setAvisoAgenda(null);
        setLibres(l);
      })
      .catch((e) => {
        if (!vigente) return;
        setAvisoAgenda(e instanceof AgendaNoDisponible ? e.message : null);
        setLibres([]);
      });
    return () => {
      vigente = false;
    };
  }, [slug, servicio, dia, persona]);

  async function aplicarCupon() {
    const codigo = (codigoCupon ?? '').trim();
    if (!servicio || codigo.length < 3) return;
    setErrorCupon(null);
    try {
      const r = await turnosPublicosApi.cupon(slug, servicio.slug, { codigo, telefono: telefono.trim() || null });
      if (!r.ok) return setErrorCupon(r.error);
      setCupon({ codigo: r.codigo, descuento: r.descuento });
      setCodigoCupon(null);
    } catch (err) {
      setErrorCupon((err as Error).message);
    }
  }

  async function reservar(ev: React.FormEvent) {
    ev.preventDefault();
    if (!servicio || !hora) return;
    setEnviando(true);
    setError(null);
    try {
      const t = await turnosPublicosApi.reservar(slug, servicio.slug, {
        inicio: hora,
        nombre: nombre.trim(),
        telefono: telefono.trim(),
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(notas.trim() ? { notas: notas.trim() } : {}),
        ...(cupon ? { cupon: cupon.codigo } : {}),
        persona_id: servicio.cupo ? null : persona,
        sitio: trampa,
      });
      setListo(t);
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ocupado') {
        setError(servicio.cupo ? 'Justo se llenó esa clase. Elegí otra.' : 'Justo alguien sacó ese horario. Elegí otro.');
        setHora(null);
        if (dia)
          turnosPublicosApi
            .libres(slug, servicio.slug, dia, persona)
            .then(setLibres)
            .catch(() => {});
      } else setError((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  if (!e) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-paper px-6 text-center">
        {error ? (
          <>
            <p className="max-w-sm text-base text-ink-soft">{error}</p>
            <HalyonFirma className="text-center" />
          </>
        ) : (
          <Loader2
            className="size-6 animate-spin text-ink-faint"
            aria-label="Cargando"
          />
        )}
      </main>
    );
  }

  // Un restaurante o un bar reserva mesas: su página es otra (T2, Bloque 12)
  if (e.tipo === 'gastronomia') return <MesaPublica e={e} slug={slug} />;

  // Una clase con cupo (T1): no se elige con quién y se ven los lugares que quedan
  const esClase = !!servicio?.cupo;
  // 05/10: solo quienes hacen el servicio elegido (sin lista, hace todos)
  const equipo = e.equipo.filter((p) => !p.servicios || (servicio && p.servicios.includes(servicio.slug)));
  const conQuien = equipo.length > 0 && !esClase;

  if (listo) {
    const inicio = new Date(listo.inicio);
    const fin = new Date(
      inicio.getTime() + (servicio?.duracion ?? 30) * 60_000,
    );
    const g = (d: Date) =>
      d
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}/, '');
    const calendario = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(`${listo.servicio} en ${e.empresa.nombre}`)}&dates=${g(inicio)}/${g(fin)}`;
    return (
      <main className="min-h-dvh bg-paper">
        <div className="mx-auto flex max-w-[560px] flex-col gap-8 px-5 pt-10 pb-12 sm:pt-16">
          <Encabezado e={e.empresa} bajada={e.tipo === 'clases' ? 'Anotate a una clase' : undefined} />
          <section className="flex flex-col gap-4 rounded-2xl border border-line-soft bg-sheet p-6" data-turno-listo>
            <span className="flex size-12 items-center justify-center rounded-full bg-verde text-white">
              <Check className="size-6" strokeWidth={3} />
            </span>
            <div>
              <h1 className="text-2xl leading-tight font-semibold tracking-[-0.01em]">
                {listo.estado === 'confirmed'
                  ? `¡Listo, ${nombre.trim().split(' ')[0]}!`
                  : `¡Gracias, ${nombre.trim().split(' ')[0]}!`}
              </h1>
              <p className="mt-2 text-base text-ink-soft">
                {listo.estado === 'confirmed'
                  ? 'Te esperamos el '
                  : esClase
                    ? 'Pediste un lugar para el '
                    : 'Pediste turno para el '}
                <span className="font-semibold text-ink">
                  {dfLargo.format(inicio)} a las {dfHora.format(inicio)}
                </span>{' '}
                para {listo.servicio.toLowerCase()}.
              </p>
              {listo.estado !== 'confirmed' && !listo.whatsapp && (
                // AU-54: sin WhatsApp del negocio no se promete que llegue por ahí
                <p className="mt-2 text-base text-ink-soft">
                  {e.empresa.nombre} te lo va a confirmar.
                </p>
              )}
            </div>
            {listo.whatsapp && <MandarWhatsapp whatsapp={listo.whatsapp} negocio={e.empresa.nombre} confirmada={listo.estado === 'confirmed'} />}
            <div className="flex flex-col gap-2 sm:flex-row">
              <a
                href={calendario}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 items-center justify-center rounded-xl border border-line-strong px-4 text-base font-medium hover:bg-paper-2"
              >
                Agendarlo en mi calendario
              </a>
              <Link
                to={`/turno/${listo.token}`}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-line-strong px-4 text-base font-medium hover:bg-paper-2"
              >
                {esClase ? 'Ver o cancelar mi lugar' : 'Ver o cancelar mi turno'}
              </Link>
            </div>
            <p className="text-2xs text-ink-soft">
              Guardá este link para ver o cancelar tu {esClase ? 'lugar' : 'turno'} más adelante.
            </p>
          </section>
          <HalyonFirma />
        </div>
      </main>
    );
  }

  const hoyISO = hoyAr();
  const manana = libres?.filter((h) => h.hora < '13:00') ?? [];
  const tarde = libres?.filter((h) => h.hora >= '13:00') ?? [];

  return (
    <main
      className="min-h-dvh bg-paper"
      style={{
        ['--marca' as string]: marca.fondo,
        ['--marca-texto' as string]: marca.texto,
      }}
    >
      {/* Tanda 2 (10/10, Maxi): en la compu, dos columnas. La portada a todo lo ancho; a la izquierda
          el negocio y a la derecha la reserva en una tarjeta que se apoya sobre la portada y acompaña al
          bajar. En el celular, una columna como antes. */}
      <Portada e={e.empresa} pagina={e.pagina} tipo={e.tipo} partes="foto" />
      <div className="mx-auto flex max-w-[560px] flex-col lg:grid lg:max-w-[1160px] lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:items-start lg:gap-14 lg:px-10">
      <div className="flex flex-col gap-6 lg:pt-0 lg:pb-12">
        <Portada e={e.empresa} pagina={e.pagina} tipo={e.tipo} partes="datos" />
        {!e.pagina && e.mensaje && (
          <p className="mx-5 rounded-xl bg-paper-2 px-4 py-3 text-sm text-ink-soft lg:mx-0">
            {e.mensaje}
          </p>
        )}
        {/* En la compu, lo más pedido y quiénes atienden */}
        {!fijo && e.servicios.length > 0 && (
          <div className="hidden pt-4 lg:block">
            <Vidriera
              empresa={e.empresa}
              servicios={e.servicios}
              equipo={e.tipo === 'clases' ? [] : e.equipo}
              clases={e.tipo === 'clases'}
              cantidad={e.pagina?.vidriera ?? 4}
              onElegir={(s) => navegar(rutaReserva(slug, s), { replace: true })}
            />
          </div>
        )}
        {/* CV-111 (10/10, Maxi): en el celular también, como carrusel chico arriba de "Qué necesitás".
            Tocar uno lo elige y baja a la reserva */}
        {!fijo && e.servicios.length > 1 && (
          <div className="pt-2 lg:hidden">
            <Vidriera
              chica
              empresa={e.empresa}
              servicios={e.servicios}
              equipo={[]}
              clases={e.tipo === 'clases'}
              cantidad={e.pagina?.vidriera ?? 4}
              onElegir={(s) => {
                navegar(rutaReserva(slug, s), { replace: true });
                window.setTimeout(() => document.querySelector('[data-reserva-tarjeta]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
              }}
            />
          </div>
        )}
      </div>
      <div className="flex flex-col gap-8 px-5 pt-8 pb-12 lg:sticky lg:top-6 lg:-mt-28 lg:mb-12 lg:rounded-[28px] lg:bg-panel lg:p-7 lg:shadow-[0_0_0_1px_rgb(20_20_15/0.05),0_2px_6px_rgb(20_20_15/0.05),0_30px_60px_-28px_rgb(20_20_15/0.3)]" data-reserva-tarjeta>
        <p className="hidden text-xl font-semibold tracking-[-0.015em] lg:-mb-2 lg:block">{e.tipo === 'clases' ? 'Anotate a una clase' : 'Sacá tu turno'}</p>

        {e.tipo === 'clases' && (e.planes?.length ?? 0) > 0 && (
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-paper-2 p-1" role="tablist" aria-label="Cómo te anotás" data-modo-clases>
            {[
              { valor: false, nombre: 'Una clase suelta' },
              { valor: true, nombre: 'Plan por semana' },
            ].map((m) => (
              <button
                key={m.nombre}
                type="button"
                role="tab"
                aria-selected={fijo === m.valor}
                onClick={() => setBusqueda(m.valor ? { fijo: '1' } : {}, { replace: true })}
                className={cn('h-10 rounded-xl text-base font-medium transition-colors', fijo === m.valor ? 'bg-sheet shadow-sm' : 'text-ink-soft hover:text-ink')}
                data-modo={m.valor ? 'fijo' : 'suelta'}
              >
                {m.nombre}
              </button>
            ))}
          </div>
        )}

        {fijo && e.tipo === 'clases' && (e.planes?.length ?? 0) > 0 ? (
          <InscribirseFijo e={e.empresa} slug={slug} />
        ) : !e.servicios.length ? (
          <p className="text-base text-ink-soft">
            {e.tipo === 'clases' ? 'Por ahora no hay clases para anotarse online. Escribiles para coordinar.' : 'Por ahora no hay turnos online. Escribiles para coordinar.'}
          </p>
        ) : (
          <form onSubmit={reservar} className="flex flex-col gap-8">
            <Paso n={1} titulo={e.tipo === 'clases' ? 'Qué clase' : 'Qué necesitás'} listo={!!servicio}>
              <ul className="flex flex-col gap-2">
                {e.servicios.map((s) => {
                  const elegido = servicio?.slug === s.slug;
                  if (servicio && !elegido) return null;
                  return (
                    <li key={s.slug}>
                      <button
                        type="button"
                        onClick={() =>
                          navegar(
                            elegido && e.servicios.length > 1
                              ? rutaReserva(slug)
                              : rutaReserva(slug, s.slug),
                            { replace: true },
                          )
                        }
                        className={cn(
                          'flex w-full items-center gap-3 rounded-2xl border bg-sheet px-4 py-3.5 text-left transition-colors',
                          elegido
                            ? 'border-ink'
                            : 'border-line-soft hover:border-line-strong',
                        )}
                      >
                        {/* 10/10: la foto del servicio, si tiene */}
                        {s.foto && <img src={s.foto} alt="" loading="lazy" className="size-16 shrink-0 self-start rounded-xl object-cover" />}
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="flex flex-wrap items-center gap-2 text-base font-semibold">
                            {s.nombre}
                            {s.destacado && (
                              <span
                                className="rounded-full px-2 py-0.5 text-2xs font-semibold"
                                style={{ background: marca.fondo, color: marca.texto }}
                              >
                                Más pedido
                              </span>
                            )}
                          </span>
                          {s.incluye && s.incluye.length > 1 && (
                            <span className="text-2sm text-ink" data-combo-incluye>
                              Incluye {s.incluye.length === 2 ? `${s.incluye[0]} + ${s.incluye[1]}` : `${s.incluye.slice(0, -1).join(', ')} y ${s.incluye[s.incluye.length - 1]}`}
                            </span>
                          )}
                          {s.descripcion && (
                            <span className="text-2sm text-ink-soft">
                              {s.descripcion}
                            </span>
                          )}
                          <span className="mt-0.5 text-2sm text-ink-soft tabular-nums">
                            {duracion(s.duracion)}
                            {s.cupo ? ` · clase de ${s.cupo} lugares` : ''}
                            {s.precio && !s.precio_promo ? ` · ${monto(s.precio, s.moneda)}` : ''}
                          </span>
                          {/* CV-18: con promo, el precio de antes tachado, el nuevo y la etiqueta */}
                          {s.precio && s.precio_promo && (
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2sm tabular-nums" data-promo>
                              <span className="text-ink-faint line-through">{monto(s.precio, s.moneda)}</span>
                              <span className="font-semibold text-ink">{monto(s.precio_promo, s.moneda)}</span>
                              <span className="rounded-full px-2 py-0.5 text-2xs font-semibold" style={{ background: marca.fondo, color: marca.texto }}>
                                {s.promo_etiqueta}
                              </span>
                              {s.promo_cuando && <span className="text-2xs text-ink-soft">{s.promo_cuando}</span>}
                            </span>
                          )}
                        </span>
                        {elegido && e.servicios.length > 1 && (
                          <span className="text-2sm text-ink-soft underline underline-offset-4">
                            Cambiar
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Paso>

            {servicio && conQuien && (
              <Paso n={2} titulo="Con quién" listo={pasoListo(true, quienElegido)}>
                {/* CV-16: con la foto y la descripción de cada persona, si las cargaron */}
                <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Con quién" data-con-quien>
                  {[{ id: null, nombre: 'Me da igual', foto: null, descripcion: 'Te damos el primer horario libre.' }, ...equipo].map((p) => {
                    const elegido = persona === p.id;
                    return (
                      <button
                        key={p.id ?? 'igual'}
                        type="button"
                        role="radio"
                        aria-checked={elegido}
                        onClick={() => {
                          setPersona(p.id);
                          setQuienElegido(true);
                          setDesde(undefined);
                        }}
                        className={cn(
                          'flex items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition-colors',
                          elegido ? 'border-transparent bg-[var(--marca)] text-[var(--marca-texto)]' : 'border-line-strong bg-sheet hover:bg-paper-2',
                        )}
                      >
                        {p.foto ? (
                          <img src={p.foto} alt="" className="size-11 shrink-0 rounded-full object-cover" />
                        ) : (
                          <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-full text-base font-semibold', elegido ? 'bg-white/20' : 'bg-paper-2 text-ink-soft')}>
                            {p.id ? p.nombre.slice(0, 1).toUpperCase() : <Users className="size-5" />}
                          </span>
                        )}
                        <span className="min-w-0">
                          <span className="block text-base font-medium">{p.nombre}</span>
                          {p.descripcion && <span className={cn('block text-2sm leading-5', elegido ? 'opacity-85' : 'text-ink-soft')}>{p.descripcion}</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </Paso>
            )}

            {servicio && (
              <Paso n={conQuien ? 3 : 2} titulo="Qué día" listo={pasoListo(dia, diaElegido)}>
                <CalendarioMes
                  dias={dias}
                  dia={dia}
                  onElegir={(d) => {
                    setDia(d);
                    setDiaElegido(true);
                  }}
                  desde={desde}
                  hoy={hoyISO}
                  diasAdelante={e?.dias_adelante ?? 30}
                  onMes={setDesde}
                />
                {dias && !dias.some((d) => d.libres > 0) && (
                  <p className="text-2sm text-ink-soft">
                    {esClase ? 'No quedan lugares en estos días. Probá con los que siguen.' : 'No quedan turnos en estos días. Probá con los que siguen.'}
                  </p>
                )}
              </Paso>
            )}

            {servicio && dia && (
              <Paso
                n={conQuien ? 4 : 3}
                titulo={`A qué hora, el ${dfLargo.format(aFecha(dia))}`}
                listo={!!hora}
              >
                {libres === null ? (
                  <Loader2
                    className="size-5 animate-spin text-ink-faint"
                    aria-label="Buscando horarios"
                  />
                ) : !libres.length ? (
                  <p className="text-2sm text-ink-soft" role="status">
                    {avisoAgenda ?? 'Ese día ya no quedan horarios. Elegí otro.'}
                  </p>
                ) : (
                  <div className="flex flex-col gap-3">
                    {[
                      ['Mañana', manana],
                      ['Tarde', tarde],
                    ].map(([titulo, lista]) =>
                      (lista as HorarioLibre[]).length ? (
                        <div
                          key={titulo as string}
                          className="flex flex-col gap-1.5"
                        >
                          <span className="text-2xs text-ink-soft">
                            {titulo as string}
                          </span>
                          <div
                            className="grid grid-cols-4 gap-1.5 sm:grid-cols-5"
                            role="radiogroup"
                            aria-label={`Horarios de la ${(titulo as string).toLowerCase()}`}
                          >
                            {(lista as HorarioLibre[]).map((h) => (
                              <button
                                key={h.inicio}
                                type="button"
                                role="radio"
                                aria-checked={hora === h.inicio}
                                data-horario={h.hora}
                                onClick={() => setHora(h.inicio)}
                                className={cn(
                                  'flex flex-col items-center justify-center rounded-xl border text-base font-medium tabular-nums transition-colors',
                                  h.cupo ? 'h-14' : 'h-11',
                                  hora === h.inicio
                                    ? 'border-transparent bg-[var(--marca)] text-[var(--marca-texto)]'
                                    : 'border-line-soft bg-sheet hover:border-line-strong',
                                )}
                              >
                                {h.hora}
                                {/* En una clase, los lugares que quedan */}
                                {h.cupo ? <span className="text-2xs font-normal opacity-75">{h.lugares === 1 ? 'queda 1' : `quedan ${h.lugares}`}</span> : null}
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
              <Paso n={conQuien ? 5 : 4} titulo="Tus datos">
                <div className="flex flex-col gap-3">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-2sm font-medium">
                      Nombre y apellido
                    </span>
                    <input
                      required
                      autoComplete="name"
                      value={nombre}
                      onChange={(x) => setNombre(x.target.value)}
                      className="h-11 rounded-xl border border-line-strong bg-sheet px-3.5 text-base outline-none focus:border-ink focus-visible:ring-[3px] focus-visible:ring-ring/30"
                    />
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
                      className="h-11 rounded-xl border border-line-strong bg-sheet px-3.5 text-base outline-none focus:border-ink focus-visible:ring-[3px] focus-visible:ring-ring/30"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-2sm font-medium">
                      Mail{' '}
                      <span className="font-normal text-ink-soft">
                        (opcional)
                      </span>
                    </span>
                    <input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(x) => setEmail(x.target.value)}
                      className="h-11 rounded-xl border border-line-strong bg-sheet px-3.5 text-base outline-none focus:border-ink focus-visible:ring-[3px] focus-visible:ring-ring/30"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-2sm font-medium">
                      Algo que quieras avisar{' '}
                      <span className="font-normal text-ink-soft">
                        (opcional)
                      </span>
                    </span>
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={notas}
                      onChange={(x) => setNotas(x.target.value)}
                      className="rounded-xl border border-line-strong bg-sheet px-3.5 py-2.5 text-base outline-none focus:border-ink focus-visible:ring-[3px] focus-visible:ring-ring/30"
                    />
                  </label>
                  {/* CV-220: el cupón, si el servicio tiene precio */}
                  {Number(servicio?.precio) > 0 &&
                    (cupon ? (
                      <p className="flex items-center justify-between gap-2 rounded-xl bg-verde-bg px-3.5 py-2.5 text-base text-verde" data-reserva-cupon>
                        <span>
                          Cupón {cupon.codigo}: −{monto(cupon.descuento, servicio!.moneda)}
                          <span className="text-ink-soft"> · te queda {monto(Math.max(0, Number(servicio!.precio_promo ?? servicio!.precio) - cupon.descuento), servicio!.moneda)}</span>
                        </span>
                        <button type="button" onClick={() => setCupon(null)} className="text-sm text-ink-soft underline underline-offset-4 hover:text-ink">
                          Sacar
                        </button>
                      </p>
                    ) : codigoCupon === null ? (
                      <button type="button" onClick={() => setCodigoCupon('')} className="w-fit text-base text-ink-soft underline decoration-line-strong underline-offset-4 hover:text-ink" data-reserva-usar-cupon>
                        ¿Tenés un cupón?
                      </button>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        <div className="flex gap-2">
                          <input
                            value={codigoCupon}
                            onChange={(x) => setCodigoCupon(x.target.value.toUpperCase().replace(/\s/g, ''))}
                            onKeyDown={(x) => x.key === 'Enter' && (x.preventDefault(), void aplicarCupon())}
                            maxLength={30}
                            placeholder="Código del cupón"
                            aria-label="Código del cupón"
                            className="h-12 min-w-0 flex-1 rounded-xl border border-line-strong bg-sheet px-3.5 text-base tracking-wide uppercase outline-none focus:border-ink focus-visible:ring-[3px] focus-visible:ring-ring/30"
                            data-reserva-cupon-codigo
                          />
                          <button type="button" onClick={() => void aplicarCupon()} disabled={codigoCupon.trim().length < 3} className="h-12 rounded-xl border border-line-strong px-4 text-base font-medium disabled:opacity-40">
                            Aplicar
                          </button>
                        </div>
                        {errorCupon && <p className="text-sm text-rojo">{errorCupon}</p>}
                      </div>
                    ))}
                  {/* Trampa para robots: una persona no la ve */}
                  <input
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={trampa}
                    onChange={(x) => setTrampa(x.target.value)}
                    className="absolute -left-[9999px] h-0 w-0 opacity-0"
                    aria-hidden="true"
                  />
                </div>
              </Paso>
            )}

            {error && (
              <p
                className="rounded-xl bg-rojo-bg px-4 py-3 text-sm text-rojo"
                role="alert"
              >
                {error}
              </p>
            )}

            {hora && (
              <button
                type="submit"
                disabled={
                  enviando ||
                  nombre.trim().length < 2 ||
                  telefono.replace(/\D/g, '').length < 8
                }
                className="flex h-13 items-center justify-center gap-2 rounded-2xl px-5 text-base font-semibold transition-opacity disabled:opacity-40"
                style={{ background: marca.fondo, color: marca.texto }}
              >
                {enviando && <Loader2 className="size-5 animate-spin" />}
                {esClase ? 'Anotarme' : 'Confirmar turno'} ·{' '}
                {dfDia.format(new Date(hora)).replace('.', '')}{' '}
                {new Date(hora).getDate()} a las {dfHora.format(new Date(hora))}
              </button>
            )}
          </form>
        )}

      </div>
      </div>
      <PieNegocio empresa={e.empresa} pagina={e.pagina} />
    </main>
  );
}

/** Cuántos días faltan hasta fin de mes, contando ese (CV-17). */
function diasHastaFinDeMes(dia: string): number {
  const [a, m, d] = dia.split('-').map(Number);
  const ultimo = new Date(a!, m!, 0).getDate();
  return ultimo - d! + 1;
}

const NOMBRES_DIAS = ['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'];
const dfMesLargo = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' });

/**
 * CV-17: elegir el día en un calendario de mes, que avanza a los meses que
 * siguen. Solo se tocan los días con lugar; los demás (sin lugar, feriados,
 * cerrados o pasados) se ven apagados.
 */
function CalendarioMes({
  dias,
  dia,
  onElegir,
  desde,
  hoy,
  diasAdelante,
  onMes,
}: {
  dias: { dia: string; libres: number; cerrado?: string }[] | null;
  dia: string | null;
  onElegir: (d: string) => void;
  desde: string | undefined;
  hoy: string;
  diasAdelante: number;
  onMes: (desde: string | undefined) => void;
}) {
  const base = desde ?? hoy;
  const [anio, mes] = base.split('-').map(Number) as [number, number];
  const primero = new Date(anio, mes - 1, 1);
  const enMes = new Date(anio, mes, 0).getDate();
  const corrimiento = (primero.getDay() + 6) % 7;
  const porDia = new Map((dias ?? []).map((d) => [d.dia, d]));
  const iso = (d: number) => `${anio}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const tope = new Date(`${hoy}T12:00:00`);
  tope.setDate(tope.getDate() + diasAdelante);
  const topeIso = `${tope.getFullYear()}-${String(tope.getMonth() + 1).padStart(2, '0')}-${String(tope.getDate()).padStart(2, '0')}`;
  const mesDe = (a: number, m: number) => `${a}-${String(m).padStart(2, '0')}`;
  const actual = mesDe(anio, mes);
  const esteMes = hoy.slice(0, 7);
  const siguiente = mes === 12 ? mesDe(anio + 1, 1) : mesDe(anio, mes + 1);
  const anterior = mes === 1 ? mesDe(anio - 1, 12) : mesDe(anio, mes - 1);
  const haySiguiente = `${siguiente}-01` <= tope.toISOString().slice(0, 10);
  return (
    <div className="flex flex-col gap-2" data-calendario-mes>
      <div className="flex items-center justify-between">
        <button
          type="button"
          disabled={actual <= esteMes}
          onClick={() => onMes(anterior === esteMes ? undefined : `${anterior}-01`)}
          className="flex size-9 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 disabled:opacity-30"
          aria-label="Mes anterior"
        >
          <ChevronLeft className="size-5" />
        </button>
        <span className="text-base font-semibold first-letter:uppercase" data-mes>{dfMesLargo.format(primero)}</span>
        <button
          type="button"
          disabled={!haySiguiente}
          onClick={() => onMes(`${siguiente}-01`)}
          className="flex size-9 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 disabled:opacity-30"
          aria-label="Mes siguiente"
        >
          <ChevronRight className="size-5" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center" role="radiogroup" aria-label="Día">
        {NOMBRES_DIAS.map((n) => (
          <span key={n} className="pb-1 text-2xs font-medium text-ink-soft uppercase">
            {n}
          </span>
        ))}
        {Array.from({ length: corrimiento }, (_, k) => (
          <span key={`v${k}`} />
        ))}
        {Array.from({ length: enMes }, (_, k) => {
          const d = iso(k + 1);
          const info = porDia.get(d);
          const elegido = dia === d;
          // P2: pasado, fuera de rango, cerrado, completo o libre, cada uno con su estilo
          const estado = estadoDiaPublico(d, { hoy, tope: topeIso, info, cargando: dias === null });
          const habil = estado === 'libre';
          const etiqueta = etiquetaDiaPublico(estado, info?.cerrado);
          return (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={elegido}
              aria-label={`${k + 1}${info?.cerrado ? ` (${info.cerrado})` : estado === 'completo' ? ' (completo)' : estado === 'pasado' || estado === 'fuera' ? ' (no se puede reservar)' : ''}`}
              disabled={!habil}
              title={info?.cerrado ?? (estado === 'completo' ? 'No quedan lugares' : undefined)}
              onClick={() => onElegir(d)}
              data-estado-dia={estado}
              className={cn(
                'flex aspect-square min-h-10 flex-col items-center justify-center rounded-xl text-base tabular-nums transition-colors',
                elegido
                  ? 'bg-[var(--marca)] font-semibold text-[var(--marca-texto)]'
                  : estado === 'libre'
                    ? 'border border-line-soft bg-sheet font-medium hover:border-line-strong'
                    : estado === 'cargando'
                      ? 'animate-pulse bg-paper-2 text-transparent'
                      : estado === 'completo'
                        ? 'bg-paper-2 text-ink-soft line-through decoration-ink-faint'
                        : estado === 'cerrado'
                          ? 'text-ink-faint'
                          : 'text-ink-faint/50',
              )}
            >
              {k + 1}
              {etiqueta && <span className="text-2xs leading-3 no-underline">{etiqueta}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
