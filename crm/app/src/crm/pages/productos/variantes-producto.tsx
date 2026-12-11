/**
 * CV-190 · las variantes de un producto (talle, tamaño, color): cada una con
 * su precio (vacío = el del producto), su stock (vacío = no se cuenta) y su
 * código. Se diferencian de las opciones: una variante es "cuál de estos
 * llevás"; una opción, "algo que se agrega".
 */
import { Plus, Trash2 } from '@/components/iconos';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { Button } from '@/components/ui/button';
import type { VarianteProducto } from '@/lib/crm-api';
import { cn } from '@/lib/utils';

/** Como se editan (los números como texto). */
export type VarianteEditable = { id?: string; nombre: string; precio: string; stock: string; sku: string };

export const variantesAEditable = (vs: VarianteProducto[] | null | undefined): VarianteEditable[] =>
  (vs ?? []).map((v) => ({ id: v.id, nombre: v.nombre, precio: v.precio != null ? String(v.precio) : '', stock: v.stock != null ? String(v.stock) : '', sku: v.sku ?? '' }));

export const variantesDeEditable = (vs: VarianteEditable[]) =>
  vs
    .filter((v) => v.nombre.trim())
    .map((v) => ({
      ...(v.id ? { id: v.id } : {}),
      nombre: v.nombre.trim(),
      precio: v.precio === '' ? null : Number(v.precio.replace(',', '.')),
      stock: v.stock === '' ? null : Number(v.stock),
      sku: v.sku.trim() || null,
    }));

const NUEVA: VarianteEditable = { nombre: '', precio: '', stock: '', sku: '' };

export function EditorVariantes({ titulo, onTitulo, variantes, onCambio, precioBase }: { titulo: string; onTitulo: (t: string) => void; variantes: VarianteEditable[]; onCambio: (v: VarianteEditable[]) => void; precioBase: string }) {
  const cambiar = (i: number, c: Partial<VarianteEditable>) => onCambio(variantes.map((v, j) => (j === i ? { ...v, ...c } : v)));
  return (
    <div className="flex flex-col gap-3" data-editor-variantes>
      <label className="flex flex-col gap-1.5">
        <span className="text-2sm text-ink-soft">Qué se elige</span>
        <input value={titulo} onChange={(e) => onTitulo(e.target.value)} maxLength={40} placeholder="Ej: Talle, Tamaño, Color" className={cn(CLASE_CAMPO, 'font-medium')} data-variantes-titulo />
      </label>
      <div className="flex flex-col gap-1.5">
        {/* En la compu, los nombres de las columnas arriba; en el celular, cada campo dice qué es */}
        <div className="hidden grid-cols-[minmax(0,1fr)_6.5rem_5rem_6.5rem_2.25rem] gap-2 px-1 text-2xs text-ink-soft sm:grid">
          <span>Nombre</span>
          <span>Precio</span>
          <span>Stock</span>
          <span>Código</span>
          <span />
        </div>
        {variantes.map((v, i) => (
          <div key={v.id ?? `n${i}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.25rem] gap-2 rounded-xl border border-borde-suave bg-panel p-2 sm:grid-cols-[minmax(0,1fr)_6.5rem_5rem_6.5rem_2.25rem] sm:border-0 sm:bg-transparent sm:p-0" data-variante={i}>
            <input value={v.nombre} onChange={(e) => cambiar(i, { nombre: e.target.value })} maxLength={60} placeholder={titulo ? `${titulo} (ej: M)` : 'Ej: M, 500 ml'} aria-label="Nombre de la variante" className={cn(CLASE_CAMPO, 'col-span-2 sm:col-span-1')} />
            <input value={v.precio} onChange={(e) => cambiar(i, { precio: e.target.value.replace(/[^\d.,]/g, '') })} inputMode="decimal" placeholder={precioBase ? `$ ${precioBase}` : 'Precio'} aria-label="Precio de la variante" title="Vacío: el precio del producto" className={cn(CLASE_CAMPO, 'text-right tabular-nums max-sm:row-start-2')} />
            <input value={v.stock} onChange={(e) => cambiar(i, { stock: e.target.value.replace(/[^\d-]/g, '') })} inputMode="numeric" placeholder="Stock" aria-label="Stock de la variante" title="Vacío: no se cuenta" className={cn(CLASE_CAMPO, 'text-right tabular-nums max-sm:row-start-2')} />
            <input value={v.sku} onChange={(e) => cambiar(i, { sku: e.target.value })} maxLength={60} placeholder="Código" aria-label="Código de la variante" className={cn(CLASE_CAMPO, 'max-sm:col-span-2 max-sm:row-start-3')} />
            <Button type="button" variant="ghost" size="icon" aria-label={`Sacar ${v.nombre || 'la variante'}`} onClick={() => onCambio(variantes.filter((_, j) => j !== i))} className="max-sm:col-start-3 max-sm:row-start-1">
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
      </div>
      <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onCambio([...variantes, { ...NUEVA }])} data-sumar-variante>
        <Plus /> Sumar {titulo ? titulo.toLowerCase() : 'variante'}
      </Button>
      <p className="text-2xs text-ink-soft">Precio vacío: el del producto. Stock vacío: no se cuenta. Con variantes, al pedirlo se elige cuál.</p>
    </div>
  );
}
