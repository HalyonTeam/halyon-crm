/**
 * Los campos del registro propio (Bloque 8), compartidos por la página
 * pública (/registro) y por "Completá tu registro" de quien entró con Google:
 * nombre, teléfono, nombre del negocio, rubro y aceptar los términos.
 */
import { Check } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { RUBROS, type BorradorRegistro } from '@/lib/registro';
import { ORDEN_TIPOS, TIPOS } from '@/crm/lib/turnos-tipo';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';

export function Campo({ id, etiqueta, ayuda, children }: { id: string; etiqueta: string; ayuda?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-2sm font-medium">
        {etiqueta}
      </label>
      {children}
      {ayuda && <p className="text-2xs text-ink-soft">{ayuda}</p>}
    </div>
  );
}

/** Las tres opciones de rubro como tarjetas. */
export function ElegirRubro({ valor, onCambio }: { valor: BorradorRegistro['plantilla']; onCambio: (v: BorradorRegistro['plantilla']) => void }) {
  return (
    <div role="radiogroup" aria-label="Rubro" className="grid gap-2">
      {RUBROS.map((r) => {
        const on = valor === r.id;
        return (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={on}
            data-rubro={r.id}
            onClick={() => onCambio(r.id)}
            className={cn(
              'flex items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors',
              on ? 'opcion-elegida' : 'border-line-strong bg-sheet hover:bg-paper-2',
            )}
          >
            <span className={cn('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border', on ? 'border-primario bg-primario text-primario-texto' : 'border-line-strong')} aria-hidden="true">
              {on && <Check className="size-3.5" strokeWidth={3} />}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-base font-semibold">{r.nombre}</span>
              <span className="text-2sm text-ink-soft">{r.texto}</span>
              <span className="mt-0.5 text-2xs text-ink-faint">{r.ejemplos}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function CamposDelNegocio({
  b,
  set,
  conMail,
  conNombre = true,
}: {
  b: BorradorRegistro;
  set: (c: Partial<BorradorRegistro>) => void;
  /** La página pública pide el mail; con Google ya viene. */
  conMail: boolean;
  conNombre?: boolean;
}) {
  return (
    <>
      {conNombre && (
        <Campo id="reg-nombre" etiqueta="Tu nombre">
          <Input id="reg-nombre" autoComplete="name" value={b.nombre} onChange={(e) => set({ nombre: e.target.value })} variant="lg" required maxLength={120} />
        </Campo>
      )}
      {conMail && (
        <Campo id="reg-mail" etiqueta="Tu mail" ayuda="Te mandamos un código de 6 números y un link para confirmarlo. Después creás tu contraseña.">
          <Input id="reg-mail" type="email" inputMode="email" autoComplete="email" value={b.email} onChange={(e) => set({ email: e.target.value })} variant="lg" required maxLength={200} />
        </Campo>
      )}
      <Campo id="reg-telefono" etiqueta="Tu WhatsApp (opcional)" ayuda="Para ayudarte si algo no anda.">
        <Input id="reg-telefono" type="tel" inputMode="tel" autoComplete="tel" placeholder="+54 9 …" value={b.telefono} onChange={(e) => set({ telefono: e.target.value })} variant="lg" maxLength={40} />
      </Campo>
      <Campo id="reg-negocio" etiqueta="Nombre de tu negocio">
        <Input id="reg-negocio" autoComplete="organization" value={b.negocio} onChange={(e) => set({ negocio: e.target.value })} variant="lg" required maxLength={120} />
      </Campo>
      <div className="flex flex-col gap-1.5">
        <span className="text-2sm font-medium">¿A qué se dedica?</span>
        <ElegirRubro valor={b.plantilla} onCambio={(v) => set({ plantilla: v, ...(v === 'turnos' && !b.tipo_negocio ? { tipo_negocio: 'servicios' } : {}) })} />
      </div>
      {/* T1 (Bloque 15): el tipo de negocio de turnos se elige acá */}
      {b.plantilla === 'turnos' && (
        <div className="flex flex-col gap-1.5" data-registro-tipo>
          <span className="text-2sm font-medium">¿Cómo das los turnos?</span>
          <div role="radiogroup" aria-label="Tipo de negocio" className="grid gap-2 sm:grid-cols-3">
            {ORDEN_TIPOS.map((id) => {
              const t = TIPOS[id];
              const Icono = t.icono;
              const on = (b.tipo_negocio ?? 'servicios') === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  data-tipo={id}
                  onClick={() => set({ tipo_negocio: id })}
                  className={cn('flex flex-col gap-1 rounded-xl border px-3 py-2.5 text-left transition-colors', on ? 'opcion-elegida' : 'border-line-strong bg-sheet hover:bg-paper-2')}
                >
                  <Icono className="size-4 text-ink-soft" strokeWidth={1.8} />
                  <span className="text-sm font-semibold">{t.titulo}</span>
                  <span className="text-2xs text-ink-faint">{t.ejemplos}</span>
                </button>
              );
            })}
          </div>
          <p className="text-2xs text-ink-soft">Se elige una vez: tu página y el agente se arman según esto.</p>
        </div>
      )}
      <label className="flex items-start gap-2.5 text-2sm">
        <input type="checkbox" checked={b.acepta} onChange={(e) => set({ acepta: e.target.checked })} className="mt-0.5 size-4 accent-[var(--acento)]" data-acepta />
        <span>
          Acepto los{' '}
          <Link to="/terminos" target="_blank" className="font-medium underline underline-offset-2">
            términos
          </Link>{' '}
          y la{' '}
          <Link to="/privacidad" target="_blank" className="font-medium underline underline-offset-2">
            política de privacidad
          </Link>
          .
        </span>
      </label>
    </>
  );
}
