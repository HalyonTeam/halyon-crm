/**
 * CV-108 · El CRM de fondo mientras se arma la empresa. La ventana de
 * primeros pasos se abre "adentro": detrás se ve el armazón del CRM (menú,
 * barra de arriba y Hoy todavía vacío), quieto y sin poder tocarse. Cuando
 * elige a qué se dedica y termina, entra al CRM de verdad.
 *
 * Es solo decorado: aria-hidden e inert (el teclado y los lectores de
 * pantalla van directo a la ventana).
 */
import { CalendarDays, CheckSquare, MessagesSquare, Search, Settings, Sun, Users } from '@/components/iconos';
import { HalyonLetras } from '@/components/brand';
import { cn } from '@/lib/utils';

const MENU = [
  { label: 'Hoy', icon: Sun },
  { label: 'Chats', icon: MessagesSquare },
  { label: 'Contactos', icon: Users },
  { label: 'Agenda', icon: CalendarDays },
  { label: 'Tareas', icon: CheckSquare },
];

/** Un renglón de texto que todavía no está (gris quieto, sin latir: está detrás de la ventana). */
function Raya({ className }: { className?: string }) {
  return <span className={cn('block h-3 rounded-full bg-paper-3/80', className)} />;
}

export function FondoCrm() {
  return (
    <div aria-hidden="true" inert className="pointer-events-none fixed inset-0 flex bg-paper select-none" data-fondo-crm>
      {/* Compu: el menú de la izquierda, como el de verdad */}
      <aside className="hidden w-[248px] shrink-0 flex-col border-e border-line-soft bg-paper px-3 pt-5 pb-3 lg:flex">
        <div className="flex h-8 items-center ps-2.5">
          <HalyonLetras className="h-[17px]" />
        </div>
        <div className="mt-5 flex h-9 items-center gap-2 rounded-md border border-line-soft bg-sheet px-2.5 text-2sm text-ink-faint">
          <Search className="size-4" /> Buscar
        </div>
        <nav className="mt-5 flex flex-col gap-0.5">
          {MENU.map(({ label, icon: Icon }, n) => (
            <span
              key={label}
              className={cn(
                'relative flex h-10 items-center gap-3 rounded-md px-2.5 text-base',
                n === 0 ? 'bg-sheet/80 text-ink before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-ink' : 'text-ink-soft',
              )}
            >
              <Icon className={cn('size-[18px]', n === 0 ? 'text-ink' : 'text-ink-soft')} />
              {label}
            </span>
          ))}
        </nav>
        <span className="mt-auto flex h-10 items-center gap-3 px-2.5 text-base text-ink-soft">
          <Settings className="size-[18px]" /> Configuración
        </span>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* La barra de arriba (compu) */}
        <header className="hidden h-14 items-center gap-3 border-b border-line-soft px-6 lg:flex xl:px-8">
          <Raya className="h-3.5 w-36" />
          <span className="ms-auto flex items-center gap-3">
            <span className="size-8 rounded-full bg-paper-2" />
            <span className="size-8 rounded-full bg-paper-3" />
          </span>
        </header>
        {/* La barra de arriba (celular) */}
        <header className="flex h-14 items-center gap-2 border-b border-line-soft ps-4 pe-3 lg:hidden">
          <HalyonLetras className="h-[13px]" />
          <span className="ms-auto size-8 rounded-full bg-paper-3" />
        </header>

        {/* Hoy, todavía sin nada */}
        <main className="flex flex-col gap-8 px-5 pt-8 sm:px-8 lg:px-10 lg:pt-10">
          <div className="flex flex-col gap-3">
            <span className="text-[28px] leading-none font-semibold tracking-[-0.03em] text-ink/80 lg:text-[34px]">Hola</span>
            <Raya className="w-56" />
          </div>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <div className="flex flex-col gap-4">
              <Raya className="h-3.5 w-28" />
              {[0, 1, 2, 3].map((n) => (
                <div key={n} className="flex items-center gap-3 border-b border-line-soft pb-4">
                  <span className="size-9 shrink-0 rounded-full bg-paper-2" />
                  <span className="flex flex-1 flex-col gap-2">
                    <Raya className={n % 2 ? 'w-2/5' : 'w-1/2'} />
                    <Raya className={cn('h-2.5', n % 2 ? 'w-3/5' : 'w-2/3')} />
                  </span>
                </div>
              ))}
            </div>
            <div className="hidden flex-col gap-4 lg:flex">
              <Raya className="h-3.5 w-24" />
              <div className="h-40 rounded-xl bg-paper-2/70" />
            </div>
          </div>
        </main>

        {/* La barra de abajo (celular) */}
        <nav className="mt-auto flex h-16 items-center justify-around border-t border-line-soft bg-paper lg:hidden">
          {MENU.slice(0, 4).map(({ label, icon: Icon }, n) => (
            <span key={label} className={cn('flex flex-col items-center gap-1 text-[11px]', n === 0 ? 'text-ink' : 'text-ink-soft')}>
              <Icon className="size-5" />
              {label}
            </span>
          ))}
        </nav>
      </div>
    </div>
  );
}
