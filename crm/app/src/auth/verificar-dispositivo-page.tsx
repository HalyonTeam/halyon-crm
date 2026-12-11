/**
 * Verificación en dos pasos (login nuevo): la persona la tiene prendida (o su
 * empresa la pide) y entra desde un navegador nuevo o después de cerrar
 * sesión. Le llega un código de 6 números por mail; con el código, este
 * navegador queda de confianza hasta que cierre sesión. Vence a los 10
 * minutos, tiene 5 intentos y espera para pedir otro (lo cuida la API).
 */
import { useEffect, useRef, useState } from 'react';
import { Loader2, LogOut, ShieldCheck } from '@/components/iconos';
import { useAuth } from '@/lib/auth-context';
import { ApiError, cuentaApi } from '@/lib/crm-api';
import { limpiarCodigo, textoEspera } from '@/lib/registro';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { tituloDePagina } from '@/lib/marca';
import { AuthLayout } from './auth-layout';

export function VerificarDispositivoPage() {
  const { user, dispositivoConfirmado, signOut } = useAuth();
  const [codigo, setCodigo] = useState('');
  const [probando, setProbando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [espera, setEspera] = useState(0);
  const [pidiendo, setPidiendo] = useState(false);
  const [minutos, setMinutos] = useState(10);
  const pedido = useRef(false);
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = tituloDePagina('Confirmá que sos vos');
  }, []);

  async function pedir(primera = false) {
    setError(null);
    setAviso(null);
    setPidiendo(true);
    try {
      const r = await cuentaApi.pedirCodigo('entrar');
      setMinutos(r.minutos);
      setEspera(r.reenviar_en);
      setCodigo('');
      if (!primera) setAviso('Listo: te mandamos un código nuevo. El anterior ya no sirve.');
    } catch (err) {
      const e = err as ApiError & { reenviar_en?: number };
      // Recién le mandamos uno (por ejemplo, recargó la página): sirve ese
      if (e instanceof ApiError && e.code === 'codigo_espera') {
        setEspera(60);
        if (!primera) setError(e.message);
      } else setError(e instanceof ApiError ? e.message : 'No pudimos mandarte el código. Revisá tu conexión y probá de nuevo.');
    } finally {
      setPidiendo(false);
    }
  }

  // Al llegar, el código sale solo (una vez)
  useEffect(() => {
    if (pedido.current) return;
    pedido.current = true;
    void pedir(true);
  }, []);

  // La cuenta regresiva para poder pedir otro código
  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  async function confirmar(valor = codigo) {
    const limpio = limpiarCodigo(valor);
    if (limpio.length !== 6 || probando) return;
    setError(null);
    setAviso(null);
    setProbando(true);
    try {
      const r = await cuentaApi.confirmarCodigo(limpio);
      dispositivoConfirmado(r.token);
    } catch (err) {
      setCodigo('');
      campo.current?.focus();
      setError(err instanceof ApiError ? err.message : 'No pudimos revisar el código. Revisá tu conexión y probá de nuevo.');
      setProbando(false);
    }
  }

  return (
    <AuthLayout>
      <div role="status" className="text-center" data-verificar-dispositivo>
        <ShieldCheck className="mx-auto size-8 text-ink-soft" />
        <p className="mt-3 text-lg leading-7 font-semibold tracking-[-0.02em]">Confirmá que sos vos</p>
        <p className="mt-2 text-base text-ink-soft">
          Tenés prendida la verificación en dos pasos. Te mandamos un código de 6 números a{' '}
          <span className="font-medium break-all text-ink">{user?.email}</span>.
        </p>
        <form
          className="mt-5 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void confirmar();
          }}
        >
          <label htmlFor="codigo-dos-pasos" className="sr-only">
            Código de 6 números
          </label>
          <Input
            ref={campo}
            id="codigo-dos-pasos"
            data-campo-codigo
            value={codigo}
            onChange={(e) => {
              const v = limpiarCodigo(e.target.value);
              setCodigo(v);
              if (v.length === 6) void confirmar(v);
            }}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            placeholder="000000"
            autoFocus
            maxLength={7}
            className="mx-auto h-12 w-full max-w-[240px] rounded-md text-center font-mono text-2xl tracking-[0.35em] tabular-nums placeholder:text-ink-faint"
          />
          <Button type="submit" size="lg" disabled={codigo.length !== 6 || probando} className="mx-auto w-full max-w-[240px]">
            {probando ? <Loader2 className="animate-spin" /> : null}
            {probando ? 'Revisando…' : 'Confirmar'}
          </Button>
        </form>
        {error && (
          <p role="alert" className="mt-3 rounded-md bg-rojo-bg px-3 py-2.5 text-2sm text-rojo" data-codigo-error>
            {error}
          </p>
        )}
        {aviso && !error && <p className="mt-3 rounded-md bg-verde-bg px-3 py-2.5 text-2sm text-verde">{aviso}</p>}
        <p className="mt-4 text-2sm text-ink-soft">
          Vence en {minutos} minutos. Este dispositivo queda de confianza hasta que cierres sesión. Si no aparece, mirá en spam o promociones.
        </p>
        <div className="mt-3 flex flex-col items-center gap-2 text-2sm">
          <button type="button" className="font-medium underline underline-offset-2 disabled:no-underline disabled:opacity-60" onClick={() => void pedir()} disabled={espera > 0 || pidiendo} data-reenviar>
            {espera > 0 ? `Pedir otro código en ${textoEspera(espera)}` : pidiendo ? 'Pidiendo…' : 'Mandame otro código'}
          </button>
          <button type="button" onClick={() => void signOut()} className="inline-flex items-center gap-1.5 text-ink-soft hover:text-ink" data-salir>
            <LogOut className="size-3.5" /> Entrar con otra cuenta
          </button>
        </div>
      </div>
    </AuthLayout>
  );
}
