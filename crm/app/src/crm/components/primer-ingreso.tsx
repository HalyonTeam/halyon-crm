/**
 * CV-109 (09/10, maqueta aprobada por Maxi: docs/diseno/propuestas/cv109-onboarding)
 * · el último paso del onboarding, ya adentro del CRM y con la empresa creada,
 * en la misma ventana que los anteriores (auth/alta-pasos) y con el CRM de
 * verdad de fondo:
 *   4. "¿Qué conectamos primero?": WhatsApp, Instagram o Facebook (el plan
 *      dice cuántos entran; lo de más se suma después en Canales).
 *   ¡Listo!: Pipo saluda y entra al CRM.
 * Lo demás (horarios, servicios, el logo, probar el agente) quedó en Hoy, en
 * Primeros pasos: Maxi pidió un onboarding corto.
 *
 * El canal se conecta por Canales (FB-G12): la ventana oficial de Meta y la
 * vuelta a este mismo paso (?primer_ingreso=whatsapp&cuenta=<id>, vale para
 * los tres canales). Con el mail sin confirmar no se conectan canales: primero
 * el código, acá mismo (CV-108).
 */
import { useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, Loader2 } from '@/components/iconos';
import { toast } from 'sonner';
import { invalidateWorkspaceCache, useWorkspace } from '@/crm/hooks/use-workspace';
import { useYo } from '@/crm/layout/components/user-menu';
import { canalesApi, negocioApi } from '@/lib/crm-api';
import { PipoAnimado } from '@/components/halyon/pipo-animado';
import { FormConfirmarMail } from '@/components/halyon/confirmar-mail';
import { LogoCanal } from '@/components/halyon/logos-canales';
import { type Direccion } from '@/components/halyon/pasos';
import { BotonOnboarding, GrupoOnboarding, PASO_FINAL_ONBOARDING, RenglonOnboarding, VentanaOnboarding } from '@/components/halyon/ventana-onboarding';

type CanalPrimero = 'whatsapp' | 'instagram' | 'facebook';
const CANALES: Array<{ id: CanalPrimero; nombre: string; texto: string }> = [
  { id: 'whatsapp', nombre: 'WhatsApp', texto: 'Lo más usado para turnos y consultas' },
  { id: 'instagram', nombre: 'Instagram', texto: 'Mensajes directos y comentarios' },
  { id: 'facebook', nombre: 'Facebook', texto: 'Messenger de tu página' },
];

export function PrimerIngreso({ alTerminar, vistaPrevia = false }: { alTerminar?: () => void; /** El Super Admin revisa el onboarding: siempre la elección y nada se conecta ni se guarda. */ vistaPrevia?: boolean } = {}) {
  const { workspace, me } = useWorkspace();
  const { nombre: miNombre } = useYo();
  const [paso, setPaso] = useState<'canal' | 'listo'>('canal');
  const [direccion, setDireccion] = useState<Direccion>(null);
  const [canal, setCanal] = useState<CanalPrimero>('whatsapp');
  const [conectado, setConectado] = useState<{ nombre: string; detalle: string | null } | null>(null);
  const [conectando, setConectando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [plan, setPlan] = useState<{ texto: string | null; lugar: Record<string, { hay: boolean; texto: string | null }> | null }>({ texto: null, lugar: null });
  const [params, setParams] = useSearchParams();
  const confirmada = useRef<string | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const idTitulo = useId();
  const primerNombre = miNombre.split(' ')[0];
  const negocio = workspace?.commercial_name || workspace?.name || '';

  // A la vuelta de la ventana oficial se confirma la cuenta
  useEffect(() => {
    if (params.get('primer_ingreso') !== 'whatsapp') return;
    const id = params.get('cuenta');
    const error = params.get('error');
    const avisada = params.get('accountId');
    const p = new URLSearchParams(params);
    ['primer_ingreso', 'cuenta', 'connected', 'accountId', 'error'].forEach((k) => p.delete(k));
    setParams(p, { replace: true });
    if (error || !id) {
      toast.error('No se terminó de conectar. Podés probar de nuevo.');
      return;
    }
    if (confirmada.current === id) return;
    confirmada.current = id;
    setConectando(true);
    canalesApi
      .confirmar(id, avisada)
      .then(({ cuenta }) => {
        setConectado({ nombre: cuenta.nombre, detalle: cuenta.detalle });
        toast.success('¡Quedó conectado!');
      })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setConectando(false));
  }, [params, setParams]);

  // Lo que deja el plan y si ya tiene un canal conectado (volvió a entrar)
  useEffect(() => {
    canalesApi
      .list()
      .then(({ cuentas, plan_canales, lugar }) => {
        setPlan({ texto: plan_canales ?? null, lugar: lugar ?? null });
        const c = cuentas.find((x) => CANALES.some((k) => k.id === x.canal) && x.estado === 'conectada');
        if (c && !vistaPrevia) setConectado((v) => v ?? { nombre: c.nombre, detalle: c.detalle });
      })
      .catch(() => {});
  }, [vistaPrevia]);

  useEffect(() => {
    if (direccion) titulo.current?.focus({ preventScroll: true });
  }, [paso, direccion]);

  async function conectar() {
    if (vistaPrevia) {
      toast('Es una vista previa: acá el cliente va a la ventana oficial de Meta.');
      return;
    }
    setConectando(true);
    try {
      const { url } = await canalesApi.conectar(canal, { volver: 'primer-ingreso' });
      window.location.href = url;
    } catch (err) {
      toast.error((err as Error).message);
      setConectando(false);
    }
  }

  async function terminar() {
    if (vistaPrevia) return alTerminar?.();
    setGuardando(true);
    try {
      await negocioApi.guardar({ primer_ingreso: 'hecho' });
      invalidateWorkspaceCache();
      alTerminar?.();
    } catch (e) {
      toast.error((e as Error).message);
      setGuardando(false);
    }
  }

  function aListo() {
    setDireccion('adelante');
    setPaso('listo');
  }

  if (paso === 'listo') {
    return (
      <VentanaOnboarding paso={PASO_FINAL_ONBOARDING} clave="listo" direccion={direccion} idTitulo={idTitulo} sinCabecera dato="listo">
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-7 text-center" data-listo>
          <PipoAnimado variante="grande" gesto="da-el-ok" className="listo-pipo mb-1.5 size-[140px]" />
          <h1 id={idTitulo} ref={titulo} tabIndex={-1} className="font-titulo max-w-[22ch] text-2xl leading-[1.12] font-[750] tracking-[-0.02em] text-balance outline-none">
            ¡Listo{primerNombre ? `, ${primerNombre}` : ''}! {negocio || 'Tu CRM'} ya está funcionando
          </h1>
          <p className="max-w-[36ch] leading-snug text-pretty text-ink-soft">
            Lo que falta (horarios, servicios, tu logo) te espera en Hoy, de a un paso. Y si necesitás algo, preguntame.
            {workspace?.prueba && <span data-listo-plan> Tenés {workspace.prueba.dias} días del plan {workspace.prueba.plan}, sin tarjeta.</span>}
          </p>
          <BotonOnboarding className="mx-auto mt-2.5 flex-none" onClick={terminar} disabled={guardando} data-listo-entrar>
            {guardando && <Loader2 className="animate-spin" />} Entrar al CRM <ArrowRight />
          </BotonOnboarding>
        </div>
      </VentanaOnboarding>
    );
  }

  const elegido = CANALES.find((c) => c.id === canal)!;
  const lleno = plan.lugar?.[canal]?.hay === false ? plan.lugar[canal]!.texto : null;
  return (
    <VentanaOnboarding
      paso={PASO_FINAL_ONBOARDING}
      clave="canal"
      direccion={direccion}
      gesto="senala"
      titulo={conectado ? '¡Ya estás conectado!' : '¿Qué conectamos primero?'}
      bajada={conectado ? 'Los mensajes de tus clientes ya entran a Chats.' : 'El último paso. Por ahí te escriben tus clientes y yo les respondo.'}
      idTitulo={idTitulo}
      tituloRef={titulo}
      onDespues={conectado ? undefined : aListo}
      dato="canal"
      pie={
        conectado ? (
          <BotonOnboarding onClick={aListo}>
            Seguir <ArrowRight />
          </BotonOnboarding>
        ) : workspace?.mail_sin_confirmar ? undefined : (
          <>
            <BotonOnboarding onClick={conectar} disabled={conectando || !!lleno} data-conectar-canal={canal}>
              {conectando ? <Loader2 className="animate-spin" /> : <LogoCanal canal={canal} className="size-[18px] brightness-0 invert dark:invert-0" />}
              Conectar {elegido.nombre}
            </BotonOnboarding>
          </>
        )
      }
    >
      {conectado ? (
        <div className="animar-entrada flex items-center gap-3 rounded-[18px] border border-(--borde) bg-(--caja) p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-verde text-white">
            <Check className="size-5" strokeWidth={3} />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold">{conectado.nombre}</span>
            {conectado.detalle && <span className="block text-[13.5px] text-ink-soft">{conectado.detalle}</span>}
          </span>
        </div>
      ) : workspace?.mail_sin_confirmar ? (
        // CV-108: con el mail sin confirmar no se conectan canales: primero el código, acá mismo
        <div className="flex flex-col gap-4" data-whatsapp-confirmar-mail>
          <p className="text-ink-soft">
            Antes, confirmá tu mail: escribí el código de 6 números que te mandamos{me?.email ? <> a <span className="font-medium break-all text-ink">{me.email}</span></> : null}.
          </p>
          <FormConfirmarMail onListo={invalidateWorkspaceCache} />
        </div>
      ) : (
        <>
          <GrupoOnboarding etiqueta="Qué canal conectar primero">
            {CANALES.map((c) => (
              <RenglonOnboarding key={c.id} dato={c.id} on={canal === c.id} onClick={() => setCanal(c.id)} icono={<LogoCanal canal={c.id} />} titulo={c.nombre} texto={c.texto} />
            ))}
          </GrupoOnboarding>
          {lleno ? (
            <p className="text-[13.5px] text-ambar">{lleno}</p>
          ) : (
            plan.texto && (
              <p className="flex items-center gap-2 text-[13px] text-ink-soft" data-plan-canales>
                <span className="shrink-0 rounded-full bg-(--caja-2) px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-ink">Tu plan</span>
                {/* "2 canales a elección (WhatsApp, Instagram o Facebook)": acá alcanza con lo primero */}
                {plan.texto.replace(/\s*\(.*?\)/g, '')}. Los demás, cuando quieras.
              </p>
            )
          )}
        </>
      )}
    </VentanaOnboarding>
  );
}
