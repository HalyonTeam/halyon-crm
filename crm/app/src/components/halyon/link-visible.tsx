/**
 * Un link escrito entero (se puede leer y seleccionar de un toque) con su
 * botón "Copiar" al lado (T7): que no haya errores al pasarlo.
 */
import type { ReactNode } from 'react';
import { Copy, EllipsisVertical, ExternalLink } from '@/components/iconos';
import { copiarTexto } from '@/lib/copiar';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

export function LinkVisible({
  link,
  aviso = 'Link copiado',
  copiar = true,
  textoCopiar = 'Copiar',
  className,
  children,
}: {
  link: string;
  /** Lo que dice el aviso al copiar. */
  aviso?: string;
  /** false: solo el link escrito (el botón está en otro lado). */
  copiar?: boolean;
  textoCopiar?: string;
  className?: string;
  /** Más botones al lado (por ejemplo, "Ver"). */
  children?: ReactNode;
}) {
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-1.5', className)}>
      <code
        data-link-visible
        title="Tocalo para seleccionarlo entero"
        // 04/10: con la forma de un campo y "Copiar" del tamaño de siempre, como el link de Proyectos y Productos
        className="flex h-9 min-w-0 flex-1 basis-52 items-center rounded-md border border-line bg-sheet px-3 text-2sm text-ink-soft select-all lg:h-8"
      >
        <span className="truncate">{link}</span>
      </code>
      {copiar && (
        <Button variant="outline" onClick={() => copiarTexto(link, aviso)} aria-label={`${textoCopiar} el link`}>
          <Copy /> {textoCopiar}
        </Button>
      )}
      {children}
    </div>
  );
}

/**
 * En una lista con muchos links (tarjetas, gift cards, propiedades), el link no
 * se escribe entero en cada fila: queda escondido y se copia de un toque (04/10, Maxi).
 */
export function CopiarLink({ link, aviso = 'Link copiado', texto = 'Copiar link', className }: { link: string; aviso?: string; texto?: string; className?: string }) {
  return (
    <Button size="sm" variant="outline" onClick={() => copiarTexto(link, aviso)} className={className}>
      <Copy /> {texto}
    </Button>
  );
}

/** El ⋮ de una fila con link: copiarlo, abrirlo y lo que se sume (Anular, Ver ficha…). */
export function MenuDelLink({ link, etiqueta, aviso = 'Link copiado', children }: { link: string; etiqueta: string; aviso?: string; children?: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={etiqueta} className="shrink-0 text-ink-soft">
          <EllipsisVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={() => copiarTexto(link, aviso)}>
          <Copy className="size-4" /> Copiar link
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={link} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-4" /> Abrir
          </a>
        </DropdownMenuItem>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
