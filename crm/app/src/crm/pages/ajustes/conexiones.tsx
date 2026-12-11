import { useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { ayudaGoogleCalendar, mensajeGoogle, preguntaDesconectarGoogle, type MensajeGoogle } from '@/crm/lib/google-mensajes';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { cn } from '@/lib/utils';
import { CalendarDays, ExternalLink, Mail } from '@/components/iconos';
import { CalendarioEnCelular } from './calendario-celular';
import { BarraDePestanas, usePestana, type Pestana } from '@/components/halyon/pestanas';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  emailImapApi,
  googleApi,
  metaApi,
  type ApiEmailImapStatus,
  type ApiMetaStatus,
  type PruebaCasilla,
} from '@/lib/crm-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Chip } from '@/components/halyon/piezas';
import { pastilla } from './estilos';
import { Bloque, Fila } from './piezas';
import { Switch } from '@/components/ui/switch';
import { MARCA } from '@/lib/marca';
import { AVISO_OUTLOOK, esOutlookPersonal, CASILLAS, servidoresDe, tipoDeMail, tipoGuardado, type TipoCasilla } from './casillas';

/** De las dos pruebas (recibir y mandar), la que explica mejor qué pasó: la clave primero. */
const peorFallo = (imap: PruebaCasilla, smtp: PruebaCasilla) =>
  [imap, smtp].find((x) => !x.ok && x.codigo === 'clave') ?? (!imap.ok ? imap : smtp);

/** El error de la casilla, con el consejo según el proveedor. */
function errorDeMail(tipo: TipoCasilla, fallo: PruebaCasilla | undefined) {
  // 06/10: Maxi probó con la contraseña de siempre de Google y Gmail la rechazó (535). El paso que suele faltar es la verificación en dos pasos
  if (fallo?.codigo === 'clave' && tipo.nombre === 'Gmail') {
    return 'Gmail no aceptó la contraseña. No sirve la de siempre: tiene que ser una contraseña de aplicación de 16 letras. Para crearla, primero prendé la verificación en dos pasos en tu cuenta de Google y después tocá "Abrir Contraseñas de aplicaciones de Google" (arriba). Fijate que el mail sea el de esa misma cuenta.';
  }
  if (fallo?.codigo === 'clave' && tipo.nombre === 'iCloud') {
    return 'iCloud no aceptó la contraseña. No sirve la de siempre: tiene que ser una contraseña de app (se crea en account.apple.com → Inicio de sesión y seguridad), con el mail @icloud.com de esa cuenta.';
  }
  if (fallo?.codigo === 'clave') return 'El mail o la contraseña no son correctos. Revisá los pasos de arriba.';
  return fallo?.error || 'No pudimos entrar. Revisá los datos.';
}

function Casilla({
  estado,
  onCambio,
}: {
  estado: ApiEmailImapStatus;
  onCambio: () => void;
}) {
  const [abierta, setAbierta] = useState(false);
  const [tipo, setTipo] = useState<TipoCasilla>(() => tipoGuardado(estado));
  const [usuario, setUsuario] = useState(estado.user ?? '');
  const [clave, setClave] = useState('');
  // 06/10: la dirección que ven los clientes, si es otra (dominio propio con iCloud+ o Workspace)
  const [remitente, setRemitente] = useState(estado.remitente ?? '');
  // Los servidores a mano son solo para "Otra"
  const [imap, setImap] = useState(estado.imap_host ?? '');
  const [smtp, setSmtp] = useState(estado.smtp_host ?? '');
  const smtpPort = estado.smtp_port ?? 465;
  const [trabajando, setTrabajando] = useState(false);
  // El motivo queda a la vista debajo del botón (el aviso de arriba se va solo)
  const [fallo, setFallo] = useState('');
  const datos = {
    user: usuario.trim(),
    password: clave,
    ...servidoresDe(tipo, { imap, smtp, smtpPort }),
    remitente: remitente.trim() || null,
  };
  // Con iCloud se entra con la @icloud.com: un dominio propio en "Tu mail" no anda (Maxi, 06/10)
  const outlookNoDisponible = esOutlookPersonal(usuario);
  const dominioPropioEnICloud = tipo.nombre === 'iCloud' && /@.+\./.test(usuario) && tipoDeMail(usuario)?.nombre !== 'iCloud';

  if (!abierta) {
    return estado.configured ? (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          {estado.remitente || estado.user}
          {estado.remitente && <span className="text-2xs text-ink-soft"> · entra con {estado.user}</span>}
        </p>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setAbierta(true)}>
            Cambiar
          </Button>
          {estado.source !== 'env' && (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                if (
                  !await preguntar(
                    '¿Desconectar la casilla? Dejan de entrar y salir mails desde el CRM.',
                  )
                )
                  return;
                await emailImapApi.disconnect();
                toast.success('Casilla desconectada');
                onCambio();
              }}
            >
              Desconectar
            </Button>
          )}
        </div>
      </div>
    ) : (
      <Button
        className="self-start"
        variant="outline"
        onClick={() => setAbierta(true)}
      >
        <Mail /> Conectar una casilla
      </Button>
    );
  }

  return (
    <form
      className="flex flex-col gap-3 border-t border-line-soft pt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (outlookNoDisponible) return;
        setTrabajando(true);
        setFallo('');
        try {
          const prueba = await emailImapApi.test(datos);
          if (!prueba.ok) {
            const motivo = errorDeMail(tipo, peorFallo(prueba.imap, prueba.smtp));
            setFallo(motivo);
            toast.error(motivo);
            return;
          }
          await emailImapApi.save(datos);
          toast.success('Casilla conectada');
          setAbierta(false);
          setClave('');
          onCambio();
        } catch (err) {
          setFallo((err as Error).message);
          toast.error((err as Error).message);
        } finally {
          setTrabajando(false);
        }
      }}
    >
      <span className="text-2sm font-medium">1. ¿Dónde está tu mail?</span>
      <div
        className="-mt-1 flex flex-wrap gap-1.5"
        role="radiogroup"
        aria-label="Dónde está tu mail"
      >
        {CASILLAS.map((c) => (
          <button
            key={c.nombre}
            type="button"
            role="radio"
            aria-checked={tipo.nombre === c.nombre}
            onClick={() => {
              setTipo(c);
              setFallo('');
            }}
            className={pastilla(tipo.nombre === c.nombre)}
          >
            {c.nombre}
          </button>
        ))}
      </div>
      <p className="text-2sm text-ink-soft">{AVISO_OUTLOOK}</p>
      {tipo.pasos && !outlookNoDisponible && (
        <div className="flex flex-col gap-2 rounded-md bg-paper-2 p-3 text-2sm" data-pasos-casilla>
          <span className="font-medium">2. {tipo.nombre === 'Gmail' || tipo.nombre === 'iCloud' ? `Creá una contraseña para ${MARCA.nombre}` : 'Qué datos poner'}</span>
          <ol className="flex list-decimal flex-col gap-1 ps-5 text-ink-soft">
            {tipo.pasos.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
          {!!tipo.links?.length && (
            <div className="flex flex-wrap gap-2">
              {tipo.links.map((l) => (
                <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md border border-line-strong bg-sheet px-2.5 py-1 font-medium hover:bg-paper-2">
                  {l.texto}
                  <ExternalLink className="size-3.5 text-ink-soft" aria-hidden="true" />
                </a>
              ))}
            </div>
          )}
        </div>
      )}
      <span className="text-2sm font-medium">3. Tus datos</span>
      <div className="grid gap-2 sm:grid-cols-2">
        <Input
          value={usuario}
          onChange={(e) => {
            setUsuario(e.target.value);
            setFallo('');
            // Si el mail es de un proveedor conocido, se elige solo
            const t = tipoDeMail(e.target.value);
            if (t && t.nombre !== tipo.nombre) setTipo(t);
          }}
          placeholder={tipo.nombre === 'iCloud' ? 'Tu mail de iCloud (…@icloud.com)' : 'Tu mail (ej. hola@tunegocio.com)'}
          type="email"
          autoComplete="off"
          aria-label="Mail"
        />
        <Input
          disabled={outlookNoDisponible}
          value={clave}
          onChange={(e) => {
            setClave(e.target.value);
            setFallo('');
          }}
          placeholder={tipo.nombre === 'Gmail' || tipo.nombre === 'iCloud' ? 'Contraseña de aplicación' : 'Contraseña de la casilla'}
          type="password"
          autoComplete="new-password"
          aria-label="Contraseña"
        />
        {tipo.nombre === 'Otra' && (
          <>
            <Input
              value={imap}
              onChange={(e) => setImap(e.target.value)}
              placeholder="Servidor IMAP (entrada)"
              aria-label="Servidor IMAP"
            />
            <Input
              value={smtp}
              onChange={(e) => setSmtp(e.target.value)}
              placeholder="Servidor SMTP (salida)"
              aria-label="Servidor SMTP"
            />
          </>
        )}
      </div>
      {dominioPropioEnICloud && (
        <div className="flex flex-col gap-2 rounded-md bg-ambar-bg px-3 py-2.5 text-2sm text-ambar sm:flex-row sm:items-center" data-aviso-icloud>
          <p className="flex-1">
            Con iCloud, para entrar va tu dirección de iCloud (la que termina en @icloud.com), aunque uses un dominio propio. {usuario.trim()} va abajo, en "Dirección que ven tus clientes".
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setRemitente(usuario.trim());
              setUsuario('');
            }}
          >
            Pasarla abajo
          </Button>
        </div>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-2sm">
          Dirección que ven tus clientes <span className="text-ink-soft">(opcional)</span>
        </span>
        <Input
          value={remitente}
          onChange={(e) => {
            setRemitente(e.target.value);
            setFallo('');
          }}
          placeholder="Ej. info@tunegocio.com"
          type="email"
          autoComplete="off"
          aria-label="Dirección que ven tus clientes"
          data-remitente-casilla
        />
        <span className="text-2xs text-ink-soft">
          Solo si tenés un dominio propio en esta misma cuenta (iCloud+ o Google Workspace): entrás con tu mail de arriba, entran solo los mails que llegan a esta dirección y los que mandes salen con ella. Si no, dejalo vacío.
        </span>
      </label>
      <div className="flex gap-2">
        <Button
          type="submit"
          disabled={outlookNoDisponible || trabajando || !usuario.trim() || !clave.trim() || !datos.imap_host || !datos.smtp_host || dominioPropioEnICloud}
        >
          {trabajando ? 'Probando…' : '4. Probar y conectar'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setAbierta(false)}>
          Cancelar
        </Button>
      </div>
      {fallo && (
        <p role="alert" className="text-2sm text-destructive" data-fallo-casilla>
          {fallo}
        </p>
      )}
    </form>
  );
}

// CV-65: en pestañas
type PestanaConexion = 'google' | 'mail';
const PESTANAS_CONEXION: Pestana<PestanaConexion>[] = [
  { id: 'google', nombre: 'Google Calendar', icono: CalendarDays },
  { id: 'mail', nombre: 'Casilla de mail', icono: Mail },
];

export function Conexiones() {
  const [pestana, irA] = usePestana(PESTANAS_CONEXION);
  // A22: lo que hace Google Calendar depende del rubro (a una peluquería no se le habla de Meet)
  const { hasSales, hasAppointments } = useWorkspaceFeatures();
  const { textos: deTurnos } = useTipoNegocio();
  const rubroGoogle = { vende: hasSales, turnos: hasAppointments, uno: deTurnos.uno };
  const [google, setGoogle] = useState<{
    connected: boolean;
    email?: string;
    vencida?: boolean;
  } | null>(null);
  // Bloque 17: lo que pasó al volver de Google, con qué hacer (queda a la vista, no solo en un aviso que se va)
  const [vuelta, setVuelta] = useState<MensajeGoogle | null>(null);
  const [mail, setMail] = useState<ApiEmailImapStatus | null>(null);
  const [ig, setIg] = useState<ApiMetaStatus | null>(null);

  const cargar = () => {
    metaApi
      .status()
      .then(setIg)
      .catch(() => setIg({ connected: false, habilitado: false }));
    googleApi
      .status()
      .then(setGoogle)
      .catch(() => setGoogle({ connected: false }));
    emailImapApi
      .status()
      .then(setMail)
      .catch(() =>
        setMail({
          configured: false,
          user: null,
          imap_host: null,
          smtp_host: null,
        }),
      );
  };
  useEffect(() => {
    cargar();
    // Vuelta del permiso de Google
    const p = new URLSearchParams(window.location.search);
    const g = p.get('google');
    // 06/10 (seguridad, alto 6): la conexión se guarda recién cuando quien la pidió dice que sí
    const pendiente = p.get('pendiente');
    if (g === 'confirmar' && pendiente) {
      const cuenta = p.get('email') || 'tu cuenta de Google';
      preguntar(`¿Conectar el Google Calendar de ${cuenta}? Solo confirmalo si lo acabás de pedir vos.`, { titulo: 'Conectar Google Calendar', si: 'Sí, conectar' })
        .then(async (si) => {
          if (!si) return toast('No se conectó Google.');
          try {
            await googleApi.confirmar(pendiente);
            toast.success('Google Calendar conectado');
            cargar();
          } catch (err) {
            toast.error((err as Error).message);
          }
        })
        .catch(() => {});
    }
    const m = g === 'confirmar' ? null : mensajeGoogle(g);
    if (m?.tono === 'bien') toast.success(m.titulo);
    else if (m) {
      toast.error(m.titulo);
      setVuelta(m);
    }
    if (g) {
      ['google', 'email', 'message', 'pendiente'].forEach((k) => p.delete(k));
      window.history.replaceState({}, '', `${window.location.pathname}?${p}`);
    }
  }, []);

  return (
    <div className="flex flex-col gap-5">
      <BarraDePestanas pestanas={PESTANAS_CONEXION} actual={pestana} onCambio={irA} etiqueta="Conexiones" />
      {pestana === 'google' && (
      <Bloque
        titulo="Tu Google Calendar"
        ayuda={ayudaGoogleCalendar(rubroGoogle)}
        accion={
          google?.connected ? (
            <Chip tono="verde">Conectado</Chip>
          ) : google?.vencida ? (
            <Chip tono="ambar">Se desconectó</Chip>
          ) : (
            <Chip>Sin conectar</Chip>
          )
        }
      >
        {(() => {
          const m = !google?.connected && google?.vencida ? mensajeGoogle('vencida') : vuelta;
          if (!m) return null;
          return (
            <div className={cn('flex flex-col gap-0.5 rounded-md border px-3 py-2.5 text-2sm', m.tono === 'aviso' ? 'border-ambar/30 bg-ambar-bg' : 'border-rojo/30 bg-rojo-bg')} data-google-mensaje role="status">
              <p className={cn('font-medium', m.tono === 'aviso' ? 'text-ambar' : 'text-rojo')}>{m.titulo}</p>
              <p className="text-ink-soft">{m.queHacer}</p>
            </div>
          );
        })()}
        {google?.connected ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">{google.email}</p>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                if (
                  !await preguntar(
                    preguntaDesconectarGoogle(rubroGoogle),
                  )
                )
                  return;
                await googleApi.disconnect();
                toast.success('Google desconectado');
                cargar();
              }}
            >
              Desconectar
            </Button>
          </div>
        ) : (
          <Button
            className="self-start"
            variant="outline"
            onClick={async () => {
              try {
                window.location.href = await googleApi.getAuthUrl();
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          >
            <CalendarDays /> {google?.vencida ? 'Volver a conectar' : 'Conectar Google Calendar'}
          </Button>
        )}
      </Bloque>
      )}
      {/* 10/10 (Maxi): el link para ver la agenda en el calendario del celular, que antes estaba en Mi cuenta */}
      {pestana === 'google' && <CalendarioEnCelular />}

      {pestana === 'mail' && (
      <Bloque
        titulo="Casilla de mail"
        ayuda="Los mails que te llegan a esa casilla entran a Correo y los respondés desde ahí, con la misma dirección. Lleva unos 3 minutos."
        accion={
          mail?.configured ? (
            <Chip tono="verde">Conectada</Chip>
          ) : (
            <Chip>Sin conectar</Chip>
          )
        }
      >
        {mail && <Casilla estado={mail} onCambio={cargar} />}
        {/* 14/10 (Maxi): el mail trae spam y avisos; por defecto no se suma a lo importante (WhatsApp y redes) */}
        {mail?.configured && (
          <Fila
            titulo="Contar los mails en Hoy"
            ayuda="Apagado, los mails quedan en Correo y no se suman a “Esperan respuesta” ni a lo que te resume Pipo. Así no se mezclan el spam y los avisos con los mensajes de WhatsApp y redes."
          >
            <Switch
              checked={!!mail.opciones?.en_hoy}
              onCheckedChange={async (v) => {
                try {
                  const opciones = await emailImapApi.opciones({ en_hoy: v });
                  setMail((m) => (m ? { ...m, opciones } : m));
                  toast.success(v ? 'Los mails cuentan en Hoy' : 'Los mails ya no cuentan en Hoy');
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
              aria-label="Contar los mails en Hoy"
              data-mails-en-hoy
            />
          </Fila>
        )}
      </Bloque>
      )}

      {/* La conexión directa con Meta (vieja): solo si ya estaba conectada.
          Las cuentas nuevas de Instagram y Facebook van por Canales. */}
      {ig?.connected ? (
        <Bloque
          titulo="Instagram (conexión anterior)"
          ayuda="Esta cuenta está conectada directo con Meta. Para sumar los comentarios, conectala de nuevo desde Canales y después desconectala acá."
          accion={<Chip tono="verde">Conectado</Chip>}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">@{ig.ig_username}</p>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                if (!await preguntar('¿Desconectar Instagram? Los mensajes nuevos dejan de entrar.')) return;
                await metaApi.disconnect();
                toast.success('Instagram desconectado');
                cargar();
              }}
            >
              Desconectar
            </Button>
          </div>
        </Bloque>
      ) : (
        <p className="text-2sm text-ink-soft">
          WhatsApp, Instagram y Facebook se conectan en{' '}
          <Link to="/crm/ajustes?seccion=canales" className="font-medium text-ink underline decoration-line-strong underline-offset-2">
            Canales
          </Link>
          .
        </p>
      )}
    </div>
  );
}
