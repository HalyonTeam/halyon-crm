/**
 * Ficha de una empresa en Super Admin (SA-3, CV-71), en 4 pestañas: Resumen
 * (lo que necesita atención, el uso del mes y el rubro) · Plan (todo lo del
 * plan y la IA) · Equipo y canales · Historial (la actividad y, al pie, la
 * zona de cuidado).
 */
import { useCallback, useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Ban,
  Check,
  LifeBuoy,
  Pencil,
  Play,
  RotateCcw,
  Trash2,
  UserMinus,
  UserPlus,
} from '@/components/iconos';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { colores } from '@/lib/color-marca';
import {
  ApiError,
  superApi,
  PLAN_A_MEDIDA,
  type FichaEmpresaSuper,
  type Invitacion,
  type PlantillaId,
  type TeamRole,
  type TipoNegocio,
} from '@/lib/crm-api';
import { hace, plural, usd } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { ORDEN_TIPOS, TIPOS } from '@/crm/lib/turnos-tipo';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Chip } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { InvitacionLista } from './alta';
import { Alertas, Bloque, entrarComoSoporte, ESTADO_CUENTA, ESTADO_EMPRESA, MarcaBeta, MarcaDemo, MarcaDueno, NOMBRE_PLANTILLA, nombreDelPlan, PROVEEDOR, RED, ROL, textoAuditoria, textoPersonas, agruparHistorial } from './comun';
import { ZernioEmpresa } from './empresa-canales';
import { PlanEmpresaBloque } from './plan-empresa';
import { EntrarComoDueno, useMiLugarEn } from '../entrar-como-dueno';
import { problemaDeDireccion } from '@/lib/nombres-reservados';
import { MARCA } from '@/lib/marca';

export { textoAuditoria } from './comun';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Cambio rápido de rubro (B2): uno solo, y en Turnos, con su tipo de negocio. */
const RUBROS_RAPIDOS: { id: string; nombre: string; plantilla: PlantillaId; tipo?: TipoNegocio }[] = [
  { id: 'ventas', nombre: 'Ventas', plantilla: 'ventas' },
  { id: 'inmobiliaria', nombre: 'Inmobiliaria', plantilla: 'inmobiliaria' },
  ...ORDEN_TIPOS.map((t) => ({ id: `turnos-${t}`, nombre: TIPOS[t].titulo, plantilla: 'turnos' as PlantillaId, tipo: t })),
];

type Pestana = 'resumen' | 'plan' | 'equipo' | 'historial';
const PESTANAS: { id: Pestana; nombre: string }[] = [
  { id: 'resumen', nombre: 'Resumen' },
  { id: 'plan', nombre: 'Plan' },
  { id: 'equipo', nombre: 'Equipo y canales' },
  { id: 'historial', nombre: 'Historial' },
];
/** Las pestañas de antes (links viejos) caen en la de ahora. */
const PESTANA_VIEJA: Record<string, Pestana> = { canales: 'equipo', uso: 'resumen', actividad: 'historial', cuidado: 'historial' };

/** Una fila de uso con su barra contra el tope (sin tope, sin barra). */
function Uso({ etiqueta, valor, tope, texto }: { etiqueta: string; valor: number; tope?: number | null; texto: string }) {
  const pct = tope ? Math.min(100, (valor / tope) * 100) : null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-2sm">
        <span className="text-ink-soft">{etiqueta}</span>
        <span className="font-medium tabular-nums">{texto}</span>
      </div>
      {pct !== null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-paper-3" aria-hidden="true">
          <div className={cn('h-full rounded-full', pct >= 100 ? 'bg-rojo-punto' : pct >= 80 ? 'bg-amarillo' : 'bg-ink/60')} style={{ width: `${valor > 0 ? Math.max(3, pct) : 0}%` }} />
        </div>
      )}
    </div>
  );
}

function Invitar({
  id,
  open,
  onOpenChange,
  onListo,
}: {
  id: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onListo: () => void;
}) {
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [rol, setRol] = useState<TeamRole>('owner');
  const [mail, setMail] = useState(false);
  const [inv, setInv] = useState<Invitacion | null>(null);
  useEffect(() => {
    if (!open) return;
    setNombre('');
    setEmail('');
    setRol('owner');
    setMail(false);
    setInv(null);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg">
            {inv ? 'Invitación lista' : 'Invitar a la empresa'}
          </DialogTitle>
        </DialogHeader>
        {inv ? (
          <InvitacionLista inv={inv} onCerrar={() => onOpenChange(false)} />
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const datos = { nombre: nombre.trim(), email: email.trim(), rol, mandar_mail: mail };
                setInv(
                  await superApi.invitar(id, datos).catch(async (err: unknown) => {
                    // Invitar el propio mail de Super Admin suele ser sin querer (P7)
                    if (err instanceof ApiError && err.code === 'mail_super_admin' && await preguntar(`${err.message}\n\n¿Invitarte igual?`)) {
                      return superApi.invitar(id, { ...datos, confirmar: true });
                    }
                    throw err;
                  }),
                );
                onListo();
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          >
            <Input
              autoFocus
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Nombre"
              required
              aria-label="Nombre"
            />
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Mail (cualquiera, no hace falta Gmail)"
              required
              aria-label="Mail"
            />
            <select
              value={rol}
              onChange={(e) => setRol(e.target.value as TeamRole)}
              className="h-9 rounded-md border border-line-strong bg-sheet px-2.5 text-2sm text-ink lg:h-8"
              aria-label="Rol"
            >
              {(['owner', 'admin', 'vendedor', 'viewer'] as TeamRole[]).map(
                (r) => (
                  <option key={r} value={r}>
                    {ROL[r]}
                  </option>
                ),
              )}
            </select>
            <label className="flex items-center justify-between gap-3 text-sm">
              Mandarle la invitación por mail
              <Switch checked={mail} onCheckedChange={setMail} />
            </label>
            <div className="flex justify-end">
              <Button type="submit" disabled={!nombre.trim() || !email.trim()}>
                Invitar
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function Empresa() {
  const { id = '' } = useParams<{ id: string }>();
  const miLugar = useMiLugarEn(id);
  const [params, setParams] = useSearchParams();
  const pedida = params.get('pestana') ?? '';
  const pestana: Pestana = PESTANAS.some((p) => p.id === pedida) ? (pedida as Pestana) : (PESTANA_VIEJA[pedida] ?? 'resumen');
  const [f, setF] = useState<FichaEmpresaSuper | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invitar, setInvitar] = useState(false);
  const [suspender, setSuspender] = useState(false);
  const [revisarOnboarding, setRevisarOnboarding] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [renombrar, setRenombrar] = useState<string | null>(null);
  // ON6: la dirección de su página (sin nombres reservados)
  const [direccion, setDireccion] = useState<string | null>(null);
  const [eliminar, setEliminar] = useState(false);
  const [nombreConfirmado, setNombreConfirmado] = useState('');
  const navigate = useNavigate();

  const cargar = useCallback(() => {
    superApi
      .empresa(id)
      .then(setF)
      .catch((e) => setError((e as Error).message));
  }, [id]);
  useEffect(cargar, [cargar]);
  const nombreActual = f?.empresa.nombre;
  useEffect(() => {
    if (nombreActual) document.title = `${nombreActual} · Super Admin`;
  }, [nombreActual]);

  const irA = (p: Pestana) => {
    const q = new URLSearchParams(params);
    if (p === 'resumen') q.delete('pestana');
    else q.set('pestana', p);
    setParams(q, { replace: true });
  };

  async function hacer(fn: () => Promise<FichaEmpresaSuper>, aviso: string) {
    setTrabajando(true);
    try {
      setF(await fn());
      toast.success(aviso);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setTrabajando(false);
    }
  }

  if (error) return <p className="text-ink-soft">{error}</p>;
  if (!f) return <Skeleton className="h-96 w-full rounded-xl" />;
  const e = f.empresa;
  const estado = ESTADO_EMPRESA[e.estado];
  const mes = f.consumo[0];
  const activos = f.equipo.filter((m) => m.status === 'activo').length;
  // S6: el plan cuenta también las invitaciones (como lo ve la empresa en su Plan)
  const invitadas = f.equipo.filter((m) => m.status === 'pendiente').length;
  const topePersonas = e.empresa_dueno || typeof e.plan?.usuarios !== 'number' ? null : e.plan.usuarios + (e.plan.extras?.usuarios ?? 0);
  const problemas = f.alertas.filter((a) => a.nivel === 'problema').length;

  function alternarPlantilla(p: PlantillaId) {
    const ya = e.plantillas.includes(p);
    let nuevas = ya ? e.plantillas.filter((x) => x !== p) : [...e.plantillas, p];
    if (!ya && p === 'ventas') nuevas = nuevas.filter((x) => x !== 'inmobiliaria');
    if (!ya && p === 'inmobiliaria') nuevas = nuevas.filter((x) => x !== 'ventas');
    if (!nuevas.length) return toast.error('Tiene que quedar al menos un rubro');
    if (nuevas.length > 1 && e.plan?.id !== PLAN_A_MEDIDA && !e.empresa_dueno) return toast.error('Un rubro por cliente: para sumarle otro, pasalo al plan Personalizado (pestaña Plan).');
    hacer(() => superApi.cambiar(e.id, { plantillas: nuevas }), 'Rubro guardado');
  }

  return (
    <div className="flex flex-col gap-5">
      <Link to="/super/empresas" className="inline-flex items-center gap-1 self-start text-2sm text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> Empresas
      </Link>

      <header className="flex flex-wrap items-start gap-4">
        {e.logo_url ? (
          <img src={e.logo_url} alt="" className="size-14 rounded-2xl border border-borde-suave bg-panel shadow-apoyado object-contain" />
        ) : (
          <span className="flex size-14 items-center justify-center rounded-xl text-xl font-semibold" style={{ background: colores(e.color).fondo, color: colores(e.color).texto }}>
            {e.nombre.charAt(0)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          {renombrar === null ? (
            <h1 className="flex items-center gap-1.5 text-[1.75rem] leading-[2.125rem] font-semibold tracking-[-0.03em] sm:text-[2rem] sm:leading-[2.375rem]">
              <span className="min-w-0 break-words">{e.nombre}</span>
              <Button variant="ghost" size="icon" className="shrink-0" aria-label="Cambiar el nombre" onClick={() => setRenombrar(e.nombre)}>
                <Pencil className="size-4" />
              </Button>
            </h1>
          ) : (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={async (ev) => {
                ev.preventDefault();
                const nuevo = renombrar.trim();
                if (nuevo === e.nombre) return setRenombrar(null);
                if (await hacer(() => superApi.cambiar(e.id, { nombre: nuevo }), 'Nombre cambiado')) setRenombrar(null);
              }}
            >
              <Input autoFocus onFocus={(ev) => ev.target.select()} aria-label="Nombre de la empresa" value={renombrar} maxLength={120} onChange={(ev) => setRenombrar(ev.target.value)} className="max-w-[320px]" />
              <Button type="submit" disabled={trabajando || renombrar.trim().length < 2}>
                Guardar
              </Button>
              <Button type="button" variant="ghost" onClick={() => setRenombrar(null)}>
                Cancelar
              </Button>
            </form>
          )}
          <p className="mt-1 flex flex-wrap items-center gap-x-1 text-2sm text-ink-soft">
            {[e.ciudad, `desde ${hace(e.creada_at)}`].filter(Boolean).join(' · ')}
            {e.slug && direccion === null && (
              <>
                {' · '}
                <span data-direccion-actual>/{e.slug}</span>
                <button type="button" className="rounded-md p-0.5 text-ink-soft hover:text-ink" aria-label="Cambiar la dirección de la página" onClick={() => setDireccion(e.slug ?? '')}>
                  <Pencil className="size-3.5" />
                </button>
              </>
            )}
          </p>
          {direccion !== null && (
            <form
              className="mt-2 flex max-w-[520px] flex-col gap-1.5"
              data-cambiar-direccion
              onSubmit={async (ev) => {
                ev.preventDefault();
                const nueva = direccion.trim().toLowerCase();
                if (nueva === e.slug) return setDireccion(null);
                if (problemaDeDireccion(nueva)) return;
                if (await hacer(() => superApi.cambiar(e.id, { direccion: nueva }), 'Dirección cambiada')) setDireccion(null);
              }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-2sm text-ink-soft">/</span>
                <Input autoFocus aria-label="Dirección de la página" value={direccion} maxLength={50} onChange={(ev) => setDireccion(ev.target.value.toLowerCase())} className="max-w-[260px]" />
                <Button type="submit" disabled={trabajando || !!problemaDeDireccion(direccion)}>
                  Guardar
                </Button>
                <Button type="button" variant="ghost" onClick={() => setDireccion(null)}>
                  Cancelar
                </Button>
              </div>
              {problemaDeDireccion(direccion) ? (
                <p role="alert" className="text-2xs text-rojo" data-direccion-problema>
                  {problemaDeDireccion(direccion)}
                </p>
              ) : (
                <p className="text-2xs text-ink-soft">Ojo: los links que ya mandó con la dirección vieja dejan de andar.</p>
              )}
            </form>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {e.empresa_dueno && <MarcaDueno />}
            {e.demo && <MarcaDemo />}
            {e.beta && <MarcaBeta />}
            <Chip tono={estado.tono}>{e.suspendida_at && !e.archivada_at ? `Suspendida: ${e.suspendida_motivo}` : estado.texto}</Chip>
            {/* S3: el nombre del catálogo (no la copia vieja guardada en la empresa) */}
            <Chip>{nombreDelPlan(e.plan)}</Chip>
            {e.plantillas.map((p) => (
              <Chip key={p}>{NOMBRE_PLANTILLA[p]}</Chip>
            ))}
          </div>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        {/* CV-178: donde soy parte (Halyon Team), entro como dueño; soporte queda para revisar como la ve otro */}
        <EntrarComoDueno id={e.id} className="w-full sm:w-auto" />
        <Button
          variant={miLugar ? 'outline' : undefined}
          className="w-full sm:w-auto"
          data-entrar-soporte={e.id}
          disabled={!!e.archivada_at}
          onClick={async () => {
            try {
              await entrarComoSoporte(e.id);
            } catch (err) {
              toast.error((err as Error).message);
            }
          }}
        >
          <LifeBuoy /> Entrar como soporte
        </Button>
        </div>
      </header>

      <Segmentado
        etiqueta="Secciones de la empresa"
        rol="tab"
        actual={pestana}
        onCambio={irA}
        opciones={PESTANAS.map((p) => ({
          id: p.id,
          nombre: (
            <>
              {p.nombre}
              {p.id === 'resumen' && problemas > 0 && <span className="inline-flex size-4 items-center justify-center rounded-full bg-rojo-punto text-2xs text-white">{problemas}</span>}
            </>
          ),
          // S6: "Equipo y canales" sin número (sumaba personas y cuentas)
          cantidad: undefined,
        }))}
      />

      {pestana === 'resumen' && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex flex-col gap-5">
            <Bloque titulo="Qué necesita atención">
              {f.alertas.length ? <Alertas alertas={f.alertas} max={10} completas /> : <p className="text-2sm text-ink-soft">Nada: está todo en orden.</p>}
            </Bloque>
            <Bloque titulo="Rubro" ayuda="Un rubro por cliente (para dos, el plan Personalizado). Para revisarlo como lo ve la empresa: “Entrar como soporte”. No se borra nada.">
              <div className="flex flex-col gap-2" data-rubro-rapido>
                <span className="text-2sm font-medium">Rubro y tipo de negocio <span className="font-normal text-ink-soft">(el cliente lo ve fijo)</span></span>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cambio rápido de rubro">
                  {RUBROS_RAPIDOS.map((r) => {
                    const on = e.plantillas.length === 1 && e.plantillas[0] === r.plantilla && (!r.tipo || (e.tipo_negocio ?? 'servicios') === r.tipo);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        data-rubro={r.id}
                        disabled={trabajando}
                        onClick={() => !on && hacer(() => superApi.cambiar(e.id, { plantillas: [r.plantilla], ...(r.tipo ? { tipo_negocio: r.tipo } : {}) }), `Rubro: ${r.nombre}`)}
                        className={cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-2sm font-medium transition-colors disabled:opacity-60 lg:h-7', on ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}
                      >
                        {on && <Check className="size-3.5" strokeWidth={3} />}
                        {r.nombre}
                      </button>
                    );
                  })}
                </div>
              </div>
              {(e.plan?.id === PLAN_A_MEDIDA || e.empresa_dueno || e.plantillas.length > 1) && (
                <>
              <span className="border-t border-line-soft pt-3 text-2sm font-medium">Combinar rubros <span className="font-normal text-ink-soft">(plan Personalizado)</span></span>
              <div className="flex flex-wrap gap-2">
                {(['ventas', 'inmobiliaria', 'turnos'] as PlantillaId[]).map((p) => {
                  const on = e.plantillas.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      disabled={trabajando}
                      onClick={() => alternarPlantilla(p)}
                      className={cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-2sm font-medium transition-colors disabled:opacity-60 lg:h-7', on ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}
                    >
                      {on && <Check className="size-3.5" strokeWidth={3} />}
                      {NOMBRE_PLANTILLA[p]}
                    </button>
                  );
                })}
              </div>
                </>
              )}
            </Bloque>
          </div>
          <div className="flex flex-col gap-5">
            <Bloque titulo={`Uso de ${MESES[new Date().getMonth()]}`}>
              <div className="flex flex-col gap-3.5">
                <Uso etiqueta="Mensajes" valor={mes ? mes.mensajes_recibidos + mes.mensajes_enviados : 0} texto={String(mes ? mes.mensajes_recibidos + mes.mensajes_enviados : 0)} />
                <Uso etiqueta="Turnos nuevos" valor={mes?.turnos ?? 0} texto={String(mes?.turnos ?? 0)} />
                <Uso
                  etiqueta="IA"
                  valor={mes?.ia_usd ?? 0}
                  tope={e.empresa_dueno || e.plan?.funciones?.ia === false ? null : (e.tope_ia_usd ?? e.tope_ia_por_defecto) + e.ia_extra_usd_mes}
                  texto={e.plan?.funciones?.ia === false ? 'no incluida' : e.empresa_dueno ? usd(mes?.ia_usd ?? 0) : `${usd(mes?.ia_usd ?? 0)} de ${usd((e.tope_ia_usd ?? e.tope_ia_por_defecto) + e.ia_extra_usd_mes)}`}
                />
                <Uso
                  etiqueta="Personas"
                  valor={activos + invitadas}
                  tope={topePersonas}
                  texto={textoPersonas(activos, invitadas, topePersonas)}
                />
              </div>
              <dl className="grid grid-cols-2 gap-3 border-t border-line-soft pt-3 text-2sm">
                <div>
                  <dt className="text-2xs text-ink-soft">Última vez</dt>
                  <dd className="font-medium">{f.ultima_actividad ? hace(f.ultima_actividad) : 'Nunca entró'}</dd>
                </div>
                <div>
                  <dt className="text-2xs text-ink-soft">Primer ingreso</dt>
                  <dd className="font-medium">{e.primer_ingreso === 'pendiente' ? 'Todavía no' : 'Hecho'}</dd>
                </div>
              </dl>
            </Bloque>
            <Bloque titulo="Últimos meses">
              <table className="w-full text-2sm">
                <thead>
                  <tr className="text-2xs text-ink-soft">
                    <th className="pb-1.5 text-left font-medium">Mes</th>
                    <th className="pb-1.5 text-right font-medium">Mensajes</th>
                    <th className="pb-1.5 text-right font-medium">Turnos</th>
                    <th className="pb-1.5 text-right font-medium">IA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {f.consumo.map((c) => (
                    <tr key={c.mes}>
                      <td className="py-1.5 capitalize">{MESES[Number(c.mes.slice(5)) - 1]}</td>
                      <td className="py-1.5 text-right tabular-nums" title={c.mensajes_bot ? `${c.mensajes_bot} del agente` : undefined}>
                        {c.mensajes_recibidos + c.mensajes_enviados}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{c.turnos}</td>
                      <td className="py-1.5 text-right tabular-nums">{usd(c.ia_usd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Bloque>
          </div>
        </div>
      )}

      {pestana === 'plan' && (
        <Bloque titulo="Plan" ayuda="Los topes y las funciones del plan se respetan solos: al invitar gente, conectar cuentas y usar la IA.">
          <PlanEmpresaBloque key={`${e.id}-${JSON.stringify(e.plan)}-${e.ia_extra_usd_mes}-${e.prueba_hasta ?? ''}`} empresa={e} gastado={mes?.ia_usd ?? 0} trabajando={trabajando} hacer={hacer} />
        </Bloque>
      )}

      {pestana === 'equipo' && (
        <div className="flex flex-col gap-5">
        <Bloque
          titulo="Equipo"
          ayuda={e.plan?.usuarios ? `El plan incluye ${plural(e.plan.usuarios + (e.plan.extras?.usuarios ?? 0), 'persona', 'personas')}.` : undefined}
          accion={
            <Button size="sm" variant="outline" onClick={() => setInvitar(true)}>
              <UserPlus /> Invitar
            </Button>
          }
        >
          <ul className="flex flex-col divide-y divide-line-soft">
            {f.equipo.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{m.name || m.email}</span>
                  <span className="truncate text-2xs text-ink-soft">
                    {m.email} · {ROL[m.role] ?? m.role}
                  </span>
                </span>
                {m.status === 'pendiente' ? <Chip tono="ambar">Invitación sin aceptar</Chip> : <span className="text-2xs text-ink-soft">{m.last_active_at ? hace(m.last_active_at) : 'Nunca entró'}</span>}
                {/* CV-146: una invitación sin aceptar se cancela (con su nombre, no con el ícono de sacar a alguien) */}
                <Button
                  size={m.status === 'pendiente' ? 'sm' : 'icon'}
                  variant="ghost"
                  aria-label={m.status === 'pendiente' ? `Cancelar la invitación de ${m.email}` : `Sacar a ${m.name || m.email}`}
                  title={m.status === 'pendiente' ? 'Cancelar la invitación' : 'Sacar del equipo'}
                  data-cancelar-invitacion={m.status === 'pendiente' ? '' : undefined}
                  onClick={async () => {
                    const pendiente = m.status === 'pendiente';
                    // Si es la única persona dueña activa (o la única dueña), se avisa: la empresa quedaría sin dueño
                    const otrosDuenos = f.equipo.filter((x) => x.id !== m.id && x.role === 'owner' && x.status === 'activo').length;
                    const sinDueno = m.role === 'owner' && otrosDuenos === 0;
                    const texto = pendiente
                      ? `¿Cancelar la invitación de ${m.email} a ${e.nombre}? Ese mail ya no va a poder entrar con esta invitación.${sinDueno ? ' Ojo: es la única persona dueña de la empresa.' : ''}`
                      : `¿Sacar a ${m.name || m.email} de ${e.nombre}? Deja de entrar al instante.${sinDueno ? ' Ojo: es la única persona dueña de la empresa.' : ''}`;
                    if (!(await preguntar(texto, pendiente ? { titulo: 'Cancelar la invitación', si: 'Cancelar la invitación' } : undefined))) return;
                    try {
                      await superApi.sacarDelEquipo(e.id, m.id);
                      toast.success(pendiente ? 'Invitación cancelada' : 'La sacamos del equipo');
                      cargar();
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                >
                  {m.status === 'pendiente' ? 'Cancelar' : <UserMinus className="size-4" />}
                </Button>
              </li>
            ))}
          </ul>
        </Bloque>
          <Bloque titulo="Cuentas de la empresa" ayuda="Lo que ve la empresa en Configuración → Canales, con la salud de cada cuenta.">
            {f.canales.length ? (
              <ul className="flex flex-col divide-y divide-line-soft">
                {f.canales.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">{c.nombre}</span>
                      <span className="truncate text-2xs text-ink-soft">
                        {[RED[c.canal], c.detalle, PROVEEDOR[c.proveedor] ?? c.proveedor].filter(Boolean).join(' · ')}
                        {c.ultimo_error ? ` · ${c.ultimo_error}` : ''}
                      </span>
                      {c.canal !== 'email' && (
                        <span className="text-2xs text-ink-soft">
                          Recibió {c.ultimo_recibido ? hace(c.ultimo_recibido) : 'nunca'} · mandó {c.ultimo_enviado ? hace(c.ultimo_enviado) : 'nunca'}
                        </span>
                      )}
                    </span>
                    <Chip tono={ESTADO_CUENTA[c.estado].tono}>{ESTADO_CUENTA[c.estado].texto}</Chip>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-2sm text-ink-soft">Todavía no conectó ninguna. El dueño conecta su WhatsApp en el primer ingreso.</p>
            )}
          </Bloque>
          <Bloque titulo="Asignar una cuenta de Zernio">
            <ZernioEmpresa empresaId={e.id} onCambio={cargar} />
          </Bloque>
        </div>
      )}

      {pestana === 'historial' && (
        <div className="flex flex-col gap-5">
        <Bloque
          titulo={`Lo que hizo ${MARCA.nombre} en esta empresa`}
          accion={
            <Link to={`/super/sistema?pestana=actividad&empresa=${e.id}`} className="text-2sm font-medium text-ink-soft hover:text-ink">
              Ver todo
            </Link>
          }
        >
          {f.auditoria.length ? (
            <ol className="flex flex-col gap-2.5">
              {agruparHistorial(f.auditoria, textoAuditoria).map(({ a, veces, resumen }) => (
                <li key={a.id} className="flex flex-col">
                  <span className="text-2sm">
                    {resumen ?? textoAuditoria(a)}
                    {veces > 1 && <span className="ms-1.5 text-2xs font-medium text-ink-soft tabular-nums">×{veces}</span>}
                  </span>
                  <span className="text-2xs text-ink-soft">
                    {hace(a.created_at)}
                    {a.actor_email ? ` · ${a.actor_email}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-2sm text-ink-soft">Sin movimientos de {MARCA.nombre} en esta empresa.</p>
          )}
        </Bloque>
        <Bloque titulo="Zona de cuidado" ayuda="Cosas que cortan el acceso de la empresa o borran datos. Todo queda en la actividad.">
          <ul className="flex flex-col divide-y divide-line-soft">
            {!e.archivada_at && (
              <li className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="text-sm">
                  Revisar el onboarding
                  <span className="block text-2xs text-ink-soft">Entrás como soporte y ves las preguntas de Pipo, el primer canal y la bienvenida, como un cliente nuevo.</span>
                </span>
                <Button variant="outline" disabled={trabajando} onClick={() => setRevisarOnboarding(true)}>
                  <RotateCcw /> Revisar
                </Button>
              </li>
            )}
            {!e.archivada_at && (
              <li className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="text-sm">
                  {e.suspendida_at ? 'Reactivar' : 'Suspender'}
                  <span className="block text-2xs text-ink-soft">{e.suspendida_at ? 'Vuelven a entrar todos.' : 'Nadie de la empresa entra hasta reactivarla. Los datos quedan.'}</span>
                </span>
                {e.suspendida_at ? (
                  <Button variant="outline" disabled={trabajando} onClick={() => hacer(() => superApi.reactivar(e.id), 'Empresa reactivada')}>
                    <Play /> Reactivar
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => setSuspender(true)}>
                    <Ban /> Suspender
                  </Button>
                )}
              </li>
            )}
            <li className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="text-sm">
                {e.archivada_at ? 'Recuperar' : 'Archivar'}
                <span className="block text-2xs text-ink-soft">{e.archivada_at ? 'Vuelve a la lista y a andar.' : 'Sale de la lista y nadie entra. Se puede recuperar.'}</span>
              </span>
              {e.archivada_at ? (
                <Button variant="outline" disabled={trabajando} onClick={() => hacer(() => superApi.desarchivar(e.id), 'Empresa recuperada')}>
                  <ArchiveRestore /> Recuperar
                </Button>
              ) : (
                <Button
                  variant="outline"
                  disabled={trabajando}
                  onClick={async () => (await preguntar(`¿Archivar ${e.nombre}? Sale de la lista y nadie de la empresa puede entrar. Se puede recuperar.`)) && hacer(() => superApi.archivar(e.id), 'Empresa archivada')}
                >
                  <Archive /> Archivar
                </Button>
              )}
            </li>
            <li className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="text-sm">
                Eliminar para siempre
                <span className="block text-2xs text-ink-soft">{e.archivada_at ? 'Borra clientes, charlas, turnos, archivos y equipo. No se puede deshacer.' : 'Primero hay que archivarla.'}</span>
              </span>
              <Button variant="destructive" disabled={!e.archivada_at} onClick={() => setEliminar(true)}>
                <Trash2 /> Eliminar
              </Button>
            </li>
          </ul>
        </Bloque>
        </div>
      )}

      <Invitar id={e.id} open={invitar} onOpenChange={setInvitar} onListo={cargar} />
      <Dialog open={eliminar} onOpenChange={setEliminar}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">Eliminar {e.nombre} para siempre</DialogTitle>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={async (ev) => {
              ev.preventDefault();
              setTrabajando(true);
              try {
                const r = await superApi.eliminar(e.id, nombreConfirmado.trim());
                toast.success(`Empresa eliminada (${r.archivos} archivos borrados)`);
                navigate('/super/empresas');
              } catch (err) {
                toast.error((err as Error).message);
              } finally {
                setTrabajando(false);
              }
            }}
          >
            <p className="text-2sm text-ink-soft">
              Se borran sus clientes, charlas, turnos, archivos y equipo, y <strong>no se puede deshacer</strong>. Queda anotado en la actividad. Para confirmar, escribí el nombre: <strong>{e.nombre}</strong>
            </p>
            <Input autoFocus value={nombreConfirmado} onChange={(ev) => setNombreConfirmado(ev.target.value)} placeholder={e.nombre} aria-label="Nombre de la empresa" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setEliminar(false)}>
                Cancelar
              </Button>
              <Button type="submit" variant="destructive" disabled={trabajando || nombreConfirmado.trim().toLowerCase() !== e.nombre.trim().toLowerCase()}>
                Eliminar para siempre
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={revisarOnboarding} onOpenChange={setRevisarOnboarding}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">¿Revisar el onboarding de {e.nombre}?</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3 text-2sm text-ink-soft">
            <p>Vas a entrar a la empresa como soporte y ver, en orden, lo mismo que un cliente nuevo:</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Las preguntas de Pipo: si da turnos o clases, a qué se dedica y el nombre.</li>
              <li>El primer canal para conectar y el "¡Listo!".</li>
              <li>La bienvenida a la beta.</li>
            </ol>
            <p>Es una vista previa: no crea, no conecta ni cambia nada. El dueño y su equipo no ven nada distinto. Queda en la actividad.</p>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setRevisarOnboarding(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={trabajando}
              onClick={() =>
                hacer(() => superApi.revisarOnboarding(e.id), 'Listo: entrando a revisar').then(async (ok) => {
                  if (!ok) return;
                  setRevisarOnboarding(false);
                  try {
                    await entrarComoSoporte(e.id);
                  } catch (err) {
                    toast.error((err as Error).message);
                  }
                })
              }
            >
              Sí, revisar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={suspender} onOpenChange={setSuspender}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">Suspender {e.nombre}</DialogTitle>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(ev) => {
              ev.preventDefault();
              hacer(() => superApi.suspender(e.id, motivo.trim()), 'Empresa suspendida').then((ok) => {
                if (!ok) return;
                setSuspender(false);
                setMotivo('');
              });
            }}
          >
            <p className="text-2sm text-ink-soft">Nadie de la empresa va a poder entrar hasta que la reactives. Los datos quedan guardados.</p>
            <Input autoFocus value={motivo} onChange={(ev) => setMotivo(ev.target.value)} placeholder="Motivo (ej: falta de pago)" aria-label="Motivo" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setSuspender(false)}>
                Cancelar
              </Button>
              <Button type="submit" variant="destructive" disabled={motivo.trim().length < 3 || trabajando}>
                Suspender
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
