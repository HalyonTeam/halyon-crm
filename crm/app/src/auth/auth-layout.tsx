import { FeedbackBeta } from '@/components/halyon/feedback-beta';
import { HalyonFirma, HalyonLetras as LogoLetras } from '@/components/brand';
import { PipoAnimado } from '@/components/halyon/pipo-animado';
import { MARCA } from '@/lib/marca';

/**
 * Pantalla de entrada (CV-45, 02/10, con el estilo del sitio de venta).
 * En la compu, el logo y el formulario a la izquierda, sin tarjeta, y a la derecha
 * una pantalla real del programa con un aviso. En el celular, solo el logo, el
 * formulario y la firma. La usan entrar, registro, crear contraseña y los demás
 * pasos de la cuenta.
 *
 * CV-75: Pipo con movimiento al lado del título, en la compu; en el celular,
 * chico arriba a la derecha, a la altura del logo (no empuja el formulario).
 * Arranca con la imagen quieta y el video se pide después de la carga.
 */
export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex min-h-dvh flex-col px-5 pt-7 pb-7 sm:px-10 sm:pt-9 lg:px-14">
        <div className="flex items-center justify-between">
          <LogoLetras className="block h-[18px] sm:h-5" />
          <div className="flex items-center gap-1"><FeedbackBeta /><PipoAnimado variante="chico" demora={400} className="-my-3 size-12 lg:hidden" /></div>
        </div>
        <main className="mx-auto flex w-full max-w-[380px] flex-1 flex-col justify-center py-12">{children}</main>
        <HalyonFirma className="text-center lg:text-left" />
      </div>

      <aside aria-hidden="true" className="relative hidden overflow-hidden border-l border-line-soft bg-paper-2 lg:block">
        {/* Un halo suave del violeta, como detrás de los teléfonos del sitio */}
        <div className="pointer-events-none absolute -top-40 -right-40 size-[620px] rounded-full bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--violet-ink)_16%,transparent),transparent)]" />
        <div className="relative flex h-full flex-col justify-center py-16 pl-14 xl:pl-20">
          <div className="flex items-center gap-6 pr-8 xl:pr-12">
            <div className="min-w-0 flex-1">
              <p className="max-w-[460px] text-2xl leading-[1.1] font-semibold tracking-[-0.035em] text-balance text-ink xl:text-[38px]">
                Tus charlas, tus clientes y tu agenda, en un solo lugar.
              </p>
              <p className="mt-4 max-w-[420px] text-lg leading-relaxed text-ink-soft">
                Mientras atendés, el agente contesta y Pipo te deja listo lo que necesita tu OK.
              </p>
            </div>
            <PipoAnimado variante="grande" demora={250} className="size-[128px] xl:size-[176px] 2xl:size-[200px]" />
          </div>
          <div className="relative mt-12">
            <img
              src="/brand/pantalla-hoy-900.webp"
              srcSet="/brand/pantalla-hoy-900.webp 900w, /brand/pantalla-hoy.webp 1586w"
              sizes="820px"
              width={1586}
              height={991}
              alt=""
              className="w-[820px] max-w-none rounded-2xl shadow-[0_2px_4px_rgb(0_0_0/0.06),0_32px_64px_-24px_rgb(0_0_0/0.28)] ring-1 ring-line-soft"
              draggable={false}
            />
            {/* El aviso que llega al celular, como en el sitio */}
            <div className="absolute -bottom-6 -left-6 w-[260px] rounded-[18px] border border-line-soft bg-sheet/95 px-4 py-3 shadow-[0_24px_48px_-26px_rgb(0_0_0/0.45)] backdrop-blur">
              <div className="flex items-center gap-2 text-2xs text-ink-soft uppercase">
                <img src="/brand/icono.svg" alt="" className="size-[18px] dark:hidden" />
                <img src="/brand/icono-blanco.svg" alt="" className="hidden size-[18px] dark:block" />
                <span className="tracking-[0.02em]">{MARCA.nombreCorto}</span>
                <span className="ml-auto normal-case">ahora</span>
              </div>
              <p className="mt-1 text-sm font-semibold text-ink">Nueva reserva</p>
              <p className="text-2sm leading-snug text-ink-soft">Carla reservó Color completo para el miércoles a las 15:30.</p>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
