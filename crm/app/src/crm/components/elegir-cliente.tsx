/**
 * CV-197 (Maxi, 12/10): elegir el cliente de un pedido o de una venta del POS.
 * Al tocar el campo aparecen los clientes enseguida (no hace falta escribir);
 * se filtra por nombre o teléfono. Si no está, se escribe el nombre y el
 * teléfono, con el código del país del negocio ya puesto.
 *
 * Busca en la base de a poco (hasta 8, con una pausa mientras se escribe):
 * nunca baja todos los contactos de la empresa.
 */
import { useEffect, useRef, useState } from 'react';
import { Search, UserRound, X } from '@/components/iconos';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { conCodigo, paisDelNegocio, PREFIJOS } from '@/crm/lib/telefono-pais';
import { contactsApi, type ApiContact } from '@/lib/crm-api';

type Sugerido = Pick<ApiContact, 'id' | 'name' | 'phone'>;
import { cn } from '@/lib/utils';

export type ClienteElegido = {
  contacto: { id: string; name: string | null; phone: string | null } | null;
  nombre: string;
  /** Como lo escribió la persona (sin el código); conCodigo() lo arma para guardar. */
  telefono: string;
};

export const CLIENTE_VACIO: ClienteElegido = { contacto: null, nombre: '', telefono: '' };


/** El teléfono con el código del país, listo para guardar (o null). */
export function telefonoParaGuardar(c: ClienteElegido, pais: string): string | null {
  if (c.contacto) return c.contacto.phone ?? null;
  return conCodigo(c.telefono, pais) || null;
}

export function ElegirCliente({ valor, onCambio, autoFocus = false, compacto = false, sinTelefono = false }: { valor: ClienteElegido; onCambio: (v: ClienteElegido) => void; autoFocus?: boolean; compacto?: boolean; sinTelefono?: boolean }) {
  const { workspace } = useWorkspace();
  const pais = paisDelNegocio(workspace);
  const prefijo = PREFIJOS[pais] ?? PREFIJOS.AR!;
  const [sugeridos, setSugeridos] = useState<Sugerido[]>([]);
  const [abierto, setAbierto] = useState(false);
  const [resaltado, setResaltado] = useState(0);
  const campo = useRef<HTMLInputElement>(null);
  const q = valor.nombre.trim();

  // Busca solo con el campo abierto, 250 ms después de la última letra (y descarta respuestas viejas)
  useEffect(() => {
    if (!abierto || valor.contacto) return;
    let vivo = true;
    const t = setTimeout(
      () =>
        contactsApi
          .buscar(q)
          .then((c) => vivo && setSugeridos(c.filter((x) => x.name || x.phone)))
          .catch(() => vivo && setSugeridos([])),
      q ? 250 : 0,
    );
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [q, abierto, valor.contacto]);

  const elegir = (c: Sugerido) => {
    onCambio({ contacto: { id: c.id, name: c.name, phone: c.phone }, nombre: '', telefono: '' });
    setAbierto(false);
  };

  if (valor.contacto) {
    return (
      <div className={cn('flex items-center gap-2.5 rounded-xl border border-borde-suave bg-panel px-3', compacto ? 'h-10' : 'h-11')} data-cliente-elegido>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-paper-2 text-ink-soft">
          <UserRound className="size-4" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="truncate text-sm font-medium">{valor.contacto.name || 'Sin nombre'}</span>
          {valor.contacto.phone && <span className="truncate text-2xs text-ink-soft tabular-nums">{valor.contacto.phone}</span>}
        </span>
        <button type="button" onClick={() => onCambio(CLIENTE_VACIO)} className="flex size-7 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 hover:text-ink" aria-label="Cambiar el cliente">
          <X className="size-4" />
        </button>
      </div>
    );
  }

  return (
    <div className={cn('grid gap-2', !sinTelefono && !compacto && 'sm:grid-cols-2')}>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
        <input
          ref={campo}
          value={valor.nombre}
          onChange={(e) => {
            onCambio({ ...valor, nombre: e.target.value });
            setAbierto(true);
            setResaltado(0);
          }}
          onFocus={() => setAbierto(true)}
          onBlur={() => setTimeout(() => setAbierto(false), 120)}
          onKeyDown={(e) => {
            if (!abierto || !sugeridos.length) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setResaltado((i) => Math.min(i + 1, sugeridos.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setResaltado((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter' && q) {
              e.preventDefault();
              elegir(sugeridos[resaltado]!);
            } else if (e.key === 'Escape') setAbierto(false);
          }}
          autoFocus={autoFocus}
          placeholder="Buscá un cliente o escribí el nombre"
          autoComplete="off"
          aria-label="Cliente"
          aria-expanded={abierto}
          className={cn(CLASE_CAMPO, 'pl-9')}
          data-buscar-cliente
        />
        {abierto && sugeridos.length > 0 && (
          <ul className="absolute inset-x-0 top-full z-30 mt-1 flex max-h-64 flex-col overflow-y-auto rounded-xl border border-borde-suave bg-panel p-1 shadow-pop" role="listbox" data-clientes-sugeridos>
            {!q && <li className="px-2.5 pt-1 pb-1.5 text-2xs font-medium text-ink-soft">Tus clientes</li>}
            {sugeridos.map((c, i) => (
              <li key={c.id} role="option" aria-selected={i === resaltado}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => elegir(c)}
                  onMouseEnter={() => setResaltado(i)}
                  className={cn('flex w-full items-baseline justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left', i === resaltado && 'bg-paper-2')}
                >
                  <span className="truncate text-sm">{c.name || 'Sin nombre'}</span>
                  {c.phone && <span className="shrink-0 text-2xs text-ink-soft tabular-nums">{c.phone}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!sinTelefono && (
        <div className="flex h-10 items-center rounded-xl border border-borde-suave bg-panel focus-within:border-ink/30 focus-within:ring-2 focus-within:ring-ink/10">
          <span className="flex h-full items-center border-e border-line-soft px-2.5 text-2sm text-ink-soft tabular-nums" title="Se guarda con el código del país para poder avisarle por WhatsApp">
            {pais} +{prefijo.codigo}
          </span>
          <input
            value={valor.telefono}
            onChange={(e) => onCambio({ ...valor, telefono: e.target.value })}
            inputMode="tel"
            placeholder={prefijo.ejemplo}
            aria-label="Teléfono del cliente"
            autoComplete="off"
            className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm placeholder:text-ink-faint focus:outline-none"
            data-telefono-cliente
          />
        </div>
      )}
    </div>
  );
}
