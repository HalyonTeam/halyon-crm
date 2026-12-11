/**
 * Piezas comunes de las páginas públicas de un negocio (ver la reserva, la
 * tarjeta de fidelidad, la gift card): el encabezado con su marca, el estado
 * de carga y el error. Sin login.
 */
import { Facebook, Globe, Instagram, Linkedin, MessageCircle, Tiktok, Youtube } from '@/components/iconos';
import { HalyonFirma } from '@/components/brand';
import { colores } from '@/lib/color-marca';
import type { EmpresaPublica, RedNegocio, RedPublica, WhatsappParaReservar } from '@/lib/crm-api';

const ICONO_RED: Record<RedNegocio, React.ComponentType<{ className?: string }>> = { instagram: Instagram, facebook: Facebook, tiktok: Tiktok, linkedin: Linkedin, youtube: Youtube };

/** CV-161: las redes y la web del negocio, en círculos chicos. Sin ninguna, no se ve. */
export function RedesDelNegocio({ redes, web, className }: { redes?: RedPublica[]; web?: string | null; className?: string }) {
  if (!redes?.length && !web) return null;
  return (
    <div className={className ? `flex flex-wrap items-center gap-2 ${className}` : 'flex flex-wrap items-center gap-2'} data-redes-negocio>
      {(redes ?? []).map((r) => {
        const Icono = ICONO_RED[r.red];
        return (
          <a key={r.red} href={r.link} target="_blank" rel="noopener noreferrer" aria-label={`${r.nombre}: ${r.usuario}`} title={r.nombre} className="flex size-9 items-center justify-center rounded-full border border-borde-suave bg-panel text-ink-soft transition-colors hover:text-ink">
            <Icono className="size-4" />
          </a>
        );
      })}
      {web && (
        <a href={web} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-borde-suave bg-panel px-3 text-2sm font-medium text-ink-soft transition-colors hover:text-ink">
          <Globe className="size-4" /> {web.replace(/^https?:\/\//, '').replace(/\/$/, '')}
        </a>
      )}
    </div>
  );
}

export function MarcaDelNegocio({ e, bajada }: { e: EmpresaPublica; bajada?: string }) {
  const marca = colores(e.color);
  return (
    <header className="flex items-center gap-3">
      {e.logo_url ? (
        <img src={e.logo_url} alt="" className="size-12 rounded-2xl border border-line-soft bg-sheet object-contain" />
      ) : (
        <span className="flex size-12 items-center justify-center rounded-2xl text-lg font-semibold" style={{ background: marca.fondo, color: marca.texto }}>
          {e.nombre.charAt(0)}
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate text-lg font-semibold">{e.nombre}</p>
        {bajada && <p className="text-2sm text-ink-soft">{bajada}</p>}
      </div>
    </header>
  );
}

/** Mientras carga, o si el link no existe. */
export function CargandoOError({ error }: { error: string | null }) {
  if (!error) return <EsqueletoPublico />;
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-paper px-6 text-center">
      <p className="max-w-sm text-base text-ink-soft">{error}</p>
      <HalyonFirma className="text-center" />
    </main>
  );
}

/** T15 (auditoría): mientras carga, la forma de la página (logo, nombre y servicios), no una ruedita. */
function EsqueletoPublico() {
  const bloque = 'animate-pulse rounded-xl bg-paper-2 motion-reduce:animate-none';
  return (
    <main className="min-h-dvh bg-paper" aria-busy="true" aria-label="Cargando">
      <div className="mx-auto flex max-w-[560px] flex-col gap-6 px-5 pt-10 pb-12 sm:pt-16">
        <div className={`${bloque} size-16 rounded-2xl`} />
        <div className="flex flex-col gap-2">
          <div className={`${bloque} h-7 w-48`} />
          <div className={`${bloque} h-4 w-32`} />
        </div>
        <div className={`${bloque} h-4 w-full`} />
        <div className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className={`${bloque} h-20 w-full rounded-2xl`} />
          ))}
        </div>
      </div>
    </main>
  );
}

export function Pagina({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-paper">
      <div className="mx-auto flex max-w-[560px] flex-col gap-8 px-5 pt-10 pb-12 sm:pt-16">
        {children}
        <HalyonFirma />
      </div>
    </main>
  );
}

/**
 * T15 (Bloque 15): al terminar de reservar, llevar al cliente a mandarle un
 * WhatsApp al negocio con el mensaje ya escrito (con su código). Así la
 * reserva y la charla quedan unidas y se le confirma por ahí, sin plantilla.
 */
export function MandarWhatsapp({ whatsapp, negocio, confirmada }: { whatsapp: WhatsappParaReservar; negocio: string; confirmada: boolean }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-verde-bg p-4" data-mandar-whatsapp>
      <p className="text-base font-semibold text-ink">{confirmada ? 'Último paso: mandanos un WhatsApp' : 'Mandanos un WhatsApp para confirmarlo'}</p>
      <p className="text-2sm text-ink-soft">
        Ya está escrito, solo tenés que tocar enviar. Así {negocio} te {confirmada ? 'manda la confirmación' : 'lo confirma'} por ahí y te avisa si hay algún cambio.
      </p>
      <a href={whatsapp.link} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#1FA855] px-5 text-base font-semibold text-white" data-link-whatsapp>
        <MessageCircle className="size-5" /> Mandar el WhatsApp
      </a>
    </div>
  );
}
