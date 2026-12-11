/**
 * Tipo de negocio (T1, Bloque 12 y Bloque 15): turnos de a uno, clases con
 * cupo o reserva de mesas. Se elige una vez, al registrarse o en el alta. En
 * Configurar se ve el del negocio, bien grande, y los otros cerrados: para
 * cambiarlo, nos escriben por mail al soporte, con el pedido ya escrito
 * (Bloque 17: el soporte es por mail). El Super Admin sí lo cambia desde acá.
 */
import { Check, Lock, Mail } from '@/components/iconos';
import { MAIL_AYUDA } from '@/crm/lib/ayuda';
import type { TipoNegocio } from '@/lib/crm-api';
import { ORDEN_TIPOS, TIPOS } from '@/crm/lib/turnos-tipo';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { MARCA } from '@/lib/marca';

/** Un mail al soporte con el pedido ya escrito. */
export function linkParaCambiarTipo(empresa: string, a?: TipoNegocio): string {
  const asunto = `Cambiar el tipo de negocio · ${empresa}`;
  const texto = `Hola, soy de ${empresa}. ${a ? `Quiero sumar "${TIPOS[a].titulo}" a mi negocio` : 'Quiero cambiar o sumar un tipo de negocio'}.\n\nGracias.`;
  return `mailto:${MAIL_AYUDA}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(texto)}`;
}

function Elegible({ tipo, onCambio, deshabilitado }: { tipo: TipoNegocio; onCambio: (t: TipoNegocio) => void; deshabilitado?: boolean }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Tipo de negocio" data-tipo-negocio>
      {ORDEN_TIPOS.map((id) => {
        const t = TIPOS[id];
        const Icono = t.icono;
        const elegido = tipo === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={elegido}
            disabled={deshabilitado}
            data-tipo={id}
            onClick={() => !elegido && onCambio(id)}
            className={cn(
              'relative flex flex-col gap-1.5 rounded-xl border p-4 text-left transition-colors disabled:opacity-60',
              elegido ? 'opcion-elegida' : 'border-line-strong bg-sheet hover:bg-paper-2',
            )}
          >
            {elegido && (
              <span className="absolute end-3 top-3 grid size-5 place-items-center rounded-full bg-primario text-primario-texto">
                <Check className="size-3" strokeWidth={3} />
              </span>
            )}
            <Icono className="size-5 text-ink-soft" strokeWidth={1.8} />
            <span className="text-base font-semibold">{t.titulo}</span>
            <span className="text-2sm text-ink-soft">{t.ayuda}</span>
            <span className="text-2xs text-ink-faint">{t.ejemplos}</span>
          </button>
        );
      })}
    </div>
  );
}

export function TipoDeNegocio({
  tipo,
  elegido = true,
  puedeCambiar = false,
  empresa,
  onCambio,
}: {
  tipo: TipoNegocio;
  /** Si ya lo eligió (en el registro o en el alta). */
  elegido?: boolean;
  /** Halyon (Super Admin), o una empresa que todavía no eligió. */
  puedeCambiar?: boolean;
  empresa: string;
  onCambio: (t: TipoNegocio) => void;
}) {
  // Todavía no eligió (empresas de antes): elige una sola vez
  if (!elegido && puedeCambiar) {
    return (
      <div className="flex flex-col gap-3">
        <p className="rounded-md bg-ambar-bg px-3 py-2 text-2sm">Elegilo una sola vez: tu sección, tu página y el agente se arman según esto. Después, para cambiarlo, nos escribís.</p>
        <Elegible tipo={tipo} onCambio={onCambio} />
      </div>
    );
  }
  // Halyon (Super Admin) lo puede cambiar
  if (puedeCambiar) {
    return (
      <div className="flex flex-col gap-3">
        <p className="rounded-md bg-paper-2 px-3 py-2 text-2sm text-ink-soft">Estás como {MARCA.nombre}: podés cambiarlo. El cliente lo ve fijo.</p>
        <Elegible tipo={tipo} onCambio={onCambio} />
      </div>
    );
  }
  const t = TIPOS[tipo];
  const Icono = t.icono;
  const otros = ORDEN_TIPOS.filter((x) => x !== tipo);
  return (
    <div className="flex flex-col gap-3" data-tipo-negocio data-tipo-fijo={tipo}>
      <div className="opcion-elegida flex items-start gap-4 rounded-xl border p-4 sm:p-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-sheet text-violeta">
          <Icono className="size-5" strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-2xs font-semibold tracking-wide text-ink-soft uppercase">Tu tipo de negocio</p>
          <p className="text-base leading-tight font-semibold">{t.titulo}</p>
          <p className="mt-1 text-2sm text-ink-soft">{t.ayuda}</p>
          <p className="mt-0.5 text-2xs text-ink-faint">{t.ejemplos}</p>
        </div>
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primario text-primario-texto" aria-hidden="true">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {otros.map((id) => {
          const o = TIPOS[id];
          const Otro = o.icono;
          return (
            <a
              key={id}
              href={linkParaCambiarTipo(empresa, id)}
              data-tipo-cerrado={id}
              className="flex items-center gap-3 rounded-md border border-dashed border-line-strong bg-sheet px-3 py-2.5 text-ink-soft transition-colors hover:bg-paper-2"
            >
              <Otro className="size-4 shrink-0" strokeWidth={1.8} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{o.titulo}</span>
                <span className="block text-2xs">¿Lo querés sumar? Pedilo</span>
              </span>
              <Lock className="size-4 shrink-0 text-ink-faint" />
            </a>
          );
        })}
      </div>
      <div>
        <Button variant="outline" size="sm" asChild>
          <a href={linkParaCambiarTipo(empresa)} data-escribinos>
            <Mail /> Pedir otro tipo o un cambio
          </a>
        </Button>
      </div>
    </div>
  );
}
