/**
 * El catálogo de una inmobiliaria (04/10): la raíz de negocio.tudominio.com, el
 * link para la bio de Instagram. Con el mismo estilo que el aviso aprobado:
 * la marca arriba, filtros simples y tarjetas con foto grande. Sin login.
 */
import { useEffect, useMemo, useState } from 'react';
import { Instagram, MapPin } from '@/components/iconos';
import { RedesDelNegocio } from '@/calendar/pages/publica';
import { Link, useParams } from 'react-router-dom';
import { ApiError, propiedadesPublicasApi, urlApi, type PropiedadTarjeta } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import {
  botonMarca,
  EsqueletoPropiedad,
  estiloMarca,
  IconoWhatsapp,
  linkWhatsapp,
  LogoInmobiliaria,
  OPERACIONES,
  PiePublico,
  precioTexto,
  sufijoPrecio,
  resumenTarjeta,
  rutaPropiedades,
  TIPOS,
  useTitulo,
} from './piezas';

type Datos = Awaited<ReturnType<typeof propiedadesPublicasApi.catalogo>>;
type Orden = 'nuevas' | 'menor' | 'mayor';

export default function CatalogoPage({ slugPropio }: { slugPropio?: string }) {
  const params = useParams();
  const slug = slugPropio ?? params.empresa ?? '';
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    propiedadesPublicasApi
      .catalogo(slug)
      .then(setD)
      .catch((e) => setError(e instanceof ApiError ? e.message : 'No pudimos cargar las propiedades. Probá de nuevo.'));
  }, [slug]);
  useTitulo(d ? `${d.pagina.titulo || 'Propiedades'} · ${d.empresa.nombre}` : null);
  if (error)
    return (
      <main className="flex min-h-dvh items-center justify-center bg-sheet px-6 text-center">
        <p className="max-w-sm text-base text-ink-soft">{error}</p>
      </main>
    );
  if (!d) return <EsqueletoPropiedad catalogo />;
  return <Catalogo d={d} slug={slug} />;
}

const pastilla = (elegida: boolean) =>
  cn(
    'inline-flex h-10 shrink-0 items-center rounded-full px-4 text-[15px] font-semibold transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97]',
    elegida ? 'bg-ink text-paper' : 'bg-paper text-ink-soft [@media(hover:hover)]:hover:text-ink',
  );

function Catalogo({ d, slug }: { d: Datos; slug: string }) {
  const { empresa: e, pagina } = d;
  const [operacion, setOperacion] = useState<string | null>(null);
  const [tipo, setTipo] = useState<string | null>(null);
  const [ambientes, setAmbientes] = useState<number | null>(null);
  const [orden, setOrden] = useState<Orden>('nuevas');

  const operaciones = useMemo(() => Object.keys(OPERACIONES).filter((o) => d.propiedades.some((p) => p.operacion === o)), [d]);
  const tipos = useMemo(() => [...new Set(d.propiedades.map((p) => p.tipo).filter((t): t is string => !!t))], [d]);
  const lista = useMemo(() => {
    const f = d.propiedades.filter(
      (p) => (!operacion || p.operacion === operacion) && (!tipo || p.tipo === tipo) && (!ambientes || (ambientes >= 4 ? (p.ambientes ?? 0) >= 4 : p.ambientes === ambientes)),
    );
    if (orden === 'nuevas') return f;
    // Los precios en dólares y en pesos no se mezclan: primero la moneda de la mayoría
    return [...f].sort((a, b) => {
      if (!a.precio) return 1;
      if (!b.precio) return -1;
      if (a.moneda !== b.moneda) return a.moneda === 'USD' ? -1 : 1;
      return orden === 'menor' ? a.precio - b.precio : b.precio - a.precio;
    });
  }, [d, operacion, tipo, ambientes, orden]);

  const filtrado = operacion || tipo || ambientes;
  const whatsapp = pagina.whatsapp ? linkWhatsapp(pagina.whatsapp, `Hola! Vi las propiedades de ${e.nombre} y quería consultar.`) : null;
  const select = 'h-10 rounded-full border border-line bg-sheet ps-4 pe-9 text-[15px] font-medium text-ink appearance-none bg-[url("data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A//www.w3.org/2000/svg%27%20width%3D%2716%27%20height%3D%2716%27%20fill%3D%27none%27%20stroke%3D%27%234e4b5a%27%20stroke-width%3D%272%27%20viewBox%3D%270%200%2024%2024%27%3E%3Cpath%20d%3D%27m6%209%206%206%206-6%27/%3E%3C/svg%3E")] bg-[length:16px] bg-[right_14px_center] bg-no-repeat focus-visible:outline-2 focus-visible:outline-[var(--marca)]';

  return (
    <div style={estiloMarca(e)} className="flow-root min-h-dvh bg-sheet text-ink">
      <header className="relative">
        {pagina.portada ? (
          <div className="h-[min(40svh,320px)] bg-paper-2 lg:mx-auto lg:mt-6 lg:max-w-[1120px] lg:px-8">
            <img src={urlApi(pagina.portada)} alt="" className="size-full object-cover lg:rounded-[20px]" />
          </div>
        ) : (
          <div className="h-28 bg-[var(--marca)] lg:mx-auto lg:mt-6 lg:h-40 lg:max-w-[1056px] lg:rounded-[20px]" />
        )}
        <div className="mx-auto max-w-[1120px] px-5 lg:px-8">
          <LogoInmobiliaria e={e} className="-mt-10 size-20 border-4 border-sheet text-3xl lg:-mt-12 lg:size-24" />
          <h1 className="mt-4 text-[28px] leading-[1.15] font-bold tracking-[-0.03em] text-balance lg:text-[40px]">{pagina.titulo || e.nombre}</h1>
          {pagina.titulo && <p className="mt-1 text-[15px] font-semibold text-ink-soft">{e.nombre}</p>}
          {pagina.bienvenida && <p className="mt-3 max-w-[60ch] text-base text-[#2b2836] dark:text-ink">{pagina.bienvenida}</p>}
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-soft">
            {pagina.direccion && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" /> {pagina.direccion}
              </span>
            )}
            {pagina.instagram && (
              <a href={`https://instagram.com/${pagina.instagram}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-medium text-ink underline decoration-line underline-offset-4">
                <Instagram className="size-4" /> @{pagina.instagram}
              </a>
            )}
          </div>
          {/* CV-161: las demás redes y la web de la inmobiliaria */}
          <RedesDelNegocio redes={pagina.redes?.filter((r) => r.red !== 'instagram')} web={pagina.web} className="mt-3" />
          {whatsapp && (
            <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={cn(botonMarca, 'mt-5 w-full sm:w-auto')}>
              <IconoWhatsapp /> Escribinos por WhatsApp
            </a>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[1120px] px-5 pt-8 pb-4 lg:px-8 lg:pt-10">
        {d.propiedades.length === 0 ? (
          <p className="rounded-2xl bg-paper px-5 py-10 text-center text-base text-ink-soft">Todavía no hay propiedades publicadas. Volvé pronto{whatsapp ? ' o escribinos' : ''}.</p>
        ) : (
          <>
            <div className="sticky top-0 z-10 -mx-5 flex flex-col gap-3 bg-sheet/95 px-5 py-3 backdrop-blur-sm lg:static lg:mx-0 lg:flex-row lg:items-center lg:justify-between lg:bg-transparent lg:px-0 lg:backdrop-blur-none">
              {operaciones.length > 1 && (
                <div className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] lg:mx-0 lg:px-0" role="radiogroup" aria-label="Operación">
                  <button type="button" role="radio" aria-checked={!operacion} onClick={() => setOperacion(null)} className={pastilla(!operacion)}>
                    Todas
                  </button>
                  {operaciones.map((o) => (
                    <button key={o} type="button" role="radio" aria-checked={operacion === o} onClick={() => setOperacion(o)} className={pastilla(operacion === o)}>
                      {OPERACIONES[o]}
                    </button>
                  ))}
                </div>
              )}
              <div className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] lg:mx-0 lg:px-0">
                {tipos.length > 1 && (
                  <select value={tipo ?? ''} onChange={(ev) => setTipo(ev.target.value || null)} className={select} aria-label="Tipo de propiedad">
                    <option value="">Todos los tipos</option>
                    {tipos.map((t) => (
                      <option key={t} value={t}>
                        {TIPOS[t] ?? t}
                      </option>
                    ))}
                  </select>
                )}
                <select value={ambientes ?? ''} onChange={(ev) => setAmbientes(ev.target.value ? Number(ev.target.value) : null)} className={select} aria-label="Ambientes">
                  <option value="">Ambientes</option>
                  <option value="1">1 ambiente</option>
                  <option value="2">2 ambientes</option>
                  <option value="3">3 ambientes</option>
                  <option value="4">4 o más</option>
                </select>
                <select value={orden} onChange={(ev) => setOrden(ev.target.value as Orden)} className={select} aria-label="Ordenar">
                  <option value="nuevas">Más nuevas</option>
                  <option value="menor">Menor precio</option>
                  <option value="mayor">Mayor precio</option>
                </select>
              </div>
            </div>

            <p className="mt-2 mb-4 text-sm text-ink-soft" aria-live="polite">
              {lista.length === 1 ? '1 propiedad' : `${lista.length} propiedades`}
              {filtrado && lista.length !== d.propiedades.length ? ` de ${d.propiedades.length}` : ''}
            </p>

            {lista.length ? (
              <ul className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
                {lista.map((p, i) => (
                  <li key={p.slug}>
                    <Tarjeta p={p} to={rutaPropiedades(slug, p.slug)} prioridad={i < 2} />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-2xl bg-paper px-5 py-10 text-center">
                <p className="text-base text-ink-soft">No hay propiedades con esos filtros.</p>
                <button
                  type="button"
                  onClick={() => {
                    setOperacion(null);
                    setTipo(null);
                    setAmbientes(null);
                  }}
                  className="mt-3 font-semibold underline decoration-line underline-offset-4"
                >
                  Ver todas
                </button>
              </div>
            )}
          </>
        )}

        {(pagina.direccion || pagina.horarios || pagina.mail || pagina.telefono) && (
          <section className="mt-12 border-t border-line-soft pt-7" aria-label="Contacto">
            <div className="grid grid-cols-[56px_1fr] items-center gap-3.5">
              <LogoInmobiliaria e={e} className="size-14 rounded-2xl text-2xl" />
              <div className="text-[14.5px] leading-snug text-ink-soft">
                <p className="text-[17px] font-bold text-ink">{e.nombre}</p>
                {[pagina.direccion, pagina.horarios].filter(Boolean).join(' · ')}
                {(pagina.telefono || pagina.mail) && (
                  <p>
                    {pagina.telefono && <a href={`tel:${pagina.telefono.replace(/[^\d+]/g, '')}`}>{pagina.telefono}</a>}
                    {pagina.telefono && pagina.mail && ' · '}
                    {pagina.mail && (
                      <a href={`mailto:${pagina.mail}`} className="underline decoration-line underline-offset-4">
                        {pagina.mail}
                      </a>
                    )}
                  </p>
                )}
              </div>
            </div>
          </section>
        )}
      </main>
      <PiePublico className="mx-auto mt-6 max-w-[1120px] lg:px-8" />
    </div>
  );
}

function Tarjeta({ p, to, prioridad }: { p: PropiedadTarjeta; to: string; prioridad: boolean }) {
  return (
    <Link to={to} className="group block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--marca)]">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-paper-2">
        {p.foto ? (
          <img src={p.foto} alt="" loading={prioridad ? 'eager' : 'lazy'} className="size-full object-cover transition-transform duration-300 ease-out [@media(hover:hover)]:group-hover:scale-[1.03]" />
        ) : (
          <div className="flex size-full items-center justify-center bg-[color-mix(in_srgb,var(--marca)_12%,transparent)] text-sm font-medium text-[var(--marca)]">Fotos pronto</div>
        )}
        {p.operacion && <span className="absolute top-3 left-3 rounded-full bg-white px-2.5 py-[3px] text-[13px] font-semibold text-ink">{OPERACIONES[p.operacion]}</span>}
        {p.fotos > 1 && <span className="absolute right-3 bottom-3 rounded-full bg-[rgba(10,9,15,0.62)] px-2 py-0.5 text-xs font-medium text-white tabular-nums">{p.fotos} fotos</span>}
      </div>
      <p className="mt-3 text-xl leading-tight font-bold tracking-[-0.025em] tabular-nums">
        {precioTexto(p)}
        {p.precio && sufijoPrecio(p) && <span className="text-[15px] font-medium tracking-normal text-ink-soft"> {sufijoPrecio(p)}</span>}
      </p>
      <p className="mt-1 line-clamp-2 text-[15px] leading-snug font-medium">{p.titulo}</p>
      <p className="mt-0.5 text-sm text-ink-soft">{[p.barrio, resumenTarjeta(p)].filter(Boolean).join(' · ')}</p>
    </Link>
  );
}
