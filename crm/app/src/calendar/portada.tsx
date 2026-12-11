/**
 * Encabezado de la página para sacar turno: portada, logo, nombre, título,
 * bienvenida y datos del negocio. Lo usa la página pública y la vista previa
 * de Configuración → Turnos (así se ve igual en los dos lados).
 */
import { AtSign, Clock, MapPin, MessageCircle } from '@/components/iconos';
import { colores } from '@/lib/color-marca';
import { urlApi, type EmpresaPublica, type PaginaPublica, type TipoNegocio } from '@/lib/crm-api';
import { cn } from '@/lib/utils';

/** CV-67: el título por defecto, según lo que se saca en esa página. */
export const TITULO_POR_TIPO: Record<TipoNegocio, string> = {
  servicios: 'Sacá tu turno online',
  clases: 'Anotate a una clase online',
  gastronomia: 'Reservá tu mesa online',
};

/** Arriba de la página: portada, logo, nombre, título, bienvenida y datos del negocio. */
export function Portada({
  e,
  pagina,
  tipo = 'servicios',
  chica = false,
  partes = 'todo',
}: {
  e: EmpresaPublica;
  pagina?: PaginaPublica;
  tipo?: TipoNegocio;
  /** Vista previa angosta (sin los tamaños de pantalla grande). */
  chica?: boolean;
  /** Tanda 2 (10/10): en la compu, dos columnas. La foto ocupa todo el ancho y los datos van
   *  a la izquierda (`soloDatos`); la página arma la columna de la derecha con la reserva. */
  partes?: 'todo' | 'foto' | 'datos';
}) {
  const marca = colores(e.color);
  const datos: { icono: typeof MapPin; texto: string; href?: string }[] = [];
  if (pagina?.direccion)
    datos.push({
      icono: MapPin,
      texto: pagina.direccion,
      href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pagina.direccion)}`,
    });
  if (pagina?.horarios) datos.push({ icono: Clock, texto: pagina.horarios });
  if (pagina?.instagram)
    datos.push({
      icono: AtSign,
      texto: pagina.instagram,
      href: `https://instagram.com/${pagina.instagram}`,
    });
  const foto = (
      <div
        className={cn(
          'relative h-40 w-full overflow-hidden',
          !chica && 'sm:h-56',
          partes === 'foto' && 'lg:h-72',
        )}
        style={
          pagina?.portada
            ? undefined
            : // W4 (auditoría): sin foto de portada, el color del negocio liso (el degradé parejo se veía genérico)
              { background: marca.fondo }
        }
      >
        {pagina?.portada && (
          <img
            src={urlApi(pagina.portada)}
            alt=""
            className="size-full object-cover"
          />
        )}
        {pagina?.portada && (
          <div className="absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
        )}
        {/* Sin foto, un poco de luz para que el color no quede plano */}
        {!pagina?.portada && <div className="absolute inset-0 bg-[radial-gradient(90%_120%_at_15%_0%,rgb(255_255_255/0.18),transparent_60%)]" />}
      </div>
  );
  if (partes === 'foto') return foto;
  const datosNegocio = (
      <div className={cn('mx-auto -mt-10 flex w-full max-w-[560px] flex-col gap-3 px-5', partes === 'datos' && 'lg:mx-0 lg:-mt-14 lg:max-w-none lg:gap-4 lg:px-0')}>
        {e.logo_url ? (
          <img
            src={e.logo_url}
            alt=""
            className="relative size-20 rounded-3xl border border-line-soft bg-sheet object-contain shadow-sm ring-4 ring-paper"
          />
        ) : (
          <span
            className="relative flex size-20 items-center justify-center rounded-3xl text-2xl font-semibold shadow-sm ring-4 ring-paper"
            style={{ background: marca.fondo, color: marca.texto }}
          >
            {e.nombre.charAt(0)}
          </span>
        )}
        <div>
          <h1 className={cn('text-2xl leading-tight font-semibold tracking-[-0.015em]', partes === 'datos' && 'lg:text-[2.25rem] lg:tracking-[-0.025em]')}>
            {e.nombre}
          </h1>
          <p className="mt-0.5 text-base text-ink-soft">
            {pagina?.titulo || TITULO_POR_TIPO[tipo] || TITULO_POR_TIPO.servicios}
          </p>
        </div>
        {pagina?.bienvenida && (
          <p className="text-base whitespace-pre-line">{pagina.bienvenida}</p>
        )}
        {(datos.length > 0 || pagina?.whatsapp) && (
          <div className="flex flex-col gap-1.5 text-2sm text-ink-soft">
            {datos.map((d) => {
              const contenido = (
                <>
                  <d.icono className="mt-0.5 size-4 shrink-0" />{' '}
                  <span>{d.texto}</span>
                </>
              );
              return d.href ? (
                <a
                  key={d.texto}
                  href={d.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-start gap-2 hover:text-ink"
                >
                  {contenido}
                </a>
              ) : (
                <span key={d.texto} className="flex items-start gap-2">
                  {contenido}
                </span>
              );
            })}
            {pagina?.whatsapp && (
              <a
                href={`https://wa.me/${pagina.whatsapp}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex h-9 items-center gap-2 self-start rounded-full border border-line-strong bg-sheet px-3.5 text-sm font-medium text-ink hover:bg-paper-2"
              >
                <MessageCircle className="size-4" /> Escribinos por WhatsApp
              </a>
            )}
          </div>
        )}
      </div>
  );
  if (partes === 'datos') return <header className="flex flex-col">{datosNegocio}</header>;
  return (
    <header className="flex flex-col">
      {foto}
      {datosNegocio}
    </header>
  );
}
