/**
 * El aviso público de una propiedad (04/10), igual a la maqueta aprobada por
 * Maxi (docs/diseno/maquetas/propiedades/aviso.html): en el celular, la foto
 * grande con el precio encima y "Consultar" siempre a mano; en la compu,
 * mosaico de fotos y una tarjeta fija con el precio. Sin login.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bath,
  BedDouble,
  Bus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  GraduationCap,
  Grid2x2,
  HeartPulse,
  Link as LinkIcono,
  MapPin,
  Navigation,
  Ruler,
  Share,
  ShoppingCart,
  Trees,
  X,
  type LucideIcon,
} from '@/components/iconos';
import { Link, useParams } from 'react-router-dom';
import { ApiError, propiedadesPublicasApi, type LugarCerca, type PropiedadAviso, type PropiedadTarjeta } from '@/lib/crm-api';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import {
  botonBorde,
  botonMarca,
  EsqueletoPropiedad,
  estiloMarca,
  IconoWhatsapp,
  linkWhatsapp,
  LogoInmobiliaria,
  OPERACIONES,
  PiePublico,
  precioTexto,
  resumenTarjeta,
  rutaPropiedades,
  sufijoPrecio,
  TIPOS,
  useTitulo,
  zonaTexto,
} from './piezas';

type Datos = Awaited<ReturnType<typeof propiedadesPublicasApi.aviso>>;

export default function AvisoPage({ slugPropio }: { slugPropio?: string }) {
  const params = useParams();
  const slug = slugPropio ?? params.empresa ?? '';
  const propiedad = params.propiedad ?? '';
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState<{ texto: string; empresa?: Datos['empresa'] } | null>(null);

  useEffect(() => {
    setD(null);
    setError(null);
    propiedadesPublicasApi
      .aviso(slug, propiedad, new URLSearchParams(window.location.search).get('e'))
      .then((x) => {
        setD(x);
        window.scrollTo({ top: 0 });
      })
      .catch((e) => setError({ texto: e instanceof ApiError ? e.message : 'No pudimos cargar la propiedad. Probá de nuevo.' }));
  }, [slug, propiedad]);

  useTitulo(d ? `${d.propiedad.titulo} · ${d.empresa.nombre}` : null);

  if (error)
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-sheet px-6 text-center">
        <p className="max-w-sm text-base text-ink-soft">{error.texto}</p>
        <Link to={rutaPropiedades(slug)} className={botonBorde}>
          Ver todas las propiedades
        </Link>
      </main>
    );
  if (!d) return <EsqueletoPropiedad />;
  return <Aviso d={d} slug={slug} />;
}

function Aviso({ d, slug }: { d: Datos; slug: string }) {
  const { propiedad: p, empresa: e, pagina } = d;
  const [visor, setVisor] = useState<number | null>(null);
  const [compartir, setCompartir] = useState(false);
  const consultaRef = useRef<HTMLElement>(null);
  const zona = zonaTexto(p);
  const sufijo = sufijoPrecio(p);
  const mensaje = `Hola! Me interesa ${p.titulo}${zona ? ` (${zona})` : ''}. ¿Sigue disponible? ${d.link}`;
  const whatsapp = pagina.whatsapp ? linkWhatsapp(pagina.whatsapp, mensaje) : null;
  const total = p.operacion === 'alquiler' && p.precio && p.expensas && p.moneda === 'ARS' ? p.precio + p.expensas : null;

  // La barra de abajo se va cuando se ve la parte de consultar (no repite el botón)
  const [barraVisible, setBarraVisible] = useState(true);
  useEffect(() => {
    const el = consultaRef.current;
    if (!el) return;
    const o = new IntersectionObserver(([x]) => setBarraVisible(!x.isIntersecting), { threshold: 0.15 });
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const consultar = whatsapp ? (
    <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={cn(botonMarca, 'w-full')} data-consultar-whatsapp>
      <IconoWhatsapp /> Consultar por WhatsApp
    </a>
  ) : (
    <a href="#consultar" className={cn(botonMarca, 'w-full')}>
      Consultar
    </a>
  );

  return (
    <div style={estiloMarca(e)} className="flow-root min-h-dvh bg-sheet text-ink selection:bg-[color-mix(in_srgb,var(--marca)_14%,transparent)]">
      <Portada d={d} slug={slug} onVer={setVisor} onCompartir={() => setCompartir(true)} />

      <div className="mx-auto max-w-[1120px] lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-16 lg:px-8">
        <main className="px-5 lg:px-0">
          <section className="pt-7 pb-7 lg:pt-8">
            <h1 className="text-2xl leading-[1.22] font-bold tracking-[-0.025em] text-balance lg:text-[30px]">{p.titulo}</h1>
            {zona && <p className="mt-1.5 text-[15px] text-ink-soft">{zona}</p>}
            <Datos p={p} />
            {(p.detalles.length > 0 || p.antiguedad !== null) && (
              <ul className="mt-[18px] flex flex-wrap gap-x-[18px] gap-y-2">
                {p.detalles.map((x) => (
                  <li key={x} className="inline-flex items-center gap-[7px] text-[15px]">
                    <Check className="size-[18px] text-[var(--marca)]" /> {x}
                  </li>
                ))}
                {p.antiguedad !== null && (
                  <li className="inline-flex items-center gap-[7px] text-[15px]">
                    <Check className="size-[18px] text-[var(--marca)]" /> {p.antiguedad === 0 ? 'A estrenar' : `${p.antiguedad} ${p.antiguedad === 1 ? 'año' : 'años'}`}
                  </li>
                )}
                {p.cocheras && (
                  <li className="inline-flex items-center gap-[7px] text-[15px]">
                    <Check className="size-[18px] text-[var(--marca)]" /> {p.cocheras === 1 ? 'Cochera' : `${p.cocheras} cocheras`}
                  </li>
                )}
              </ul>
            )}
          </section>

          {total !== null && (
            <Seccion titulo="Lo que pagás por mes">
              <dl className="tabular-nums">
                <Fila nombre="Alquiler" valor={monto(p.precio, p.moneda)} />
                <Fila nombre="Expensas" valor={monto(p.expensas, 'ARS')} />
                <div className="mt-1.5 flex justify-between gap-3 border-t border-line pt-[13px] pb-[7px] font-bold">
                  <dt>Total</dt>
                  <dd>{monto(total, 'ARS')}</dd>
                </div>
              </dl>
            </Seccion>
          )}

          {p.descripcion && (
            <Seccion titulo="Sobre la propiedad">
              <Descripcion texto={p.descripcion} />
            </Seccion>
          )}

          <Seccion titulo="Dónde queda">
            <Mapa p={p} />
            <div className="mt-3 text-[15px]">
              {p.ubicacion.exacta && p.ubicacion.direccion ? (
                <p>{[p.ubicacion.direccion, p.localidad].filter(Boolean).join(', ')}</p>
              ) : (
                <>
                  <p>{p.ubicacion.zona ?? 'La zona exacta'}</p>
                  <p className="text-[13.5px] text-ink-faint">La dirección exacta te la pasamos cuando consultes.</p>
                </>
              )}
            </div>
          </Seccion>

          {p.cerca && p.cerca.length > 0 && <Cerca lugares={p.cerca} destacado={p.cerca_destacado} />}

          <section ref={consultaRef} id="consultar" className="scroll-mt-6 border-t border-line-soft py-7" aria-labelledby="t-consulta">
            <h2 id="t-consulta" className="mb-3.5 text-xl font-bold tracking-[-0.02em]">
              ¿Te interesa?
            </h2>
            <div className="grid gap-3.5">
              {whatsapp && consultar}
              {whatsapp && <div className="flex items-center gap-3 text-sm text-ink-faint before:h-px before:flex-1 before:bg-line-soft after:h-px after:flex-1 after:bg-line-soft">o dejanos tus datos</div>}
              <Formulario slug={slug} propiedad={p} />
              {pagina.mail && (
                <p className="text-center text-[15px] text-ink-soft">
                  También por mail:{' '}
                  <a
                    className="font-semibold text-ink underline decoration-line underline-offset-4"
                    href={`mailto:${pagina.mail}?subject=${encodeURIComponent(`Consulta por ${p.titulo}`)}&body=${encodeURIComponent(`${mensaje}\n`)}`}
                  >
                    {pagina.mail}
                  </a>
                </p>
              )}
            </div>
          </section>

          <section className="border-t border-line-soft py-7" aria-label="La inmobiliaria">
            <div className="grid grid-cols-[56px_1fr] items-center gap-3.5">
              <LogoInmobiliaria e={e} className="size-14 rounded-2xl text-2xl" />
              <div>
                <p className="text-[17px] font-bold">{e.nombre}</p>
                {(pagina.direccion || pagina.horarios) && <p className="text-[14.5px] leading-snug text-ink-soft">{[pagina.direccion, pagina.horarios].filter(Boolean).join(' · ')}</p>}
              </div>
            </div>
          </section>

          {d.otras.length > 0 && (
            <section className="border-t border-line-soft py-7" aria-labelledby="t-otras">
              <h2 id="t-otras" className="mb-3.5 text-xl font-bold tracking-[-0.02em]">
                Más propiedades de {e.nombre}
              </h2>
              <div className="-mx-5 flex snap-x snap-mandatory gap-3.5 overflow-x-auto px-5 pb-1 [scrollbar-width:none] lg:mx-0 lg:grid lg:grid-cols-3 lg:overflow-visible lg:px-0">
                {d.otras.map((o) => (
                  <TarjetaChica key={o.slug} p={o} to={rutaPropiedades(slug, o.slug)} />
                ))}
              </div>
              <Link to={rutaPropiedades(slug)} className={cn(botonBorde, 'mt-[18px] w-full')}>
                Ver {d.total === 1 ? 'la propiedad' : `las ${d.total} propiedades`}
              </Link>
            </section>
          )}
        </main>

        <aside className="hidden pt-8 lg:block" aria-label="Precio y consulta">
          <div className="sticky top-6 rounded-[20px] border border-line-soft p-6 shadow-[0_10px_34px_rgba(10,9,15,0.08)]">
            {p.operacion && <span className="inline-block rounded-full bg-[color-mix(in_srgb,var(--marca)_10%,transparent)] px-2.5 py-[3px] text-[13px] font-semibold text-[var(--marca)]">{OPERACIONES[p.operacion]}</span>}
            <p className="mt-2.5 mb-0.5 text-[34px] leading-[1.1] font-bold tracking-[-0.035em] tabular-nums">
              {precioTexto(p)} {p.precio && sufijo && <small className="text-[17px] font-medium tracking-normal text-ink-soft">{sufijo}</small>}
            </p>
            {p.expensas && (
              <p className="mb-[18px] text-[15px] text-ink-soft tabular-nums">
                + {monto(p.expensas, 'ARS')} de expensas{total !== null && ` · ${monto(total, 'ARS')} en total`}
              </p>
            )}
            <div className={cn('grid gap-2.5', !p.expensas && 'mt-4')}>
              {consultar}
              {whatsapp && (
                <a href="#consultar" className={cn(botonBorde, 'w-full')}>
                  Dejar mis datos
                </a>
              )}
            </div>
            {pagina.horarios && <p className="mt-3.5 text-center text-sm text-ink-soft">Atención: {pagina.horarios}</p>}
          </div>
        </aside>
      </div>

      <PiePublico className="mx-auto max-w-[1120px] pb-[calc(112px+env(safe-area-inset-bottom))] lg:px-8 lg:pb-10" />

      {/* Barra de abajo (celular) */}
      <div
        className={cn(
          'fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3.5 border-t border-line-soft bg-sheet px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] shadow-[0_-6px_20px_rgba(10,9,15,0.06)] transition-transform duration-[260ms] ease-[cubic-bezier(0.32,0.72,0,1)] lg:hidden',
          !barraVisible && 'translate-y-[110%]',
        )}
        aria-hidden={!barraVisible}
      >
        <div className="min-w-0">
          <p className="truncate text-lg leading-tight font-bold tracking-[-0.02em] tabular-nums">{precioTexto(p)}</p>
          <p className="truncate text-[13px] text-ink-soft tabular-nums">{[sufijo && p.precio ? sufijo : null, p.expensas ? `+ ${monto(p.expensas, 'ARS')} de expensas` : null].filter(Boolean).join(' ') || zona}</p>
        </div>
        {whatsapp ? (
          <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={cn(botonMarca, 'h-12 px-[18px]')} tabIndex={barraVisible ? 0 : -1}>
            <IconoWhatsapp /> Consultar
          </a>
        ) : (
          <a href="#consultar" className={cn(botonMarca, 'h-12 px-[18px]')} tabIndex={barraVisible ? 0 : -1}>
            Consultar
          </a>
        )}
      </div>

      {visor !== null && <Visor fotos={p.fotos} inicio={visor} titulo={p.titulo} onCerrar={() => setVisor(null)} />}
      <Compartir abierto={compartir} onCerrar={() => setCompartir(false)} link={d.link} titulo={p.titulo} />
    </div>
  );
}

/** La foto grande (celular, deslizable) o el mosaico (compu), con la marca y Compartir arriba. */
function Portada({ d, slug, onVer, onCompartir }: { d: Datos; slug: string; onVer: (i: number) => void; onCompartir: () => void }) {
  const { propiedad: p, empresa: e } = d;
  const [actual, setActual] = useState(1);
  const galeria = useRef<HTMLDivElement>(null);
  const sufijo = sufijoPrecio(p);
  const conFotos = p.fotos.length > 0;

  const barra = (
    <div className="absolute inset-x-4 top-[max(14px,env(safe-area-inset-top))] z-[2] flex items-center justify-between gap-3 lg:static lg:mb-[18px]">
      <Link
        to={rutaPropiedades(slug)}
        className="inline-flex h-10 min-w-0 items-center gap-2 rounded-full bg-sheet py-0 ps-[5px] pe-3.5 text-sm font-semibold shadow-[0_2px_10px_rgba(10,9,15,0.16)] transition-transform duration-150 ease-out active:scale-[0.97] lg:border lg:border-line lg:shadow-none"
        aria-label={`${e.nombre}: ver todas las propiedades`}
      >
        <LogoInmobiliaria e={e} className="size-[30px] text-sm" />
        <span className="truncate">{e.nombre}</span>
      </Link>
      <button
        type="button"
        onClick={onCompartir}
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sheet shadow-[0_2px_10px_rgba(10,9,15,0.16)] transition-transform duration-150 ease-out active:scale-[0.97] lg:border lg:border-line lg:shadow-none"
        aria-label="Compartir esta propiedad"
        data-compartir
      >
        <Share className="size-5" />
      </button>
    </div>
  );

  return (
    <header className="relative bg-paper-2 lg:mx-auto lg:mt-6 lg:max-w-[1120px] lg:bg-transparent lg:px-8">
      {barra}
      {conFotos ? (
        <div
          ref={galeria}
          tabIndex={0}
          aria-label="Fotos de la propiedad"
          onScroll={(ev) => {
            const g = ev.currentTarget;
            const i = Math.min(p.fotos.length, Math.round(g.scrollLeft / g.clientWidth) + 1);
            if (i !== actual) setActual(i);
          }}
          className="flex h-[min(76svh,620px)] snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] lg:grid lg:h-[460px] lg:grid-cols-[2fr_1fr_1fr] lg:grid-rows-2 lg:gap-2 lg:overflow-hidden lg:rounded-[20px]"
        >
          {p.fotos.map((f, i) => (
            <button
              key={f}
              type="button"
              onClick={() => onVer(i)}
              className={cn('relative shrink-0 basis-full snap-center lg:cursor-zoom-in', i === 0 && 'lg:row-span-2', i >= 5 && 'lg:hidden')}
              aria-label={`Ver la foto ${i + 1} de ${p.fotos.length}`}
            >
              <img src={f} alt="" loading={i ? 'lazy' : 'eager'} className="size-full object-cover transition-[filter] duration-200 [@media(hover:hover)]:hover:lg:brightness-[0.92]" />
            </button>
          ))}
        </div>
      ) : (
        <div className="flex h-[min(56svh,440px)] items-end bg-[var(--marca)] lg:h-[300px] lg:rounded-[20px]" aria-hidden="true" />
      )}
      {/* Sobre la foto (celular): operación, precio, expensas y zona */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-[58%] bg-[linear-gradient(to_top,rgba(10,9,15,0.78)_0%,rgba(10,9,15,0.42)_45%,rgba(10,9,15,0)_100%)] lg:hidden" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-x-5 bottom-[22px] z-[1] text-white lg:hidden">
        {p.operacion && <span className="inline-block rounded-full bg-white px-2.5 py-[3px] text-[13px] font-semibold text-ink">{OPERACIONES[p.operacion]}</span>}
        <p className="mt-2.5 mb-0.5 text-[40px] leading-[1.05] font-bold tracking-[-0.035em] tabular-nums">
          {precioTexto(p)} {p.precio && sufijo && <small className="text-lg font-medium tracking-[-0.01em] opacity-85">{sufijo}</small>}
        </p>
        <p className="pe-16 text-[15px] text-white/90 tabular-nums">
          {[p.expensas ? `+ ${monto(p.expensas, 'ARS')} de expensas` : null, zonaTexto(p) || (p.tipo ? TIPOS[p.tipo] : null)].filter(Boolean).join(' · ')}
        </p>
      </div>
      {p.fotos.length > 1 && (
        <span className="absolute right-4 bottom-6 z-[1] rounded-full bg-[rgba(10,9,15,0.62)] px-2.5 py-1 text-[13px] font-medium text-white tabular-nums lg:hidden" aria-live="polite">
          {actual} / {p.fotos.length}
        </span>
      )}
      {p.fotos.length > 1 && (
        <button
          type="button"
          onClick={() => onVer(0)}
          className="absolute right-12 bottom-4 hidden h-10 items-center gap-2 rounded-[10px] border border-ink bg-sheet px-3.5 text-sm font-semibold transition-transform duration-150 ease-out active:scale-[0.97] lg:inline-flex"
        >
          <Grid2x2 className="size-5" /> Ver las {p.fotos.length} fotos
        </button>
      )}
    </header>
  );
}

const ICONO_DATO: [keyof PropiedadAviso, LucideIcon, string, string][] = [
  ['ambientes', DoorOpen, 'ambiente', 'ambientes'],
  ['dormitorios', BedDouble, 'dormitorio', 'dormitorios'],
  ['banos', Bath, 'baño', 'baños'],
];

/** Ambientes, dormitorios, baños y m², en una fila con íconos. */
function Datos({ p }: { p: PropiedadAviso }) {
  const datos = ICONO_DATO.filter(([k]) => p[k]).map(([k, Icono, uno, varios]) => ({ Icono, valor: String(p[k]), texto: Number(p[k]) === 1 ? uno : varios }));
  const m2 = p.m2_cubiertos ?? p.m2_totales;
  if (m2) datos.push({ Icono: Ruler, valor: `${m2} m²`, texto: p.m2_cubiertos ? 'cubiertos' : 'totales' });
  if (!datos.length) return null;
  return (
    <div className="mt-[22px] grid border-y border-line-soft" style={{ gridTemplateColumns: `repeat(${datos.length}, 1fr)` }} role="list">
      {datos.map(({ Icono, valor, texto }, i) => (
        <div key={texto} role="listitem" className={cn('flex flex-col items-center gap-1 px-1 py-3.5 text-center', i > 0 && 'border-l border-line-soft')}>
          <Icono className="size-5 text-ink-soft" />
          <b className="text-lg leading-tight font-bold tracking-[-0.02em] tabular-nums">{valor}</b>
          <span className="text-[12.5px] leading-tight text-ink-soft">{texto}</span>
        </div>
      ))}
    </div>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line-soft py-7">
      <h2 className="mb-3.5 text-xl font-bold tracking-[-0.02em]">{titulo}</h2>
      {children}
    </section>
  );
}

function Fila({ nombre, valor }: { nombre: string; valor: string }) {
  return (
    <div className="flex justify-between gap-3 py-[7px]">
      <dt className="text-ink-soft">{nombre}</dt>
      <dd>{valor}</dd>
    </div>
  );
}

function Descripcion({ texto }: { texto: string }) {
  const larga = texto.length > 420;
  const [abierta, setAbierta] = useState(false);
  const parrafos = texto.split(/\n+/).filter(Boolean);
  return (
    <>
      <div
        id="descripcion"
        className={cn(
          'relative max-w-[68ch] text-[#2b2836] dark:text-ink [&>p]:mb-3',
          larga && !abierta && 'max-h-[9.3em] overflow-hidden after:absolute after:inset-x-0 after:bottom-0 after:h-[3.2em] after:bg-gradient-to-b after:from-transparent after:to-sheet',
        )}
      >
        {parrafos.map((x, i) => (
          <p key={i}>{x}</p>
        ))}
      </div>
      {larga && (
        <button
          type="button"
          aria-expanded={abierta}
          aria-controls="descripcion"
          onClick={() => setAbierta((v) => !v)}
          className="mt-1.5 inline-flex items-center gap-1 font-semibold underline decoration-line underline-offset-4"
        >
          {abierta ? 'Leer menos' : 'Leer todo'} <ChevronDown className={cn('size-[18px] transition-transform duration-200 ease-out', abierta && 'rotate-180')} />
        </button>
      )}
    </>
  );
}

/** El mapa: con pin si la dirección es exacta; si no, un círculo marca la zona. */
function Mapa({ p }: { p: PropiedadAviso }) {
  const u = p.ubicacion;
  const conPunto = u.lat !== null && u.lng !== null;
  const src = conPunto
    ? `https://www.google.com/maps?${u.exacta ? 'q' : 'll'}=${u.lat},${u.lng}&z=15&output=embed`
    : `https://www.google.com/maps?q=${encodeURIComponent(u.buscar)}&z=${u.exacta ? 16 : 14}&output=embed`;
  return (
    <div className="relative isolate h-60 overflow-hidden rounded-2xl bg-paper-2">
      <iframe title="Mapa de la zona" loading="lazy" referrerPolicy="no-referrer-when-downgrade" src={src} className="size-full border-0 saturate-[0.85]" />
      {!u.exacta && <span className="pointer-events-none absolute top-1/2 left-1/2 -mt-[66px] -ml-[66px] size-[132px] rounded-full border-2 border-[var(--marca)] bg-[color-mix(in_srgb,var(--marca)_18%,transparent)]" aria-hidden="true" />}
    </div>
  );
}

const ICONO_LUGAR: Record<string, LucideIcon> = {
  supermercado: ShoppingCart,
  escuela: GraduationCap,
  plaza: Trees,
  parque: Trees,
  transporte: Bus,
  colectivo: Bus,
  salud: HeartPulse,
};

const aPie = (metros: number) => `${Math.max(1, Math.round(metros / 80))} min a pie`;
const distancia = (metros: number) => (metros >= 1000 ? `${(metros / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} km` : `${Math.round(metros / 10) * 10} m`);

function Cerca({ lugares, destacado }: { lugares: LugarCerca[]; destacado: string | null }) {
  return (
    <Seccion titulo="Qué hay cerca">
      {destacado && (
        <p className="mb-1.5 flex items-center gap-3 rounded-[14px] bg-[color-mix(in_srgb,var(--marca)_10%,transparent)] px-4 py-3.5 font-semibold text-[var(--marca)]">
          <Navigation className="size-5 shrink-0" /> {destacado}
        </p>
      )}
      <ul>
        {lugares.map((l, i) => {
          const Icono = ICONO_LUGAR[l.tipo] ?? MapPin;
          return (
            <li key={`${l.nombre}-${i}`} className={cn('grid grid-cols-[40px_1fr_auto] items-center gap-3 py-3', i > 0 && 'border-t border-line-soft')}>
              <span className="flex size-10 items-center justify-center rounded-xl bg-paper text-ink-soft">
                <Icono className="size-5" />
              </span>
              <div className="min-w-0">
                <b className="block text-[15.5px] leading-snug font-semibold">{l.nombre}</b>
                {l.detalle && <span className="text-[13.5px] text-ink-soft">{l.detalle}</span>}
              </div>
              {typeof l.metros === 'number' && (
                <em className="text-right text-[14.5px] leading-tight font-semibold not-italic tabular-nums">
                  {distancia(l.metros)}
                  <small className="block text-[12.5px] font-normal text-ink-faint">{aPie(l.metros)}</small>
                </em>
              )}
            </li>
          );
        })}
      </ul>
      {lugares.some((l) => typeof l.metros === 'number') && <p className="mt-2.5 text-[13.5px] text-ink-faint">Distancias aproximadas, en línea recta.</p>}
    </Seccion>
  );
}

/** El formulario de consulta: crea el contacto y la oportunidad en el CRM de la inmobiliaria. */
function Formulario({ slug, propiedad }: { slug: string; propiedad: PropiedadAviso }) {
  const [nombre, setNombre] = useState('');
  const [contacto, setContacto] = useState('');
  const [mensaje, setMensaje] = useState(`Hola, me interesa ${propiedad.titulo.charAt(0).toLowerCase()}${propiedad.titulo.slice(1)}. ¿Sigue disponible? ¿Cuándo se puede ver?`);
  const [sitio, setSitio] = useState('');
  const [estado, setEstado] = useState<'listo' | 'mandando' | 'mandado'>('listo');
  const [error, setError] = useState<string | null>(null);

  if (estado === 'mandado')
    return (
      <div role="status" className="animate-[aparece_320ms_cubic-bezier(0.23,1,0.32,1)] rounded-2xl bg-paper px-[18px] py-[26px] text-center motion-reduce:animate-none">
        <span className="mx-auto mb-2.5 flex size-12 items-center justify-center rounded-full bg-[var(--marca)] text-[var(--marca-texto)]">
          <Check className="size-6" />
        </span>
        <b className="block text-lg">¡Listo, {nombre.trim().split(' ')[0]}!</b>
        <p className="mt-1 text-[15px] text-ink-soft">Recibimos tu consulta. Te respondemos a la brevedad.</p>
      </div>
    );

  const campo = 'w-full rounded-xl border border-line bg-sheet px-3.5 py-[13px] text-base leading-snug transition-[border-color,box-shadow] duration-150 placeholder:text-ink-faint focus:border-[var(--marca)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--marca)_14%,transparent)] focus:outline-none';
  return (
    <form
      className={cn('grid gap-3.5 transition-[opacity,filter] duration-200', estado === 'mandando' && 'pointer-events-none opacity-50 blur-[2px]')}
      noValidate
      onSubmit={async (ev) => {
        ev.preventDefault();
        setError(null);
        if (nombre.trim().length < 2) return setError('Poné tu nombre.');
        if (contacto.trim().length < 6) return setError('Dejanos un teléfono o un mail para responderte.');
        setEstado('mandando');
        try {
          await propiedadesPublicasApi.consultar(slug, propiedad.slug, { nombre: nombre.trim(), contacto: contacto.trim(), mensaje: mensaje.trim() || undefined, sitio: sitio || undefined });
          setEstado('mandado');
        } catch (e) {
          setError(e instanceof ApiError ? e.message : 'No se pudo mandar. Probá de nuevo.');
          setEstado('listo');
        }
      }}
    >
      <div className="grid gap-3.5 lg:grid-cols-2">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium text-ink-soft">Tu nombre</span>
          <input className={campo} value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" placeholder="Ej: Carla Gómez" maxLength={120} />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium text-ink-soft">Teléfono o mail</span>
          <input className={campo} value={contacto} onChange={(e) => setContacto(e.target.value)} autoComplete="tel" inputMode="email" placeholder="Para responderte" maxLength={200} />
        </label>
      </div>
      <label className="grid gap-1.5">
        <span className="text-sm font-medium text-ink-soft">Mensaje</span>
        <textarea className={cn(campo, 'min-h-[92px] resize-y')} rows={3} value={mensaje} onChange={(e) => setMensaje(e.target.value)} maxLength={1000} />
      </label>
      {/* Para los robots: la persona no lo ve */}
      <input type="text" name="sitio" value={sitio} onChange={(e) => setSitio(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      {error && (
        <p className="text-sm font-medium text-rojo" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className={cn(botonBorde, 'w-full')}>
        {estado === 'mandando' ? 'Enviando…' : 'Enviar consulta'}
      </button>
    </form>
  );
}

function TarjetaChica({ p, to }: { p: PropiedadTarjeta; to: string }) {
  return (
    <Link to={to} className="group w-[72%] shrink-0 snap-start lg:w-auto">
      <div className="aspect-[4/3] overflow-hidden rounded-[14px] bg-paper-2">
        {p.foto ? <img src={p.foto} alt="" loading="lazy" className="size-full object-cover transition-transform duration-300 ease-out [@media(hover:hover)]:group-hover:scale-[1.03]" /> : <div className="size-full bg-[color-mix(in_srgb,var(--marca)_14%,transparent)]" />}
      </div>
      <b className="mt-2.5 block text-[17px] tracking-[-0.02em] tabular-nums">
        {precioTexto(p)}
        {p.precio && sufijoPrecio(p) ? ` ${sufijoPrecio(p)}` : ''}
      </b>
      <span className="block text-sm text-ink-soft">{[resumenTarjeta(p), p.barrio].filter(Boolean).join(' · ')}</span>
    </Link>
  );
}

/** Las fotos a pantalla completa, deslizables, con flechas en la compu. */
function Visor({ fotos, inicio, titulo, onCerrar }: { fotos: string[]; inicio: number; titulo: string; onCerrar: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(inicio);
  useEffect(() => {
    const g = ref.current;
    if (g) g.scrollTo({ left: inicio * g.clientWidth });
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCerrar();
      if (e.key === 'ArrowRight') ir(1);
      if (e.key === 'ArrowLeft') ir(-1);
    };
    document.addEventListener('keydown', tecla);
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', tecla);
      document.body.style.overflow = antes;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function ir(paso: number) {
    const g = ref.current;
    if (!g) return;
    g.scrollBy({ left: paso * g.clientWidth, behavior: 'smooth' });
  }
  return (
    <div role="dialog" aria-modal="true" aria-label={`Fotos: ${titulo}`} className="fixed inset-0 z-50 flex flex-col bg-[#0a090f]">
      <div className="flex items-center justify-between px-4 pt-[max(12px,env(safe-area-inset-top))] pb-3 text-white">
        <span className="text-sm tabular-nums">
          {i + 1} / {fotos.length}
        </span>
        <button type="button" onClick={onCerrar} className="flex size-10 items-center justify-center rounded-full bg-white/12 transition-transform duration-150 active:scale-[0.97]" aria-label="Cerrar las fotos">
          <X className="size-5" />
        </button>
      </div>
      <div
        ref={ref}
        className="flex flex-1 snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]"
        onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
      >
        {fotos.map((f) => (
          <div key={f} className="flex shrink-0 basis-full snap-center items-center justify-center px-2 pb-[env(safe-area-inset-bottom)]">
            <img src={f} alt="" className="max-h-full max-w-full object-contain" />
          </div>
        ))}
      </div>
      {fotos.length > 1 && (
        <>
          <button type="button" onClick={() => ir(-1)} className="absolute top-1/2 left-4 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink lg:flex" aria-label="Foto anterior">
            <ChevronLeft className="size-5" />
          </button>
          <button type="button" onClick={() => ir(1)} className="absolute top-1/2 right-4 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink lg:flex" aria-label="Foto siguiente">
            <ChevronRight className="size-5" />
          </button>
        </>
      )}
    </div>
  );
}

/** Compartir: la hoja que sube en el celular (diálogo en la compu). */
function Compartir({ abierto, onCerrar, link, titulo }: { abierto: boolean; onCerrar: () => void; link: string; titulo: string }) {
  const [copiado, setCopiado] = useState(false);
  const puedeCompartir = useMemo(() => typeof navigator !== 'undefined' && typeof navigator.share === 'function', []);
  useEffect(() => {
    if (!abierto) return;
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [abierto, onCerrar]);
  const opcion = 'grid w-full grid-cols-[44px_1fr] items-center gap-3.5 py-2.5 text-left transition-transform duration-150 ease-out active:scale-[0.98]';
  const icono = 'flex size-11 items-center justify-center rounded-[14px] bg-paper';
  return (
    <>
      <div className={cn('fixed inset-0 z-30 bg-[rgba(10,9,15,0.4)] transition-opacity duration-[240ms]', abierto ? 'opacity-100' : 'pointer-events-none opacity-0')} onClick={onCerrar} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="t-compartir"
        aria-hidden={!abierto}
        className={cn(
          'fixed inset-x-0 bottom-0 z-[31] rounded-t-[22px] bg-sheet px-5 pt-2.5 pb-[calc(22px+env(safe-area-inset-bottom))] transition-transform duration-[320ms] ease-[cubic-bezier(0.32,0.72,0,1)]',
          'lg:inset-x-auto lg:bottom-1/2 lg:left-1/2 lg:w-[420px] lg:rounded-[22px] lg:transition-[transform,opacity] lg:duration-200 lg:ease-out',
          abierto ? 'translate-y-0 lg:translate-x-[-50%] lg:translate-y-1/2 lg:opacity-100' : 'pointer-events-none translate-y-[105%] lg:translate-x-[-50%] lg:translate-y-1/2 lg:scale-[0.96] lg:opacity-0',
        )}
      >
        <div className="mx-auto mb-4 h-[5px] w-10 rounded-full bg-paper-2 lg:hidden" />
        <h3 id="t-compartir" className="text-lg font-bold">
          Compartir esta propiedad
        </h3>
        <p className="mb-3.5 text-[14.5px] text-ink-soft">Se ve con la foto, el precio y el barrio.</p>
        <button
          type="button"
          className={opcion}
          tabIndex={abierto ? 0 : -1}
          onClick={() => {
            navigator.clipboard?.writeText(link).catch(() => {});
            setCopiado(true);
            setTimeout(() => setCopiado(false), 1800);
            onCerrar();
          }}
          data-copiar-link
        >
          <span className={icono}>
            <LinkIcono className="size-5" />
          </span>
          <span className="min-w-0">
            <b className="block font-semibold">Copiar el link</b>
            <span className="block text-[13.5px] break-all text-ink-soft">{link.replace(/^https?:\/\//, '')}</span>
          </span>
        </button>
        <a className={cn(opcion, 'border-t border-line-soft')} tabIndex={abierto ? 0 : -1} href={`https://wa.me/?text=${encodeURIComponent(`${titulo} ${link}`)}`} target="_blank" rel="noopener noreferrer" onClick={onCerrar}>
          <span className={icono}>
            <IconoWhatsapp />
          </span>
          <span>
            <b className="block font-semibold">Mandar por WhatsApp</b>
            <span className="text-[13.5px] text-ink-soft">A un amigo, a tu pareja, a quien quieras</span>
          </span>
        </a>
        {puedeCompartir && (
          <button
            type="button"
            className={cn(opcion, 'border-t border-line-soft')}
            tabIndex={abierto ? 0 : -1}
            onClick={() => {
              navigator.share({ title: titulo, url: link }).catch(() => {});
              onCerrar();
            }}
          >
            <span className={icono}>
              <ArrowLeft className="size-5 rotate-[135deg]" />
            </span>
            <span>
              <b className="block font-semibold">Más opciones</b>
              <span className="text-[13.5px] text-ink-soft">Instagram, Facebook, mail…</span>
            </span>
          </button>
        )}
      </div>
      <div
        role="status"
        className={cn(
          'pointer-events-none fixed bottom-[calc(96px+env(safe-area-inset-bottom))] left-1/2 z-40 -translate-x-1/2 rounded-xl bg-ink px-4 py-2.5 text-[14.5px] font-medium text-paper transition-[transform,opacity] duration-[220ms] ease-out',
          copiado ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0',
        )}
      >
        Link copiado
      </div>
    </>
  );
}
