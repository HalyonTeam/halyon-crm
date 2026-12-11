/**
 * Alta guiada de empresa (SA-4): 1 la empresa y su rubro, 2 el plan del
 * catálogo, 3 el dueño a invitar y 4 la invitación lista. Los canales los
 * conecta el dueño en su primer ingreso (WhatsApp) o después en Canales.
 */
import { useEffect, useState } from 'react';
import { precioDePlan } from '@/lib/crm-api';
import { preguntar } from '@/lib/preguntar';
import { ArrowLeft, ArrowRight, Check, Copy } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ApiError, superApi, type Invitacion, type PlanCatalogo, type PlantillaId, type TipoNegocio } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { ORDEN_TIPOS, TIPOS } from '@/crm/lib/turnos-tipo';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { usd } from '@/lib/formato';
import { MARCA } from '@/lib/marca';

type Plantilla = { id: PlantillaId; nombre: string; descripcion: string };
type Paso = 'empresa' | 'plan' | 'dueno';
const PASOS: { id: Paso; nombre: string }[] = [
  { id: 'empresa', nombre: 'Empresa' },
  { id: 'plan', nombre: 'Plan' },
  { id: 'dueno', nombre: 'Dueño' },
];

/** Texto de invitación listo para mandar por WhatsApp o mail. */
export function InvitacionLista({ inv, onCerrar }: { inv: Invitacion; onCerrar: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-2sm text-ink-soft">
        {inv.mail
          ? `Le mandamos la invitación por mail a ${inv.email}. También podés pasársela por WhatsApp:`
          : `Pasale esta invitación a ${inv.email} por WhatsApp o por mail. Con "Es la primera vez" le llega un link para crear su contraseña (o entra con Google) y queda adentro.`}
      </p>
      <pre className="rounded-md bg-paper-2 p-4 font-sans text-2sm whitespace-pre-wrap">{inv.texto}</pre>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => navigator.clipboard.writeText(inv.texto).then(() => toast.success('Invitación copiada'))}>
          <Copy /> Copiar la invitación
        </Button>
        <Button variant="ghost" onClick={onCerrar}>
          Listo
        </Button>
      </div>
    </div>
  );
}

const limite = (n: number | null, uno: string, varios: string) => (n === null ? `${varios} sin límite` : `${n} ${n === 1 ? uno : varios}`);

export function resumenPlan(p: Pick<PlanCatalogo, 'usuarios' | 'cuentas_por_canal' | 'ia_usd_mes'> & { id?: string }) {
  // Plan Dueño (B3): sin topes por empresa
  if (p.id === 'dueno') return 'Sin tope de personas, cuentas ni IA (vale el tope general)';
  return [limite(p.usuarios, 'persona', 'personas'), limite(p.cuentas_por_canal, 'cuenta por canal', 'cuentas por canal'), p.ia_usd_mes === null ? 'IA a convenir' : `IA ${usd(p.ia_usd_mes)}/mes`].join(' · ');
}

export function Alta({
  open,
  onOpenChange,
  plantillas,
  onCreada,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  plantillas: Plantilla[];
  onCreada: () => void;
}) {
  const [paso, setPaso] = useState<Paso>('empresa');
  const [nombre, setNombre] = useState('');
  const [elegidas, setElegidas] = useState<PlantillaId[]>(['ventas']);
  // T1 (Bloque 15): si da turnos, de a uno, clases o mesas
  const [tipo, setTipo] = useState<TipoNegocio>('servicios');
  const [ciudad, setCiudad] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [planes, setPlanes] = useState<PlanCatalogo[] | null>(null);
  const [plan, setPlan] = useState<string>('negocio');
  const [dueno, setDueno] = useState('');
  const [email, setEmail] = useState('');
  const [ia, setIa] = useState(true);
  const [mail, setMail] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [listo, setListo] = useState<{ id: string; nombre: string; inv: Invitacion } | null>(null);

  useEffect(() => {
    if (!open) return;
    setPaso('empresa');
    setNombre('');
    setElegidas(['ventas']);
    setTipo('servicios');
    setCiudad('');
    setDescripcion('');
    setPlan('negocio');
    setDueno('');
    setEmail('');
    setIa(true);
    setMail(false);
    setListo(null);
    superApi
      .planes()
      .then((ps) => setPlanes(ps.filter((p) => p.activo)))
      .catch(() => setPlanes([]));
  }, [open]);

  function alternar(id: PlantillaId) {
    setElegidas((xs) => {
      if (xs.includes(id)) return xs.length > 1 ? xs.filter((x) => x !== id) : xs;
      // Inmobiliaria ya incluye ventas
      const sin = id === 'ventas' ? xs.filter((x) => x !== 'inmobiliaria') : id === 'inmobiliaria' ? xs.filter((x) => x !== 'ventas') : xs;
      return [...sin, id];
    });
  }

  const mailValido = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const puede: Record<Paso, boolean> = {
    empresa: nombre.trim().length >= 2 && elegidas.length > 0,
    plan: !!plan,
    dueno: !!dueno.trim() && mailValido,
  };
  const indice = PASOS.findIndex((p) => p.id === paso);

  async function crear() {
    setGuardando(true);
    try {
      const datos = {
        nombre: nombre.trim(),
        plantillas: elegidas,
        ...(elegidas.includes('turnos') ? { tipo_negocio: tipo } : {}),
        ...(ciudad.trim() ? { ciudad: ciudad.trim() } : {}),
        ...(descripcion.trim() ? { descripcion: descripcion.trim() } : {}),
        ia,
        plan_id: plan,
        dueno: { nombre: dueno.trim(), email: email.trim() },
        mandar_mail: mail,
      };
      const r = await superApi.alta(datos).catch(async (err: unknown) => {
        // Invitar el propio mail de Super Admin suele ser sin querer (P7)
        if (err instanceof ApiError && err.code === 'mail_super_admin' && await preguntar(`${err.message}\n\n¿Invitarte igual?`)) {
          return superApi.alta({ ...datos, confirmar: true });
        }
        throw err;
      });
      setListo({ id: r.empresa.id, nombre: r.empresa.nombre, inv: r.invitacion });
      onCreada();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        {listo ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-lg">
                <span className="flex size-7 items-center justify-center rounded-full bg-verde text-white">
                  <Check className="size-4" strokeWidth={3} />
                </span>
                {listo.nombre} está lista
              </DialogTitle>
              <DialogDescription className="text-2sm text-ink-soft">
                Cuando el dueño entre, el primer ingreso lo guía: logo, horarios, equipo y su WhatsApp.
              </DialogDescription>
            </DialogHeader>
            <InvitacionLista inv={listo.inv} onCerrar={() => onOpenChange(false)} />
            <Link to={`/super/empresas/${listo.id}`} className="text-2sm text-ink-soft underline underline-offset-4 hover:text-ink">
              Ver la ficha de la empresa
            </Link>
          </>
        ) : (
          <form
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!puede[paso]) return;
              if (paso === 'dueno') crear();
              else setPaso(PASOS[indice + 1].id);
            }}
          >
            <DialogHeader>
              <DialogTitle className="text-lg">Empresa nueva</DialogTitle>
              <ol className="flex items-center gap-2 pt-1 text-2xs" aria-label="Pasos">
                {PASOS.map((p, i) => (
                  <li key={p.id} className="flex items-center gap-2">
                    <span
                      className={cn(
                        'flex size-5 items-center justify-center rounded-full border text-2xs font-semibold',
                        i < indice ? 'opcion-elegida' : i === indice ? 'border-ink text-ink' : 'border-line-strong text-ink-faint',
                      )}
                    >
                      {i < indice ? <Check className="size-3" strokeWidth={3} /> : i + 1}
                    </span>
                    <span className={i === indice ? 'font-medium text-ink' : 'text-ink-soft'}>{p.nombre}</span>
                    {i < PASOS.length - 1 && <span className="h-px w-4 bg-line-strong" />}
                  </li>
                ))}
              </ol>
            </DialogHeader>

            {paso === 'empresa' && (
              <>
                <label className="flex flex-col gap-1.5">
                  <span className="text-2sm font-medium">Nombre de la empresa</span>
                  <Input autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Inmobiliaria del Lago" />
                </label>
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1.5 text-2sm font-medium">Rubro</legend>
                  {plantillas.map((p) => {
                    const on = elegidas.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => alternar(p.id)}
                        className={cn('flex w-full min-w-0 items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors', on ? 'opcion-elegida' : 'border-line-strong hover:bg-paper-2')}
                      >
                        <span className={cn('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border', on ? 'border-primario bg-primario text-primario-texto' : 'border-line-strong')}>
                          {on && <Check className="size-3.5" strokeWidth={3} />}
                        </span>
                        <span className="flex flex-col">
                          <span className="text-sm font-semibold">{p.nombre}</span>
                          <span className="text-2sm text-ink-soft">{p.descripcion}</span>
                        </span>
                      </button>
                    );
                  })}
                  <p className="text-2xs text-ink-soft">Se pueden combinar (ej. Ventas y Turnos). Inmobiliaria ya incluye todo lo de Ventas.</p>
                </fieldset>
                {elegidas.includes('turnos') && (
                  <fieldset className="flex flex-col gap-2">
                    <legend className="mb-1.5 text-2sm font-medium">Tipo de negocio de turnos</legend>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo de negocio de turnos" data-super-tipo>
                  {ORDEN_TIPOS.map((id) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={tipo === id}
                      data-tipo={id}
                      onClick={() => setTipo(id)}
                      className={cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-2sm font-medium transition-colors lg:h-7', tipo === id ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}
                    >
                      {tipo === id && <Check className="size-3.5" strokeWidth={3} />}
                      {TIPOS[id].titulo}
                    </button>
                  ))}
                </div>
                    <p className="text-2xs text-ink-soft">Queda fijo para el cliente: lo cambia {MARCA.nombre}.</p>
                  </fieldset>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-2sm font-medium">Ciudad</span>
                    <Input value={ciudad} onChange={(e) => setCiudad(e.target.value)} placeholder="Tandil" />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-2sm font-medium">A qué se dedica</span>
                    <Input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Ej: alquiler y venta" />
                  </label>
                </div>
              </>
            )}

            {paso === 'plan' && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-2sm font-medium">Plan</legend>
                {planes === null ? (
                  <p className="text-2sm text-ink-soft">Cargando planes…</p>
                ) : (
                  planes.map((p) => {
                    const on = plan === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setPlan(p.id)}
                        className={cn('flex w-full min-w-0 items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors', on ? 'opcion-elegida' : 'border-line-strong hover:bg-paper-2')}
                      >
                        <span className={cn('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border', on ? 'border-primario bg-primario text-primario-texto' : 'border-line-strong')}>
                          {on && <Check className="size-3" strokeWidth={3} />}
                        </span>
                        <span className="flex min-w-0 flex-col">
                          <span className="text-sm font-semibold">
                            {p.nombre}
                            <span className="ms-2 font-normal text-ink-soft">{precioDePlan(p)}</span>
                          </span>
                          <span className="text-2sm text-ink-soft">{p.descripcion}</span>
                          <span className="text-2xs text-ink-soft">{resumenPlan(p)}</span>
                        </span>
                      </button>
                    );
                  })
                )}
                <label className="mt-1 flex items-center justify-between gap-3 rounded-md bg-paper-2 px-3.5 py-3 text-sm">
                  <span>
                    IA prendida
                    <span className="block text-2xs text-ink-soft">Agente de WhatsApp, respuestas sugeridas y copiloto. Se puede apagar después.</span>
                  </span>
                  <Switch checked={ia} onCheckedChange={setIa} />
                </label>
              </fieldset>
            )}

            {paso === 'dueno' && (
              <fieldset className="flex flex-col gap-3">
                <legend className="mb-1.5 text-2sm font-medium">Dueño o dueña a invitar</legend>
                <Input autoFocus value={dueno} onChange={(e) => setDueno(e.target.value)} placeholder="Nombre" aria-label="Nombre del dueño" />
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Mail (cualquiera, no hace falta Gmail)" aria-label="Mail del dueño" />
                <label className="flex items-center justify-between gap-3 rounded-md bg-paper-2 px-3.5 py-3 text-sm">
                  <span>
                    Mandarle la invitación por mail
                    <span className="block text-2xs text-ink-soft">Si no, te la damos para que se la pases vos.</span>
                  </span>
                  <Switch checked={mail} onCheckedChange={setMail} />
                </label>
              </fieldset>
            )}

            <div className="flex items-center gap-2">
              {indice > 0 && (
                <Button type="button" variant="ghost" onClick={() => setPaso(PASOS[indice - 1].id)}>
                  <ArrowLeft /> Atrás
                </Button>
              )}
              <Button type="button" variant="ghost" className="ms-auto" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={!puede[paso] || guardando}>
                {paso === 'dueno' ? (guardando ? 'Creando…' : 'Crear empresa') : 'Seguir'}
                {paso !== 'dueno' && <ArrowRight />}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
