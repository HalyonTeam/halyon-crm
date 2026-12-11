/**
 * El campo de la contraseña (login nuevo): con "Mostrar" y, al crearla, un
 * medidor simple (8 caracteres o más).
 */
import { useId, useState } from 'react';
import { Eye, EyeOff } from '@/components/iconos';
import { fuerzaDeContrasena } from '@/lib/sesion';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';

const COLOR = ['bg-rojo-punto', 'bg-rojo-punto', 'bg-ambar', 'bg-verde', 'bg-verde'];
const TEXTO = ['text-rojo', 'text-rojo', 'text-ambar', 'text-verde', 'text-verde'];

export function CampoContrasena({
  id,
  valor,
  onCambio,
  nueva = false,
  etiqueta,
  extra,
  autoFocus,
}: {
  id?: string;
  valor: string;
  onCambio: (v: string) => void;
  /** Al crearla: autocompletar como contraseña nueva y el medidor. */
  nueva?: boolean;
  etiqueta?: string;
  /** Algo al lado de la etiqueta (por ejemplo, "¿Olvidaste tu contraseña?"). */
  extra?: React.ReactNode;
  autoFocus?: boolean;
}) {
  const propio = useId();
  const campo = id ?? propio;
  const [ver, setVer] = useState(false);
  const fuerza = fuerzaDeContrasena(valor);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={campo} className="text-2sm font-medium">
          {etiqueta ?? (nueva ? 'Tu contraseña nueva' : 'Contraseña')}
        </label>
        {extra}
      </div>
      <div className="relative">
        <Input
          id={campo}
          type={ver ? 'text' : 'password'}
          autoComplete={nueva ? 'new-password' : 'current-password'}
          value={valor}
          onChange={(e) => onCambio(e.target.value)}
          variant="lg"
          className="pe-10"
          autoFocus={autoFocus}
          required
          minLength={nueva ? 8 : undefined}
          aria-describedby={nueva ? `${campo}-fuerza` : undefined}
          data-campo-contrasena
        />
        <button
          type="button"
          onClick={() => setVer((v) => !v)}
          className="absolute inset-y-0 end-0 flex w-10 items-center justify-center rounded-e-md text-ink-soft hover:text-ink"
          aria-label={ver ? 'Ocultar la contraseña' : 'Mostrar la contraseña'}
          aria-pressed={ver}
        >
          {ver ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
        </button>
      </div>
      {nueva && (
        <div id={`${campo}-fuerza`} aria-live="polite" data-fuerza={fuerza.nivel}>
          <div className="mt-1 grid grid-cols-4 gap-1" aria-hidden="true">
            {[1, 2, 3, 4].map((n) => (
              <span key={n} className={cn('h-1 rounded-full transition-colors', valor && fuerza.nivel >= n ? COLOR[fuerza.nivel] : 'bg-line-soft')} />
            ))}
          </div>
          <p className={cn('mt-1.5 text-2xs', valor ? TEXTO[fuerza.nivel] : 'text-ink-soft')}>{valor ? fuerza.texto : '8 caracteres o más. Mejor si es una frase que solo vos sepas.'}</p>
        </div>
      )}
    </div>
  );
}
