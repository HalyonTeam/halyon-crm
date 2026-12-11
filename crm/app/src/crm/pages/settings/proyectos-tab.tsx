/**
 * Etapas de los proyectos (o de las propiedades en la inmobiliaria).
 * CV-88 (06/10): igual que el embudo: el camino a la vista, la lista que se
 * ordena arrastrando y cada etapa que se abre para el detalle. Se guarda solo.
 */
import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from '@/components/iconos';
import { toast } from 'sonner';
import { invalidateWorkspaceCache, useWorkspace } from '@/crm/hooks/use-workspace';
import { etapasProyectoDe } from '@/crm/lib/proyectos';
import { esInmobiliaria, useTextos } from '@/crm/lib/rubro';
import { projectsApi, type EtapaProyecto } from '@/lib/crm-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmentado } from '@/components/halyon/pestanas';
import { EstadoGuardadoAviso, useGuardado } from '@/components/halyon/estado-guardado';
import {
  CaminoEtapas,
  CampoDetalle,
  ListaEtapas,
  TextoEnLinea,
  useGuardadoDiferido,
} from '@/components/halyon/etapas';

const paraGuardar = (xs: EtapaProyecto[]) => xs.map((e) => ({ ...e, id: e.id.startsWith('nueva-') ? undefined : e.id }));

export function ProjectsTab() {
  const textos = useTextos();
  const { workspace, role } = useWorkspace();
  const gestion = role === 'owner' || role === 'admin';
  const inmo = esInmobiliaria(workspace);
  const [etapas, setEtapas] = useState<EtapaProyecto[]>(etapasProyectoDe(workspace));
  const [abierta, setAbierta] = useState<string | null>(null);
  const [guardado, guardar] = useGuardado();
  const tocado = useRef(false);
  const nuevaRef = useRef<string | null>(null);
  const etapasRef = useRef(etapas);
  etapasRef.current = etapas;

  useEffect(() => {
    if (!tocado.current) setEtapas(etapasProyectoDe(workspace));
  }, [workspace]);

  const nombreTipo = (t: EtapaProyecto['tipo']) => (t === 'terminada' ? (inmo ? 'Cerrada' : 'Terminado') : inmo ? 'En cartera' : 'En curso');
  const sinFinal = !etapas.some((e) => e.tipo === 'terminada');
  const sinActiva = !etapas.some((e) => e.tipo === 'activa');

  async function enviar(lista: EtapaProyecto[]) {
    // Faltan datos o falta una de cada tipo: espera (el aviso de abajo lo dice)
    if (lista.some((e) => !e.nombre.trim()) || !lista.some((e) => e.tipo === 'terminada') || !lista.some((e) => e.tipo === 'activa')) return;
    const r = await guardar('etapas', () => projectsApi.guardarEtapas(paraGuardar(lista)));
    if (!r) return;
    setEtapas((ahora) =>
      ahora.map((e, i) => (e.id.startsWith('nueva-') && lista[i]?.id === e.id && r.etapas[i] ? { ...e, id: r.etapas[i]!.id } : e)),
    );
    setAbierta((a) => {
      const i = lista.findIndex((e) => e.id === a);
      return i >= 0 && a?.startsWith('nueva-') ? (r.etapas[i]?.id ?? a) : a;
    });
    invalidateWorkspaceCache();
  }
  const diferido = useGuardadoDiferido(() => void enviar(etapasRef.current));

  function actualizar(xs: EtapaProyecto[], ya = false) {
    tocado.current = true;
    setEtapas(xs);
    etapasRef.current = xs;
    if (ya) diferido.ahora();
    else diferido.programar();
  }
  const cambiar = (id: string, c: Partial<EtapaProyecto>, ya = false) =>
    actualizar(etapas.map((e) => (e.id === id ? { ...e, ...c } : e)), ya);

  async function sacar(e: EtapaProyecto) {
    const antes = etapas;
    const despues = etapas.filter((x) => x.id !== e.id);
    tocado.current = true;
    setEtapas(despues);
    etapasRef.current = despues;
    setAbierta(null);
    try {
      await projectsApi.guardarEtapas(paraGuardar(despues));
      invalidateWorkspaceCache();
      toast(`Sacaste la etapa "${e.nombre}"`, {
        action: { label: 'Deshacer', onClick: () => actualizar(antes, true) },
      });
    } catch (err) {
      setEtapas(antes);
      etapasRef.current = antes;
      toast.error((err as Error).message);
    }
  }

  function agregar() {
    const id = `nueva-${Date.now()}`;
    nuevaRef.current = id;
    const nueva: EtapaProyecto = { id, nombre: 'Nueva etapa', tipo: 'activa' };
    // Antes de la primera de "terminado", que suele ir al final
    const fin = etapas.findIndex((e) => e.tipo === 'terminada');
    actualizar(fin >= 0 ? [...etapas.slice(0, fin), nueva, ...etapas.slice(fin)] : [...etapas, nueva]);
    setAbierta(id);
  }

  useEffect(() => {
    if (!nuevaRef.current) return;
    const campo = document.querySelector<HTMLInputElement>(`[data-etapa="${nuevaRef.current}"] input[data-nombre-etapa]`);
    if (campo) {
      campo.focus();
      campo.select();
      nuevaRef.current = null;
    }
  });

  return (
    <div className="flex max-w-3xl flex-col gap-8" data-config-proyectos>
      <CaminoEtapas
        etiqueta={`El camino de cada ${textos.proyecto}`}
        pasos={etapas.filter((e) => e.tipo === 'activa')}
        activo={abierta}
        onElegir={(id) => setAbierta((a) => (a === id ? null : id))}
        // La primera de cierre es el final feliz (entregado, vendida); las otras (pausada…), en gris
        finales={etapas.filter((e) => e.tipo === 'terminada').map((e, i) => ({ id: e.id, nombre: e.nombre, tono: i === 0 ? ('verde' as const) : ('neutro' as const) }))}
      />

      <section className="flex flex-col gap-3">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Etapas</h2>
            <p className="text-2sm text-ink-soft">
              {inmo
                ? 'De la captación a la venta o el alquiler. El dueño las ve en su link.'
                : `De la primera charla a la entrega. El cliente las ve en el link de su ${textos.proyecto}.`}
            </p>
          </div>
          <EstadoGuardadoAviso estado={guardado} />
        </div>

        <ListaEtapas
          etiqueta="Etapas"
          items={etapas}
          editable={gestion}
          abierta={abierta}
          onAbrir={setAbierta}
          onOrdenar={(xs) => actualizar(xs, true)}
          fila={(e) => (
            <div className="flex min-w-0 items-center gap-3">
              <div className="min-w-0 flex-1">
                <TextoEnLinea
                  grande
                  data-nombre-etapa=""
                  valor={e.nombre}
                  onCambio={(v) => cambiar(e.id, { nombre: v })}
                  etiqueta={`Nombre de la etapa ${e.nombre}`}
                  placeholder="Nombre de la etapa"
                  disabled={!gestion}
                  maxLength={40}
                />
                <p className={e.ayuda ? 'px-2 text-2xs text-pretty text-ink-soft sm:truncate' : 'px-2 text-2xs text-pretty text-ink-faint sm:truncate'}>
                  {e.ayuda || 'Sin explicar qué pasa en esta etapa'}
                </p>
              </div>
              {e.tipo === 'terminada' && (
                <span className="flex shrink-0 items-center gap-1.5 text-2xs text-ink-soft">
                  <span aria-hidden className={e.id === etapas.find((x) => x.tipo === 'terminada')?.id ? 'size-2 rounded-full bg-verde' : 'size-2 rounded-full bg-ink-faint'} />
                  {nombreTipo('terminada')}
                </span>
              )}
            </div>
          )}
          detalle={(e) => (
            <div className="flex flex-col gap-4">
              <CampoDetalle titulo="Qué pasa en esta etapa" ayuda={inmo ? 'El dueño lo ve en su link.' : 'El cliente lo ve en su link.'}>
                <Input
                  value={e.ayuda ?? ''}
                  disabled={!gestion}
                  onChange={(ev) => cambiar(e.id, { ayuda: ev.target.value })}
                  placeholder={inmo ? 'Ej: fotos, tasación y papeles' : 'Ej: armando el diseño'}
                  maxLength={120}
                />
              </CampoDetalle>
              <CampoDetalle titulo="Qué marca" ayuda={inmo ? '"Cerrada" es vendida o alquilada: sale de la cartera.' : '"Terminado" marca que se entregó.'}>
                <Segmentado
                  etiqueta={`Qué marca la etapa ${e.nombre}`}
                  actual={e.tipo}
                  onCambio={(v) => gestion && cambiar(e.id, { tipo: v }, true)}
                  opciones={[
                    { id: 'activa', nombre: nombreTipo('activa') },
                    { id: 'terminada', nombre: nombreTipo('terminada') },
                  ]}
                />
              </CampoDetalle>
              {gestion && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="-ml-2 self-start text-ink-soft hover:text-rojo"
                  disabled={etapas.length <= 2}
                  onClick={() => sacar(e)}
                >
                  <Trash2 /> Sacar esta etapa
                </Button>
              )}
            </div>
          )}
          pie={
            gestion ? (
              <button
                type="button"
                onClick={agregar}
                className="flex h-11 w-full items-center gap-2 px-4 text-2sm font-medium text-ink-soft transition-colors hover:bg-paper/60 hover:text-ink sm:px-5"
              >
                <Plus className="size-4" /> Agregar etapa
              </button>
            ) : undefined
          }
        />
        {(sinFinal || sinActiva) && (
          <p role="alert" className="text-2sm text-rojo">
            {sinFinal
              ? `Falta una etapa que marque "${nombreTipo('terminada')}". Hasta que la haya, los cambios no se guardan.`
              : `Falta una etapa "${nombreTipo('activa')}". Hasta que la haya, los cambios no se guardan.`}
          </p>
        )}
      </section>
    </div>
  );
}
