/**
 * Etapas del embudo (CV-88, 06/10): el camino a la vista arriba, la lista que
 * se ordena arrastrando y cada etapa que se abre para el detalle (cuándo pasa
 * a la siguiente y cuándo se enfría). Se guarda solo.
 */
import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from '@/components/iconos';
import { toast } from 'sonner';
import { invalidateWorkspaceCache, useWorkspace } from '@/crm/hooks/use-workspace';
import { etapasDe, type Etapa } from '@/crm/lib/embudo';
import { esInmobiliaria, useTextos } from '@/crm/lib/rubro';
import { embudoApi } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EstadoGuardadoAviso, useGuardado } from '@/components/halyon/estado-guardado';
import {
  CaminoEtapas,
  CampoDetalle,
  ListaEtapas,
  TextoEnLinea,
  useGuardadoDiferido,
} from '@/components/halyon/etapas';

const paraGuardar = (xs: Etapa[]) => xs.map((e) => ({ ...e, id: e.id.startsWith('nueva-') ? undefined : e.id }));

export function EmbudoTab() {
  const { workspace, role } = useWorkspace();
  const textos = useTextos();
  const gestion = role === 'owner' || role === 'admin';
  const [etapas, setEtapas] = useState<Etapa[]>(etapasDe(workspace));
  const [abierta, setAbierta] = useState<string | null>(null);
  const [guardado, guardar] = useGuardado();
  // Una vez que se toca, manda lo de la pantalla (no se pisa con lo que vuelve del servidor)
  const tocado = useRef(false);
  const nuevaRef = useRef<string | null>(null);

  useEffect(() => {
    if (!tocado.current) {
      const xs = etapasDe(workspace);
      setEtapas(xs);
    }
  }, [workspace]);

  const abiertas = etapas.filter((e) => e.tipo === 'abierta');
  const cierre = etapas.filter((e) => e.tipo !== 'abierta');
  const ganada = cierre.find((e) => e.tipo === 'ganada');
  const perdida = cierre.find((e) => e.tipo === 'perdida');

  /** Manda la lista al servidor; a las nuevas les pone el id que devuelve. */
  async function enviar(lista: Etapa[]) {
    // Falta un nombre o los días (los está escribiendo): espera
    if (lista.some((e) => !e.nombre.trim() || (e.tipo === 'abierta' && e.diasFrio === undefined))) return;
    const r = await guardar('etapas', () => embudoApi.guardarEtapas(paraGuardar(lista)));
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
  const etapasRef = useRef(etapas);
  etapasRef.current = etapas;
  const diferido = useGuardadoDiferido(() => void enviar(etapasRef.current));

  function actualizar(xs: Etapa[], ya = false) {
    tocado.current = true;
    setEtapas(xs);
    etapasRef.current = xs;
    if (ya) diferido.ahora();
    else diferido.programar();
  }
  const cambiar = (id: string, c: Partial<Etapa>, ya = false) => actualizar(etapas.map((e) => (e.id === id ? { ...e, ...c } : e)), ya);

  async function sacar(e: Etapa) {
    const antes = etapas;
    const despues = etapas.filter((x) => x.id !== e.id);
    tocado.current = true;
    setEtapas(despues);
    etapasRef.current = despues;
    setAbierta(null);
    try {
      await embudoApi.guardarEtapas(paraGuardar(despues));
      invalidateWorkspaceCache();
      toast(`Sacaste la etapa "${e.nombre}"`, {
        action: { label: 'Deshacer', onClick: () => actualizar(antes, true) },
      });
    } catch (err) {
      // Por ejemplo: tiene oportunidades adentro. Vuelve a como estaba.
      setEtapas(antes);
      etapasRef.current = antes;
      toast.error((err as Error).message);
    }
  }

  function agregar() {
    const id = `nueva-${Date.now()}`;
    nuevaRef.current = id;
    const nueva: Etapa = { id, nombre: 'Nueva etapa', tipo: 'abierta', diasFrio: 5 };
    actualizar([...abiertas, nueva, ...cierre]);
    setAbierta(id);
  }

  // La etapa recién agregada arranca con el nombre elegido, listo para escribir encima
  useEffect(() => {
    if (!nuevaRef.current) return;
    const campo = document.querySelector<HTMLInputElement>(`[data-etapa="${nuevaRef.current}"] input[data-nombre-etapa]`);
    if (campo) {
      campo.focus();
      campo.select();
      nuevaRef.current = null;
    }
  });

  const inmo = esInmobiliaria(workspace);

  return (
    <div className="flex max-w-3xl flex-col gap-8" data-config-embudo>
      <CaminoEtapas
        etiqueta={`El camino de cada ${textos.oportunidad}`}
        pasos={abiertas}
        activo={abierta}
        onElegir={(id) => setAbierta((a) => (a === id ? null : id))}
        finales={[
          ...(ganada ? [{ id: ganada.id, nombre: ganada.nombre, tono: 'verde' as const }] : []),
          ...(perdida ? [{ id: perdida.id, nombre: perdida.nombre, tono: 'rojo' as const }] : []),
        ]}
      />

      <section className="flex flex-col gap-3">
        <div className="flex items-end justify-between gap-3">
          <div>
            {/* I2: en la inmobiliaria son "las consultas", no "el embudo" */}
            <h2 className="text-lg font-semibold">{inmo ? `Etapas de las ${textos.oportunidades.toLowerCase()}` : 'Etapas'}</h2>
            <p className="text-2sm text-ink-soft">
              {gestion ? 'Arrastralas para cambiar el orden. Tocá una para ver cuándo pasa a la siguiente.' : 'Solo dueños y administradores las cambian.'}
            </p>
          </div>
          <EstadoGuardadoAviso estado={guardado} />
        </div>

        <ListaEtapas
          etiqueta="Etapas"
          items={abiertas}
          editable={gestion}
          abierta={abierta}
          onAbrir={setAbierta}
          onOrdenar={(xs) => actualizar([...xs, ...cierre], true)}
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
                <p className={cn('px-2 text-2xs text-pretty sm:truncate', e.terminadoCuando ? 'text-ink-soft' : 'text-ink-faint')}>
                  {e.terminadoCuando ? `Pasa cuando: ${e.terminadoCuando.charAt(0).toLowerCase()}${e.terminadoCuando.slice(1)}` : 'Sin definir cuándo pasa a la siguiente'}
                </p>
              </div>
              <span className="hidden shrink-0 text-2xs text-ink-faint tabular-nums sm:inline">
                {(e.diasFrio ?? 5) === 1 ? 'Se enfría al día' : `Se enfría a los ${e.diasFrio ?? 5} días`}
              </span>
            </div>
          )}
          detalle={(e) => (
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
                <CampoDetalle titulo="Pasa a la siguiente cuando…" ayuda="Le sirve al equipo para saber cuándo moverla.">
                  <Input
                    value={e.terminadoCuando ?? ''}
                    disabled={!gestion}
                    onChange={(ev) => cambiar(e.id, { terminadoCuando: ev.target.value })}
                    placeholder="Ej: te respondió y sabés qué busca"
                    maxLength={120}
                  />
                </CampoDetalle>
                <CampoDetalle titulo="Se enfría a los" ayuda="Después aparece en Hoy para retomarla.">
                  <span className="flex items-center gap-2 text-2sm text-ink-soft">
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={90}
                      // Se puede borrar para escribir otro número; si queda vacío, al salir vuelve a 5
                      value={e.diasFrio ?? ''}
                      disabled={!gestion}
                      onChange={(ev) => {
                        const n = parseInt(ev.target.value, 10);
                        cambiar(e.id, { diasFrio: Number.isNaN(n) ? undefined : Math.min(90, Math.max(1, n)) });
                      }}
                      onBlur={() => e.diasFrio === undefined && cambiar(e.id, { diasFrio: 5 }, true)}
                      className="w-16 tabular-nums"
                    />
                    días
                  </span>
                </CampoDetalle>
              </div>
              {gestion && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="-ml-2 self-start text-ink-soft hover:text-rojo"
                  disabled={abiertas.length <= 1}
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
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-lg font-semibold">Cómo termina</h2>
          <p className="text-2sm text-ink-soft">Las dos salidas del camino. Podés cambiarles el nombre.</p>
        </div>
        <ul className="divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
          {cierre.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-2 pr-4 pl-4 sm:pr-5 sm:pl-5">
              <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', e.tipo === 'ganada' ? 'bg-verde' : 'bg-rojo-punto')} />
              <div className="min-w-0 flex-1">
                <TextoEnLinea
                  grande
                  valor={e.nombre}
                  onCambio={(v) => cambiar(e.id, { nombre: v })}
                  etiqueta={e.tipo === 'ganada' ? 'Nombre de la etapa ganada' : 'Nombre de la etapa descartada'}
                  disabled={!gestion}
                  maxLength={40}
                />
              </div>
              <span className="shrink-0 text-2xs text-ink-faint">{e.tipo === 'ganada' ? 'Cuando se concreta' : 'Cuando no avanza'}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
