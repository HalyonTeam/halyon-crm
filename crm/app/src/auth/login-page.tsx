/**
 * Entrar (login nuevo, 30/09): primero mail y contraseña, con Google arriba
 * como opción rápida. El link por mail queda de respaldo: "Es la primera vez /
 * no tengo contraseña" y "¿Olvidaste tu contraseña?" mandan un link que entra
 * y pide crear la contraseña. La API responde lo mismo exista o no el mail.
 */
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Mail } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { CLAVE_MAIL_LINK, CuentaConOtraForma, esLinkDeEntrada, useAuth } from '@/lib/auth-context';
import { pedirLinkDeContrasena, registroApi } from '@/lib/crm-api';
import { usingAuthEmulator } from '@/lib/firebase';
import { errorDeEntrada } from '@/lib/sesion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AuthLayout } from './auth-layout';
import { CampoContrasena } from './campo-contrasena';
import { GoogleIcon } from './google-icon';
import { MARCA, tituloDePagina } from '@/lib/marca';

// AU-09 / OBS-03: el acceso con usuarios de prueba vive en otro archivo que
// solo se compila en local (__LOGIN_DEV__ se decide al compilar, ver
// vite.config.ts). En producción esta línea queda en `null` y el archivo no
// se publica.
const LoginDev = __LOGIN_DEV__ ? lazy(() => import('./login-dev')) : null;

const mailGuardado = () => {
  try {
    return localStorage.getItem(CLAVE_MAIL_LINK);
  } catch {
    return null;
  }
};

const errorDeLink = (err: unknown) => {
  const msg = err instanceof Error ? err.message : '';
  if (msg.includes('invalid-email')) return 'Ese mail no parece bien escrito. Revisalo y probá de nuevo.';
  if (msg.includes('invalid-action-code') || msg.includes('expired-action-code')) return 'Ese link ya se usó o venció. Pedí uno nuevo con "Es la primera vez".';
  if (msg.includes('operation-not-allowed')) return `Entrar con mail todavía no está prendido. Por ahora, entrá con Google o escribinos a ${MARCA.soporte}.`;
  if (msg.includes('too-many-requests') || msg.includes('quota')) return 'Pediste muchos links seguidos. Esperá unos minutos.';
  return err instanceof Error && err.name === 'ApiError' ? err.message : 'No pudimos mandarte el link. Revisá tu conexión y probá de nuevo.';
};

type Modo = 'entrar' | 'crear' | 'olvido';

export function LoginPage() {
  const { signInWithGoogle, entrarConContrasena, entrarConLink } = useAuth();
  // Al cerrar sesión la pestaña seguía con el título de la última pantalla
  useEffect(() => {
    document.title = tituloDePagina('Entrar');
  }, []);
  // El link para registrarse solo aparece si el registro por cuenta propia está abierto
  const [registroAbierto, setRegistroAbierto] = useState(false);
  const [enBeta, setEnBeta] = useState(false);
  useEffect(() => {
    registroApi.estado().then((e) => {
      setRegistroAbierto(e.abierto);
      setEnBeta(e.beta);
    });
  }, []);
  // "Es la primera vez" desde el link de la invitación que venció (?primera=1)
  const [modo, setModo] = useState<Modo>(() => (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('primera') === '1' ? 'crear' : 'entrar'));
  const [entrando, setEntrando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [mail, setMail] = useState('');
  const [clave, setClave] = useState('');
  const [enviado, setEnviado] = useState<string | null>(null);
  const [mandando, setMandando] = useState(false);
  // Se abrió desde el link del mail: si el mail quedó guardado en este
  // navegador entra solo; si lo abrió en otro, se lo pide de nuevo.
  const [confirmarMail, setConfirmarMail] = useState(false);
  const [conLink] = useState(() => esLinkDeEntrada());
  const probado = useRef(false);
  const campoClave = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (probado.current || !conLink) return;
    probado.current = true;
    const guardado = mailGuardado();
    if (!guardado) {
      setConfirmarMail(true);
      return;
    }
    setEntrando(true);
    entrarConLink(guardado)
      .catch((err) => {
        setError(errorDeLink(err));
        setEntrando(false);
      });
  }, [conLink, entrarConLink]);

  function cambiarModo(m: Modo) {
    setModo(m);
    setError(null);
    setAviso(null);
    setEnviado(null);
  }

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    if (!mail.trim() || !clave) return;
    setError(null);
    setMandando(true);
    try {
      await entrarConContrasena(mail, clave);
    } catch (err) {
      setError(errorDeEntrada(err));
      setMandando(false);
    }
  }

  async function pedirLink(e: React.FormEvent) {
    e.preventDefault();
    if (!mail.trim()) return;
    setError(null);
    setMandando(true);
    try {
      if (confirmarMail) {
        await entrarConLink(mail);
        return;
      }
      await pedirLinkDeContrasena(mail, modo === 'olvido' ? 'olvido' : 'crear');
      try {
        localStorage.setItem(CLAVE_MAIL_LINK, mail.trim().toLowerCase());
      } catch {
        /* sin almacenamiento: al abrir el link se pide el mail */
      }
      setEnviado(mail.trim().toLowerCase());
    } catch (err) {
      setError(errorDeLink(err));
    } finally {
      setMandando(false);
    }
  }

  async function entrarConGoogle() {
    setError(null);
    setAviso(null);
    setEntrando(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      if (err instanceof CuentaConOtraForma) {
        // Ese mail ya tiene contraseña: entra con ella y Google queda unido (misma cuenta)
        if (err.email) setMail(err.email);
        setModo('entrar');
        setAviso(`Ya tenés una cuenta con ${err.email ?? 'ese mail'}. Entrá con tu contraseña y Google queda unido a esa misma cuenta.`);
        setTimeout(() => campoClave.current?.querySelector('input')?.focus(), 50);
      } else {
        setError(errorDeEntrada(err));
      }
    } finally {
      setEntrando(false);
    }
  }

  // Volvió del link del mail y está entrando
  if (conLink && !confirmarMail && !error) {
    return (
      <AuthLayout>
        <div role="status" className="py-6 text-center">
          <Mail className="mx-auto size-7 text-ink-soft" />
          <p className="mt-3 text-lg font-semibold">Entrando…</p>
          <p className="mt-1 text-2sm text-ink-soft">Un segundo, estamos confirmando tu mail.</p>
        </div>
      </AuthLayout>
    );
  }

  const titulo = confirmarMail ? 'Confirmá tu mail' : modo === 'crear' ? 'Creá tu contraseña' : modo === 'olvido' ? '¿Olvidaste tu contraseña?' : 'Entrá a tu cuenta';
  const bajada = confirmarMail
    ? 'Abriste el link en otro navegador: escribí tu mail para terminar de entrar.'
    : modo === 'crear'
      ? 'Si es la primera vez o todavía no tenés contraseña, escribí tu mail y te mandamos un link para crearla.'
      : modo === 'olvido'
        ? 'Escribí tu mail y te mandamos un link para crear una nueva.'
        : 'Con tu mail y tu contraseña, o con Google.';

  return (
    <AuthLayout>
      {modo !== 'entrar' && !confirmarMail && (
        <button type="button" onClick={() => cambiarModo('entrar')} className="-mt-1 mb-3 inline-flex items-center gap-1.5 text-2sm text-ink-soft hover:text-ink" data-volver-a-entrar>
          <ArrowLeft className="size-4" /> Volver
        </button>
      )}
      <h1 className="text-2xl leading-[1.15] font-semibold tracking-[-0.03em]">{titulo}</h1>
      <p className="mt-2 text-base text-ink-soft">{bajada}</p>

      {modo === 'entrar' && !confirmarMail && (
        <>
          <Button
            onClick={entrarConGoogle}
            disabled={entrando || mandando}
            variant="outline"
            size="lg"
            className="mt-6 w-full gap-3"
            data-entrar-google
          >
            <GoogleIcon />
            {entrando ? 'Entrando…' : 'Continuar con Google'}
          </Button>
          <div className="my-5 flex items-center gap-3 text-2xs text-ink-faint" aria-hidden="true">
            <span className="h-px flex-1 bg-line-soft" />o con tu mail<span className="h-px flex-1 bg-line-soft" />
          </div>
          {aviso && (
            <p role="status" className="mb-4 rounded-md bg-ambar-bg px-3 py-2.5 text-2sm text-ambar" data-aviso-login>
              {aviso}
            </p>
          )}
          <form onSubmit={entrar} className="flex flex-col gap-4" data-form-entrar>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="mail-entrada" className="text-2sm font-medium">
                Mail
              </label>
              <Input
                id="mail-entrada"
                type="email"
                inputMode="email"
                autoComplete="username"
                placeholder="tu@mail.com"
                value={mail}
                onChange={(e) => setMail(e.target.value)}
                variant="lg"
                required
              />
            </div>
            <div ref={campoClave}>
              <CampoContrasena
                id="clave-entrada"
                valor={clave}
                onCambio={setClave}
                extra={
                  <button type="button" onClick={() => cambiarModo('olvido')} className="text-2xs font-medium text-ink-soft underline underline-offset-2 hover:text-ink" data-olvide>
                    ¿Olvidaste tu contraseña?
                  </button>
                }
              />
            </div>
            <Button type="submit" size="lg" disabled={mandando || entrando} data-boton-entrar>
              {mandando ? 'Entrando…' : 'Entrar'}
            </Button>
          </form>
        </>
      )}

      {(modo !== 'entrar' || confirmarMail) &&
        (enviado ? (
          <div role="status" className="mt-6 rounded-xl border border-line-soft bg-sheet p-4 text-center" data-link-enviado>
            <Mail className="mx-auto size-6 text-ink-soft" />
            <p className="mt-2 text-base font-medium">Si {enviado} tiene acceso, te llega un link</p>
            <p className="mt-1 text-2sm text-ink-soft">
              Abrilo desde este mismo celular o compu: entrás y creás tu contraseña. Si no aparece en unos minutos, mirá en spam o promociones. Si no te invitaron todavía,
              pedile acceso a quien maneja el CRM en tu empresa.
            </p>
            <button type="button" className="mt-3 text-2sm font-medium underline underline-offset-2" onClick={() => cambiarModo('entrar')}>
              Volver a entrar
            </button>
          </div>
        ) : (
          <form onSubmit={pedirLink} className="mt-6 flex flex-col gap-2" data-form-link>
            <label htmlFor="mail-link" className="text-2sm font-medium">
              {confirmarMail ? 'Tu mail' : 'Tu mail'}
            </label>
            <Input
              id="mail-link"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="tu@mail.com"
              value={mail}
              onChange={(e) => setMail(e.target.value)}
              variant="lg"
              autoFocus
              required
            />
            <Button type="submit" size="lg" disabled={mandando || entrando} className="mt-2" data-pedir-link>
              {mandando ? (confirmarMail ? 'Entrando…' : 'Mandando…') : confirmarMail ? 'Entrar' : 'Mandame el link'}
            </Button>
          </form>
        ))}

      {error && (
        <p role="alert" className="mt-4 rounded-md bg-rojo-bg px-3 py-2.5 text-2sm text-rojo" data-error-login>
          {error}
        </p>
      )}

      {modo === 'entrar' && !confirmarMail && registroAbierto && (
        // Pedido de Maxi (03/10): una sola línea para crear la cuenta. Los invitados sin contraseña
        // entran con el link de su invitación o con "¿Olvidaste tu contraseña?" (te llega el link para crearla)
        <p className="mt-6 text-2sm text-ink-soft" data-crear-cuenta>
          ¿Todavía no tenés cuenta?{' '}
          <Link to="/registro" className="font-medium text-ink underline underline-offset-2">
            Creala acá
          </Link>{' '}
          {/* 06/10: en la beta, gratis mientras dure (sin prueba de 14 días) */}
          {enBeta ? 'y usalo gratis mientras dure la beta.' : 'y probá 14 días gratis.'}
        </p>
      )}

      {LoginDev && usingAuthEmulator && modo === 'entrar' && (
        <Suspense fallback={null}>
          <LoginDev onError={setError} />
        </Suspense>
      )}
    </AuthLayout>
  );
}
