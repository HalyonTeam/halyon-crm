/**
 * Super Admin → Planes (SA-5, CV-71): cada plan es una tarjeta con el precio,
 * los topes con números y un interruptor por función. "Qué incluye" se arma
 * solo. Al guardar, las empresas que lo tienen toman los cambios (salvo el
 * Personalizado, que se arma en la ficha de cada empresa).
 */
import { useEffect, useState } from 'react';
import { ChevronRight, Plus } from '@/components/iconos';
import { toast } from 'sonner';
import { FUNCIONES_PLAN, PLAN_A_MEDIDA, precioDePlan, superApi, type PlanCatalogo } from '@/lib/crm-api';
import { plural } from '@/lib/formato';
import { preguntar } from '@/lib/preguntar';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Titulo } from './comun';
import { EditorPlan, type ValoresPlan } from './editor-plan';
import { MARCA } from '@/lib/marca';

/** Los planes que no se venden: el de la beta y el de Halyon. */
const INTERNOS = ['beta', 'dueno'];

/** CV-148: para qué es cada plan que no se vende (Maxi no entendía Beta, Dueño ni "Inicial (de la beta)"). */
const PARA_QUE: Record<string, string> = {
  beta: 'Las empresas que entran mientras la beta está abierta: gratis y con todo. Se abre y se cierra abajo, en "Cerrar la beta".',
  dueno: 'La de quien opera la instalación: sin topes y sin cobro.',
  'inicial-beta': 'Lo que reciben las empresas "De la beta" cuando contratan Inicial: el mismo precio con la IA de Negocio y un canal de regalo. Se aplica solo; no hace falta elegirlo.',
};
/** Planes sin interruptor: los internos y el de la beta se aplican solos. */
const SIN_INTERRUPTOR = [...INTERNOS, 'inicial-beta'];

export const valoresDe = (p: Pick<PlanCatalogo, 'precio_usd' | 'usuarios' | 'cuentas_por_canal' | 'canales' | 'canal_extra_usd' | 'ia_usd_mes' | 'contactos_max' | 'funciones'> & { pos_extra_usd?: number | null }): ValoresPlan => ({
  precio_usd: p.precio_usd ?? null,
  usuarios: p.usuarios,
  cuentas_por_canal: p.cuentas_por_canal,
  canales: p.canales ?? null,
  canal_extra_usd: p.canal_extra_usd ?? null,
  pos_extra_usd: p.pos_extra_usd ?? null,
  ia_usd_mes: p.ia_usd_mes,
  contactos_max: p.contactos_max ?? null,
  funciones: p.funciones ?? {},
});

function TarjetaPlan({ plan, onGuardado }: { plan: PlanCatalogo; onGuardado: () => void }) {
  const [abierta, setAbierta] = useState(false);
  const [activo, setActivo] = useState(plan.activo);
  const [nombre, setNombre] = useState(plan.nombre);
  const [descripcion, setDescripcion] = useState(plan.descripcion ?? '');
  const aMedida = plan.id === PLAN_A_MEDIDA;
  // 14/10: el total sale de la lista de funciones (antes decía "de 7" fijo y con 11 daba "-2 funciones")
  const apagadas = FUNCIONES_PLAN.filter((k) => plan.funciones?.[k] === false).length;

  async function guardar(cambios: Partial<Omit<PlanCatalogo, 'id' | 'empresas'>>) {
    const empresas = plan.empresas ?? 0;
    if (empresas && !aMedida && !(await preguntar(`Esto cambia el plan de ${plural(empresas, 'empresa', 'empresas')}. Les llega ahora. ¿Seguir?`))) return false;
    try {
      const r = await superApi.cambiarPlan(plan.id, cambios);
      toast.success(r.empresas ? `Plan guardado: ${plural(r.empresas, 'empresa', 'empresas')} al día` : 'Plan guardado');
      onGuardado();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  }

  return (
    <li data-plan={plan.id}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5">
        <button type="button" onClick={() => setAbierta((v) => !v)} aria-expanded={abierta} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <ChevronRight className={cn('size-4 shrink-0 text-ink-soft transition-transform duration-200', abierta && 'rotate-90')} />
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-base font-semibold">{plan.nombre}</span>
              <span className="text-2sm text-ink-soft tabular-nums">{aMedida ? 'precio a medida' : precioDePlan(plan)}</span>
            </span>
            {PARA_QUE[plan.id] && <span className="block text-2xs text-ink-soft">{PARA_QUE[plan.id]}</span>}
            <span className="block truncate text-2xs text-ink-soft">
              {aMedida
                ? 'Se arma en la ficha de cada empresa: rubros, topes y funciones que paga.'
                : `${plural(plan.empresas ?? 0, 'empresa', 'empresas')} · ${apagadas ? `${plural(FUNCIONES_PLAN.length - apagadas, 'función', 'funciones')} de ${FUNCIONES_PLAN.length}` : 'todas las funciones'}`}
            </span>
          </span>
        </button>
        {/* S9: solo el interruptor (antes "No se ofrece" al lado de "Se ofrece"). CV-148: los internos no lo llevan */}
        {!SIN_INTERRUPTOR.includes(plan.id) && (
          <label className="flex items-center gap-2 text-2sm text-ink-soft" title="Si lo apagás, nadie nuevo lo puede elegir. Quien ya lo tiene sigue igual.">
          Ofrecer en altas nuevas
          <Switch
            checked={activo}
            aria-label={`Ofrecer ${plan.nombre} en las altas nuevas`}
            onCheckedChange={async (v) => {
              setActivo(v);
              try {
                await superApi.cambiarPlan(plan.id, { activo: v });
                toast.success(v ? `${plan.nombre} se ofrece` : `${plan.nombre} ya no se ofrece en las altas nuevas`);
              } catch (e) {
                setActivo(!v);
                toast.error((e as Error).message);
              }
            }}
          />
          </label>
        )}
      </div>
      {abierta && (
        <div className="flex flex-col gap-5 border-t border-line-soft px-4 py-4 sm:px-5 sm:py-5">
          <div className="grid gap-3 sm:grid-cols-[220px_minmax(0,1fr)_auto] sm:items-end">
            <label className="flex flex-col gap-1">
              <span className="text-2xs font-medium text-ink-soft">Nombre</span>
              <Input value={nombre} onChange={(e) => setNombre(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-2xs font-medium text-ink-soft">Para quién es</span>
              <Input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Una línea para el sitio" />
            </label>
            <Button
              variant="outline"
              disabled={nombre.trim().length < 2 || (nombre.trim() === plan.nombre && descripcion.trim() === (plan.descripcion ?? ''))}
              onClick={() => guardar({ nombre: nombre.trim(), descripcion: descripcion.trim() })}
            >
              Guardar nombre
            </Button>
          </div>
          {aMedida && <p className="rounded-md bg-paper-2 px-3 py-2 text-2sm text-ink-soft">Esto es lo que trae de base al elegirlo. Cada empresa después lo ajusta en su ficha → Plan, y estos cambios no la tocan.</p>}
          <EditorPlan
            key={JSON.stringify(valoresDe(plan))}
            inicial={valoresDe(plan)}
            onGuardar={guardar}
            textoGuardar="Guardar el plan"
            pie={!aMedida && plan.empresas ? <span className="text-2xs text-ink-soft">Lo tienen {plural(plan.empresas, 'empresa', 'empresas')}: les llega al guardar.</span> : null}
          />
        </div>
      )}
    </li>
  );
}

function Grupo({ titulo, ayuda, planes, onGuardado }: { titulo: string; ayuda?: string; planes: PlanCatalogo[]; onGuardado: () => void }) {
  if (!planes.length) return null;
  return (
    <section className="flex flex-col gap-2.5">
      <div>
        <h2 className="text-lg font-semibold">{titulo}</h2>
        {ayuda && <p className="text-2sm text-ink-soft">{ayuda}</p>}
      </div>
      <ul className="flex flex-col divide-y divide-line-soft rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
        {planes.map((p) => (
          <TarjetaPlan key={`${p.id}-${JSON.stringify(p)}`} plan={p} onGuardado={onGuardado} />
        ))}
      </ul>
    </section>
  );
}

/**
 * 05/10: al terminar la beta, quienes la probaron pasan al "Inicial (de la
 * beta)" (el Inicial con la IA de Negocio) con un canal extra de regalo.
 * 06/10 (Maxi): ahora pasan a Gratis, quedan marcadas por haber estado en la
 * beta (el beneficio es al contratar) y la beta se apaga para las altas nuevas.
 */
function CerrarBeta({ beta, cupo, onCerrada }: { beta?: PlanCatalogo; cupo: number | null; onCerrada: () => void }) {
  const [cerrando, setCerrando] = useState(false);
  const cuantas = beta?.empresas ?? 0;
  if (!beta) return null;
  if (!beta.activo) {
    return (
      <section className="flex flex-col gap-2 border-t border-line-soft pt-5" data-beta-cerrada>
        <h2 className="text-lg font-semibold">Beta cerrada</h2>
        <p className="max-w-prose text-2sm text-ink-soft">Las altas nuevas arrancan con la prueba de 14 días. Para volver a abrirla, prendé el plan Beta.</p>
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-2 border-t border-line-soft pt-5" data-cerrar-beta>
      <h2 className="text-lg font-semibold">Cerrar la beta</h2>
      {cupo !== null && (
        <p className="text-2sm" data-cupo-beta>
          <span className="font-semibold tabular-nums">
            {cuantas} de {cupo}
          </span>{' '}
          lugares ocupados. {cuantas >= cupo ? 'El cupo está lleno: el registro está cerrado hasta que lo amplíes (BETA_CUPO en el servidor) o cierres la beta.' : 'Al llenarse, el registro se cierra solo.'}
        </p>
      )}
      <p className="max-w-prose text-2sm text-ink-soft">
        {cuantas
          ? `Las ${plural(cuantas, 'empresa', 'empresas')} con el plan Beta pasan a Gratis sin perder nada (los canales se desconectan, como siempre) y quedan marcadas por haber estado en la beta, para el beneficio si contratan un plan. Les llega un aviso.`
          : 'No hay empresas con el plan Beta.'}{' '}
        Mientras la beta está abierta, las altas nuevas entran con el plan Beta; al cerrarla, arrancan con la prueba de 14 días.
      </p>
      <div>
        <Button
          variant="outline"
          disabled={cerrando}
          onClick={async () => {
            if (!(await preguntar(`${cuantas ? `Pasan ${plural(cuantas, 'empresa', 'empresas')} a Gratis y se les desconectan los canales. ` : ''}Las altas nuevas van a arrancar con la prueba de 14 días. No se puede deshacer de un toque.`, { titulo: '¿Cerrar la beta?', si: 'Cerrar la beta' }))) return;
            setCerrando(true);
            try {
              const r = await superApi.cerrarBeta();
              toast.success(`Beta cerrada: ${plural(r.empresas.length, 'empresa pasó', 'empresas pasaron')} a Gratis`);
              onCerrada();
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setCerrando(false);
            }
          }}
        >
          {cerrando ? 'Cerrando…' : 'Cerrar la beta'}
        </Button>
      </div>
    </section>
  );
}

export function Planes() {
  const [planes, setPlanes] = useState<PlanCatalogo[] | null>(null);
  const [cupo, setCupo] = useState<number | null>(null);
  const [nuevo, setNuevo] = useState('');
  const cargar = () =>
    superApi
      .planesYCupo()
      .then((r) => {
        setPlanes(r.planes);
        setCupo(r.beta_cupo);
      })
      .catch((e) => toast.error((e as Error).message));
  useEffect(() => {
    document.title = 'Planes · Super Admin';
    cargar();
  }, []);

  const venta = (planes ?? []).filter((p) => p.activo && !INTERNOS.includes(p.id));
  const internos = (planes ?? []).filter((p) => p.activo && INTERNOS.includes(p.id));
  const ocultos = (planes ?? []).filter((p) => !p.activo);

  return (
    <div className="flex flex-col gap-6">
      <Titulo bajada="Un plan por nivel y un rubro por cliente. Para dos rubros o algo especial, el Personalizado. Tocá un plan para cambiar su precio, sus topes y sus funciones.">Planes</Titulo>
      {!planes ? (
        <Skeleton className="h-96 w-full rounded-xl" />
      ) : (
        <>
          <Grupo titulo="Los que se venden" ayuda="El interruptor dice si se puede elegir al darse de alta. Si lo apagás, quien ya lo tiene sigue igual." planes={venta} onGuardado={cargar} />
          <Grupo titulo="Internos" ayuda="No se venden ni aparecen en el sitio." planes={internos} onGuardado={cargar} />
          <Grupo titulo="Especiales" ayuda={`Nadie los elige al darse de alta: se aplican solos o los pone ${MARCA.nombre}. Quien ya los tiene sigue igual.`} planes={ocultos} onGuardado={cargar} />
          <CerrarBeta beta={(planes ?? []).find((p) => p.id === 'beta')} cupo={cupo} onCerrada={cargar} />
        </>
      )}
      <form
        className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-5"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await superApi.crearPlan({ nombre: nuevo.trim(), orden: ((planes ?? [])[(planes ?? []).length - 1]?.orden ?? 0) + 10 });
            setNuevo('');
            toast.success('Plan creado: abrilo para ponerle precio, topes y funciones');
            cargar();
          } catch (err) {
            toast.error((err as Error).message);
          }
        }}
      >
        <Input value={nuevo} onChange={(e) => setNuevo(e.target.value)} placeholder="Nombre del plan nuevo" className="w-56" aria-label="Nombre del plan nuevo" />
        <Button type="submit" variant="outline" disabled={nuevo.trim().length < 2}>
          <Plus /> Crear plan
        </Button>
      </form>
    </div>
  );
}
