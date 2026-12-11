/**
 * 14/10 (Maxi): a quién va un mail (Para, con copia, copia oculta). Cada
 * dirección queda como una pastilla; mientras se escribe sugiere contactos que
 * tienen mail. Enter, coma o salir del campo agregan lo escrito si es un mail.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { X } from '@/components/iconos';
import { contactsApi } from '@/lib/crm-api';
import { cn } from '@/lib/utils';

export const esMail = (t: string) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(t.trim());

type Sugerencia = { id: string; name: string | null; email: string };

export function CampoDestinatarios({
  rotulo,
  valor,
  onCambio,
  maximo = 20,
  autoFocus,
  placeholder,
}: {
  rotulo: string;
  valor: string[];
  onCambio: (v: string[]) => void;
  maximo?: number;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const [texto, setTexto] = useState('');
  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([]);
  const [elegida, setElegida] = useState(0);
  const [abierto, setAbierto] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  const idLista = useId();

  // Busca contactos con mail mientras se escribe (con una pausa corta para no pedir de más)
  useEffect(() => {
    const q = texto.trim();
    if (q.length < 2) {
      setSugerencias([]);
      return;
    }
    let vigente = true;
    const t = setTimeout(() => {
      contactsApi
        .buscarConMail(q)
        .then((c) => {
          if (!vigente) return;
          setSugerencias(c.filter((s) => !valor.includes(s.email.toLowerCase())));
          setElegida(0);
        })
        .catch(() => {});
    }, 200);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [texto, valor]);

  function agregar(direccion: string) {
    const d = direccion.trim().toLowerCase();
    if (!esMail(d) || valor.includes(d) || valor.length >= maximo) return false;
    onCambio([...valor, d]);
    setTexto('');
    setSugerencias([]);
    return true;
  }

  // Pegar o escribir varias separadas por coma o punto y coma
  function alCambiarTexto(t: string) {
    if (/[,;\s]$/.test(t) && esMail(t.slice(0, -1))) {
      agregar(t.slice(0, -1));
      return;
    }
    const partes = t.split(/[,;\n]+/);
    if (partes.length > 1) {
      const nuevas = partes.map((p) => p.trim().toLowerCase()).filter((p) => esMail(p) && !valor.includes(p));
      if (nuevas.length) {
        onCambio([...valor, ...nuevas].slice(0, maximo));
        setTexto('');
        return;
      }
    }
    setTexto(t);
    setAbierto(true);
  }

  const lleno = valor.length >= maximo;
  const mostrar = abierto && sugerencias.length > 0;

  return (
    <div className="relative">
      <div
        className="flex min-h-10 flex-wrap items-center gap-1.5 border-b border-line-soft py-1.5"
        onClick={() => entrada.current?.focus()}
      >
        <span className="w-14 shrink-0 text-2sm text-ink-soft">{rotulo}</span>
        {valor.map((d) => (
          <span key={d} className="inline-flex h-7 max-w-full items-center gap-1 rounded-full bg-caja ps-2.5 pe-1 text-2sm" data-destinatario={d}>
            <span className="truncate">{d}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCambio(valor.filter((x) => x !== d));
              }}
              aria-label={`Sacar ${d}`}
              className="flex size-5 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 hover:text-ink"
            >
              <X className="size-3.5" />
            </button>
          </span>
        ))}
        {!lleno && (
          <input
            ref={entrada}
            value={texto}
            autoFocus={autoFocus}
            onChange={(e) => alCambiarTexto(e.target.value)}
            onFocus={() => setAbierto(true)}
            onBlur={() => {
              // Lo escrito queda como dirección al salir (si es un mail)
              setTimeout(() => setAbierto(false), 120);
              if (texto.trim()) agregar(texto);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && mostrar) {
                e.preventDefault();
                setElegida((i) => Math.min(i + 1, sugerencias.length - 1));
              } else if (e.key === 'ArrowUp' && mostrar) {
                e.preventDefault();
                setElegida((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter' || e.key === 'Tab') {
                if (mostrar && sugerencias[elegida]) {
                  e.preventDefault();
                  agregar(sugerencias[elegida]!.email);
                } else if (texto.trim()) {
                  if (agregar(texto) || e.key === 'Enter') e.preventDefault();
                }
              } else if (e.key === 'Backspace' && !texto && valor.length) {
                onCambio(valor.slice(0, -1));
              } else if (e.key === 'Escape') {
                setAbierto(false);
              }
            }}
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder={valor.length ? '' : placeholder}
            aria-label={rotulo}
            role="combobox"
            aria-expanded={mostrar}
            aria-controls={idLista}
            aria-autocomplete="list"
            className="h-7 min-w-32 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-faint"
          />
        )}
      </div>
      {mostrar && (
        <ul id={idLista} role="listbox" className="absolute inset-x-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-xl bg-panel py-1 shadow-flotante ring-1 ring-borde-suave">
          {sugerencias.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === elegida}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  agregar(s.email);
                }}
                className={cn('flex w-full flex-col px-3 py-2 text-left', i === elegida ? 'bg-caja' : 'hover:bg-caja/70')}
              >
                <span className="truncate text-sm font-medium">{s.name || s.email}</span>
                {s.name && <span className="truncate text-2xs text-ink-soft">{s.email}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
