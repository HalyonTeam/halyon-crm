/**
 * Piezas de las páginas públicas de propiedades (catálogo y aviso, 04/10): la
 * marca de la inmobiliaria, los precios, el ícono de WhatsApp y los links.
 * El diseño sale de la maqueta aprobada (docs/diseno/maquetas/propiedades/aviso.html).
 */
import { useEffect } from 'react';
import { HalyonFirma } from '@/components/brand';
import { colores } from '@/lib/color-marca';
import { monto } from '@/lib/formato';
import { periodoDelPrecio, sufijoDelPeriodo } from '@/crm/lib/precio-propiedad';
import { negocioDelDominio } from '@/lib/pagina-propia';
import type { EmpresaPublica, PropiedadTarjeta } from '@/lib/crm-api';
import { cn } from '@/lib/utils';

export const OPERACIONES: Record<string, string> = {
  venta: 'Venta',
  alquiler: 'Alquiler',
  alquiler_temporario: 'Temporario',
};

export const TIPOS: Record<string, string> = {
  departamento: 'Departamento',
  casa: 'Casa',
  ph: 'PH',
  lote: 'Lote',
  local: 'Local',
  oficina: 'Oficina',
  galpon: 'Galpón',
  cochera: 'Cochera',
  otro: 'Otro',
};

/**
 * "/ mes" en los alquileres; en el temporario, lo que se eligió en la ficha
 * ("/ noche", "/ semana" o "/ mes"; 09/10). Una venta, sin nada.
 */
export const sufijoPrecio = (p: Pick<PropiedadTarjeta, 'operacion' | 'periodo'>) =>
  sufijoDelPeriodo(p.periodo ?? periodoDelPrecio(p.operacion));

export const precioTexto = (p: Pick<PropiedadTarjeta, 'precio' | 'moneda'>) =>
  p.precio ? monto(p.precio, p.moneda) : 'Consultar precio';

/** "Centro, Tandil". */
export const zonaTexto = (p: Pick<PropiedadTarjeta, 'barrio' | 'localidad'>) =>
  [p.barrio, p.localidad].filter(Boolean).join(', ');

/** "2 ambientes · 48 m²" (lo que haya). */
export function resumenTarjeta(p: PropiedadTarjeta) {
  return [
    p.tipo ? TIPOS[p.tipo] : null,
    p.ambientes ? `${p.ambientes} ${p.ambientes === 1 ? 'ambiente' : 'ambientes'}` : null,
    p.m2 ? `${p.m2} m²` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Ruta del catálogo o de una propiedad, según se abra en la dirección propia o en la app. */
export function rutaPropiedades(slug: string, propiedad?: string | null) {
  if (negocioDelDominio() === slug) return propiedad ? `/propiedad/${propiedad}` : '/';
  return propiedad ? `/propiedades/${slug}/${propiedad}` : `/propiedades/${slug}`;
}

/** wa.me con el mensaje ya escrito. */
export const linkWhatsapp = (numero: string, texto: string) =>
  `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;

/** Los colores de la inmobiliaria como variables (--marca, --marca-texto). */
export function estiloMarca(e: EmpresaPublica): React.CSSProperties {
  const c = colores(e.color);
  return { '--marca': c.fondo, '--marca-texto': c.texto } as React.CSSProperties;
}

export function useTitulo(titulo: string | null) {
  useEffect(() => {
    if (titulo) document.title = titulo;
  }, [titulo]);
}

export function IconoWhatsapp({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn('size-5 shrink-0', className)} fill="currentColor">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

/** El logo de la inmobiliaria (o su inicial en su color). */
export function LogoInmobiliaria({ e, className }: { e: EmpresaPublica; className?: string }) {
  if (e.logo_url) return <img src={e.logo_url} alt="" className={cn('shrink-0 rounded-full bg-white object-contain', className)} />;
  return (
    <span aria-hidden="true" className={cn('flex shrink-0 items-center justify-center rounded-full bg-[var(--marca)] font-bold text-[var(--marca-texto)]', className)}>
      {e.nombre.charAt(0).toUpperCase()}
    </span>
  );
}

/** Botones de las páginas públicas: 52 px, radio 14, se achican al apretar. */
export const boton =
  'inline-flex h-[52px] items-center justify-center gap-2.5 rounded-[14px] px-[22px] text-base font-semibold whitespace-nowrap transition-[transform,background-color,border-color] duration-150 ease-out active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--marca)]';
export const botonMarca = `${boton} bg-[var(--marca)] text-[var(--marca-texto)] [@media(hover:hover)]:hover:brightness-[0.92]`;
export const botonBorde = `${boton} border border-line bg-sheet text-ink [@media(hover:hover)]:hover:border-line-strong`;

/** El pie de todas las páginas públicas. */
export function PiePublico({ className }: { className?: string }) {
  return (
    <footer className={cn('border-t border-line-soft px-5 pt-6 pb-8', className)}>
      <HalyonFirma className="text-sm leading-6" />
    </footer>
  );
}

/** Mientras carga: la forma de la página, no una ruedita. */
export function EsqueletoPropiedad({ catalogo = false }: { catalogo?: boolean }) {
  const b = 'animate-pulse rounded-2xl bg-paper-2 motion-reduce:animate-none';
  return (
    <main className="min-h-dvh bg-sheet" aria-busy="true" aria-label="Cargando">
      {catalogo ? (
        <div className="mx-auto flex max-w-[1120px] flex-col gap-6 px-5 pt-10">
          <div className={`${b} size-16 rounded-full`} />
          <div className={`${b} h-8 w-64`} />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className={`${b} aspect-[4/3] w-full`} />
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className={`${b} h-[min(76svh,620px)] w-full rounded-none`} />
          <div className="flex flex-col gap-3 px-5 pt-7">
            <div className={`${b} h-7 w-4/5`} />
            <div className={`${b} h-4 w-1/3`} />
          </div>
        </>
      )}
    </main>
  );
}
