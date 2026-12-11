/**
 * CV-166 (11/10): "Pipo, armá las oportunidades" con las charlas elegidas.
 * Pipo propone una por charla (qué necesita, la etapa y el próximo paso) y la
 * persona las revisa, las cambia o las saca antes de que entren al embudo.
 * Las charlas que ya tienen una oportunidad abierta se muestran sin tocar.
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Target } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { PIPO, PipoCara } from '@/components/halyon/pipo';
import { Eleccion } from '@/components/halyon/eleccion';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { etapasDe } from '@/crm/lib/embudo';
import { mayuscula, useTextos } from '@/crm/lib/rubro';
import { iaTodosApi, leadsApi, type PropuestaOportunidad } from '@/lib/crm-api';
import { plural } from '@/lib/formato';
import { cn } from '@/lib/utils';

type Fila = PropuestaOportunidad & { elegida: boolean };

const nombreDe = (p: PropuestaOportunidad) => p.contacto?.nombre || p.contacto?.empresa || p.contacto_ref;
const claveDe = (p: PropuestaOportunidad) => p.conversacion_id ?? p.comentario_id ?? '';

export function OportunidadesDeCharlas({ ids, comentarios = [], open, onOpenChange, onListo }: { ids: string[]; comentarios?: string[]; open: boolean; onOpenChange: (v: boolean) => void; onListo: () => void }) {
  const { workspace } = useWorkspace();
  const t = useTextos();
  const abiertas = etapasDe(workspace).filter((e) => e.tipo === 'abierta');
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);

  // Por contenido (las listas llegan nuevas en cada render)
  const claveIds = `${ids.join(',')}|${comentarios.join(',')}`;
  useEffect(() => {
    if (!open) return;
    setFilas(null);
    setError(null);
    iaTodosApi
      .oportunidadesDeCharlas(ids, comentarios)
      .then((ps) => setFilas(ps.map((p) => ({ ...p, elegida: !p.ya_tiene && p.crear !== false }))))
      .catch((e) => setError((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, claveIds]);

  const cambiar = (id: string, c: Partial<Fila>) => setFilas((fs) => (fs ?? []).map((f) => (claveDe(f) === id ? { ...f, ...c } : f)));
  const elegidas = (filas ?? []).filter((f) => f.elegida && !f.ya_tiene && f.titulo?.trim());

  async function crear() {
    setCreando(true);
    let hechas = 0;
    for (const f of elegidas) {
      try {
        await leadsApi.create({
          title: f.titulo!.trim(),
          stage: f.etapa,
          ...(f.proxima_accion?.trim() ? { proxima_accion: f.proxima_accion.trim() } : {}),
          ...(f.contacto ? { contact_id: f.contacto.id } : { contacto: { name: nombreDe(f), phone: f.canal === 'whatsapp' ? f.contacto_ref : null } }),
        });
        hechas++;
      } catch (e) {
        toast.error(`${nombreDe(f)}: ${(e as Error).message}`);
      }
    }
    setCreando(false);
    if (hechas) {
      toast.success(`Listo: ${plural(hechas, `${t.oportunidad} nueva`, `${t.oportunidades.toLowerCase()} nuevas`)} en el embudo.`);
      onListo();
      onOpenChange(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] gap-0 overflow-hidden p-0 sm:max-w-2xl" data-oportunidades-charlas>
        <header className="flex items-center gap-2 border-b border-line-soft px-5 py-3.5 pe-12">
          <span className="flex size-7 items-center justify-center rounded-lg bg-paper-2 text-ink-soft">
            <Target className="size-4" />
          </span>
          <DialogTitle className="text-base font-semibold">{mayuscula(t.oportunidades)} de {comentarios.length ? plural(comentarios.length, 'comentario', 'comentarios') : plural(ids.length, 'charla', 'charlas')}</DialogTitle>
          <DialogDescription className="sr-only">{PIPO} propone una por charla. Revisalas antes de crearlas.</DialogDescription>
        </header>

        <div className="flex max-h-[64dvh] flex-col gap-3 overflow-y-auto px-5 py-4">
          {error ? (
            <p role="alert" className="rounded-md bg-rojo-bg px-3 py-2 text-2sm text-rojo">{error}</p>
          ) : !filas ? (
            <p className="flex items-center gap-2 py-6 text-sm text-ink-soft" role="status">
              <PipoCara tamano="sm" className="animate-pulse" /> {PIPO} está leyendo las charlas…
            </p>
          ) : (
            <>
              <p className="text-2sm text-ink-soft">{PIPO} propone una por {comentarios.length ? 'comentario' : 'charla'}. Cambiá lo que quieras y destildá las que no van: nada entra al embudo hasta que confirmes.</p>
              {filas.map((f) => (
                <div key={claveDe(f)} className={cn('flex flex-col gap-2 rounded-xl border border-borde-suave p-3', (!f.elegida || f.ya_tiene) && 'bg-paper-2/60')}>
                  <label className="flex items-start gap-2.5">
                    <input type="checkbox" className="mt-1" checked={f.elegida} disabled={!!f.ya_tiene || !f.titulo} onChange={(e) => cambiar(claveDe(f), { elegida: e.target.checked })} aria-label={`Crear la ${t.oportunidad} de ${nombreDe(f)}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{nombreDe(f)}</span>
                      <span className="block text-2xs text-ink-soft">
                        {f.ya_tiene ? `Ya tiene una ${t.oportunidad} abierta: ${f.ya_tiene.titulo}` : f.motivo ?? ''}
                      </span>
                    </span>
                  </label>
                  {!f.ya_tiene && f.titulo && f.elegida && (
                    <div className="grid gap-2 ps-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,180px)]">
                      <input value={f.titulo} onChange={(e) => cambiar(claveDe(f), { titulo: e.target.value })} aria-label="Qué necesita" maxLength={200} className={CLASE_CAMPO} />
                      <Eleccion valor={f.etapa ?? abiertas[0]?.id} etiqueta="Etapa" opciones={abiertas.map((e) => ({ valor: e.id, nombre: e.nombre }))} onCambio={(v) => v && cambiar(claveDe(f), { etapa: v })} />
                      <input value={f.proxima_accion ?? ''} onChange={(e) => cambiar(claveDe(f), { proxima_accion: e.target.value })} placeholder="Próximo paso (opcional)" aria-label="Próximo paso" maxLength={200} className={cn(CLASE_CAMPO, 'sm:col-span-2')} />
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
        </div>

        <footer className="flex items-center gap-2 border-t border-line-soft px-5 py-3.5">
          <Button variant="ghost" onClick={() => onOpenChange(false)} className="ms-auto">
            Cancelar
          </Button>
          <Button disabled={!elegidas.length || creando} onClick={() => void crear()} data-crear-oportunidades>
            {creando ? 'Creando…' : elegidas.length ? `Crear ${plural(elegidas.length, t.oportunidad, t.oportunidades.toLowerCase())}` : 'Elegí al menos una'}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
