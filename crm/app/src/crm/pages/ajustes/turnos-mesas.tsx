/**
 * Las mesas del salón (T2, Bloque 12): nombre, para cuántas personas y en
 * qué zona está (salón, vereda, patio…). Con eso el CRM sabe qué mesa darle
 * a cada reserva. Solo dueños y administradores.
 */
import { useEffect, useMemo, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { Pencil, Plus, Trash2, Users } from '@/components/iconos';
import { toast } from 'sonner';
import { salonApi, type Mesa } from '@/lib/crm-api';
import { diaISO } from '@/crm/pages/turnos/util';
import { plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { pastilla } from './estilos';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';

const CAPACIDADES = [1, 2, 3, 4, 5, 6, 8, 10, 12];
const ZONAS_SUGERIDAS = ['Salón', 'Vereda', 'Patio', 'Barra', 'Terraza'];

function MesaDialog({ mesa, zonas, open, onOpenChange, onGuardada }: { mesa: Mesa | null; zonas: string[]; open: boolean; onOpenChange: (v: boolean) => void; onGuardada: () => void }) {
  const [nombre, setNombre] = useState('');
  const [capacidad, setCapacidad] = useState(4);
  const [zona, setZona] = useState('Salón');
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNombre(mesa?.nombre ?? '');
    setCapacidad(mesa?.capacidad ?? 4);
    setZona(mesa?.zona ?? zonas[0] ?? 'Salón');
    setNota(mesa?.nota ?? '');
  }, [open, mesa, zonas]);

  const opcionesZona = useMemo(() => [...new Set([...zonas, ...ZONAS_SUGERIDAS])], [zonas]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!nombre.trim() || !zona.trim()) return;
    setGuardando(true);
    try {
      const datos = { nombre: nombre.trim(), capacidad, zona: zona.trim(), nota: nota.trim() || null };
      if (mesa) await salonApi.cambiarMesa(mesa.id, datos);
      else await salonApi.nuevaMesa(datos);
      toast.success(mesa ? 'Mesa guardada' : 'Mesa agregada');
      onGuardada();
      onOpenChange(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={guardar} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle className="text-lg">{mesa ? 'Editar mesa' : 'Mesa nueva'}</DialogTitle>
            <DialogDescription className="text-2sm text-ink-soft">Con la cantidad de personas, el CRM le da a cada reserva la mesa más justa.</DialogDescription>
          </DialogHeader>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Nombre o número</span>
            <Input autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Mesa 4, Ventana, Barra 2" data-mesa-nombre required />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Para cuántas personas</span>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Para cuántas personas">
              {CAPACIDADES.map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={capacidad === n}
                  data-capacidad={n}
                  onClick={() => setCapacidad(n)}
                  className={pastilla(capacidad === n, 'min-w-10 tabular-nums')}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Dónde está</span>
            <div className="flex flex-wrap gap-1.5">
              {opcionesZona.map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZona(z)}
                  className={pastilla(zona === z)}
                >
                  {z}
                </button>
              ))}
            </div>
            <Input value={zona} onChange={(e) => setZona(e.target.value)} placeholder="O escribí otra zona" aria-label="Zona" maxLength={40} />
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">
              Nota <span className="font-normal text-ink-soft">(opcional)</span>
            </span>
            <Input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej: al lado de la ventana, con enchufe" maxLength={200} />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || !nombre.trim()}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Las mesas agrupadas por zona, con alta, edición y baja. */
export function Mesas({ onCantidad }: { onCantidad?: (n: number) => void }) {
  const [mesas, setMesas] = useState<Mesa[] | null>(null);
  const [zonas, setZonas] = useState<string[]>([]);
  const [editar, setEditar] = useState<Mesa | null | 'nueva'>(null);

  async function cargar() {
    try {
      const s = await salonApi.ver(diaISO(new Date()));
      setMesas(s.mesas);
      setZonas(s.zonas);
      onCantidad?.(s.mesas.length);
    } catch (e) {
      toast.error((e as Error).message);
      setMesas((x) => x ?? []);
    }
  }
  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!mesas) return <Skeleton className="h-32 w-full rounded-xl" />;
  const lugares = mesas.filter((m) => m.activa).reduce((s, m) => s + m.capacidad, 0);

  return (
    <div className="flex flex-col gap-4" data-mesas>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-2sm text-ink-soft">
          {mesas.length ? `${plural(mesas.filter((m) => m.activa).length, 'mesa', 'mesas')} · ${plural(lugares, 'lugar', 'lugares')}` : 'Todavía no cargaste mesas.'}
        </p>
        <Button size="sm" onClick={() => setEditar('nueva')} data-nueva-mesa>
          <Plus /> Mesa
        </Button>
      </div>
      {zonas.map((z) => (
        <div key={z} className="flex flex-col gap-1.5">
          <h3 className="text-2xs font-medium tracking-wide text-ink-soft uppercase">{z}</h3>
          <ul className="flex flex-col divide-y divide-line-soft border-y border-line-soft">
            {mesas
              .filter((m) => m.zona === z)
              .map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-2.5">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className={cn('truncate text-sm font-medium', !m.activa && 'text-ink-soft line-through')}>{m.nombre}</span>
                    <span className="flex items-center gap-1 text-2xs text-ink-soft">
                      <Users className="size-3" /> {plural(m.capacidad, 'persona', 'personas')}
                      {m.nota ? ` · ${m.nota}` : ''}
                    </span>
                  </div>
                  <Switch
                    checked={m.activa}
                    onCheckedChange={async (v) => {
                      await salonApi.cambiarMesa(m.id, { activa: v }).catch((e) => toast.error((e as Error).message));
                      cargar();
                    }}
                    aria-label={`${m.nombre} se puede reservar`}
                  />
                  <Button size="icon" variant="ghost" onClick={() => setEditar(m)} aria-label={`Editar ${m.nombre}`}>
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={async () => {
                      if (!await preguntar(`¿Borrar "${m.nombre}"?`)) return;
                      try {
                        await salonApi.borrarMesa(m.id);
                        toast.success('Mesa borrada');
                      } catch (e) {
                        toast.error((e as Error).message);
                      }
                      cargar();
                    }}
                    aria-label={`Borrar ${m.nombre}`}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
          </ul>
        </div>
      ))}
      <MesaDialog mesa={editar === 'nueva' ? null : editar} zonas={zonas} open={editar !== null} onOpenChange={(v) => !v && setEditar(null)} onGuardada={cargar} />
    </div>
  );
}
