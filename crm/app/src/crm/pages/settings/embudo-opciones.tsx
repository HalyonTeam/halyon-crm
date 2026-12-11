/**
 * Opciones del embudo dentro de Embudo (V5, Bloque 11, cierra FB-G11):
 * qué puede necesitar cada oportunidad (las opciones de "Necesita") y los
 * datos extra que se cargan en cada una (zona, presupuesto, ambientes…).
 * El agente y Pipo también los usan para calificar y completar solo.
 *
 * CV-88 (06/10): una lista simple por bloque, un renglón por opción, sin
 * cajas dobles; se guarda solo.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Plus, X } from '@/components/iconos';
import { invalidateWorkspaceCache, useWorkspace } from '@/crm/hooks/use-workspace';
import { useTextos } from '@/crm/lib/rubro';
import { embudoApi, type CampoDef, type NecesidadDef } from '@/lib/crm-api';
import { EstadoGuardadoAviso, useGuardado } from '@/components/halyon/estado-guardado';
import { TextoEnLinea, useGuardadoDiferido } from '@/components/halyon/etapas';

function Bloque({ titulo, ayuda, aviso, children }: { titulo: string; ayuda: string; aviso?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{titulo}</h2>
          <p className="max-w-prose text-2sm text-ink-soft">{ayuda}</p>
        </div>
        {aviso}
      </div>
      <div className="overflow-hidden rounded-xl border border-line-soft bg-sheet">{children}</div>
    </section>
  );
}

function Agregar({ onClick, children, ...resto }: { onClick: () => void; children: ReactNode } & Record<`data-${string}`, string>) {
  return (
    <button
      type="button"
      onClick={onClick}
      {...resto}
      className="flex h-11 w-full items-center gap-2 border-t border-line-soft px-4 text-2sm font-medium text-ink-soft transition-colors first:border-t-0 hover:bg-paper/60 hover:text-ink sm:px-5"
    >
      <Plus className="size-4" /> {children}
    </button>
  );
}

function Sacar({ etiqueta, onClick }: { etiqueta: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={etiqueta}
      className="flex size-8 shrink-0 items-center justify-center rounded-md text-ink-faint transition-[opacity,color,background-color] hover:bg-paper-2 hover:text-rojo sm:opacity-0 sm:group-hover/op:opacity-100 sm:focus-visible:opacity-100"
    >
      <X className="size-4" />
    </button>
  );
}

export function EmbudoOpciones() {
  const { workspace, role } = useWorkspace();
  const t = useTextos();
  const gestion = role === 'owner' || role === 'admin';
  const [necesidades, setNecesidades] = useState<NecesidadDef[]>(workspace?.embudo?.necesidades ?? []);
  const [campos, setCampos] = useState<CampoDef[]>(workspace?.embudo?.campos ?? []);
  const [guardado, guardar] = useGuardado();
  const tocado = useRef(false);
  const actual = useRef({ necesidades, campos });
  actual.current = { necesidades, campos };
  const enfocar = useRef<string | null>(null);

  useEffect(() => {
    if (!tocado.current) {
      setNecesidades(workspace?.embudo?.necesidades ?? []);
      setCampos(workspace?.embudo?.campos ?? []);
    }
  }, [workspace]);

  async function enviar() {
    const { necesidades: n, campos: c } = actual.current;
    const r = await guardar('opciones', () =>
      embudoApi.guardarOpciones({
        necesidades: n.filter((x) => x.nombre.trim()).map((x) => ({ id: x.id.startsWith('nueva-') ? undefined : x.id, nombre: x.nombre.trim(), titulo: x.titulo?.trim() || undefined })),
        campos: c.filter((x) => x.nombre.trim()).map((x) => ({ id: x.id.startsWith('nuevo-') ? undefined : x.id, nombre: x.nombre.trim(), tipo: x.tipo })),
      }),
    );
    if (r !== undefined) invalidateWorkspaceCache();
  }
  const diferido = useGuardadoDiferido(() => void enviar());
  function tocar() {
    tocado.current = true;
    diferido.programar();
  }

  // Lo recién agregado queda listo para escribir
  useEffect(() => {
    if (!enfocar.current) return;
    document.querySelector<HTMLInputElement>(`[data-opcion="${enfocar.current}"] input`)?.focus();
    enfocar.current = null;
  });

  return (
    <div className="flex max-w-3xl flex-col gap-8" data-embudo-opciones>
      <Bloque
        titulo={`Qué puede necesitar cada ${t.oportunidad}`}
        ayuda='Las opciones de "Necesita" en la ficha. El agente las usa para calificar y los reportes, para agrupar.'
        aviso={<EstadoGuardadoAviso estado={guardado} />}
      >
        {necesidades.length > 0 && (
          <div className="hidden grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_2rem] gap-2 border-b border-line-soft px-4 pt-3 pb-2 text-2xs font-medium text-ink-faint sm:grid sm:px-5">
            <span className="px-2">Opción</span>
            <span className="px-2">Título de la {t.oportunidad} (opcional)</span>
          </div>
        )}
        <ul className="divide-y divide-line-soft">
          {necesidades.map((n, i) => (
            <li key={n.id} data-opcion={n.id} className="group/op grid grid-cols-[minmax(0,1fr)_2rem] items-center gap-x-2 px-2 py-1.5 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_2rem] sm:px-3">
              <TextoEnLinea
                grande
                valor={n.nombre}
                disabled={!gestion}
                onCambio={(v) => { setNecesidades((xs) => xs.map((x, j) => (j === i ? { ...x, nombre: v } : x))); tocar(); }}
                etiqueta="Nombre de la opción"
                placeholder="Ej: Alquilar"
                maxLength={40}
              />
              <TextoEnLinea
                className="col-start-1 row-start-2 text-ink-soft sm:col-start-auto sm:row-start-auto"
                valor={n.titulo ?? ''}
                disabled={!gestion}
                onCambio={(v) => { setNecesidades((xs) => xs.map((x, j) => (j === i ? { ...x, titulo: v } : x))); tocar(); }}
                etiqueta="Título"
                placeholder={`Ej: Busca alquilar`}
                maxLength={60}
              />
              {gestion && (
                <span className="col-start-2 row-span-2 row-start-1 sm:col-start-auto sm:row-span-1 sm:row-start-auto">
                  <Sacar etiqueta={`Sacar ${n.nombre || 'la opción'}`} onClick={() => { const xs = necesidades.filter((_, j) => j !== i); setNecesidades(xs); actual.current = { necesidades: xs, campos }; tocado.current = true; diferido.ahora(); }} />
                </span>
              )}
            </li>
          ))}
        </ul>
        {gestion && (
          <Agregar
            data-agregar-necesidad=""
            onClick={() => {
              const id = `nueva-${Date.now()}`;
              enfocar.current = id;
              tocado.current = true;
              setNecesidades((xs) => [...xs, { id, nombre: '', titulo: '' }]);
            }}
          >
            Agregar una opción
          </Agregar>
        )}
      </Bloque>

      <Bloque
        titulo="Datos que se cargan en cada una"
        ayuda="Campos extra de la ficha, como zona, presupuesto o ambientes. Pipo los completa solo cuando el cliente los dice en la charla."
      >
        <ul className="divide-y divide-line-soft">
          {campos.map((c, i) => (
            <li key={c.id} data-opcion={c.id} className="group/op flex items-center gap-2 px-2 py-1.5 sm:px-3">
              <div className="min-w-0 flex-1">
                <TextoEnLinea
                  grande
                  valor={c.nombre}
                  disabled={!gestion}
                  onCambio={(v) => { setCampos((xs) => xs.map((x, j) => (j === i ? { ...x, nombre: v } : x))); tocar(); }}
                  etiqueta="Nombre del dato"
                  placeholder="Ej: Presupuesto"
                  maxLength={40}
                />
              </div>
              <span className="shrink-0 text-2xs text-ink-faint">{c.tipo === 'dominio' ? 'Sí, no o no sabe' : 'Texto'}</span>
              {gestion ? (
                <Sacar etiqueta={`Sacar ${c.nombre || 'el dato'}`} onClick={() => { const xs = campos.filter((_, j) => j !== i); setCampos(xs); actual.current = { necesidades, campos: xs }; tocado.current = true; diferido.ahora(); }} />
              ) : (
                <span className="w-8 shrink-0" />
              )}
            </li>
          ))}
        </ul>
        {gestion && (
          <Agregar
            data-agregar-campo=""
            onClick={() => {
              const id = `nuevo-${Date.now()}`;
              enfocar.current = id;
              tocado.current = true;
              setCampos((xs) => [...xs, { id, nombre: '', tipo: 'texto' }]);
            }}
          >
            Agregar un dato
          </Agregar>
        )}
      </Bloque>
    </div>
  );
}
