/**
 * Registro propio (Bloque 8, 2.8): la página pública para probar Halyon sin
 * invitación.
 *
 * CV-108 (09/10, pedido de Maxi): acá va solo la cuenta. Con Google, o con el
 * mail y una contraseña (aceptando los términos). La cuenta se crea al toque
 * y entra; el código de 6 números que le llega al mail lo confirma ya adentro,
 * y los datos (su nombre, el negocio y a qué se dedica) van en la ventana de
 * primeros pasos sobre el CRM. Turnstile, los límites y los mails
 * descartables los sigue revisando la API antes de crear nada.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from '@/components/iconos';
import { useAuth } from '@/lib/auth-context';
import { ApiError, registroApi } from '@/lib/crm-api';
import { BORRADOR_VACIO, delSitio, guardarBorrador, leerBorrador, mailValido, NOMBRE_PLAN, type BorradorRegistro } from '@/lib/registro';
import { errorDeEntrada, fuerzaDeContrasena } from '@/lib/sesion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useBotonSobreElTeclado } from '@/components/halyon/pasos';
import { MARCA, tituloDePagina } from '@/lib/marca';
import { AuthLayout } from './auth-layout';
import { CampoContrasena } from './campo-contrasena';
import { GoogleIcon } from './google-icon';
import { Campo } from './registro-campos';
import { RegistroCerrado } from './registro-cerrado';
import { Turnstile, TURNSTILE_SITE_KEY } from './turnstile';

const DIAS_PRUEBA = 14;

/** Los términos y la privacidad, con sus links (se abren aparte). */
function TerminosLinks() {
  return (
    <>
      <Link to="/terminos" target="_blank" className="font-medium underline underline-offset-2">
        términos
      </Link>{' '}
      y la{' '}
      <Link to="/privacidad" target="_blank" className="font-medium underline underline-offset-2">
        política de privacidad
      </Link>
    </>
  );
}

export function RegistroPage() {
  const { signInWithGoogle, entrarConContrasena } = useAuth();
  // CV-49: lo que trae el link del sitio (rubro, plan y de dónde vino) gana sobre el borrador
  const [b, setB] = useState<BorradorRegistro>(() => ({ ...(leerBorrador() ?? BORRADOR_VACIO), ...delSitio(window.location.search) }));
  const [clave, setClave] = useState('');
  const [turnstile, setTurnstile] = useState<string | null>(null);
  // Cada token de Turnstile sirve una vez: si el envío falla, el widget saca otro
  const [reinicioTurnstile, setReinicioTurnstile] = useState(0);
  const [turnstileFallo, setTurnstileFallo] = useState(false);
  const [mandando, setMandando] = useState(false);
  const [entrando, setEntrando] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  useBotonSobreElTeclado(boton);
  const [error, setError] = useState<string | null>(null);
  const [yaTieneCuenta, setYaTieneCuenta] = useState<string | null>(null);
  const [tocado, setTocado] = useState(false);
  // 10/10 (Maxi): la contraseña va en un paso aparte (primero el mail, después la contraseña)
  const [etapa, setEtapa] = useState<'mail' | 'clave'>('mail');
  // En producción el registro se abre a propósito: mientras tanto se explica cómo pedir el alta
  const [abierto, setAbierto] = useState<boolean | null>(null);
  const [betaCompleta, setBetaCompleta] = useState(false);
  const [enBeta, setEnBeta] = useState(false);
  useEffect(() => {
    document.title = tituloDePagina('Creá tu cuenta');
    registroApi.estado().then((e) => {
      setAbierto(e.abierto);
      setBetaCompleta(e.betaCompleta);
      setEnBeta(e.beta);
    });
  }, []);
  const set = (c: Partial<BorradorRegistro>) => setB((x) => ({ ...x, ...c }));
  const fuerza = fuerzaDeContrasena(clave);
  const faltaMail = mailValido(b.email) ? [] : ['un mail válido'];
  const falta = etapa === 'mail' ? faltaMail : [...faltaMail, ...(fuerza.ok ? [] : ['una contraseña de 8 caracteres o más']), ...(b.acepta ? [] : ['aceptar los términos'])];
  const onToken = useCallback((t: string | null) => {
    setTurnstile(t);
    // Llegó la comprobación: el cartel de "esperá un segundo" ya no corre
    if (t) setError((e) => (e?.includes('comprobando que sos una persona') ? null : e));
  }, []);
  const onTurnstileFallo = useCallback((f: boolean) => setTurnstileFallo(f), []);

  async function registrarme(e: React.FormEvent) {
    e.preventDefault();
    setTocado(true);
    if (falta.length) return;
    if (etapa === 'mail') {
      setTocado(false);
      setEtapa('clave');
      return;
    }
    if (TURNSTILE_SITE_KEY && !turnstile) {
      setError(
        turnstileFallo
          ? 'No pudimos comprobar que sos una persona. Recargá la página y probá de nuevo; si sigue igual, probá con "Seguir con Google".'
          : 'Esperá un segundo: estamos comprobando que sos una persona (abajo de la contraseña). Si aparece una casilla, tocala.',
      );
      return;
    }
    setError(null);
    setYaTieneCuenta(null);
    setMandando(true);
    const email = b.email.trim().toLowerCase();
    try {
      const r = await registroApi.publico({ email, contrasena: clave, acepta_terminos: true, ...(turnstile ? { turnstile } : {}) });
      // L4: ese mail ya tiene cuenta: se dice y se ofrece entrar
      if (r.ya_tiene_cuenta) {
        setYaTieneCuenta(r.mensaje ?? 'Ese mail ya tiene una cuenta. Entrá con tu contraseña o con Google.');
        setReinicioTurnstile((n) => n + 1);
        setMandando(false);
        return;
      }
      // Lo del sitio (rubro, plan) y los términos aceptados siguen en la ventana de primeros pasos
      guardarBorrador({ ...b, email, acepta: true, paso: 0 });
      // Entra con su mail y su contraseña: la app sigue sola al CRM y abre los primeros pasos
      await entrarConContrasena(email, clave);
    } catch (err) {
      setReinicioTurnstile((n) => n + 1);
      setError(
        err instanceof ApiError
          ? err.status === 429
            ? 'Hubo muchos registros seguidos desde acá. Esperá un rato y probá de nuevo.'
            : err.status < 500
              ? err.message
              : 'No pudimos crear tu cuenta. Revisá tu conexión y probá de nuevo.'
          : (errorDeEntrada(err) ?? 'No pudimos entrar. Probá de nuevo en un momento.'),
      );
      setMandando(false);
    }
  }

  async function conGoogle() {
    // Lo del sitio queda para la ventana de primeros pasos (el mail viene de Google). Seguir con Google acepta los términos (lo dice abajo).
    guardarBorrador({ ...b, acepta: true, paso: 0 });
    setError(null);
    setEntrando(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-blocked')) setError('El navegador bloqueó la ventana de Google. Permití las ventanas emergentes para este sitio y probá de nuevo.');
      else if (!msg.includes('popup-closed') && !msg.includes('cancelled-popup')) setError(errorDeEntrada(err) ?? 'No pudimos entrar con Google. Revisá tu conexión y probá de nuevo.');
    } finally {
      setEntrando(false);
    }
  }

  if (abierto === false) {
    return (
      <AuthLayout>
        <RegistroCerrado betaCompleta={betaCompleta} />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <div className="paso-entra-adelante" data-registro>
        <h1 className="text-2xl leading-[1.15] font-semibold tracking-[-0.03em] text-balance">Probá {MARCA.nombre} gratis</h1>
        <p className="mt-2 text-base text-ink-soft">
          {enBeta ? 'Estamos en beta: mientras dure, tenés todo abierto y gratis, sin tarjeta.' : `${DIAS_PRUEBA} días con todo, sin tarjeta. Después seguís gratis con lo básico y no perdés nada.`}
        </p>
        {/* CV-49: el plan que eligió en el sitio */}
        {b.plan && b.plan !== 'gratis' && !enBeta && (
          <p className="mt-3 text-2sm text-ink-soft" data-plan-elegido={b.plan}>
            Elegiste el plan <span className="font-medium text-ink">{NOMBRE_PLAN[b.plan]}</span>: lo probás {DIAS_PRUEBA} días y después decidís.
          </p>
        )}

        {etapa === 'mail' && (
          <>
        <Button onClick={conGoogle} disabled={entrando || mandando} variant="outline" size="lg" className="mt-7 w-full gap-3" data-registro-google>
          <GoogleIcon />
          {entrando ? 'Entrando…' : 'Seguir con Google'}
        </Button>
        <p className="mt-2 text-center text-2xs text-ink-soft">
          Al seguir con Google aceptás los <TerminosLinks />.
        </p>
        <div className="my-5 flex items-center gap-3 text-2xs text-ink-faint" aria-hidden="true">
          <span className="h-px flex-1 bg-line-soft" />o con tu mail<span className="h-px flex-1 bg-line-soft" />
        </div>
          </>
        )}

        <form onSubmit={registrarme} className="flex flex-col gap-4" noValidate>
          {etapa === 'mail' ? (
            <Campo id="reg-mail" etiqueta="Tu mail" ayuda="Te mandamos un código para confirmarlo: lo escribís ya adentro.">
              <Input id="reg-mail" type="email" inputMode="email" autoComplete="username" enterKeyHint="next" value={b.email} onChange={(e) => set({ email: e.target.value })} variant="lg" required maxLength={200} data-reg-mail />
            </Campo>
          ) : (
            <>
              {/* El mail elegido, con "Cambiar"; y oculto para que el gestor de contraseñas lo guarde junto */}
              <p className="mt-6 flex items-center justify-between gap-3 rounded-xl bg-caja-2 px-4 py-3 text-sm" data-reg-mail-elegido>
                <span className="min-w-0 truncate">{b.email.trim()}</span>
                <button type="button" onClick={() => setEtapa('mail')} className="shrink-0 font-medium underline underline-offset-2">
                  Cambiar
                </button>
              </p>
              <input type="email" autoComplete="username" value={b.email.trim()} readOnly hidden />
              <CampoContrasena id="reg-clave" etiqueta="Creá una contraseña" valor={clave} onCambio={setClave} nueva />
            </>
          )}
          {etapa === 'clave' && (
          <label className="flex items-start gap-2.5 text-2sm">
            <input type="checkbox" checked={b.acepta} onChange={(e) => set({ acepta: e.target.checked })} className="mt-0.5 size-4 accent-[var(--acento)]" data-acepta />
            <span>
              Acepto los <TerminosLinks />.
            </span>
          </label>
          )}
          {/* Campo trampa para robots: una persona no lo ve */}
          <input type="text" name="sitio" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" value="" onChange={() => {}} />
          <Turnstile onToken={onToken} onFallo={onTurnstileFallo} accion="registro" reinicio={reinicioTurnstile} />
          {TURNSTILE_SITE_KEY && !turnstile && !turnstileFallo && (
            <p className="-mt-1 text-2xs text-ink-soft" data-turnstile-esperando>
              Comprobando que sos una persona… Si aparece una casilla, tocala.
            </p>
          )}
          {TURNSTILE_SITE_KEY && turnstileFallo && (
            <p role="alert" className="rounded-md bg-ambar-bg px-3 py-2.5 text-2sm text-ambar" data-turnstile-fallo>
              No pudimos hacer la comprobación de que sos una persona. Recargá la página o seguí con Google.
            </p>
          )}
          {tocado && falta.length > 0 && (
            <p role="alert" className="rounded-md bg-ambar-bg px-3 py-2.5 text-2sm text-ambar">
              Falta {falta.join(', ')}.
            </p>
          )}
          <Button ref={boton} type="submit" size="lg" disabled={mandando || entrando} className="mt-1" data-alta-seguir>
            {mandando ? <Loader2 className="animate-spin" /> : null}
            {etapa === 'mail' ? 'Seguir' : mandando ? 'Creando tu cuenta…' : 'Crear mi cuenta'}
          </Button>
        </form>

        {error && (
          <p role="alert" className="mt-4 rounded-md bg-rojo-bg px-3 py-2.5 text-2sm text-rojo" data-registro-error>
            {error}
          </p>
        )}
        {yaTieneCuenta && (
          <div role="status" className="mt-4 flex flex-col gap-3 rounded-md bg-paper-2 px-4 py-3 text-2sm" data-ya-tiene-cuenta>
            <p>{yaTieneCuenta}</p>
            <Button asChild className="self-start">
              <Link to="/login">Ir a entrar</Link>
            </Button>
          </div>
        )}

        <p className="mt-6 text-center text-2sm text-ink-soft">
          ¿Ya tenés cuenta?{' '}
          <Link to="/login" className="font-medium text-ink underline underline-offset-2">
            Entrá
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
