/**
 * CV-170 · etapa 4: las opciones de un producto (tamaño, gustos, agregados).
 * Cada grupo dice si se elige una o varias, si es obligatorio, y cada opción
 * puede sumar al precio. Lo usan el formulario de producto, el pedido, la caja,
 * la tienda web y el agente.
 */
import { Plus, Trash2, X } from '@/components/iconos';
import { Segmentado } from '@/components/halyon/pestanas';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type { GrupoOpciones } from '@/lib/crm-api';
import { cn } from '@/lib/utils';

/** Las opciones como se editan (el precio como texto). */
export type GrupoEditable = { nombre: string; tipo: 'una' | 'varias'; obligatoria: boolean; max: string; opciones: { nombre: string; precio: string }[] };

export const aEditable = (gs: GrupoOpciones[] | null | undefined): GrupoEditable[] =>
  (gs ?? []).map((g) => ({ nombre: g.nombre, tipo: g.tipo, obligatoria: g.obligatoria, max: g.max ? String(g.max) : '', opciones: g.opciones.map((o) => ({ nombre: o.nombre, precio: o.precio ? String(o.precio) : '' })) }));

export const deEditable = (gs: GrupoEditable[]): GrupoOpciones[] =>
  gs
    .filter((g) => g.nombre.trim() && g.opciones.some((o) => o.nombre.trim()))
    .map((g) => ({
      nombre: g.nombre.trim(),
      tipo: g.tipo,
      obligatoria: g.obligatoria,
      ...(g.tipo === 'varias' && Number(g.max) > 0 ? { max: Number(g.max) } : {}),
      opciones: g.opciones.filter((o) => o.nombre.trim()).map((o) => ({ nombre: o.nombre.trim(), precio: Number(o.precio.replace(',', '.')) || 0 })),
    }));

const GRUPO_NUEVO: GrupoEditable = { nombre: '', tipo: 'una', obligatoria: true, max: '', opciones: [{ nombre: '', precio: '' }] };

export function EditorOpciones({ grupos, onCambio }: { grupos: GrupoEditable[]; onCambio: (g: GrupoEditable[]) => void }) {
  const cambiar = (i: number, c: Partial<GrupoEditable>) => onCambio(grupos.map((g, j) => (j === i ? { ...g, ...c } : g)));
  return (
    <div className="flex flex-col gap-3" data-editor-opciones>
      {grupos.map((g, i) => (
        <div key={i} className="flex flex-col gap-2.5 rounded-xl border border-borde-suave bg-panel p-3">
          <div className="flex items-center gap-2">
            <input value={g.nombre} onChange={(e) => cambiar(i, { nombre: e.target.value })} placeholder="Ej: Tamaño, Gustos, Agregados" maxLength={60} aria-label="Nombre del grupo" className={cn(CLASE_CAMPO, 'min-w-0 flex-1 font-medium')} />
            <Button type="button" variant="ghost" size="icon" aria-label="Sacar el grupo" onClick={() => onCambio(grupos.filter((_, j) => j !== i))}>
              <Trash2 className="size-4" />
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Segmentado etiqueta="Cuántas se eligen" actual={g.tipo} onCambio={(v) => cambiar(i, { tipo: v })} opciones={[{ id: 'una', nombre: 'Una' }, { id: 'varias', nombre: 'Varias' }]} />
            {g.tipo === 'varias' && (
              <label className="flex items-center gap-2 text-2sm text-ink-soft">
                Hasta
                <input value={g.max} onChange={(e) => cambiar(i, { max: e.target.value.replace(/\D/g, '').slice(0, 2) })} inputMode="numeric" placeholder="—" aria-label="Cuántas como máximo" className={cn(CLASE_CAMPO, 'h-9 w-14 text-center')} />
              </label>
            )}
            <label className="ms-auto flex items-center gap-2 text-2sm">
              Obligatorio
              <Switch checked={g.obligatoria} onCheckedChange={(v) => cambiar(i, { obligatoria: v })} aria-label={`${g.nombre || 'El grupo'} es obligatorio`} />
            </label>
          </div>
          <ul className="flex flex-col gap-1.5">
            {g.opciones.map((o, k) => (
              <li key={k} className="flex items-center gap-2">
                <input value={o.nombre} onChange={(e) => cambiar(i, { opciones: g.opciones.map((x, m) => (m === k ? { ...x, nombre: e.target.value } : x)) })} placeholder={k === 0 ? 'Ej: Grande' : 'Otra opción'} maxLength={60} aria-label="Opción" className={cn(CLASE_CAMPO, 'h-9 min-w-0 flex-1')} />
                <label className="flex items-center gap-1 text-2sm text-ink-soft">
                  +$
                  <input value={o.precio} onChange={(e) => cambiar(i, { opciones: g.opciones.map((x, m) => (m === k ? { ...x, precio: e.target.value.replace(/[^\d.,]/g, '') } : x)) })} inputMode="decimal" placeholder="0" aria-label="Cuánto suma al precio" className={cn(CLASE_CAMPO, 'h-9 w-24 text-right tabular-nums')} />
                </label>
                <Button type="button" variant="ghost" size="icon" aria-label="Sacar la opción" disabled={g.opciones.length === 1} onClick={() => cambiar(i, { opciones: g.opciones.filter((_, m) => m !== k) })}>
                  <X className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
          {g.opciones.length < 40 && (
            <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => cambiar(i, { opciones: [...g.opciones, { nombre: '', precio: '' }] })}>
              <Plus /> Sumar opción
            </Button>
          )}
        </div>
      ))}
      {grupos.length < 12 && (
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onCambio([...grupos, { ...GRUPO_NUEVO, opciones: [{ nombre: '', precio: '' }] }])} data-sumar-grupo-opciones>
          <Plus /> Sumar un grupo de opciones
        </Button>
      )}
    </div>
  );
}
