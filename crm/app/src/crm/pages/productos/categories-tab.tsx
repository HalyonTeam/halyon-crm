/**
 * Sprint 82 (Maxi 2026-05-21) — Gestión de categorías de productos.
 * Se renderiza dentro del InPageSettingsDialog del módulo Productos.
 */

import { useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { Pencil, Plus, Tag, Trash2, X } from '@/components/iconos';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { productCategoriesApi, type ApiProductCategory } from '@/lib/crm-api';
import { cn } from '@/lib/utils';

const PALETTE = ['#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#10b981', '#06b6d4', '#3b82f6'];

interface Props {
  onChange?: () => void;
}

export function ProductCategoriesTab({ onChange }: Props) {
  const [categories, setCategories] = useState<ApiProductCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ApiProductCategory | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftColor, setDraftColor] = useState(PALETTE[0]);
  const [creating, setCreating] = useState(false);

  async function load() {
    setLoading(true);
    try {
      setCategories(await productCategoriesApi.list());
    } catch (err) {
      toast.error(`No se pudieron cargar las categorías: ${(err as Error).message}`);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function handleCreate() {
    if (!draftName.trim() || creating) return;
    setCreating(true);
    try {
      const created = await productCategoriesApi.create({ name: draftName.trim(), color: draftColor });
      setCategories((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setDraftName('');
      setDraftColor(PALETTE[0]);
      onChange?.();
    } catch (err) {
      toast.error(`No se pudo crear: ${(err as Error).message}`);
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveEdit() {
    if (!editing) return;
    try {
      const updated = await productCategoriesApi.update(editing.id, {
        name: editing.name,
        color: editing.color ?? PALETTE[0],
      });
      setCategories((prev) => prev.map((c) => (c.id === updated.id ? updated : c)).sort((a, b) => a.name.localeCompare(b.name)));
      setEditing(null);
      onChange?.();
    } catch (err) {
      toast.error(`No se pudo actualizar: ${(err as Error).message}`);
    }
  }

  async function handleDelete(c: ApiProductCategory) {
    if (!await preguntar(`¿Eliminar la categoría "${c.name}"? Los productos asociados quedan sin categoría.`)) return;
    try {
      await productCategoriesApi.delete(c.id);
      setCategories((prev) => prev.filter((x) => x.id !== c.id));
      onChange?.();
    } catch (err) {
      toast.error(`No se pudo eliminar: ${(err as Error).message}`);
    }
  }

  return (
    <div className="space-y-4">
      <div className="border-b border-border pb-3">
        <h3 className="text-base font-semibold flex items-center gap-2">
          <Tag className="size-4 text-primary" /> Categorías
        </h3>
        <p className="text-2xs text-muted-foreground mt-0.5">
          Agrupá productos para filtrar más rápido. Cada producto puede pertenecer a una sola.
        </p>
      </div>

      {/* Nueva */}
      <div className="space-y-2 p-3 rounded-md border border-border bg-muted/20">
        <Label className="text-2xs">Nueva categoría</Label>
        <div className="flex items-center gap-2">
          <Input
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder="Ej. Indumentaria"
            className="h-8 text-2xs"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleCreate(); } }}
          />
          <Button size="sm" onClick={handleCreate} disabled={!draftName.trim() || creating}>
            <Plus className="size-3.5" /> Agregar
          </Button>
        </div>
        <div className="flex items-center gap-1.5">
          {PALETTE.map((c) => (
            <button
              key={c}
              onClick={() => setDraftColor(c)}
              className={cn(
                'size-5 rounded-full border-2 transition-transform',
                draftColor === c ? 'border-foreground scale-110' : 'border-transparent',
              )}
              style={{ background: c }}
              title={c}
            />
          ))}
        </div>
      </div>

      {/* Lista */}
      {loading ? (
        <p className="text-2xs text-muted-foreground py-4 text-center">Cargando…</p>
      ) : categories.length === 0 ? (
        <p className="text-2xs text-muted-foreground/70 py-6 text-center italic">
          Sin categorías. Creá la primera arriba.
        </p>
      ) : (
        <div className="rounded-md border border-border divide-y divide-border">
          {categories.map((c) => (
            <div key={c.id} className="flex items-center gap-3 px-3 py-2 group hover:bg-muted/30 transition-colors">
              {editing?.id === c.id ? (
                <>
                  <input
                    type="color"
                    value={editing.color ?? PALETTE[0]}
                    onChange={(e) => setEditing({ ...editing, color: e.target.value })}
                    className="size-6 rounded cursor-pointer border-0 bg-transparent"
                  />
                  <Input
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    className="h-7 text-2xs flex-1"
                    autoFocus
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleSaveEdit(); } }}
                  />
                  <Button size="sm" variant="outline" onClick={() => setEditing(null)}>
                    <X className="size-3" />
                  </Button>
                  <Button size="sm" onClick={handleSaveEdit}>
                    Guardar
                  </Button>
                </>
              ) : (
                <>
                  <span className="size-3 rounded-full shrink-0" style={{ background: c.color ?? '#6366f1' }} />
                  <span className="flex-1 text-sm">{c.name}</span>
                  <button
                    onClick={() => setEditing(c)}
                    className="opacity-0 group-hover:opacity-100 transition-opacity size-7 flex items-center justify-center rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
                    title="Editar"
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  <button
                    onClick={() => handleDelete(c)}
                    className="opacity-0 group-hover:opacity-100 transition-opacity size-7 flex items-center justify-center rounded-md hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                    title="Eliminar"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
