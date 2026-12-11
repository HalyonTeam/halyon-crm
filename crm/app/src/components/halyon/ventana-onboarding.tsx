/**
 * CV-109 (09/10, maqueta aprobada por Maxi: docs/diseno/propuestas/cv109-onboarding)
 * · la ventana del onboarding, con el estilo nuevo "tipo Manus": gris cálido casi
 * sólido sobre el CRM, bordes finos, sombras suaves y botones píldora negros.
 * Pipo hace cada pregunta con un gesto distinto. Mide siempre lo mismo (no
 * crece ni se achica de un paso al otro); en el celular sube desde abajo.
 *
 * La usan las dos partes: la ventana antes de que exista la empresa (a qué se
 * dedica y el nombre, auth/alta-pasos) y el último paso ya adentro (el primer
 * canal y "¡Listo!", crm/components/primer-ingreso).
 */
import { ArrowLeft } from '@/components/iconos';
import { cn } from '@/lib/utils';
import { PipoAnimado, type GestoPipo } from './pipo-animado';
import { PasoAnimado, type Direccion } from './pasos';

/** Los pasos de todo el onboarding: el negocio (una sola pantalla, CV-194) y el primer canal, ya adentro. */
export const TOTAL_PASOS_ONBOARDING = 2;
export const PASO_FINAL_ONBOARDING = TOTAL_PASOS_ONBOARDING - 1;

export function VentanaOnboarding({
  paso,
  clave,
  direccion,
  gesto,
  titulo,
  bajada,
  idTitulo,
  tituloRef,
  onAtras,
  onDespues,
  pie,
  sinCabecera = false,
  dato,
  lateral,
  children,
}: {
  /** En qué paso está (0 a PASO_FINAL_ONBOARDING), para los puntitos. */
  paso: number;
  /** Cambia con el paso: el contenido entra deslizándose. */
  clave: string;
  direccion: Direccion;
  gesto?: GestoPipo;
  titulo?: React.ReactNode;
  bajada?: React.ReactNode;
  idTitulo: string;
  tituloRef?: React.Ref<HTMLHeadingElement>;
  onAtras?: () => void;
  /** "Lo hago después" (no está en los pasos que no se pueden saltear). */
  onDespues?: () => void;
  pie?: React.ReactNode;
  /** "¡Listo!": sin Pipo chico, sin puntitos y sin pie. */
  sinCabecera?: boolean;
  /** Para los recorridos: data-onboarding-paso. */
  dato?: string;
  /**
   * CV-194: la ventana ancha, con una columna a la derecha en la compu (lo que
   * se arma, como en HeyBrisa). En el celular ocupa casi toda la pantalla.
   */
  lateral?: React.ReactNode;
  children: React.ReactNode;
}) {
  const ancha = lateral !== undefined;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" data-ventana-onboarding>
      <div className="ventana-fondo absolute inset-0 bg-(--velo) backdrop-blur-[2px]" aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        data-onboarding-paso={dato}
        className={cn(
          'ventana-entra relative flex w-full rounded-t-[26px] border border-b-0 border-(--borde) bg-(--ventana) shadow-[0_32px_80px_-24px_rgb(0_0_0/0.35),0_8px_24px_-12px_rgb(0_0_0/0.12)] backdrop-blur-xl sm:max-h-[calc(100dvh-48px)] sm:rounded-[26px] sm:border-b',
          ancha ? 'h-[96dvh] sm:h-[min(720px,calc(100dvh-48px))] sm:max-w-[1040px]' : 'h-[min(560px,94dvh)] sm:h-[500px] sm:max-w-[560px]',
        )}
      >
        <div className={cn('flex min-w-0 flex-1 flex-col px-[18px] pt-[18px] pb-[calc(18px+env(safe-area-inset-bottom))] sm:px-[26px] sm:pt-[22px] sm:pb-[22px]', ancha && 'lg:px-9 lg:pt-7 lg:pb-7')}>
        {!sinCabecera && (
          <>
            <div className="flex h-8 items-center gap-2.5">
              <button
                type="button"
                onClick={onAtras}
                className={cn('-ms-2.5 inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-sm text-ink-soft transition-colors duration-(--dur-toque) hover:bg-(--caja-2) hover:text-ink', !onAtras && 'invisible')}
                tabIndex={onAtras ? 0 : -1}
                data-onboarding-atras
              >
                <ArrowLeft className="size-4" /> Atrás
              </button>
              <span className="flex gap-[5px]" aria-label={`Paso ${paso + 1} de ${TOTAL_PASOS_ONBOARDING}`} role="img">
                {Array.from({ length: TOTAL_PASOS_ONBOARDING }, (_, n) => (
                  <i
                    key={n}
                    className={cn(
                      'h-1.5 rounded-full transition-[width,background-color] duration-300 ease-[cubic-bezier(.22,1,.36,1)]',
                      n === paso ? 'w-5 bg-(--primario)' : n < paso ? 'w-1.5 bg-ink-faint' : 'w-1.5 bg-(--borde-fuerte)',
                    )}
                  />
                ))}
              </span>
              {onDespues && (
                <button
                  type="button"
                  onClick={onDespues}
                  className="-me-2.5 ms-auto h-8 rounded-full px-2.5 text-sm text-ink-soft transition-colors duration-(--dur-toque) hover:bg-(--caja-2) hover:text-ink"
                  data-onboarding-despues
                >
                  Lo hago después
                </button>
              )}
            </div>
            <div className="mt-2.5 flex items-center gap-3.5">
              {/* El gesto cambia por paso; si es el mismo, sigue sin cortar */}
              <PipoAnimado variante="chico" gesto={gesto} className="-my-1 -ms-1.5 size-[72px] sm:size-[84px]" />
              <div className="min-w-0">
                <h1 id={idTitulo} ref={tituloRef} tabIndex={-1} className="font-titulo text-[22px] leading-[1.15] font-[750] tracking-[-0.015em] text-balance outline-none sm:text-[25px]">
                  {titulo}
                </h1>
                {bajada && <p className="mt-1 text-[15px] leading-snug text-pretty text-ink-soft">{bajada}</p>}
              </div>
            </div>
          </>
        )}
        <div className="mt-[18px] flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [scrollbar-width:none]">
          <PasoAnimado clave={clave} direccion={direccion} className="flex flex-1 flex-col gap-3">
            {children}
          </PasoAnimado>
        </div>
        {pie && <div className="mt-auto flex items-center gap-2.5 pt-4">{pie}</div>}
        </div>
        {ancha && (
          <aside className="hidden w-[360px] shrink-0 overflow-y-auto overscroll-contain rounded-r-[26px] border-l border-(--borde) bg-(--caja) p-7 [scrollbar-width:none] lg:block" data-onboarding-lateral>
            {lateral}
          </aside>
        )}
      </div>
    </div>
  );
}

/** El botón principal: píldora negra (blanca en modo oscuro). */
export function BotonOnboarding({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cn(
        'ms-auto inline-flex h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-(--primario) px-[22px] text-[15.5px] font-semibold text-(--primario-texto) transition-[transform,opacity] duration-(--dur-toque) active:scale-[0.97] disabled:cursor-default disabled:opacity-25 sm:flex-none [&_svg]:size-[17px]',
        className,
      )}
    />
  );
}

/** Caja gris con renglones para elegir (como la de "Uso" en Manus). */
export function GrupoOnboarding({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div role="radiogroup" aria-label={etiqueta} className="flex flex-col gap-0.5 rounded-[18px] border border-(--borde) bg-(--caja) p-1.5">
      {children}
    </div>
  );
}

/** Un renglón del grupo: ícono, título, texto y a la derecha una flecha o un círculo. */
export function RenglonOnboarding({
  on,
  onClick,
  icono,
  titulo,
  texto,
  marca = 'circulo',
  dato,
}: {
  on: boolean;
  onClick: () => void;
  icono: React.ReactNode;
  titulo: string;
  texto?: string;
  marca?: 'circulo' | 'flecha';
  dato?: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      data-opcion={dato}
      className={cn(
        'flex w-full items-center gap-3.5 rounded-[13px] px-3 py-[11px] text-left transition-[background-color,box-shadow,transform] duration-(--dur-toque) active:scale-[0.99] sm:px-3.5 sm:py-[13px]',
        on ? 'bg-(--elegido) shadow-[0_1px_2px_rgb(0_0_0/0.06),0_4px_12px_-6px_rgb(0_0_0/0.12)]' : 'hover:bg-(--elegido)/75',
      )}
    >
      <span className={cn('flex size-[38px] shrink-0 items-center justify-center rounded-[11px] border [&_svg]:size-[19px]', on ? 'border-transparent bg-(--caja)' : 'border-(--borde) bg-(--elegido)')}>{icono}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15.5px] font-semibold">{titulo}</span>
        {texto && <span className="mt-px block text-[13.5px] text-ink-soft">{texto}</span>}
      </span>
      {marca === 'flecha' ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-[18px] shrink-0 text-ink-faint" aria-hidden="true">
          <path d="m9 18 6-6-6-6" />
        </svg>
      ) : (
        <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors', on ? 'border-(--primario) bg-(--primario)' : 'border-(--borde-fuerte)')} aria-hidden="true">
          {on && <span className="size-[7px] rounded-full bg-(--primario-texto)" />}
        </span>
      )}
    </button>
  );
}
