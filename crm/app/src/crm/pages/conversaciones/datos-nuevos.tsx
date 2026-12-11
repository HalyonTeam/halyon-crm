/**
 * El CRM se completa solo (PR-4, Bloque 10): mientras una persona charla,
 * Pipo mira los mensajes nuevos del cliente y, si encuentra datos que no
 * están cargados (ciudad, rubro, presupuesto, qué necesita…), muestra
 * "Encontré información nueva". Nada se guarda sin tocar "Guardar", salvo
 * que la empresa haya prendido "guardar lo confiable".
 *
 * DN (Bloque 16): dato por dato. Cada uno se tilda por separado, se puede
 * corregir antes de guardar y lo "por confirmar" viene destildado. "No es
 * así" lo descarta (deja de proponerse). Lo que el rol no puede cambiar se ve
 * sin poder tildarlo (15 bis).
 *
 * A19: si la persona todavía no es contacto, no hay dónde guardar: solo se
 * avisa y se pide agregarla a contactos (el formulario del costado ya viene
 * completo). Al agregarla se vuelve a mirar, sin lo que ya se guardó.
 *
 * 04/10 (Maxi): la franja arriba de la caja para escribir era invasiva. Ahora
 * la detección corre en `useDatosNuevos` (desde la charla) y avisa con un
 * puntito en el botón "Pipo" de la caja para escribir; lo encontrado
 * (`DatosNuevos`) se muestra adentro de la ventana de Pipo
 * (`useAnotarDatosCharla`).
 *
 * CV-86 (Maxi, 04/10: "tiene que ser más sutil y proactivo, y aparecer a
 * medida que va encontrando"): además, un renglón discreto arriba de la caja
 * para escribir ("Pipo encontró rubro y ciudad · Revisar") que se despliega
 * ahí mismo. Cada dato va en una fila corta, con "Corregir" y "No es así" como
 * íconos.
 */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Pencil, UserPlus, X } from '@/components/iconos';
import { toast } from 'sonner';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { filasIniciales, modoDeLaFranja, paraGuardar, type FilaDato, type PuedeGuardar } from '@/crm/lib/datos-nuevos';
import { necesidadesDe } from '@/crm/lib/rubro';
import { iaTodosApi, leadsApi, type Conversacion, type Deteccion, type Mensaje } from '@/lib/crm-api';
import { useTextos } from '@/crm/lib/rubro';
import { detectarCompartido } from '@/crm/lib/detectar-compartido';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { MarcaIA, PIPO, PipoCara } from '@/components/halyon/pipo';

const cerradas = new Set<string>();

/** "Ya lo vio": el puntito del botón de Pipo se apaga hasta que encuentre algo nuevo. */
export function useDatosNuevos({
  activo,
  convId,
  contactoId,
  contacto,
  mensajes,
  puede,
  onGuardado,
}: {
  /** Sin Pipo (o sin la charla cargada) no se mira nada. */
  activo: boolean;
  convId: string;
  /** A19: el contacto de la charla (al agregarlo, se vuelve a mirar lo detectado). */
  contactoId: string | null;
  /** A19: si el contacto cambia (se guardó desde "Agregar a contactos" o su ficha), se vuelve a mirar. */
  contacto?: Conversacion['contact'];
  mensajes: Mensaje[];
  puede: PuedeGuardar;
  onGuardado: () => void;
}) {
  const { workspace } = useWorkspace();
  const t = useTextos();
  const necesidades = necesidadesDe(workspace);
  const [sumando, setSumando] = useState(false);
  const [d, setD] = useState<Deteccion | null>(null);
  const [filas, setFilas] = useState<FilaDato[]>([]);
  const [editando, setEditando] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [hecho, setHecho] = useState<string | null>(null);
  const [cerrado, setCerrado] = useState(cerradas.has(convId));
  const ultimoEntrante = [...mensajes].reverse().find((m) => m.direction === 'inbound' && !m.id.startsWith('tmp-'));
  const huellaContacto = contacto ? [contacto.id, contacto.name, contacto.company, contacto.email, contacto.rubro, contacto.ciudad].join('·') : (contactoId ?? '');
  const clave = `${convId}|${ultimoEntrante?.id ?? ''}|${huellaContacto}`;
  const pedido = useRef<string | null>(null);
  const alguno = puede.contacto || puede.oportunidad;

  useEffect(() => {
    setD(null);
    setFilas([]);
    setHecho(null);
    setEditando(null);
    setCerrado(cerradas.has(convId));
  }, [convId]);

  // Cada vez que llega un mensaje nuevo del cliente, Pipo mira si hay datos nuevos (si no los hay, la API no gasta IA)
  useEffect(() => {
    if (!activo || !ultimoEntrante || pedido.current === clave) return;
    pedido.current = clave;
    detectarCompartido(convId, clave)
      .then((r) => {
        setD(r);
        setFilas(filasIniciales(r.nuevos, puede));
        if (Object.keys(r.nuevos).length) {
          cerradas.delete(convId);
          setCerrado(false);
        }
        if (r.guardados.some((g) => g.automatico && new Date(g.cuando).getTime() > Date.now() - 60_000)) onGuardado();
      })
      .catch(() => {});
    // `puede` cambia de identidad en cada render: lo que importa es la charla y el último mensaje
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activo, clave, convId, ultimoEntrante, onGuardado]);

  const automaticos = d?.guardados.filter((g) => g.automatico && new Date(g.cuando).getTime() > Date.now() - 5 * 60_000) ?? [];
  // CV-54: Pipo propone sumarla al embudo (sin oportunidad abierta y si el rol puede)
  const propuesta = d && !d.oportunidad_id && puede.oportunidad ? (d.propuesta ?? null) : null;
  const hayAlgo = !!d && (filas.length > 0 || automaticos.length > 0 || !!hecho || !!propuesta);
  // A19: sin contacto, nada de "Guardar todo" (fallaría): solo el aviso y a dónde ir
  const sinContacto = !!d && modoDeLaFranja(contactoId ?? d.contacto_id, filas.length > 0) === 'agregar_contacto';
  /** El puntito del botón de Pipo: hay algo para decidir y todavía no lo miró. */
  const aviso = !!d && !cerrado && (filas.length > 0 || !!propuesta);
  const marcarVisto = () => {
    cerradas.add(convId);
    setCerrado(true);
  };

  const cambiar = (campo: string, cambio: Partial<FilaDato>) => setFilas((xs) => xs.map((f) => (f.campo === campo ? { ...f, ...cambio } : f)));
  const aGuardar = paraGuardar(filas);
  const cuantos = Object.keys(aGuardar).length;
  const verValor = (f: FilaDato) => (f.campo === 'necesidad' ? (necesidades.find((n) => n.id === f.valor)?.nombre ?? f.valor) : f.valor);

  async function guardar() {
    if (!cuantos) return;
    setGuardando(true);
    try {
      const r = await iaTodosApi.guardarDetectados(convId, aGuardar);
      setHecho(new Date().toISOString());
      // Lo guardado sale de la lista; lo destildado queda para decidir después
      setFilas((xs) => xs.filter((f) => !r.guardados.includes(f.campo)));
      toast.success(`${PIPO} guardó ${r.guardados.length === 1 ? 'un dato' : `${r.guardados.length} datos`}`);
      // Lo que tu rol no puede cambiar, o lo que la base no guardó, se avisa (AU-04, AU-14)
      if (r.sin_permiso?.length) toast.info('Algunos datos no se guardaron: tu rol no puede cambiar esa parte (contacto u oportunidad).');
      if (r.fallaron?.length) toast.error('Algunos datos no se pudieron guardar. Probá de nuevo en un rato.');
      onGuardado();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  /** CV-54: crea la oportunidad con lo que Pipo sabe y después guarda los datos tildados en ella. */
  async function sumarAlEmbudo() {
    if (!d?.propuesta) return;
    setSumando(true);
    try {
      const p = d.propuesta;
      const canal = ['whatsapp', 'instagram', 'facebook', 'email'].includes(p.canal ?? '') ? (p.canal as 'whatsapp') : undefined;
      await leadsApi.create({ title: p.titulo, ...(d.contacto_id ? { contact_id: d.contacto_id } : {}), ...(canal ? { channel: canal } : {}), ...(p.por_que ? { notes: `${PIPO}: ${p.por_que}` } : {}) });
      setD({ ...d, propuesta: null, oportunidad_id: 'nueva' });
      toast.success(`${PIPO} lo sumó a ${t.embudo}: ${p.titulo}`);
      // Lo tildado (qué necesita, presupuesto…) ahora tiene dónde guardarse
      if (cuantos) await guardar();
      else onGuardado();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSumando(false);
    }
  }

  async function descartar(campo: string) {
    try {
      await iaTodosApi.descartarDetectados(convId, [campo]);
      setFilas((xs) => xs.filter((f) => f.campo !== campo));
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return {
    hayAlgo,
    aviso,
    sinContacto,
    marcarVisto,
    filas,
    propuesta,
    automaticos,
    hecho,
    editando,
    setEditando,
    guardando,
    sumando,
    cuantos,
    alguno,
    necesidades,
    embudo: t.embudo,
    cambiar,
    verValor,
    guardar,
    sumarAlEmbudo,
    descartar,
  };
}

export type DeteccionPipo = ReturnType<typeof useDatosNuevos>;

/** Lo que Pipo encontró en la charla, para elegir qué guardar (va adentro de "Pipo en esta charla"). */
export function DatosNuevos({ det, onAgregarContacto, compacto = false }: { det: DeteccionPipo; onAgregarContacto?: () => void; /** Abierto desde el renglón de la charla: sin el título (ya lo dice el renglón). */ compacto?: boolean }) {
  const { filas, propuesta, automaticos, hecho, editando, setEditando, guardando, sumando, cuantos, alguno, necesidades, embudo, cambiar, verValor, guardar, sumarAlEmbudo, descartar } = det;
  if (!det.hayAlgo) return null;

  if (det.sinContacto) {
    return (
      <div className="flex flex-col items-start gap-2" data-datos-nuevos data-sin-contacto>
        <p className="text-2sm">
          <span className="font-medium">Encontré información nueva</span> <span className="text-ink-soft">({filas.map((f) => f.nombre.toLowerCase()).join(', ')}). Agregalo a contactos para guardar esto.</span>
        </p>
        {onAgregarContacto && (
          <Button size="sm" variant="outline" onClick={onAgregarContacto} data-agregar-desde-pipo>
            <UserPlus /> Agregar a contactos
          </Button>
        )}
      </div>
    );
  }

  return (
    <div data-datos-nuevos>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {propuesta && (
            <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5', filas.length > 0 && 'mb-2.5 border-b border-line-soft pb-2.5')} data-propuesta-embudo>
              <p className="min-w-0 flex-1 text-2sm">
                <span className="font-medium">Parece interesado: {propuesta.titulo}.</span>
                {propuesta.por_que && <span className="text-ink-soft"> {propuesta.por_que}</span>} <span className="text-ink-soft">¿Lo sumo a {embudo}?</span>
              </p>
              <Button size="sm" onClick={sumarAlEmbudo} disabled={sumando || guardando} data-sumar-embudo>
                {sumando ? 'Sumando…' : `Sumar a ${embudo}`}
              </Button>
            </div>
          )}
          {filas.length > 0 ? (
            <>
              {!compacto && <p className="text-2sm font-medium">Encontré información nueva</p>}
              <ul className={cn('flex flex-col', !compacto && 'mt-1.5')}>
                {filas.map((f) => (
                  <li key={f.campo} className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 text-2sm" data-dato={f.campo}>
                    <label className={cn('flex w-28 shrink-0 items-center gap-2', !f.puede && 'opacity-60')}>
                      <input
                        type="checkbox"
                        checked={f.tildado}
                        disabled={!f.puede || guardando}
                        onChange={(e) => cambiar(f.campo, { tildado: e.target.checked })}
                        className="size-4 shrink-0 accent-[var(--violet-ink)]"
                        aria-label={`Guardar ${f.nombre}`}
                        data-tildar={f.campo}
                      />
                      <span className="truncate text-ink-soft">{f.nombre}</span>
                    </label>
                    {editando === f.campo ? (
                      f.campo === 'necesidad' && necesidades.length ? (
                        <select
                          autoFocus
                          value={f.valor}
                          onChange={(e) => cambiar(f.campo, { valor: e.target.value, tildado: f.puede })}
                          onBlur={() => setEditando(null)}
                          className="h-8 rounded-md border border-line bg-sheet px-2 text-2sm lg:h-7"
                          aria-label={`Corregir ${f.nombre}`}
                        >
                          {necesidades.map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.nombre}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          autoFocus
                          value={f.valor}
                          maxLength={200}
                          onChange={(e) => cambiar(f.campo, { valor: e.target.value, tildado: f.puede })}
                          onBlur={() => setEditando(null)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              setEditando(null);
                            }
                          }}
                          className="h-8 min-w-0 flex-1 rounded-md border border-line bg-sheet px-2 text-2sm sm:max-w-64 lg:h-7"
                          aria-label={`Corregir ${f.nombre}`}
                          data-corregir-dato={f.campo}
                        />
                      )
                    ) : (
                      <span className="min-w-0 flex-1 font-medium break-words">
                        {verValor(f)}
                        {f.confianza === 'media' && <span className="ms-1.5 text-2xs font-normal text-ink-soft">(por confirmar)</span>}
                        {!f.puede && <span className="ms-1.5 text-2xs font-normal text-ink-soft">(tu rol no lo puede cambiar)</span>}
                      </span>
                    )}
                    {f.puede && editando !== f.campo && (
                      <span className="ms-auto flex shrink-0 items-center">
                        <button type="button" onClick={() => setEditando(f.campo)} className="flex size-7 items-center justify-center rounded-md text-ink-soft hover:bg-paper-2 hover:text-ink" aria-label={`Corregir ${f.nombre.toLowerCase()}`} title="Corregir" data-editar-dato={f.campo}>
                          <Pencil className="size-3.5" />
                        </button>
                        <button type="button" onClick={() => descartar(f.campo)} className="flex size-7 items-center justify-center rounded-md text-ink-soft hover:bg-paper-2 hover:text-ink" aria-label={`${f.nombre}: no es así`} title="No es así (no lo propone más)" data-descartar-dato={f.campo}>
                          <X className="size-3.5" />
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {alguno && (
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Button size="sm" onClick={guardar} disabled={guardando || !cuantos} data-guardar-todo>
                    {guardando ? 'Guardando…' : cuantos === filas.length ? 'Guardar todo' : cuantos === 0 ? 'Guardar' : `Guardar ${cuantos === 1 ? 'el tildado' : `los ${cuantos} tildados`}`}
                  </Button>
                  {filas.some((f) => f.confianza === 'media') && <span className="text-2xs text-ink-soft">Lo “por confirmar” viene sin tildar: revisalo antes.</span>}
                </div>
              )}
            </>
          ) : hecho ? (
            <MarcaIA estado="aplicado" cuando={hecho} />
          ) : propuesta ? null : (
            <p className="text-2sm">
              <MarcaIA estado="aplicado" cuando={automaticos[0]?.cuando} /> <span className="text-ink-soft">Guardé {automaticos.map((g) => `${g.campo}: ${g.valor}`).join(', ')} (lo confiable se guarda solo).</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** "rubro", "rubro y ciudad", "rubro, ciudad y presupuesto". */
function listar(xs: string[]) {
  return xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
}

/**
 * CV-86: el renglón discreto de la charla. Dice qué encontró Pipo y se abre ahí
 * mismo para revisarlo (o, si todavía no es contacto, lleva a agregarlo). La
 * cruz lo oculta hasta que encuentre algo nuevo (sigue en la ventana de Pipo).
 */
export function AvisoDatosNuevos({ det, onAgregarContacto }: { det: DeteccionPipo; onAgregarContacto?: () => void }) {
  const [abierto, setAbierto] = useState(false);
  if (!det.aviso) return null;
  // Corto para que entre en una línea (el ejemplo de Maxi: "Pipo encontró 2 datos nuevos · Revisar"); el detalle, al pasar el mouse y al abrirlo
  const n = det.filas.length;
  // Sin contacto, la acción ("Agregar a contactos") es más larga: el texto, más corto
  const nuevo = det.sinContacto ? '' : n === 1 ? ' nuevo' : ' nuevos';
  const texto = n ? `encontró ${n === 1 ? 'un dato' : `${n} datos`}${nuevo}${det.propuesta ? ' y una posible venta' : ''}` : `cree que le interesa: ${det.propuesta?.titulo ?? ''}`;
  const detalle = n ? `${PIPO} encontró ${listar(det.filas.map((f) => f.nombre.toLowerCase()))}` : `${PIPO} ${texto}`;
  return (
    <div className="px-3 pt-2 sm:px-4" data-aviso-datos-nuevos>
      <div className="flex min-h-8 items-center gap-2 ps-1 text-2sm">
        <PipoCara tamano="xs" className="size-5" />
        <p className="min-w-0 flex-1 truncate text-ink-soft" title={detalle}>
          <span className="font-medium text-violeta">{PIPO}</span> {texto}
        </p>
        {det.sinContacto ? (
          onAgregarContacto && (
            <button type="button" onClick={onAgregarContacto} className="shrink-0 font-medium text-violeta underline decoration-violeta/30 underline-offset-2 hover:decoration-violeta" data-agregar-desde-pipo>
              Guardar contacto
            </button>
          )
        ) : (
          <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} className="inline-flex shrink-0 items-center gap-1 font-medium text-violeta" data-revisar-datos>
            {abierto ? 'Ocultar' : 'Revisar'}
            <ChevronDown className={cn('size-3.5 transition-transform duration-200', abierto && 'rotate-180')} />
          </button>
        )}
        <button type="button" onClick={det.marcarVisto} className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-faint hover:bg-paper-2 hover:text-ink" aria-label={`Ocultar lo que encontró ${PIPO}`} title="Ocultar (sigue en la ventana de Pipo)">
          <X className="size-3.5" />
        </button>
      </div>
      {abierto && !det.sinContacto && (
        <div className="mt-1 max-h-60 overflow-y-auto rounded-xl bg-sheet px-3 py-2.5 ring-1 ring-line-soft">
          <DatosNuevos det={det} compacto />
        </div>
      )}
    </div>
  );
}
