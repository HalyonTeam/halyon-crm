/**
 * CV-207 (Maxi, 12/10): la dirección del envío se busca en Google mientras se
 * escribe. Se elige de la lista (o se deja lo escrito: Google es una ayuda,
 * no una obligación) y queda el link para verla en el mapa. Sin Google (o si
 * no responde), es un campo de texto como siempre.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { MapPin } from '@/components/iconos';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { linkMapa } from '@/crm/lib/mapas';
import { lugaresApi, type DireccionSugerida } from '@/lib/crm-api';
import { cn } from '@/lib/utils';

export function CampoDireccion({ value, onChange, id, placeholder = 'Dirección del envío', className, ...datos }: { value: string; onChange: (v: string) => void; id?: string; placeholder?: string; className?: string } & Record<`data-${string}`, string | boolean>) {
  const lista = useId();
  const [sugeridas, setSugeridas] = useState<DireccionSugerida[]>([]);
  const [abierta, setAbierta] = useState(false);
  const [marcada, setMarcada] = useState(-1);
  // Google cobra por sesión: una por dirección que se escribe (cambia al elegir)
  const sesion = useRef(crypto.randomUUID());
  const escrito = useRef(false);

  useEffect(() => {
    const q = value.trim();
    if (!escrito.current || q.length < 4) {
      setSugeridas([]);
      return;
    }
    let vale = true;
    const t = window.setTimeout(() => {
      lugaresApi
        .direcciones(q, sesion.current)
        .then((xs) => {
          if (!vale) return;
          setSugeridas(xs);
          setMarcada(-1);
          setAbierta(xs.length > 0);
        })
        .catch(() => vale && setSugeridas([]));
    }, 320);
    return () => {
      vale = false;
      window.clearTimeout(t);
    };
  }, [value]);

  function elegir(d: DireccionSugerida) {
    escrito.current = false;
    sesion.current = crypto.randomUUID();
    onChange(d.texto.replace(/, Argentina$/, ''));
    setAbierta(false);
    setSugeridas([]);
  }

  return (
    <div className={cn('relative flex flex-col gap-1', className)}>
      <input
        id={id}
        value={value}
        onChange={(e) => {
          escrito.current = true;
          onChange(e.target.value);
        }}
        onFocus={() => sugeridas.length && setAbierta(true)}
        onBlur={() => window.setTimeout(() => setAbierta(false), 150)}
        onKeyDown={(e) => {
          if (!abierta || !sugeridas.length) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setMarcada((m) => (e.key === 'ArrowDown' ? Math.min(sugeridas.length - 1, m + 1) : Math.max(0, m - 1)));
          } else if (e.key === 'Enter' && marcada >= 0) {
            e.preventDefault();
            elegir(sugeridas[marcada]);
          } else if (e.key === 'Escape') setAbierta(false);
        }}
        placeholder={placeholder}
        maxLength={300}
        autoComplete="off"
        aria-label={placeholder}
        role="combobox"
        aria-expanded={abierta}
        aria-controls={lista}
        aria-autocomplete="list"
        className={CLASE_CAMPO}
        {...datos}
      />
      {abierta && sugeridas.length > 0 && (
        <ul id={lista} role="listbox" className="absolute top-full right-0 left-0 z-50 mt-1 overflow-hidden rounded-xl border border-borde-suave bg-panel py-1 shadow-flotante" data-direcciones-google>
          {sugeridas.map((d, i) => (
            <li key={d.texto} role="option" aria-selected={i === marcada}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => elegir(d)} className={cn('flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-paper-2', i === marcada && 'bg-paper-2')}>
                <MapPin className="mt-0.5 size-4 shrink-0 text-ink-soft" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{d.principal}</span>
                  {d.secundario && <span className="block truncate text-2xs text-ink-soft">{d.secundario}</span>}
                </span>
              </button>
            </li>
          ))}
          <li className="px-3 pt-1 pb-0.5 text-right text-[10px] text-ink-faint">Google</li>
        </ul>
      )}
      {value.trim().length >= 6 && (
        <a href={linkMapa(/argentina/i.test(value) ? value : `${value}, Argentina`)} target="_blank" rel="noopener noreferrer" className="flex w-fit items-center gap-1 text-2xs text-ink-soft hover:text-ink hover:underline">
          <MapPin className="size-3" /> Ver en el mapa
        </a>
      )}
    </div>
  );
}
