/**
 * Mi cuenta → Seguridad (login nuevo, 30/09): cómo entra la persona y su
 * verificación en dos pasos. Es de la persona, no de la empresa: la usa
 * también el Super Admin sin empresa (Super Admin → Mi seguridad).
 *
 * - Contraseña: crearla (quien entraba solo con el link o con Google) o
 *   cambiarla (pide la actual). Si Firebase pide haber entrado hace poco, le
 *   manda un link al mail para crearla.
 * - Google: unirlo a la misma cuenta (mismo mail = misma persona).
 * - Dos pasos: prenderla pide el código del mail; apagarla, un dispositivo de
 *   confianza (lo valida la API). Si su empresa la pide, no se puede apagar.
 * - Dispositivos de confianza: dónde ya puso el código.
 */
import { useCallback, useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import { KeyRound, Laptop, ShieldCheck } from '@/components/iconos';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { ApiError, cuentaApi, pedirLinkDeContrasena, type DispositivoConfiable, type SeguridadDeCuenta } from '@/lib/crm-api';
import { auth } from '@/lib/firebase';
import { hace } from '@/lib/formato';
import { limpiarCodigo } from '@/lib/registro';
import { errorDeEntrada, fuerzaDeContrasena } from '@/lib/sesion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Chip } from '@/components/halyon/piezas';
import { CampoContrasena } from '@/auth/campo-contrasena';
import { GoogleIcon } from '@/auth/google-icon';
import { Bloque, Fila } from './piezas';

export function SeguridadDeCuenta() {
  const [s, setS] = useState<SeguridadDeCuenta | null>(null);
  const [error, setError] = useState(false);
  const cargar = useCallback(async () => {
    try {
      setS(await cuentaApi.seguridad());
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);

  return (
    <Bloque
      titulo="Seguridad"
      ayuda="Cómo entrás al CRM. Tu sesión queda guardada en este dispositivo hasta que cierres sesión."
    >
      <div id="seguridad" className="-mt-2 scroll-mt-24" />
      {!s ? (
        error ? (
          <p className="text-2sm text-ink-soft">No pudimos cargar tu seguridad. Probá de nuevo en un momento.</p>
        ) : (
          <Skeleton className="h-40 w-full" />
        )
      ) : (
        <div className="flex flex-col gap-4" data-seguridad>
          <Contrasena s={s} onListo={cargar} />
          <Google s={s} onListo={cargar} />
          <DosPasos s={s} onListo={cargar} />
          {s.requerido && s.dispositivo_confiable && <Dispositivos />}
          <SalirDeTodos />
        </div>
      )}
    </Bloque>
  );
}

/** 10/10: cerrar la sesión en todos los dispositivos (también en este), por si quedó abierta en otro lado. */
function SalirDeTodos() {
  const { signOut } = useAuth();
  const [saliendo, setSaliendo] = useState(false);
  async function salir() {
    if (!(await preguntar('¿Cerrar sesión en todos los dispositivos? También en este. Después entrás de nuevo con tu mail o con Google.', { si: 'Sí, cerrar en todos' }))) return;
    setSaliendo(true);
    try {
      await cuentaApi.salirDeTodos();
      toast.success('Listo: se cerró la sesión en todos los dispositivos');
      await signOut();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'No pudimos cerrar las sesiones. Probá de nuevo.');
      setSaliendo(false);
    }
  }
  return (
    <Fila titulo="Sesiones abiertas" ayuda="Si entraste desde una compu o un celular que no es tuyo, o perdiste el teléfono, cerrá la sesión en todos lados.">
      <Button variant="outline" disabled={saliendo} onClick={salir} data-salir-de-todos>
        {saliendo ? 'Cerrando…' : 'Cerrar sesión en todos los dispositivos'}
      </Button>
    </Fila>
  );
}

function Contrasena({ s, onListo }: { s: SeguridadDeCuenta; onListo: () => void }) {
  const { crearContrasena } = useAuth();
  const [abierto, setAbierto] = useState(false);
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const cambiar = s.contrasena === true;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const f = fuerzaDeContrasena(nueva);
    if (!f.ok) return toast.error(f.texto);
    setGuardando(true);
    try {
      const u = auth.currentUser;
      if (cambiar && u?.email) await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, actual));
      await crearContrasena(nueva);
      toast.success(cambiar ? 'Tu contraseña quedó cambiada' : 'Listo: ya podés entrar con tu mail y tu contraseña');
      setAbierto(false);
      setActual('');
      setNueva('');
      onListo();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code.includes('requires-recent-login')) {
        await pedirLinkDeContrasena(s.email, 'crear').catch(() => {});
        setAviso(`Por seguridad te mandamos un link a ${s.email}: abrilo y creá la contraseña ahí.`);
      } else if (code.includes('invalid-credential') || code.includes('wrong-password')) {
        toast.error('La contraseña actual no coincide.');
      } else {
        toast.error(errorDeEntrada(err) ?? 'No se pudo guardar');
      }
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Fila
      titulo="Contraseña"
      ayuda={
        s.contrasena === true
          ? 'Entrás con tu mail y tu contraseña.'
          : s.contrasena === false
            ? 'Todavía no tenés: entrás con Google o con un link al mail. Creala y entrás cuando quieras, sin esperar el mail.'
            : 'Creá o cambiá tu contraseña para entrar con tu mail.'
      }
    >
      {!abierto ? (
        <Button variant="outline" size="sm" onClick={() => setAbierto(true)} data-abrir-contrasena>
          <KeyRound className="size-4" /> {cambiar ? 'Cambiar contraseña' : 'Crear contraseña'}
        </Button>
      ) : (
        <form onSubmit={guardar} className="flex w-full flex-col gap-3 sm:w-80" data-form-contrasena>
          <input type="email" name="username" autoComplete="username" value={s.email} readOnly hidden />
          {cambiar && (
            <CampoContrasena
              valor={actual}
              onCambio={setActual}
              etiqueta="Tu contraseña actual"
              extra={
                <button
                  type="button"
                  className="text-2xs text-ink-soft underline underline-offset-2"
                  onClick={async () => {
                    await pedirLinkDeContrasena(s.email, 'olvido').catch(() => {});
                    setAviso(`Te mandamos un link a ${s.email} para crear una nueva.`);
                  }}
                >
                  No me la acuerdo
                </button>
              }
            />
          )}
          <CampoContrasena valor={nueva} onCambio={setNueva} nueva />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={guardando} data-guardar-contrasena>
              {guardando ? 'Guardando…' : 'Guardar'}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAbierto(false)}>
              Cancelar
            </Button>
          </div>
          {aviso && <p className="rounded-md bg-verde-bg px-3 py-2 text-2sm text-verde">{aviso}</p>}
        </form>
      )}
    </Fila>
  );
}

function Google({ s, onListo }: { s: SeguridadDeCuenta; onListo: () => void }) {
  const { unirGoogle } = useAuth();
  const [uniendo, setUniendo] = useState(false);
  return (
    <Fila titulo="Google" ayuda={s.google ? 'Tu cuenta de Google con este mail entra a la misma cuenta.' : 'Si tu mail es de Google, podés entrar también con "Continuar con Google". Es la misma cuenta.'}>
      {s.google ? (
        <Chip tono="verde">
          <GoogleIcon /> Unida
        </Chip>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={uniendo}
          onClick={async () => {
            setUniendo(true);
            try {
              await unirGoogle();
              toast.success('Google quedó unido a tu cuenta');
              onListo();
            } catch (err) {
              const code = (err as { code?: string })?.code ?? '';
              if (code.includes('user-mismatch') || code.includes('invalid-credential')) toast.error('Elegí la cuenta de Google con tu mismo mail.');
              else {
                const m = errorDeEntrada(err);
                if (m) toast.error(m);
              }
            } finally {
              setUniendo(false);
            }
          }}
        >
          <GoogleIcon /> Conectar Google
        </Button>
      )}
    </Fila>
  );
}

function DosPasos({ s, onListo }: { s: SeguridadDeCuenta; onListo: () => void }) {
  const { dispositivoConfirmado } = useAuth();
  const [codigoPedido, setCodigoPedido] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const exigido = s.exigido_por.length > 0;

  async function prender() {
    setTrabajando(true);
    try {
      await cuentaApi.pedirCodigo('prender');
      setCodigoPedido(true);
      toast.success(`Te mandamos un código a ${s.email}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'No pudimos mandarte el código');
    } finally {
      setTrabajando(false);
    }
  }

  async function confirmar(valor = codigo) {
    const limpio = limpiarCodigo(valor);
    if (limpio.length !== 6 || trabajando) return;
    setTrabajando(true);
    try {
      const r = await cuentaApi.confirmarCodigo(limpio, true);
      dispositivoConfirmado(r.token);
      setCodigoPedido(false);
      setCodigo('');
      toast.success('Verificación en dos pasos prendida. Este dispositivo ya es de confianza.');
      onListo();
    } catch (err) {
      setCodigo('');
      toast.error(err instanceof ApiError ? err.message : 'No pudimos revisar el código');
    } finally {
      setTrabajando(false);
    }
  }

  async function apagar() {
    if (!await preguntar('¿Apagar la verificación en dos pasos? Para entrar va a alcanzar con tu mail y tu contraseña (o Google).')) return;
    setTrabajando(true);
    try {
      await cuentaApi.apagar();
      toast.success('Verificación en dos pasos apagada');
      onListo();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'No se pudo apagar');
    } finally {
      setTrabajando(false);
    }
  }

  const prendida = s.dos_pasos || exigido;
  return (
    <div className="flex flex-col gap-3 border-t border-line-soft pt-4" data-dos-pasos={prendida ? 'prendida' : 'apagada'}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
            Verificación en dos pasos {prendida ? <Chip tono="verde">Prendida</Chip> : <Chip>Apagada</Chip>}
          </p>
          <p className="text-2sm text-ink-soft">
            Al entrar desde un dispositivo nuevo o después de cerrar sesión, te pedimos un código que llega a tu mail. Así, aunque alguien sepa tu contraseña, no entra.
          </p>
          {exigido && <p className="mt-1 text-2sm text-ink-soft">{s.exigido_por.join(', ')} la pide a todo su equipo: queda prendida.</p>}
        </div>
        <div className="shrink-0">
          {!prendida && !codigoPedido && (
            <Button size="sm" onClick={prender} disabled={trabajando} data-prender-dos-pasos>
              <ShieldCheck className="size-4" /> Prender
            </Button>
          )}
          {s.dos_pasos && !exigido && (
            <Button size="sm" variant="outline" onClick={apagar} disabled={trabajando} data-apagar-dos-pasos>
              Apagar
            </Button>
          )}
        </div>
      </div>
      {codigoPedido && (
        <form
          className="flex flex-wrap items-center gap-2 rounded-md bg-paper-2 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void confirmar();
          }}
        >
          <label htmlFor="codigo-prender" className="w-full text-2sm">
            Escribí el código de 6 números que te llegó a <span className="font-medium">{s.email}</span>:
          </label>
          <Input
            id="codigo-prender"
            data-campo-codigo
            value={codigo}
            onChange={(e) => {
              const v = limpiarCodigo(e.target.value);
              setCodigo(v);
              if (v.length === 6) void confirmar(v);
            }}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            maxLength={7}
            autoFocus
            className="h-10 w-40 text-center font-mono text-lg tracking-[0.3em] tabular-nums"
          />
          <Button type="submit" size="sm" disabled={codigo.length !== 6 || trabajando}>
            Confirmar
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setCodigoPedido(false)}>
            Cancelar
          </Button>
        </form>
      )}
    </div>
  );
}

function Dispositivos() {
  const [lista, setLista] = useState<DispositivoConfiable[] | null>(null);
  const cargar = useCallback(() => {
    cuentaApi
      .dispositivos()
      .then(setLista)
      .catch(() => setLista([]));
  }, []);
  useEffect(() => cargar(), [cargar]);
  if (!lista?.length) return null;
  const otros = lista.filter((d) => !d.actual).length;
  return (
    <div className="flex flex-col gap-2 border-t border-line-soft pt-4" data-dispositivos>
      <p className="text-sm font-medium">Dispositivos de confianza</p>
      <ul className="flex flex-col gap-1.5">
        {lista.map((d) => (
          <li key={d.id} className="flex items-center gap-2 text-2sm">
            <Laptop className="size-4 text-ink-soft" />
            <span className="min-w-0 flex-1 truncate">{d.nombre ?? 'Navegador'}</span>
            {d.actual ? <Chip tono="verde">Este</Chip> : <span className="text-2xs text-ink-soft">usado {hace(d.usado_at)}</span>}
          </li>
        ))}
      </ul>
      {otros > 0 && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={async () => {
            if (!await preguntar('En los demás dispositivos se va a pedir el código la próxima vez. ¿Seguimos?')) return;
            try {
              const r = await cuentaApi.olvidarOtros();
              toast.success(r.olvidados === 1 ? 'Listo: 1 dispositivo va a pedir el código' : `Listo: ${r.olvidados} dispositivos van a pedir el código`);
              cargar();
            } catch (err) {
              toast.error(err instanceof ApiError ? err.message : 'No se pudo');
            }
          }}
        >
          Pedir el código en los demás
        </Button>
      )}
    </div>
  );
}
