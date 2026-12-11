/**
 * CV-170 · etapa 4: elegir las opciones de un producto (tamaño, gustos,
 * agregados) al sumarlo a un pedido o a la caja. Las obligatorias tienen que
 * estar; el precio se va sumando a la vista.
 *
 * CV-190: si el producto tiene variantes (talle, tamaño), primero se elige
 * cuál (con su precio; las que no tienen stock no se pueden elegir).
 */
import { useEffect, useState } from 'react';
import { ListPlus } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { GrupoOpciones } from '@/lib/crm-api';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';

export type OpcionElegida = { grupo: string; opcion: string; precio: number };
/** CV-190: la variante, para el renglón. */
export type VarianteElegible = { id: string; nombre: string; precio: number | null; stock?: number | null; sin_stock?: boolean };
export const sinStockVariante = (v: VarianteElegible) => v.sin_stock === true || (v.stock != null && v.stock <= 0);
/** ¿Hay que abrir la ventana para elegir? (opciones o variantes) */
export const hayQueElegir = (p: { opciones?: GrupoOpciones[] | null; variantes?: VarianteElegible[] | null }) => !!(p.opciones?.length || p.variantes?.length);

/** Qué falta elegir (null si está todo). */
export function faltaElegir(grupos: GrupoOpciones[], elegidas: OpcionElegida[]): string | null {
  const g = grupos.find((x) => x.obligatoria && !elegidas.some((e) => e.grupo === x.nombre));
  return g ? `Elegí ${g.nombre.toLowerCase()}` : null;
}

/** Suma o saca una opción respetando "una", "varias" y el máximo. */
export function tocarOpcion(grupo: GrupoOpciones, elegidas: OpcionElegida[], opcion: { nombre: string; precio: number }): OpcionElegida[] {
  const ya = elegidas.some((e) => e.grupo === grupo.nombre && e.opcion === opcion.nombre);
  if (ya) return grupo.tipo === 'una' && grupo.obligatoria ? elegidas : elegidas.filter((e) => !(e.grupo === grupo.nombre && e.opcion === opcion.nombre));
  const nueva = { grupo: grupo.nombre, opcion: opcion.nombre, precio: opcion.precio };
  if (grupo.tipo === 'una') return [...elegidas.filter((e) => e.grupo !== grupo.nombre), nueva];
  if (grupo.max && elegidas.filter((e) => e.grupo === grupo.nombre).length >= grupo.max) return elegidas;
  return [...elegidas, nueva];
}

export function ElegirOpciones({
  producto,
  onCerrar,
  onElegir,
}: {
  producto: { nombre: string; precio: number; moneda: string; opciones: GrupoOpciones[]; variantes?: VarianteElegible[]; variantesTitulo?: string | null } | null;
  onCerrar: () => void;
  onElegir: (o: OpcionElegida[], variante: VarianteElegible | null) => void;
}) {
  const [elegidas, setElegidas] = useState<OpcionElegida[]>([]);
  const [variante, setVariante] = useState<VarianteElegible | null>(null);
  useEffect(() => {
    // Si hay una sola variante con stock, va elegida; si no, se elige
    const conStock = (producto?.variantes ?? []).filter((v) => !sinStockVariante(v));
    setVariante(conStock.length === 1 ? conStock[0]! : null);
  }, [producto]);
  useEffect(() => {
    // Lo obligatorio de "una" arranca con la primera opción (lo más común: el tamaño chico)
    setElegidas(producto ? producto.opciones.filter((g) => g.tipo === 'una' && g.obligatoria).map((g) => ({ grupo: g.nombre, opcion: g.opciones[0]!.nombre, precio: g.opciones[0]!.precio })) : []);
  }, [producto]);
  if (!producto) return null;
  const variantes = producto.variantes ?? [];
  const titulo = producto.variantesTitulo || 'Variante';
  const falta = variantes.length && !variante ? `Elegí ${titulo.toLowerCase()}` : faltaElegir(producto.opciones, elegidas);
  const base = variante?.precio ?? producto.precio;
  const total = base + elegidas.reduce((s, e) => s + e.precio, 0);
  return (
    <Dialog open onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-md" data-elegir-opciones>
        <header className="flex items-center gap-2 border-b border-line-soft px-5 py-3.5 pe-12">
          <span className="flex size-7 items-center justify-center rounded-lg bg-paper-2 text-ink-soft">
            <ListPlus className="size-4" />
          </span>
          <DialogTitle className="truncate text-base font-semibold">{producto.nombre}</DialogTitle>
          <DialogDescription className="sr-only">Elegí las opciones.</DialogDescription>
        </header>
        <div className="flex flex-col gap-5 overflow-y-auto px-5 py-5">
          {variantes.length > 0 && (
            <fieldset className="flex flex-col gap-2" data-elegir-variante>
              <legend className="mb-2 flex items-baseline gap-2 text-sm font-semibold">
                {titulo}
                <span className="text-2xs font-normal text-ink-soft">Elegí una</span>
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {variantes.map((v) => {
                  const sel = variante?.id === v.id;
                  const agotada = sinStockVariante(v);
                  return (
                    <button key={v.id} type="button" disabled={agotada} aria-pressed={sel} onClick={() => setVariante(v)} className={cn('inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-2sm font-medium transition-colors disabled:opacity-45', sel ? 'opcion-elegida border-transparent' : 'border-borde-suave bg-panel hover:bg-paper-2')}>
                      {v.nombre}
                      {v.precio != null && v.precio !== producto.precio && <span className="font-normal opacity-80 tabular-nums">{monto(v.precio, producto.moneda)}</span>}
                      {agotada && <span className="font-normal">· sin stock</span>}
                      {!agotada && v.stock != null && v.stock <= 3 && <span className="font-normal opacity-70">· quedan {v.stock}</span>}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}
          {producto.opciones.map((g) => {
            const n = elegidas.filter((e) => e.grupo === g.nombre).length;
            return (
              <fieldset key={g.nombre} className="flex flex-col gap-2">
                <legend className="mb-2 flex items-baseline gap-2 text-sm font-semibold">
                  {g.nombre}
                  <span className="text-2xs font-normal text-ink-soft">{g.tipo === 'una' ? 'Elegí una' : g.max ? `Hasta ${g.max}${n ? ` · ${n} elegidas` : ''}` : 'Las que quieras'}{g.obligatoria ? '' : ' · opcional'}</span>
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {g.opciones.map((o) => {
                    const sel = elegidas.some((e) => e.grupo === g.nombre && e.opcion === o.nombre);
                    return (
                      <button key={o.nombre} type="button" aria-pressed={sel} onClick={() => setElegidas((x) => tocarOpcion(g, x, o))} className={cn('inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-2sm font-medium transition-colors', sel ? 'opcion-elegida border-transparent' : 'border-borde-suave bg-panel hover:bg-paper-2')}>
                        {o.nombre}
                        {o.precio > 0 && <span className="font-normal opacity-80 tabular-nums">+{monto(o.precio, producto.moneda)}</span>}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
        </div>
        <footer className="flex items-center gap-2 border-t border-line-soft px-5 py-3.5">
          <span className="text-sm font-semibold tabular-nums">{monto(total, producto.moneda)}</span>
          {falta && <span className="text-2sm text-ink-soft">{falta}</span>}
          <Button variant="ghost" className="ms-auto" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button disabled={!!falta} onClick={() => onElegir(elegidas, variante)} data-agregar-con-opciones>
            Agregar
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
