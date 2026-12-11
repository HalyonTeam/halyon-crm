/**
 * "Completá tu registro" (Bloque 8): la persona entró (con Google o con el
 * link del mail) y todavía no tiene empresa. En vez de "no estás registrado",
 * pide lo que falta (nombre, teléfono, negocio y rubro; si lo dejó en
 * /registro ya viene cargado) y crea su empresa con la prueba de 14 días.
 *
 * CV-108: lo normal (puede armar su empresa, aunque todavía no confirmó el
 * mail si se registró con contraseña) ya no se ve como pantalla de entrada:
 * se abre la ventana de primeros pasos sobre el CRM de fondo (alta-pasos).
 * Acá quedan los casos raros: lo sacaron de un equipo, el registro cerrado o
 * una cuenta sin mail confirmado que no salió de nuestro registro.
 */
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { registroApi } from '@/lib/crm-api';
import { BORRADOR_VACIO, leerBorrador, paisSugerido, RUBROS_ALTA, type BorradorRegistro } from '@/lib/registro';
import { Skeleton } from '@/components/ui/skeleton';
import { AuthLayout } from './auth-layout';
import { AltaEnPasos } from './alta-pasos';
import { RegistroCerrado } from './registro-cerrado';
import { tituloDePagina } from '@/lib/marca';

type Pendiente = Awaited<ReturnType<typeof registroApi.pendiente>>;

export function CompletarRegistroPage() {
  const { user, signOut } = useAuth();
  const [p, setP] = useState<Pendiente | null>(null);
  const [b, setB] = useState<BorradorRegistro>(BORRADOR_VACIO);
  const [saliendo, setSaliendo] = useState(false);
  // CV-44: a quien sacaron de un equipo se le dice eso primero (y puede crear su propio CRM si quiere)
  const [crearPropio, setCrearPropio] = useState(false);

  useEffect(() => {
    document.title = tituloDePagina('Creá tu cuenta');
    registroApi
      .pendiente()
      .then((r) => {
        const borrador = leerBorrador();
        // CV-68: el rubro del sitio (o el de antes) preelige la tarjeta
        const plantilla = r.pendiente?.plantilla ?? borrador?.plantilla ?? null;
        const tipo = r.pendiente?.tipo_negocio ?? borrador?.tipo_negocio ?? null;
        const rubro = borrador?.rubro ?? RUBROS_ALTA.find((x) => x.plantilla === plantilla && (x.tipo ?? null) === (plantilla === 'turnos' ? (tipo ?? 'servicios') : null))?.id ?? null;
        setB({
          ...BORRADOR_VACIO,
          ...(borrador ?? {}),
          rubro,
          pais: borrador?.pais ?? paisSugerido(),
          nombre: r.pendiente?.nombre ?? borrador?.nombre ?? r.nombre_sugerido ?? '',
          telefono: r.pendiente?.telefono ?? borrador?.telefono ?? '',
          negocio: r.pendiente?.negocio ?? borrador?.negocio ?? '',
          plantilla: r.pendiente?.plantilla ?? borrador?.plantilla ?? null,
          tipo_negocio: r.pendiente?.tipo_negocio ?? borrador?.tipo_negocio ?? null,
          plan: borrador?.plan ?? null,
          utm: borrador?.utm ?? null,
          // Lo que dejó en /registro ya venía con los términos aceptados
          acepta: !!r.pendiente || !!borrador?.acepta,
        });
        // Después del borrador: la ventana arranca con lo que ya había escrito (y en su paso)
        setP(r);
      })
      .catch(() => setP({ ok: false, email: user?.email ?? null, verificado: false, nombre_sugerido: null, dias_prueba: 14, pendiente: null }));
  }, [user?.email]);

  // CV-108: el caso de siempre (puede armar su empresa) ya no va en la pantalla de entrada:
  // se abre la ventana de primeros pasos sobre el CRM de fondo
  const puedeCrear = !!p && (p.puede_crear ?? p.verificado);
  if (p && puedeCrear && p.registro_abierto !== false && (!p.ex_equipo || crearPropio)) {
    return <AltaEnPasos inicial={b} email={p.email} diasPrueba={p.dias_prueba} beta={!!p.beta} />;
  }


  return (
    <AuthLayout>
      {!p ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-1 w-full rounded-full" />
          <Skeleton className="mt-6 h-8 w-2/3 rounded-md" />
          <Skeleton className="h-5 w-full rounded-md" />
          <Skeleton className="mt-4 h-10 w-full rounded-md" />
          <Skeleton className="h-10 w-full rounded-md" />
        </div>
      ) : p.ex_equipo && !crearPropio ? (
        <div data-ex-equipo>
          <p className="text-xl leading-8 font-semibold tracking-[-0.02em]">Ya no formás parte del equipo de {p.ex_equipo.empresa}</p>
          <p className="mt-2 text-base text-ink-soft">Te sacaron del equipo, así que con este mail ya no entrás a su CRM. Si es un error, hablá con quien te invitó para que te vuelva a sumar.</p>
          {p.registro_abierto !== false && p.verificado && (
            <p className="mt-5 text-2sm text-ink-soft">
              ¿Querés tu propio CRM?{' '}
              <button type="button" onClick={() => setCrearPropio(true)} className="font-medium text-ink underline underline-offset-2">
                {p.beta ? 'Crealo gratis (estamos en beta)' : `Crealo con ${p.dias_prueba} días de prueba`}
              </button>
            </p>
          )}
        </div>
      ) : p.registro_abierto === false ? (
        <RegistroCerrado conEntrar={false} betaCompleta={!!p.beta_completa} />
      ) : (
        <>
          <p className="text-xl leading-8 font-semibold tracking-[-0.02em]">Falta confirmar tu mail</p>
          <p className="mt-2 text-base text-ink-soft">
            Para crear tu empresa necesitamos un mail confirmado. Entrá con Google, o registrate con tu mail y una contraseña. Si ya tenés cuenta, en la pantalla de entrar tocá
            &quot;¿Olvidaste tu contraseña?&quot;: con el link del mail queda confirmado.
          </p>
        </>
      )}

      {/* CV-76: con quién entró y cómo cambiar, en una línea al pie (antes era otra caja y otro botón) */}
      <div className="mt-10 flex flex-col gap-1.5 border-t border-line-soft pt-5 text-2sm text-ink-soft" data-entraste-como>
        {user?.email && (
          <p>
            Entraste como <span className="font-medium break-all text-ink">{user.email}</span>.{' '}
            <button
              type="button"
              className="inline-flex items-center gap-1 font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink disabled:opacity-60"
              disabled={saliendo}
              onClick={async () => {
                setSaliendo(true);
                try {
                  await signOut();
                } finally {
                  setSaliendo(false);
                }
              }}
            >
              Entrar con otra cuenta
            </button>
          </p>
        )}
        <p className="text-2xs">¿Te invitaron a una empresa que ya usa el CRM? Entrá con el mail de la invitación y la vas a ver.</p>
      </div>
    </AuthLayout>
  );
}
