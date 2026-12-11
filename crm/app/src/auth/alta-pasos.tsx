/**
 * CV-194 (Maxi, 13/10): el alta es una sola pantalla, "Contanos de tu negocio",
 * como en las capturas de HeyBrisa: el nombre, el rubro en botones, "¿Qué hacés
 * exactamente?", cuántos atienden y, a la derecha en la compu (abajo en el
 * celular), lo que se arma. Ya no arranca con "¿Trabajás con turnos o clases?".
 *
 * Antes (CV-109, 09/10, maqueta docs/diseno/propuestas/cv109-onboarding)
 * · el onboarding con Pipo, de a una pregunta. La persona ya entró (con Google o con su mail y
 * contraseña) y, sobre el CRM de fondo, se abre la ventana. Pipo pregunta,
 * de a una cosa:
 *   1. ¿Tu negocio trabaja con turnos o clases? (al tocar, sigue solo)
 *   2. ¿A qué te dedicás? Botones según lo anterior; puede tocar varios y
 *      gana el rubro que más se repite ("Te lo armo para…").
 *   3. ¿Cómo se llama tu negocio? (con la dirección de su página en vivo y
 *      la ciudad, opcional). Se puede dejar para después.
 * Con eso se crea la empresa y entra al CRM, donde sigue el último paso (el
 * primer canal) en la misma ventana (crm/components/primer-ingreso).
 * Los dos primeros no se saltean: arman el CRM (rubro y plantillas). Si
 * cierra o recarga, sigue en el mismo paso (el borrador guarda el paso).
 *
 * Antes (CV-68, CV-76, CV-108) eran cuatro pasos con tarjetas: vos, el
 * negocio, cómo trabajás y dónde estás. Maxi los quiso más simples y con Pipo.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Loader2 } from '@/components/iconos';
import { ApiError, registroApi } from '@/lib/crm-api';
import { armadoDe, borrarBorrador, delRubroInicio, faltaEnPaso, guardarBorrador, modoDelBorrador, opcionesDe, paisSugerido, pedidosDelAlta, queHaceDelAlta, rubroInicioDelBorrador, RUBROS_INICIO, telefonoValido, tocadosDe, type BorradorRegistro, type RubroInicio } from '@/lib/registro';
import { cn } from '@/lib/utils';
import { PIPO } from '@/components/halyon/pipo';
import { PipoAnimado } from '@/components/halyon/pipo-animado';
import { Input } from '@/components/ui/input';
import { BotonOnboarding, PASO_FINAL_ONBOARDING, VentanaOnboarding } from '@/components/halyon/ventana-onboarding';
import { FondoCrm } from './fondo-crm';
import { VistaDelAltaArmada } from './vista-alta';
import { DOMINIO_PAGINAS, PAGINAS_CON_SUBDOMINIO, direccionVisible, partesDireccion } from '@/lib/pagina-propia';

const EQUIPOS: { id: NonNullable<BorradorRegistro['equipo']>; titulo: string }[] = [
  { id: 'solo', titulo: 'Solo yo' },
  { id: 'chico', titulo: 'De 2 a 5' },
  { id: 'grande', titulo: 'Más de 5' },
];

/** La dirección de su página: sale del nombre, en vivo, y la puede cambiar. */
function DireccionDePagina({ b, set }: { b: BorradorRegistro; set: (c: Partial<BorradorRegistro>) => void }) {
  const [sugerida, setSugerida] = useState<{ direccion: string; dominio: string } | null>(null);
  const [editando, setEditando] = useState(!!b.direccion);
  const [estado, setEstado] = useState<{ libre: boolean; error: string | null } | null>(null);
  const turno = useRef(0);

  // La que le toca por el nombre (si no eligió otra)
  useEffect(() => {
    const nombre = b.negocio.trim();
    if (nombre.length < 2) return setSugerida(null);
    const n = ++turno.current;
    const t = setTimeout(() => {
      registroApi
        .direccion({ nombre })
        .then((r) => n === turno.current && setSugerida({ direccion: r.direccion, dominio: r.dominio }))
        .catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [b.negocio]);

  // La que escribió: ¿está libre?
  useEffect(() => {
    if (!editando || !b.direccion) return setEstado(null);
    const t = setTimeout(() => {
      registroApi
        .direccion({ direccion: b.direccion! })
        .then((r) => setEstado({ libre: r.libre, error: r.error }))
        .catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [b.direccion, editando]);

  if (!sugerida && !editando) return <p className="-mt-1 min-h-[18px]" aria-hidden="true" />;
  const dominio = sugerida?.dominio ?? DOMINIO_PAGINAS;
  const cambiar = (
    <button
      type="button"
      onClick={() => {
        if (editando) set({ direccion: null });
        else set({ direccion: sugerida?.direccion ?? '' });
        setEditando(!editando);
      }}
      className="shrink-0 text-[13.5px] text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
    >
      {editando ? 'Usar la del nombre' : 'Cambiarla'}
    </button>
  );
  return (
    <div className="-mt-1 flex flex-col gap-1.5" data-direccion-pagina>
      {editando ? (
        <>
          <div className="flex items-center gap-1.5">
            {partesDireccion.antes && <span className="shrink-0 font-mono text-[13px] text-ink-soft">{partesDireccion.antes}</span>}
            <Input
              value={b.direccion ?? ''}
              onChange={(e) => set({ direccion: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 50) })}
              variant="lg" className="h-11 min-w-0 flex-1 rounded-[14px] border-(--borde-fuerte) bg-(--elegido) font-mono shadow-none focus-visible:border-(--primario) focus-visible:ring-[4px] focus-visible:ring-(--borde)"
              aria-label="Dirección de tu página"
              data-direccion-input
            />
            {PAGINAS_CON_SUBDOMINIO && <span className="shrink-0 font-mono text-[13px] text-ink-soft">.{dominio}</span>}
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className={cn('text-2xs', !estado ? 'text-ink-faint' : estado.libre ? 'text-verde' : 'text-rojo')}>
              {!estado ? 'Letras, números y guiones' : estado.libre ? 'Está libre' : (estado.error ?? 'No está disponible')}
            </span>
            {cambiar}
          </div>
        </>
      ) : (
        <p className="flex min-h-[18px] flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13.5px] text-ink-soft">
          <span>Tu página:</span>
          <span className="min-w-0 font-mono text-[13px] break-all text-ink" data-direccion-sugerida>
            {PAGINAS_CON_SUBDOMINIO ? `${sugerida!.direccion}.${dominio}` : direccionVisible(sugerida!.direccion)}
          </span>
          {cambiar}
        </p>
      )}
    </div>
  );
}

/** Los campos del onboarding: altos, redondeados y con el borde fino del estilo nuevo. */
// Sin el anillo violeta del CRM al escribir (se veía como una rebarba a los costados): borde oscuro fino y un halo gris suave
const CAMPO = 'h-[50px] rounded-[14px] border-(--borde-fuerte) bg-(--elegido) px-[15px] text-base shadow-none focus-visible:border-(--primario) focus-visible:ring-[4px] focus-visible:ring-(--borde)';

export function AltaEnPasos({
  inicial,
  email,
  diasPrueba,
  beta = false,
  vistaPrevia,
}: {
  inicial: BorradorRegistro;
  email: string | null;
  diasPrueba: number;
  /** 06/10: en la beta, todo abierto y gratis mientras dure (sin prueba de 14 días). */
  beta?: boolean;
  /** 09/10: el Super Admin revisa el onboarding de una empresa: al terminar no crea nada, sigue con esto. */
  vistaPrevia?: () => void;
}) {
  const [b, setB] = useState<BorradorRegistro>(() => {
    // Un borrador viejo (o el rubro que trae el sitio) se pasa al rubro de la pantalla única
    const rubro = rubroInicioDelBorrador({ ...inicial, modo: modoDelBorrador(inicial) });
    return { ...inicial, ...(rubro ? delRubroInicio(rubro, inicial.subrubros ?? []) : { modo: null, elegidos: [], subrubros: [] }) };
  });
  const [tocado, setTocado] = useState(false);
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [esperando, setEsperando] = useState<{ direccion: string } | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const idTitulo = useId();
  const idForm = useId();
  const set = (c: Partial<BorradorRegistro>) =>
    setB((x) => {
      const n = { ...x, ...c };
      guardarBorrador(n);
      return n;
    });
  const falta = faltaEnPaso('negocio', b);
  const armado = armadoDe(b.modo, b.elegidos);
  const conTurnos = armado?.plantilla === 'turnos';
  // El nombre de la persona: con Google ya viene; si no vino, se lo pregunta acá
  const pedirNombre = !inicial.nombre.trim();
  const primer = b.nombre.trim().split(' ')[0];
  const rubro = RUBROS_INICIO.find((r) => r.id === b.rubro_inicio) ?? null;
  const opciones = opcionesDe(b.rubro_inicio);
  const tocados = tocadosDe(b);

  function elegirRubro(id: RubroInicio) {
    // Otro rubro: lo que había tocado abajo ya no vale
    setB((x) => {
      const n = { ...x, ...delRubroInicio(id, x.rubro_inicio === id ? tocadosDe(x) : []) };
      guardarBorrador(n);
      return n;
    });
  }

  function tocar(opcion: string) {
    // Sobre lo último guardado (si toca varios seguidos, no se pierde ninguno)
    setB((x) => {
      if (!x.rubro_inicio) return x;
      const ya = tocadosDe(x);
      const n = { ...x, ...delRubroInicio(x.rubro_inicio, ya.includes(opcion) ? ya.filter((y) => y !== opcion) : [...ya, opcion]) };
      guardarBorrador(n);
      return n;
    });
  }

  async function crear() {
    if (creando || !armado) return;
    if (vistaPrevia) {
      borrarBorrador();
      vistaPrevia();
      return;
    }
    setError(null);
    setCreando(true);
    try {
      const nombre = b.nombre.trim();
      const negocio = b.negocio.trim();
      const r = await registroApi.completar({
        nombre: nombre.length >= 2 ? nombre : null,
        telefono: telefonoValido(b.telefono) ? b.telefono.trim() || null : null,
        negocio: negocio.length >= 2 ? negocio : null,
        plantilla: armado.plantilla,
        ...(armado.tipo_negocio ? { tipo_negocio: armado.tipo_negocio } : {}),
        rubro: armado.rubro,
        ...(armado.vende ? { vende: armado.vende } : {}),
        // CV-170: restauración y comida arranca con mesas y caja o con envíos
        ...(pedidosDelAlta(b.elegidos, b.subrubros) ? { pedidos_inicial: pedidosDelAlta(b.elegidos, b.subrubros)! } : {}),
        ...(queHaceDelAlta(b) ? { que_hace: queHaceDelAlta(b)! } : {}),
        // El país pone los feriados: el que sugiere el navegador (ya no se pregunta)
        pais: b.pais ?? paisSugerido(),
        ciudad: b.ciudad?.trim() || null,
        ...(b.direccion && negocio.length >= 2 ? { direccion: b.direccion } : {}),
        ...(b.equipo ? { equipo: b.equipo } : {}),
        ...(b.plan ? { plan: b.plan } : {}),
        ...(b.utm ? { utm: b.utm } : {}),
        acepta_terminos: true,
      });
      borrarBorrador();
      if (r.empresa.alta === 'esperando') setEsperando({ direccion: r.empresa.direccion ?? '' });
      // La app arranca de cero con la empresa nueva: el último paso (el primer canal) y, en la beta, la bienvenida
      else window.location.replace('/crm/hoy');
    } catch (err) {
      setError(err instanceof ApiError && err.status < 500 ? err.message : 'No pudimos armar tu cuenta. Probá de nuevo en un momento.');
      setCreando(false);
    }
  }

  function seguir(e?: React.FormEvent) {
    e?.preventDefault();
    if (creando) return;
    setTocado(true);
    if (falta.length) return;
    void crear();
  }

  if (esperando) {
    return (
      <>
        <FondoCrm />
        <VentanaOnboarding paso={PASO_FINAL_ONBOARDING} clave="esperando" direccion="adelante" idTitulo={idTitulo} sinCabecera dato="esperando">
          <Esperando ref={titulo} idTitulo={idTitulo} nombre={primer} negocio={b.negocio.trim()} email={email} direccion={esperando.direccion} conTurnos={conTurnos} beta={beta} diasPrueba={diasPrueba} />
        </VentanaOnboarding>
      </>
    );
  }

  const etiqueta = 'text-[14.5px] font-semibold';
  const chip = (on: boolean, chico = false) =>
    cn(
      'inline-flex items-center gap-1.5 rounded-full border font-medium transition-[background-color,color,border-color,transform] duration-(--dur-toque) active:scale-[0.96]',
      chico ? 'h-9 px-3 text-[14px]' : 'h-10 px-4 text-[14.5px]',
      on ? 'border-(--primario) bg-(--primario) text-(--primario-texto)' : 'border-(--borde-fuerte) bg-(--elegido) hover:border-ink-faint',
    );

  return (
    <>
      <FondoCrm />
      <VentanaOnboarding
        paso={0}
        clave="negocio"
        direccion={null}
        gesto={armado ? 'da-el-ok' : 'saluda'}
        titulo={primer ? `${primer}, contanos de tu negocio` : 'Contanos de tu negocio'}
        bajada={
          <>
            {/* En el celular, corta: así entra más de la pantalla */}
            <span className="sm:hidden">Con esto te armo el CRM a tu medida.</span>
            <span className="hidden sm:inline">Con esto {PIPO} te arma el CRM: tus etapas, lo que ofrecés y lo que guardás de cada cliente.</span>
          </>
        }
        idTitulo={idTitulo}
        tituloRef={titulo}
        dato="negocio"
        lateral={<VistaDelAltaArmada armado={armado} lateral />}
        pie={
          <>
            <span className="hidden text-[13px] text-ink-faint sm:inline">Todo se puede cambiar después en Configuración.</span>
            <BotonOnboarding type="submit" form={idForm} disabled={creando} data-alta-seguir>
              {creando ? <Loader2 className="animate-spin" /> : null}
              {creando ? 'Armando tu CRM…' : 'Armar mi CRM'}
              {!creando && <ArrowRight />}
            </BotonOnboarding>
          </>
        }
      >
        <form id={idForm} onSubmit={seguir} noValidate className="flex flex-1 flex-col gap-6">
          {/* El nombre (y el de la persona, si no vino con Google) */}
          <div className="grid gap-3 sm:grid-cols-2">
            {pedirNombre && (
              <label className={cn('flex flex-col gap-1.5', etiqueta)}>
                Tu nombre
                <Input autoComplete="name" value={b.nombre} onChange={(e) => set({ nombre: e.target.value })} maxLength={120} variant="lg" className={CAMPO} data-alta-nombre />
              </label>
            )}
            <label className={cn('flex flex-col gap-1.5', etiqueta)}>
              Nombre del negocio
              <Input autoComplete="organization" value={b.negocio} onChange={(e) => set({ negocio: e.target.value })} maxLength={120} placeholder="Ej: Estudio Brisa" variant="lg" className={CAMPO} data-alta-negocio />
            </label>
            {!pedirNombre && (
              <label className={cn('flex flex-col gap-1.5', etiqueta)}>
                <span>
                  Ciudad <span className="font-normal text-ink-faint">(opcional)</span>
                </span>
                <Input value={b.ciudad ?? ''} onChange={(e) => set({ ciudad: e.target.value })} placeholder="Ej: Tandil" maxLength={80} variant="lg" className={CAMPO} data-alta-ciudad />
              </label>
            )}
          </div>
          {conTurnos && b.negocio.trim().length >= 2 ? <DireccionDePagina b={b} set={set} /> : null}

          {/* El rubro, en botones */}
          <div className="flex flex-col gap-2.5">
            <p className={etiqueta}>¿A qué te dedicás?</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="A qué te dedicás">
              {RUBROS_INICIO.map((r) => {
                const on = b.rubro_inicio === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => elegirRubro(r.id)}
                    className={cn(
                      'flex min-h-[60px] flex-col justify-center rounded-[14px] border px-3.5 py-2.5 text-left transition-[background-color,border-color,box-shadow,transform] duration-(--dur-toque) active:scale-[0.98]',
                      on ? 'border-(--primario) bg-(--elegido) shadow-[0_0_0_1px_var(--primario)]' : 'border-(--borde-fuerte) bg-(--elegido) hover:border-ink-faint',
                    )}
                    data-rubro-inicio={r.id}
                  >
                    <span className="flex items-center gap-1.5 text-[14.5px] font-semibold">
                      {on && <Check className="size-3.5 shrink-0" strokeWidth={2.6} />}
                      {r.nombre}
                    </span>
                    <span className="mt-0.5 text-[12.5px] leading-snug text-ink-soft">{r.ejemplos}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* CV-135: "¿Qué hacés exactamente?" (opcional, puede tocar varios) */}
          {rubro && opciones.length > 0 && (
            <div key={rubro.id} className="animar-entrada flex flex-col gap-2.5 rounded-2xl border border-(--borde) bg-(--caja) p-4" data-que-hace={rubro.id}>
              <p className={etiqueta}>
                ¿Qué hacés exactamente? <span className="font-normal text-ink-faint">(podés tocar varios)</span>
              </p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Qué hacés exactamente en ${rubro.nombre}`}>
                {opciones.map((o) => {
                  const on = tocados.includes(o);
                  return (
                    <button key={o} type="button" aria-pressed={on} onClick={() => tocar(o)} className={chip(on, true)} data-subrubro={o}>
                      {on && <Check className="size-3.5" strokeWidth={2.6} />}
                      {o}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {rubro && (
            <label className={cn('flex flex-col gap-1.5', etiqueta)}>
              <span>
                Contalo con tus palabras <span className="font-normal text-ink-faint">(opcional)</span>
              </span>
              <textarea
                value={b.descripcion ?? ''}
                onChange={(e) => set({ descripcion: e.target.value.slice(0, 300) })}
                rows={2}
                placeholder="Como se lo contarías a un cliente nuevo"
                className="min-h-[76px] resize-none rounded-[14px] border border-(--borde-fuerte) bg-(--elegido) px-[15px] py-3 text-base font-normal outline-none focus-visible:border-(--primario) focus-visible:ring-[4px] focus-visible:ring-(--borde)"
                data-alta-descripcion
              />
              <span className="text-[12.5px] font-normal text-ink-faint">{PIPO} lo usa para presentarse con tus clientes.</span>
            </label>
          )}

          {/* Cuántos atienden */}
          <div className="flex flex-col gap-2.5">
            <p className={etiqueta}>¿Cuántos atienden o venden?</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cuántos atienden">
              {EQUIPOS.map((e) => (
                <button key={e.id} type="button" role="radio" aria-checked={b.equipo === e.id} onClick={() => set({ equipo: e.id })} className={chip(b.equipo === e.id)} data-opcion={e.id}>
                  {b.equipo === e.id && <Check className="size-3.5" strokeWidth={2.6} />}
                  {e.titulo}
                </button>
              ))}
            </div>
          </div>

          {/* En el celular y en una compu chica, lo que se arma va abajo */}
          <div className="lg:hidden">
            <VistaDelAltaArmada armado={armado} />
          </div>

          {!inicial.acepta && (
            <label className="flex items-start gap-2.5 text-[13.5px]">
              <input type="checkbox" checked={b.acepta} onChange={(e) => set({ acepta: e.target.checked })} className="mt-0.5 size-4 accent-(--primario)" data-acepta />
              <span>
                Acepto los{' '}
                <Link to="/terminos" target="_blank" className="font-medium underline underline-offset-2">
                  términos
                </Link>{' '}
                y la{' '}
                <Link to="/privacidad" target="_blank" className="font-medium underline underline-offset-2">
                  política de privacidad
                </Link>
                .
              </span>
            </label>
          )}

          {tocado && falta.length > 0 && (
            <p role="alert" className="animar-entrada rounded-xl bg-ambar-bg px-3 py-2.5 text-[13.5px] text-ambar" data-alta-falta>
              Falta {falta.join(', ')}.
            </p>
          )}
          {error && (
            <p role="alert" className="animar-entrada rounded-xl bg-rojo-bg px-3 py-2.5 text-[13.5px] text-rojo">
              {error}
            </p>
          )}
        </form>
      </VentanaOnboarding>
    </>
  );
}

/** Modo aprobación (beta a mano): "Recibimos tu alta", con Pipo. */
function Esperando({
  ref,
  idTitulo,
  nombre,
  negocio,
  email,
  direccion,
  conTurnos,
  beta,
  diasPrueba,
}: {
  ref: React.Ref<HTMLHeadingElement>;
  idTitulo: string;
  nombre: string;
  negocio: string;
  email: string | null;
  direccion: string;
  conTurnos: boolean;
  beta: boolean;
  diasPrueba: number;
}) {
  const retraso = (ms: number) => ({ '--retraso': `${ms}ms` }) as React.CSSProperties;
  return (
    <div className="flex flex-col gap-6" data-alta-esperando>
      <div className="listo-entra flex items-center gap-3.5">
        <PipoAnimado variante="chico" gesto="da-el-ok" className="size-[84px] shrink-0" />
        <div className="flex flex-col gap-1">
          <h1 id={idTitulo} ref={ref} tabIndex={-1} className="font-titulo text-[25px] leading-[1.15] font-[750] tracking-[-0.015em] text-balance outline-none">
            ¡Gracias{nombre ? `, ${nombre}` : ''}! Recibimos tu alta
          </h1>
          <p className="text-[15px] text-ink-soft">
            Ya tengo todo lo de <span className="font-semibold text-ink">{negocio || 'tu negocio'}</span>.
          </p>
        </div>
      </div>
      <p className="listo-entra text-[15px] text-ink-soft" style={retraso(90)}>
        Estamos en beta y habilitamos cada cuenta a mano. Te avisamos por mail{email ? <> a <span className="text-ink">{email}</span></> : ''} apenas esté lista: suele ser en el día.
        {direccion && conTurnos && (
          <>
            {' '}Tu página va a ser <span className="font-mono break-words text-ink">{direccionVisible(direccion)}</span>.
          </>
        )}
      </p>
      <ol className="listo-entra flex flex-col gap-0.5 rounded-[18px] border border-(--borde) bg-(--caja) p-1.5" style={retraso(180)} data-que-sigue>
        {[
          ['Te llega el mail de que está lista', beta ? 'Ese día entrás con todo abierto y gratis mientras dure la beta.' : `Ese día arrancan tus ${diasPrueba} días con todo, sin tarjeta.`],
          ['Conectás tu WhatsApp o Instagram', 'Te guío paso a paso.'],
          ['Probás tu agente', 'Le escribís como si fueras un cliente y ves cómo contesta.'],
        ].map(([t, x], n) => (
          <li key={t} className="flex gap-3 rounded-[13px] px-3 py-2.5">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-(--borde) bg-(--elegido) text-2xs font-semibold text-ink-soft tabular-nums">{n + 1}</span>
            <span className="flex flex-col">
              <span className="text-sm font-medium">{t}</span>
              <span className="text-[13px] text-ink-soft">{x}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
