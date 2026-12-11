/**
 * CV-108 · Confirmar el mail ya adentro. Quien se registró con mail y
 * contraseña entra enseguida; el código de 6 números que le llegó se escribe
 * acá (el cartel de arriba del CRM o donde algo lo pide). Mientras no lo
 * confirma usa el CRM, pero no conecta canales, no invita gente ni paga.
 *
 * Al confirmar, la cuenta queda con el mail verificado: se pide un token nuevo
 * (para que la API lo sepa) y se vuelve a leer la empresa.
 */
import { useEffect, useRef, useState } from 'react';
import { Loader2, MailCheck } from '@/components/iconos';
import { toast } from 'sonner';
import { auth } from '@/lib/firebase';
import { ApiError, registroApi } from '@/lib/crm-api';
import { limpiarCodigo, textoEspera } from '@/lib/registro';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** Después de confirmar: token nuevo con el mail verificado y, si hace falta, algo más (releer la empresa). */
async function alConfirmar(despues?: () => void) {
  const u = auth.currentUser;
  if (u) {
    await u.reload().catch(() => {});
    await u.getIdToken(true).catch(() => {});
  }
  despues?.();
}

/**
 * El formulario: el código, "Confirmar" y "Mandame otro código". `compacto`
 * va en una sola línea (el cartel); si no, en bloque.
 */
export function FormConfirmarMail({ compacto = false, onListo, className }: { compacto?: boolean; onListo?: () => void; className?: string }) {
  const [codigo, setCodigo] = useState('');
  const [probando, setProbando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [espera, setEspera] = useState(0);
  const [pidiendo, setPidiendo] = useState(false);
  const campo = useRef<HTMLInputElement>(null);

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
      await registroApi.verificar(limpio);
      toast.success('¡Listo! Tu mail quedó confirmado.');
      await alConfirmar(onListo);
    } catch (err) {
      setCodigo('');
      campo.current?.focus();
      setError(err instanceof ApiError ? err.message : 'No pudimos revisar el código. Revisá tu conexión y probá de nuevo.');
    } finally {
      setProbando(false);
    }
  }

  async function reenviar() {
    setError(null);
    setAviso(null);
    setPidiendo(true);
    try {
      const r = await registroApi.reenviarCodigo();
      if (r.verificado) {
        await alConfirmar(onListo);
        return;
      }
      setEspera(r.reenviar_en ?? 60);
      setAviso('Te mandamos un código nuevo. Usá el del último mail; si no aparece, mirá en spam o promociones.');
    } catch (err) {
      const r = err as ApiError & { reenviar_en?: number };
      if (err instanceof ApiError && err.code === 'codigo_espera') setEspera(60);
      setError(r instanceof ApiError ? r.message : 'No pudimos pedir otro código. Probá de nuevo.');
    } finally {
      setPidiendo(false);
    }
  }

  return (
    <div className={cn('flex flex-col gap-2', className)} data-confirmar-mail>
      <form
        className={cn('flex gap-2', compacto ? 'flex-wrap items-center' : 'flex-col sm:flex-row')}
        onSubmit={(e) => {
          e.preventDefault();
          void confirmar();
        }}
      >
        <label htmlFor={compacto ? 'codigo-mail-cartel' : 'codigo-mail'} className="sr-only">
          Código de 6 números
        </label>
        <Input
          ref={campo}
          id={compacto ? 'codigo-mail-cartel' : 'codigo-mail'}
          value={codigo}
          onChange={(e) => {
            const v = limpiarCodigo(e.target.value);
            setCodigo(v);
            if (v.length === 6) void confirmar(v);
          }}
          inputMode="numeric"
          autoComplete="one-time-code"
          enterKeyHint="done"
          pattern="[0-9]*"
          placeholder="000000"
          maxLength={7}
          className={cn('text-center font-mono tabular-nums tracking-[0.3em] placeholder:text-ink-faint', compacto ? 'h-9 w-[9.5rem] text-base' : 'h-11 text-xl sm:w-48')}
          data-codigo-mail
        />
        <Button type="submit" size={compacto ? 'md' : 'lg'} disabled={codigo.length !== 6 || probando} className={compacto ? 'h-9 lg:h-9' : undefined} data-confirmar-mail-boton>
          {probando ? <Loader2 className="animate-spin" /> : null}
          {probando ? 'Revisando…' : 'Confirmar'}
        </Button>
        <button
          type="button"
          onClick={reenviar}
          disabled={espera > 0 || pidiendo}
          className={cn('text-2sm font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink disabled:font-normal disabled:text-ink-soft disabled:no-underline', compacto ? 'px-1' : 'self-start sm:self-center sm:px-2')}
          data-reenviar-codigo
        >
          {espera > 0 ? `Otro código en ${textoEspera(espera)}` : pidiendo ? 'Pidiendo…' : 'Mandame otro código'}
        </button>
      </form>
      {error && (
        <p role="alert" className="text-2sm text-rojo" data-confirmar-mail-error>
          {error}
        </p>
      )}
      {aviso && !error && (
        <p role="status" className="text-2sm text-verde">
          {aviso}
        </p>
      )}
    </div>
  );
}

/**
 * El cartel de arriba del CRM (CV-108): claro, sin tapar nada, hasta que
 * confirma el mail. No se cierra: es lo único que falta para usar todo.
 */
export function CartelConfirmarMail({ email, onListo }: { email: string | null; onListo?: () => void }) {
  return (
    <section aria-label="Confirmá tu mail" className="border-b border-acento/20 bg-acento-suave px-4 py-3 lg:px-8" data-cartel-confirmar-mail>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-6">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <MailCheck className="mt-0.5 size-5 shrink-0 text-violeta" aria-hidden="true" />
          <p className="min-w-0 text-2sm leading-relaxed text-ink">
            <span className="font-semibold">Confirmá tu mail.</span>{' '}
            <span className="text-ink-soft">
              Escribí el código de 6 números que te mandamos{email ? <> a <span className="font-medium break-all text-ink">{email}</span></> : null}.
              <span className="hidden sm:inline"> Hasta entonces no podés conectar WhatsApp ni invitar a tu equipo.</span>
            </span>
          </p>
        </div>
        <FormConfirmarMail compacto onListo={onListo} className="lg:shrink-0" />
      </div>
    </section>
  );
}
