/**
 * Sprint 82 + 104 (Maxi 2026-05-21) — Modal de crear/editar producto.
 * CV-156 (11/10): con el estilo de "Nuevo contacto" (ventana-crear.tsx).
 */

import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Grid3x3, ImageIcon, Layers, Link2, ListPlus, Package, Plus, Tag, Wrench } from '@/components/iconos';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Agregar, Campo, CLASE_CAMPO, TituloGrande, VentanaCrear } from '@/components/halyon/ventana-crear';
import { aEditable, deEditable, EditorOpciones, type GrupoEditable } from './opciones-producto';
import { EditorVariantes, variantesAEditable, variantesDeEditable, type VarianteEditable } from './variantes-producto';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { achicarParaIA } from '@/crm/lib/imagen';
import type { Moneda } from '@/lib/monedas';
import { OPCIONES_MONEDA } from '@/lib/monedas';
import {
  ApiError,
  asistenteApi,
  productCategoriesApi,
  productsApi,
  type ApiProduct,
  type ApiProductCategory,
  type ProductKind,
} from '@/lib/crm-api';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: ApiProduct | null;
  categories: ApiProductCategory[];
  onSaved: (product: ApiProduct) => void;
  /** Sprint 134.E.3 — opcional. Notifica al padre cuando se crea una categoría inline. */
  onCategoryCreated?: (category: ApiProductCategory) => void;
}

// Sprint 134.E.3 — colores sugeridos para la categoría inline.
const CATEGORY_COLORS = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#06b6d4', '#a78bfa', '#ef4444', '#64748b'];

type Extra = 'descripcion' | 'sku' | 'tags' | 'link' | 'opciones' | 'variantes';

interface FormState {
  name: string;
  sku: string;
  description: string;
  kind: ProductKind;
  category_id: string;
  price_usd: string;
  precio: string;
  moneda: Moneda;
  stock: string;
  stock_alert: string;
  image_url: string;
  active: boolean;
  tags: string;
  /** CV-170: tamaño, gustos, agregados. */
  opciones: GrupoEditable[];
  /** CV-190: talle, tamaño (con su precio, stock y código). */
  variantes: VarianteEditable[];
  variantes_titulo: string;
}

const KIND_OPTIONS: Array<{ value: ProductKind; label: string; icon: typeof Package; hint: string }> = [
  { value: 'fisico',   label: 'Físico',   icon: Package,   hint: 'Se envía o se retira' },
  { value: 'digital',  label: 'Digital',  icon: Download,  hint: 'Se descarga o se usa online' },
  { value: 'servicio', label: 'Servicio', icon: Wrench,    hint: 'Por sesión o por trabajo' },
];

function makeEmpty(moneda: Moneda = 'ARS'): FormState {
  return {
    name: '', sku: '', description: '',
    kind: 'fisico', category_id: '__none__',
    price_usd: '', precio: '', moneda, stock: '', stock_alert: '',
    image_url: '', active: true, tags: '', opciones: [], variantes: [], variantes_titulo: '',
  };
}

function fromProduct(p: ApiProduct): FormState {
  return {
    name: p.name,
    sku: p.sku ?? '',
    description: p.description ?? '',
    kind: p.kind,
    category_id: p.category_id ?? '__none__',
    price_usd: String(p.price_usd ?? ''),
    precio: p.precio == null ? '' : String(p.precio),
    moneda: p.moneda ?? 'ARS',
    stock: p.stock != null ? String(p.stock) : '',
    stock_alert: p.stock_alert != null ? String(p.stock_alert) : '',
    image_url: p.image_url ?? '',
    active: p.active,
    tags: (p.tags ?? []).join(', '),
    opciones: aEditable(p.opciones),
    variantes: variantesAEditable(p.variantes),
    variantes_titulo: p.variantes_titulo ?? '',
  };
}

export function ProductModal({ open, onOpenChange, editing, categories, onSaved, onCategoryCreated }: Props) {
  const [form, setForm] = useState<FormState>(() => makeEmpty());
  const [saving, setSaving] = useState(false);
  // Foto elegida para subir al guardar (V1, Bloque 11)
  const [foto, setFoto] = useState<File | null>(null);
  const [fotoVista, setFotoVista] = useState<string | null>(null);
  useEffect(() => {
    if (!foto) return setFotoVista(null);
    const url = URL.createObjectURL(foto);
    setFotoVista(url);
    return () => URL.revokeObjectURL(url);
  }, [foto]);
  // CV-156: los campos que no son de todos los días se suman con "Agregar" (abiertos si ya tienen algo)
  const [extras, setExtras] = useState<Extra[]>([]);
  // P2 (Bloque 17): "Escribir con Pipo" arma la descripción con el nombre, el precio y la foto
  const { hasAI } = useWorkspaceFeatures();
  const { permisos, workspace } = useWorkspace();
  const [escribiendo, setEscribiendo] = useState(false);
  async function escribirConPipo() {
    if (!form.name.trim()) {
      toast.message('Escribí primero el nombre del producto');
      return;
    }
    setEscribiendo(true);
    try {
      const imagen = foto ? await achicarParaIA(foto) : /^https:\/\//.test(form.image_url.trim()) ? form.image_url.trim() : null;
      const texto = await asistenteApi.escribir({
        tipo: 'producto',
        datos: {
          nombre: form.name.trim(),
          precio: form.precio === '' ? null : Number(form.precio),
          moneda: form.moneda,
          tipo: form.kind,
          categoria: categories.find((c) => c.id === form.category_id)?.name ?? null,
          descripcion: form.description.trim() || null,
        },
        foto: imagen,
      });
      set('description', texto);
      toast.success('Pipo escribió la descripción: revisala antes de guardar');
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Pipo no pudo escribirla. Probá de nuevo.');
    } finally {
      setEscribiendo(false);
    }
  }
  const fotoInput = useRef<HTMLInputElement>(null);
  // Sprint 134.E.3 — formulario inline para crear categoría
  const [newCategoryOpen, setNewCategoryOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryColor, setNewCategoryColor] = useState(CATEGORY_COLORS[0]);
  const [savingCategory, setSavingCategory] = useState(false);

  useEffect(() => {
    if (open) {
      const f = editing ? fromProduct(editing) : makeEmpty(workspace?.moneda);
      setForm(f);
      setFoto(null);
      setExtras([...(f.description ? ['descripcion' as const] : []), ...(f.sku ? ['sku' as const] : []), ...(f.tags ? ['tags' as const] : []), ...(f.image_url && !editing?.image_path ? ['link' as const] : []), ...(f.opciones.length ? ['opciones' as const] : []), ...(f.variantes.length ? ['variantes' as const] : [])]);
    }
  }, [open, editing]);

  function set<K extends keyof FormState>(k: K, v: FormState[K]) {
    setForm((prev) => ({ ...prev, [k]: v }));
  }

  const isValid  = form.name.trim().length > 0;

  // Sprint 134.E.3 — crear categoría inline
  async function handleCreateCategory() {
    const name = newCategoryName.trim();
    if (!name || savingCategory) return;
    setSavingCategory(true);
    try {
      const created = await productCategoriesApi.create({ name, color: newCategoryColor });
      onCategoryCreated?.(created);
      set('category_id', created.id);
      setNewCategoryName('');
      setNewCategoryColor(CATEGORY_COLORS[0]);
      setNewCategoryOpen(false);
      toast.success(`Categoría "${created.name}" creada`);
    } catch (err) {
      toast.error(`No se pudo crear la categoría: ${(err as Error).message}`);
    } finally {
      setSavingCategory(false);
    }
  }

  async function handleSave() {
    if (!isValid || saving) return;
    setSaving(true);
    const payload = {
      name: form.name.trim(),
      sku: form.sku.trim() || null,
      description: form.description.trim() || null,
      kind: form.kind,
      category_id: form.category_id === '__none__' ? null : form.category_id,
      price_usd: form.moneda === 'USD' ? Number(form.precio) || 0 : 0,
      precio: form.precio === '' ? null : Number(form.precio),
      moneda: form.moneda,
      // Maxi (11/10): el stock (o los cupos) vale para los tres tipos
      stock: form.stock === '' ? null : Number(form.stock),
      stock_alert: form.stock_alert === '' ? null : Number(form.stock_alert),
      image_url: form.image_url.trim() || null,
      active: form.active,
      tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
      opciones: deEditable(form.opciones),
      variantes: variantesDeEditable(form.variantes),
      variantes_titulo: form.variantes_titulo.trim() || null,
    };
    try {
      let product = editing
        ? await productsApi.update(editing.id, payload)
        : await productsApi.create(payload);
      if (foto) product = await productsApi.foto(product.id, foto);
      onSaved(product);
      onOpenChange(false);
      toast.success(editing ? 'Producto actualizado' : 'Producto creado');
    } catch (err) {
      toast.error(`No se pudo guardar: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  // CV-156: el mismo estilo que "Nuevo contacto" (ventana-crear.tsx): el nombre grande con la foto al lado,
  // tipo, precio y categoría a mano, y lo demás con "Agregar"
  const extraAbierto = (k: Extra) => extras.includes(k);
  const sumar = (k: string) => setExtras((x) => [...x, k as Extra]);
  const sacar = (k: Extra, limpiar: () => void) => {
    setExtras((x) => x.filter((y) => y !== k));
    limpiar();
  };
  const vistaFoto = fotoVista ?? (/^https?:\/\//.test(form.image_url.trim()) ? form.image_url.trim() : null);
  return (
    <VentanaCrear
      open={open}
      onOpenChange={onOpenChange}
      icono={Package}
      titulo={editing ? 'Editar producto' : 'Nuevo producto'}
      descripcion="El nombre, el precio y lo que haga falta para venderlo. Lo demás se agrega abajo."
      onGuardar={handleSave}
      guardando={saving}
      textoBoton={editing ? 'Guardar cambios' : 'Crear producto'}
      deshabilitado={!isValid}
      editando={!!editing}
      pie={
        <label className="flex items-center gap-2 text-2sm text-ink-soft">
          <Switch checked={form.active} onCheckedChange={(v) => set('active', v)} aria-label="Producto activo" />
          {form.active ? 'Activo' : 'Pausado'}
        </label>
      }
      data-producto-form
    >
      <input
        ref={fotoInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        data-foto-producto
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) setFoto(f);
        }}
      />
      <TituloGrande
        id="producto-nombre"
        etiqueta="Nombre del producto"
        icono={Package}
        valor={form.name}
        onCambio={(v) => set('name', v)}
        placeholder="Nombre del producto"
        ayuda={foto ? `Foto: ${foto.name}` : editing ? 'Tocá el círculo para cambiar la foto.' : 'Ej: Remera oversize negra. Tocá el círculo para subir la foto.'}
        imagen={
          <button
            type="button"
            onClick={() => fotoInput.current?.click()}
            aria-label={foto || editing?.image_path || vistaFoto ? 'Cambiar la foto' : 'Subir una foto'}
            title="JPG, PNG o WebP, hasta 5 MB"
            className="group relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-paper-3 text-ink-soft transition-colors hover:bg-caja-2"
          >
            {vistaFoto ? (
              <img src={vistaFoto} alt="" className="size-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.opacity = '0.2'; }} />
            ) : (
              <ImageIcon className="size-6" />
            )}
          </button>
        }
        data-nombre-producto
      />

      {/* El tipo, en segmentado (como las pestañas del chat), centrado (Maxi, 11/10) */}
      <div className="mx-auto inline-flex h-9 w-fit items-center gap-0.5 rounded-full bg-caja-2 p-0.5" role="radiogroup" aria-label="Tipo">
        {KIND_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const elegido = form.kind === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={elegido}
              title={opt.hint}
              onClick={() => set('kind', opt.value)}
              className={cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-2sm font-medium transition-[color,background-color,box-shadow] duration-150', elegido ? 'segmento-elegido' : 'text-ink-soft hover:text-ink')}
            >
              <Icon className="size-3.5" /> {opt.label}
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="producto-precio" label="Precio">
          <div className="flex gap-1.5">
            <Select value={form.moneda} onValueChange={(v) => set('moneda', v as Moneda)}>
              <SelectTrigger className="h-10 w-24 shrink-0 rounded-xl" aria-label="Moneda">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OPCIONES_MONEDA.map((o) => (
                  <SelectItem key={o.valor} value={o.valor}>
                    {o.nombre}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <input id="producto-precio" type="number" min="0" step="0.01" value={form.precio} onChange={(e) => set('precio', e.target.value)} placeholder="Vacío: a consultar" aria-label="Precio" data-precio className={CLASE_CAMPO} />
          </div>
        </Campo>
        <Campo label="Categoría">
          {newCategoryOpen ? (
            <div className="flex flex-col gap-2 rounded-xl border border-borde-suave p-2">
              <input
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="Nombre de la categoría"
                aria-label="Nombre de la categoría nueva"
                autoFocus
                autoComplete="off"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); handleCreateCategory(); }
                  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setNewCategoryOpen(false); }
                }}
                className={cn(CLASE_CAMPO, 'h-9')}
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {CATEGORY_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setNewCategoryColor(color)}
                    className={cn('size-5 rounded-full border-2 transition-transform', newCategoryColor === color ? 'scale-110 border-foreground' : 'border-transparent')}
                    style={{ background: color }}
                    aria-label={`Color ${color}`}
                  />
                ))}
                <span className="flex-1" />
                <Button type="button" variant="ghost" size="sm" onClick={() => { setNewCategoryOpen(false); setNewCategoryName(''); }} disabled={savingCategory}>
                  Cancelar
                </Button>
                <Button type="button" size="sm" onClick={handleCreateCategory} disabled={!newCategoryName.trim() || savingCategory}>
                  {savingCategory ? 'Creando…' : 'Crear'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex gap-1.5">
              <Select value={form.category_id} onValueChange={(v) => set('category_id', v)}>
                <SelectTrigger className="h-10 min-w-0 flex-1 rounded-xl"><SelectValue placeholder="Sin categoría" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Sin categoría</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="inline-flex items-center gap-2">
                        <span className="size-2 rounded-full" style={{ background: c.color ?? '#6366f1' }} />
                        {c.name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="button" variant="outline" onClick={() => setNewCategoryOpen(true)} className="size-10 shrink-0 rounded-xl p-0" aria-label="Nueva categoría" title="Nueva categoría">
                <Plus className="size-4" />
              </Button>
            </div>
          )}
        </Campo>
      </div>

      {/* Maxi (11/10): el stock va igual en los tres tipos (en un servicio o un digital son los cupos o las licencias) */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="producto-stock" label={form.kind === 'servicio' ? 'Cupos' : 'Stock'} opcional>
          <input id="producto-stock" type="number" min="0" value={form.stock} onChange={(e) => set('stock', e.target.value)} placeholder="Vacío: sin límite" className={CLASE_CAMPO} />
        </Campo>
        <Campo id="producto-alerta" label="Avisar cuando quedan" opcional>
          <input id="producto-alerta" type="number" min="0" value={form.stock_alert} onChange={(e) => set('stock_alert', e.target.value)} placeholder="Ej: 5" className={CLASE_CAMPO} />
        </Campo>
      </div>

      {extraAbierto('descripcion') && (
        <Campo id="producto-descripcion" label="Descripción" onSacar={() => sacar('descripcion', () => set('description', ''))}>
          <Textarea id="producto-descripcion" value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Detalles del producto…" rows={3} className="rounded-xl" />
          {hasAI && permisos.asistente && (
            <Button type="button" variant="pipo" size="sm" className="self-start" onClick={escribirConPipo} disabled={escribiendo} data-escribir-pipo>
              {escribiendo ? 'Escribiendo…' : 'Escribir con Pipo'}
            </Button>
          )}
        </Campo>
      )}
      {(extraAbierto('sku') || extraAbierto('tags')) && (
        <div className="grid gap-4 sm:grid-cols-2">
          {extraAbierto('sku') && (
            <Campo id="producto-sku" label="Código (SKU)" onSacar={() => sacar('sku', () => set('sku', ''))}>
              <input id="producto-sku" value={form.sku} onChange={(e) => set('sku', e.target.value)} placeholder="REM-001-NG" autoComplete="off" className={cn(CLASE_CAMPO, 'font-mono text-2sm')} />
            </Campo>
          )}
          {extraAbierto('tags') && (
            <Campo id="producto-tags" label="Etiquetas" onSacar={() => sacar('tags', () => set('tags', ''))}>
              <input id="producto-tags" value={form.tags} onChange={(e) => set('tags', e.target.value)} placeholder="nuevo, oferta (separadas por coma)" autoComplete="off" className={CLASE_CAMPO} />
            </Campo>
          )}
        </div>
      )}
      {extraAbierto('link') && (
        <Campo id="producto-link" label="Link de la foto" onSacar={() => sacar('link', () => set('image_url', ''))}>
          <input id="producto-link" type="url" value={form.image_url} onChange={(e) => set('image_url', e.target.value)} placeholder="https://..." autoComplete="off" className={CLASE_CAMPO} />
        </Campo>
      )}
      {extraAbierto('variantes') && (
        <Campo label="Variantes (talle, tamaño, color)" onSacar={() => sacar('variantes', () => setForm((f) => ({ ...f, variantes: [], variantes_titulo: '' })))}>
          <EditorVariantes titulo={form.variantes_titulo} onTitulo={(t) => set('variantes_titulo', t)} variantes={form.variantes} onCambio={(v) => set('variantes', v)} precioBase={form.precio} />
        </Campo>
      )}
      {extraAbierto('opciones') && (
        <Campo label="Opciones (tamaño, gustos, agregados)" onSacar={() => sacar('opciones', () => set('opciones', []))}>
          <EditorOpciones grupos={form.opciones} onCambio={(g) => set('opciones', g)} />
        </Campo>
      )}
      <Agregar
        opciones={[
          { k: 'descripcion', nombre: 'Descripción', icono: FileText },
          { k: 'sku', nombre: 'Código', icono: Grid3x3 },
          { k: 'tags', nombre: 'Etiquetas', icono: Tag },
          { k: 'link', nombre: 'Foto por link', icono: Link2 },
          { k: 'variantes', nombre: 'Variantes', icono: Layers },
          { k: 'opciones', nombre: 'Opciones', icono: ListPlus },
        ].filter((o) => !extraAbierto(o.k as Extra))}
        onSumar={sumar}
      />
    </VentanaCrear>
  );
}
