/**
 * Planes por semana (CL1, Bloque 17 bis): cada negocio de clases arma sus
 * planes (1, 2 o 3 veces por semana, con su precio). El precio es
 * informativo: no se cobra nada online. En la página pública, el alumno
 * elige el plan y sus días, y el pedido entra "para confirmar".
 */
import { useState } from 'react';
import { Plus, Trash2 } from '@/components/iconos';
import type { PlanFijo } from '@/lib/crm-api';
import { leerNumero, monto, numeroParaEditar } from '@/lib/formato';
import { vecesTexto } from '@/lib/fijas';
import { Eleccion } from '@/components/halyon/eleccion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';

type Borrador = { id?: string; nombre: string; veces: number; precio: string; detalle: string; activo: boolean };

/** El precio escrito, como número (0 si no hay o no se entiende). */
const precioDe = (t: string) => {
  const n = leerNumero(t);
  return n && Number.isFinite(n) && n > 0 ? n : 0;
};

const aBorrador = (p: PlanFijo): Borrador => ({ id: p.id, nombre: p.nombre, veces: p.veces, precio: p.precio ? numeroParaEditar(p.precio) : '', detalle: p.detalle ?? '', activo: p.activo !== false });

/** Los planes para guardar (sin los que quedaron sin nombre). */
export function planesParaGuardar(lista: Borrador[]): PlanFijo[] {
  return lista
    .filter((p) => p.nombre.trim())
    .map((p) => ({ ...(p.id ? { id: p.id } : {}), nombre: p.nombre.trim(), veces: p.veces, precio: precioDe(p.precio) || null, detalle: p.detalle.trim() || null, activo: p.activo }));
}

export function PlanesFijos({ planes, onGuardar }: { planes: PlanFijo[]; onGuardar: (p: PlanFijo[]) => Promise<void> }) {
  const [lista, setLista] = useState<Borrador[]>(() => planes.map(aBorrador));
  const [guardando, setGuardando] = useState(false);
  const cambio = JSON.stringify(planesParaGuardar(lista)) !== JSON.stringify(planesParaGuardar(planes.map(aBorrador)));
  const set = (i: number, c: Partial<Borrador>) => setLista((l) => l.map((p, j) => (j === i ? { ...p, ...c } : p)));

  return (
    <div className="flex flex-col gap-3" data-planes>
      {lista.length === 0 && <p className="text-2sm text-ink-soft">Todavía no hay planes. Por ejemplo: "2 veces por semana" a $ 32.000 por mes.</p>}
      {lista.map((p, i) => (
        <div key={p.id ?? `nuevo-${i}`} className="grid gap-2 rounded-md bg-paper-2 p-3 sm:grid-cols-[1fr_170px_140px_auto] sm:items-center" data-plan-editar={i}>
          <Input value={p.nombre} maxLength={60} onChange={(e) => set(i, { nombre: e.target.value })} placeholder="Nombre del plan" aria-label="Nombre del plan" className="bg-sheet" />
          <Eleccion
            valor={String(p.veces)}
            onCambio={(v) => v && set(i, { veces: Number(v), ...(p.nombre.trim() === '' || p.nombre === vecesTexto(p.veces) ? { nombre: vecesTexto(Number(v)) } : {}) })}
            etiqueta="Veces por semana"
            opciones={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ valor: String(n), nombre: vecesTexto(n) }))}
          />
          <Input value={p.precio} inputMode="decimal" onChange={(e) => set(i, { precio: e.target.value })} placeholder="Precio (opcional)" aria-label="Precio" className="bg-sheet" />
          <div className="flex items-center gap-2">
            <Switch checked={p.activo} onCheckedChange={(v) => set(i, { activo: v })} aria-label={`${p.nombre || 'Plan'} a la vista en la página`} />
            <Button type="button" size="icon" variant="ghost" onClick={() => setLista((l) => l.filter((_, j) => j !== i))} aria-label={`Sacar ${p.nombre || 'el plan'}`}>
              <Trash2 />
            </Button>
          </div>
          <Input value={p.detalle} maxLength={80} onChange={(e) => set(i, { detalle: e.target.value })} placeholder="Detalle (opcional): Por mes, se paga en el estudio" aria-label="Detalle del plan" className="bg-sheet sm:col-span-4" />
          {precioDe(p.precio) > 0 && <p className="text-2xs text-ink-soft sm:col-span-4">En la página: {vecesTexto(p.veces)} · {monto(precioDe(p.precio))}{p.detalle.trim() ? ` · ${p.detalle.trim()}` : ''}</p>}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() =>
            setLista((l) => {
              // El primero, 2 veces por semana; los siguientes, una vez más que el último
              const veces = l.length ? Math.min(7, l[l.length - 1].veces + 1) : 2;
              return [...l, { nombre: vecesTexto(veces), veces, precio: '', detalle: '', activo: true }];
            })
          } data-agregar-plan>
          <Plus /> Agregar un plan
        </Button>
        {cambio && (
          <Button
            type="button"
            size="sm"
            disabled={guardando}
            onClick={async () => {
              setGuardando(true);
              try {
                await onGuardar(planesParaGuardar(lista));
              } finally {
                setGuardando(false);
              }
            }}
            data-guardar-planes
          >
            Guardar los planes
          </Button>
        )}
      </div>
      <p className="text-2xs text-ink-soft">El precio es informativo: no se cobra nada online. Los planes apagados no se ven en la página, pero los alumnos que ya lo tienen lo siguen teniendo.</p>
    </div>
  );
}
