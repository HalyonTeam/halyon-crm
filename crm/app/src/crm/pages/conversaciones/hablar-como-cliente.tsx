/**
 * Empresas demo (05/10, Maxi): "Hablar como cliente" arriba del chat.
 *
 * En una charla de una cuenta de prueba, el botón abre una franja chica debajo
 * del encabezado para escribir como si fuera el cliente. El cuadro de abajo
 * queda igual que en una empresa real (Responder / Nota interna), así en una
 * reunión nadie ve nada raro: se escribe arriba como el cliente y se ve cómo
 * contesta el agente en la charla.
 */
import { useEffect, useRef, useState } from 'react';
import { MessageCircleMore, SendHorizontal, X } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** El botón del encabezado. */
export function BotonHablarComoCliente({ abierto, onCambiar }: { abierto: boolean; onCambiar: (v: boolean) => void }) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => onCambiar(!abierto)}
      className={cn('shrink-0 px-2.5 sm:px-3', abierto && 'segmento-elegido')}
      aria-pressed={abierto}
      data-hablar-como-cliente
    >
      <MessageCircleMore />
      <span className="hidden sm:inline">Hablar como cliente</span>
    </Button>
  );
}

/** La franja para escribir como el cliente. */
export function FranjaComoCliente({
  nombre,
  onMandar,
  onCerrar,
}: {
  nombre: string;
  onMandar: (texto: string) => Promise<boolean>;
  onCerrar: () => void;
}) {
  const [texto, setTexto] = useState('');
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => campo.current?.focus(), []);

  async function mandar() {
    const t = texto.trim();
    if (!t) return;
    setTexto('');
    if (!(await onMandar(t))) setTexto(t);
    campo.current?.focus();
  }

  return (
    <form
      className="flex shrink-0 items-center gap-2 border-b border-line-soft bg-paper px-2 py-2 sm:px-4"
      onSubmit={(e) => {
        e.preventDefault();
        mandar();
      }}
      data-franja-como-cliente
    >
      <span className="hidden shrink-0 text-2sm font-medium text-ink-soft sm:inline">Como {nombre || 'el cliente'}:</span>
      <input
        ref={campo}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onCerrar()}
        placeholder={`Escribí lo que mandaría ${nombre || 'el cliente'}…`}
        aria-label={`Mensaje como ${nombre || 'el cliente'}`}
        className="h-9 min-w-0 flex-1 rounded-md border border-line bg-sheet px-3 text-2sm outline-none focus-visible:border-acento"
        maxLength={4096}
      />
      <Button type="submit" size="sm" disabled={!texto.trim()} aria-label="Mandar como el cliente">
        <SendHorizontal />
        <span className="hidden sm:inline">Mandar</span>
      </Button>
      <Button type="button" variant="ghost" size="icon" onClick={onCerrar} aria-label="Cerrar">
        <X className="size-4" />
      </Button>
    </form>
  );
}
