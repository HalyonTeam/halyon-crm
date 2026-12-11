/**
 * Fotos de una propiedad (EXP-08): se suben desde la compu o el celular, la
 * primera es la principal (la que se ve en la cartera) y se pueden borrar o
 * elegir otra como principal.
 */
import { useRef, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { ImagePlus, Loader2, Star, Trash2 } from '@/components/iconos';
import { toast } from 'sonner';
import { projectsApi, type ApiProject } from '@/lib/crm-api';
import { achicarFoto } from '@/lib/imagen';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

const TIPOS = 'image/jpeg,image/png,image/webp';

export function FotosPropiedad({
  p,
  soloLectura,
  onCambio,
}: {
  p: ApiProject;
  soloLectura: boolean;
  onCambio: (p: ApiProject) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState<{ va: number; de: number } | null>(
    null,
  );
  const [ocupada, setOcupada] = useState<string | null>(null);
  const fotos = p.fotos_urls ?? [];

  async function subir(archivos: FileList | null) {
    const lista = [...(archivos ?? [])].filter((a) => TIPOS.includes(a.type));
    if (!lista.length) return;
    let ultimo = p;
    // De a una: así se ve el avance y si una falla, las demás siguen
    for (const [i, a] of lista.entries()) {
      setSubiendo({ va: i + 1, de: lista.length });
      try {
        ultimo = await projectsApi.subirFoto(p.id, await achicarFoto(a));
        onCambio(ultimo);
      } catch (e) {
        toast.error(`${a.name}: ${(e as Error).message}`);
      }
    }
    setSubiendo(null);
    if (input.current) input.current.value = '';
  }

  async function principal(ruta: string) {
    const orden = [ruta, ...fotos.map((f) => f.ruta).filter((r) => r !== ruta)];
    setOcupada(ruta);
    try {
      onCambio(
        await projectsApi.update(p.id, {
          rubro_data: { ...(p.rubro_data ?? {}), fotos: orden },
        }),
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupada(null);
    }
  }

  async function borrar(ruta: string) {
    if (!await preguntar('¿Borrar esta foto?')) return;
    setOcupada(ruta);
    try {
      onCambio(await projectsApi.quitarFoto(p.id, ruta));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupada(null);
    }
  }

  return (
    <div className="flex flex-col gap-2.5">
      {fotos.length > 0 ? (
        <ul className="grid grid-cols-3 gap-2">
          {fotos.map((f, i) => (
            <li
              key={f.ruta}
              className={cn(
                'group relative aspect-[4/3] overflow-hidden rounded-lg border border-line-soft bg-paper-2',
                i === 0 && 'col-span-2 row-span-2',
              )}
            >
              <img
                src={f.url}
                alt={i === 0 ? 'Foto principal' : `Foto ${i + 1}`}
                className="size-full object-cover"
                loading="lazy"
              />
              {i === 0 && (
                <span className="absolute top-1.5 left-1.5 rounded-full bg-ink/75 px-2 py-0.5 text-2xs font-medium text-paper">
                  Principal
                </span>
              )}
              {!soloLectura && (
                <span className="absolute right-1.5 bottom-1.5 flex gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                  {i > 0 && (
                    <button
                      type="button"
                      onClick={() => principal(f.ruta)}
                      disabled={!!ocupada}
                      className="flex size-7 items-center justify-center rounded-full bg-sheet/90 text-ink shadow-sm hover:bg-sheet"
                      aria-label="Usar como principal"
                      title="Usar como principal"
                    >
                      <Star className="size-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => borrar(f.ruta)}
                    disabled={!!ocupada}
                    className="flex size-7 items-center justify-center rounded-full bg-sheet/90 text-rojo shadow-sm hover:bg-sheet"
                    aria-label="Borrar la foto"
                    title="Borrar"
                  >
                    {ocupada === f.ruta ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="size-3.5" />
                    )}
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-2sm text-ink-soft">
          Sin fotos todavía. La primera que subas es la que se ve en la cartera.
        </p>
      )}
      {!soloLectura && (
        <>
          <input
            ref={input}
            type="file"
            accept={TIPOS}
            multiple
            className="hidden"
            onChange={(e) => subir(e.target.files)}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="self-start"
            disabled={!!subiendo || fotos.length >= 15}
            onClick={() => input.current?.click()}
          >
            {subiendo ? (
              <>
                <Loader2 className="animate-spin" /> Subiendo {subiendo.va} de{' '}
                {subiendo.de}…
              </>
            ) : (
              <>
                <ImagePlus /> {fotos.length ? 'Agregar fotos' : 'Subir fotos'}
              </>
            )}
          </Button>
        </>
      )}
    </div>
  );
}
