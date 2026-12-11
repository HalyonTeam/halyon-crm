/**
 * Tanda 2 (10/10, Maxi): la columna de la izquierda de la página para sacar turno, en la
 * compu. Sin fotos cargadas quedaba vacía: ahora muestra "Lo más pedido" en un carrusel con
 * el color del negocio (tocar uno lo elige en la reserva) y quiénes atienden. Y el pie con los
 * datos del negocio (como la página de propiedades), con la firma de Halyon abajo de todo.
 */
import { useRef } from 'react';
import { AtSign, BicepsFlexed, ChevronLeft, ChevronRight, Clock, Dumbbell, Eye, Flower2, Leaf, MapPin, MessageCircle, Paintbrush, Palette, PersonStanding, Scissors, Sparkles, UtensilsCrossed, Wind, type LucideIcon } from '@/components/iconos';
import { HalyonFirma } from '@/components/brand';
import { RedesDelNegocio } from './pages/publica';
import { colores } from '@/lib/color-marca';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import type { EmpresaPublica, PaginaPublica, ServicioPublico } from '@/lib/crm-api';

const duracion = (min: number) => (min < 60 ? `${min} min` : min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`);

/** Un ícono para cada servicio, según su nombre (sin fotos cargadas, para que no quede vacío). */
const ICONOS: [RegExp, LucideIcon][] = [
  [/corte|barba|pelo|peinad|flequillo/i, Scissors],
  [/brushing|secado|plancha|ondas/i, Wind],
  [/color|tintura|mecha|balayage|reflej/i, Palette],
  [/u[ñn]as|manicur|pedicur|esmalt|semiperm|kapping/i, Paintbrush],
  [/facial|limpieza|piel|peeling|dermo/i, Sparkles],
  [/ceja|pesta[ñn]a|mirada|lifting/i, Eye],
  [/masaje|drenaje|relaj|spa/i, Leaf],
  [/depila|l[aá]ser|cera/i, Flower2],
  [/yoga|pilates|stretch|elong/i, PersonStanding],
  [/funcional|crossfit|muscula|gym|entren/i, Dumbbell],
  [/fuerza|tonific|gl[uú]teo/i, BicepsFlexed],
  [/mesa|almuerzo|cena|men[uú]/i, UtensilsCrossed],
];
export const iconoDeServicio = (nombre: string): LucideIcon => ICONOS.find(([r]) => r.test(nombre))?.[1] ?? Sparkles;

type Persona = { id: string; nombre: string; foto?: string | null; descripcion?: string | null };

/** Los destacados primero; tantos como eligió el negocio (4 si no eligió). */
export function serviciosParaVidriera(servicios: ServicioPublico[], cantidad = 4): ServicioPublico[] {
  return [...servicios.filter((s) => s.destacado), ...servicios.filter((s) => !s.destacado)].slice(0, Math.max(0, Math.min(8, cantidad)));
}

export function Vidriera({
  empresa,
  servicios,
  equipo,
  clases = false,
  cantidad = 4,
  chica = false,
  onElegir,
}: {
  empresa: EmpresaPublica;
  servicios: ServicioPublico[];
  equipo: Persona[];
  clases?: boolean;
  /** Cuántos mostrar (Configuración → Tu página). */
  cantidad?: number;
  /** CV-111 (10/10): en el celular, tarjetas más chicas que se deslizan con el dedo, sin flechas ni equipo. */
  chica?: boolean;
  onElegir: (slug: string) => void;
}) {
  const marca = colores(empresa.color);
  const carril = useRef<HTMLDivElement>(null);
  const lista = serviciosParaVidriera(servicios, cantidad);
  const mover = (lado: 1 | -1) => carril.current?.scrollBy({ left: lado * 260, behavior: 'smooth' });
  const fondo = `radial-gradient(120% 100% at 0% 0%, rgb(255 255 255 / 0.25), transparent 60%), linear-gradient(150deg, color-mix(in oklab, ${marca.fondo} 85%, white), ${marca.fondo} 55%, color-mix(in oklab, ${marca.fondo} 75%, black))`;
  return (
    <div className={cn('flex flex-col', chica ? 'gap-3' : 'gap-10')} data-vidriera={chica ? 'chica' : ''}>
      {lista.length > 1 && (
        <section className={cn('flex flex-col', chica ? 'gap-3' : 'gap-4')} aria-labelledby="vidriera-servicios">
          <div className={cn('flex items-end justify-between gap-3', chica && 'px-5')}>
            <h2 id="vidriera-servicios" className={cn('font-semibold tracking-[-0.015em]', chica ? 'text-lg' : 'text-xl')}>
              {clases ? 'Nuestras clases' : 'Lo más pedido'}
            </h2>
            {lista.length > 2 && !chica && (
              <div className="flex gap-1.5">
                <button type="button" onClick={() => mover(-1)} aria-label="Ver los anteriores" className="grid size-9 place-items-center rounded-full border border-borde bg-panel text-ink-soft transition-colors hover:text-ink">
                  <ChevronLeft className="size-4" />
                </button>
                <button type="button" onClick={() => mover(1)} aria-label="Ver más" className="grid size-9 place-items-center rounded-full border border-borde bg-panel text-ink-soft transition-colors hover:text-ink">
                  <ChevronRight className="size-4" />
                </button>
              </div>
            )}
          </div>
          <div ref={carril} className={cn('flex snap-x snap-mandatory overflow-x-auto pb-3 [scrollbar-width:none]', chica ? 'scroll-px-5 gap-3 px-5' : '-mx-1 gap-4 px-1 [mask-image:linear-gradient(to_right,black_88%,transparent)]')}>
            {lista.map((s) => (
              <button
                key={s.slug}
                type="button"
                onClick={() => onElegir(s.slug)}
                className={cn('group flex shrink-0 snap-start flex-col overflow-hidden bg-panel text-left', chica ? 'w-[168px] rounded-[18px]' : 'w-[236px] rounded-[22px]', ' shadow-[0_0_0_1px_rgb(20_20_15/0.05),0_10px_28px_-18px_rgb(20_20_15/0.35)] transition-transform duration-200 ease-out hover:-translate-y-0.5')}
                data-vidriera-servicio={s.slug}
              >
                <span className={cn('relative flex items-end overflow-hidden', chica ? 'h-24 p-3' : 'h-32 p-4')} style={s.foto ? undefined : { background: fondo, color: marca.texto }}>
                  {/* Con foto, la foto; sin foto, el color del negocio con un ícono */}
                  {s.foto && <img src={s.foto} alt="" loading="lazy" className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]" />}
                  {!s.foto && <span className="pointer-events-none absolute -end-8 -top-10 size-32 rounded-full bg-current opacity-[0.08]" aria-hidden="true" />}
                  {!s.foto && (() => {
                    const Icono = iconoDeServicio(s.nombre);
                    return (
                      <span className="grid size-10 place-items-center rounded-2xl bg-white/18 sm:size-12 ring-1 ring-white/25 backdrop-blur-sm transition-transform duration-200 ease-out group-hover:scale-105">
                        <Icono className="size-6" strokeWidth={1.8} />
                      </span>
                    );
                  })()}
                  {s.destacado && (
                    <span className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-2xs font-semibold text-tinta">
                      <Sparkles className="size-3" /> Más pedido
                    </span>
                  )}
                  {s.promo_etiqueta && !s.destacado && (
                    <span className="absolute top-3 right-3 rounded-full bg-white/90 px-2 py-0.5 text-2xs font-semibold text-tinta">{s.promo_etiqueta}</span>
                  )}
                </span>
                <span className={cn('flex flex-1 flex-col gap-1', chica ? 'p-3' : 'p-4')}>
                  <span className={cn('line-clamp-2 font-semibold', chica ? 'text-sm leading-snug' : 'text-base')}>{s.nombre}</span>
                  <span className="text-2sm text-ink-soft tabular-nums">
                    {duracion(s.duracion)}
                    {s.precio ? ` · ${monto(s.precio_promo ?? s.precio, s.moneda)}` : ''}
                  </span>
                  <span className="mt-auto pt-2 text-2sm font-semibold underline decoration-current/30 underline-offset-4 transition-colors group-hover:decoration-current" style={{ color: marca.fondo }}>
                    {clases ? 'Anotarme' : 'Reservar'}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {equipo.length > 0 && !chica && (
        <section className="flex flex-col gap-4" aria-labelledby="vidriera-equipo">
          <h2 id="vidriera-equipo" className="text-xl font-semibold tracking-[-0.015em]">
            Quiénes te atienden
          </h2>
          <ul className="grid grid-cols-2 gap-3 xl:grid-cols-3">
            {equipo.map((p) => (
              <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-panel p-3 shadow-[0_0_0_1px_rgb(20_20_15/0.05)]">
                {p.foto ? (
                  <img src={p.foto} alt="" className="size-12 shrink-0 rounded-full object-cover" />
                ) : (
                  <span className="grid size-12 shrink-0 place-items-center rounded-full text-base font-semibold" style={{ background: `color-mix(in oklab, ${marca.fondo} 14%, white)`, color: marca.fondo }}>
                    {p.nombre.charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate text-base font-medium">{p.nombre}</span>
                  {p.descripcion && <span className="line-clamp-2 block text-2sm leading-5 text-ink-soft">{p.descripcion}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** El pie de la página: los datos del negocio y, abajo de todo, la firma de Halyon. */
export function PieNegocio({ empresa, pagina }: { empresa: EmpresaPublica; pagina?: PaginaPublica }) {
  const marca = colores(empresa.color);
  const datos = [
    pagina?.direccion && { icono: MapPin, texto: pagina.direccion, href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pagina.direccion)}` },
    pagina?.horarios && { icono: Clock, texto: pagina.horarios },
    pagina?.instagram && { icono: AtSign, texto: `@${pagina.instagram.replace(/^@/, '')}`, href: `https://instagram.com/${pagina.instagram.replace(/^@/, '')}` },
  ].filter(Boolean) as { icono: typeof MapPin; texto: string; href?: string }[];
  return (
    <footer className="mt-4 border-t border-borde-suave" data-pie-negocio>
      <div className="mx-auto flex max-w-[560px] flex-col gap-6 px-5 py-8 lg:max-w-[1160px] lg:flex-row lg:items-start lg:justify-between lg:px-10">
        <div className="flex items-start gap-3">
          {empresa.logo_url ? (
            <img src={empresa.logo_url} alt="" className="size-11 shrink-0 rounded-2xl border border-borde-suave bg-panel object-contain" />
          ) : (
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl text-base font-semibold" style={{ background: marca.fondo, color: marca.texto }}>
              {empresa.nombre.charAt(0)}
            </span>
          )}
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-base font-semibold">{empresa.nombre}</p>
            {datos.map((d) => {
              const c = (
                <>
                  <d.icono className="mt-0.5 size-4 shrink-0" /> <span>{d.texto}</span>
                </>
              );
              return d.href ? (
                <a key={d.texto} href={d.href} target="_blank" rel="noopener noreferrer" className="flex items-start gap-2 text-2sm text-ink-soft hover:text-ink">
                  {c}
                </a>
              ) : (
                <span key={d.texto} className="flex items-start gap-2 text-2sm text-ink-soft">
                  {c}
                </span>
              );
            })}
            {pagina?.whatsapp && (
              <a href={`https://wa.me/${pagina.whatsapp}`} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-2 self-start text-2sm font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">
                <MessageCircle className="size-4" /> Escribinos por WhatsApp
              </a>
            )}
            {/* CV-161: las redes y la web de la empresa */}
            <RedesDelNegocio redes={pagina?.redes} web={pagina?.web} className="mt-2" />
          </div>
        </div>
        <HalyonFirma className="lg:text-right" />
      </div>
    </footer>
  );
}
