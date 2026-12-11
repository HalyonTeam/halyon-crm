import { useCallback, useEffect, useState } from 'react';
import { ElegirHora } from '@/components/halyon/fecha';
import { BellOff, BellRing, Download, Laptop, Smartphone, Trash2 } from '@/components/iconos';
import { toast } from 'sonner';
import { misAvisosApi, type DispositivoAvisos, type MisAvisos, type PreferenciasAvisos, type TipoAvisoPush } from '@/lib/crm-api';
import { hace } from '@/lib/formato';
import {
  alCambiarInstalacion,
  appInstalada,
  avisosSoportados,
  comoDesbloquear,
  estadoAvisos,
  iosConAvisos,
  instalarDirecto,
  navegadorDe,
  nombreDispositivo,
  pasosInstalar,
  plataformaDe,
  puedeInstalarDirecto,
  suscribir,
  suscripcionActual,
  type EstadoAvisos,
} from '@/lib/web-app';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Chip } from '@/components/halyon/piezas';
import { Bloque, Fila } from './piezas';
import { pastilla } from './estilos';
import { GuiaAvisosIphone } from '@/crm/components/guia-avisos-iphone';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { cambiarDeEmpresa, useMisEmpresas } from '@/crm/layout/components/mis-empresas';
import { soporteActivo } from '@/lib/crm-api';
import { MARCA } from '@/lib/marca';

const UA = typeof navigator !== 'undefined' ? navigator.userAgent : '';

/** El estado de los avisos en ESTE dispositivo (permiso del navegador + si está anotado). */
export function useAvisosDeEsteDispositivo(datos: MisAvisos | null) {
  const [huella, setHuella] = useState<string | null>(null);
  const [permiso, setPermiso] = useState<NotificationPermission | 'no'>(() => (avisosSoportados() ? Notification.permission : 'no'));
  const refrescar = useCallback(async () => {
    setPermiso(avisosSoportados() ? Notification.permission : 'no');
    const s = await suscripcionActual().catch(() => null);
    setHuella(s ? s.endpoint.slice(-16) : null);
  }, []);
  useEffect(() => {
    void refrescar();
  }, [refrescar]);
  const anotado = !!huella && !!datos?.dispositivos.some((d) => d.huella === huella);
  const estado = estadoAvisos({ soportado: avisosSoportados(), plataforma: plataformaDe(UA), instalada: appInstalada(), permiso, anotado, iosViejo: !iosConAvisos(UA) });
  return { estado, huella, refrescar };
}

/**
 * A12: si este dispositivo todavía no recibe avisos, los interruptores no
 * pueden quedar en verde como si llegaran: se atenúan con esta nota.
 */
export function notaDeTipos(estado: string): string | null {
  return estado === 'activo' ? null : 'Esto es lo que te va a llegar cuando los actives.';
}

/** Prende los avisos en este dispositivo: pide el permiso y lo anota. */
export async function prenderAvisos(clavePublica: string | null): Promise<boolean> {
  if (!clavePublica) {
    toast.error('Los avisos todavía no están disponibles. Probá más tarde.');
    return false;
  }
  try {
    const s = await suscribir(clavePublica);
    if (!s) {
      toast.error('No diste permiso. Si te equivocaste, fijate abajo cómo habilitarlo.');
      return false;
    }
    const j = s.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
    await misAvisosApi.anotar({ endpoint: j.endpoint, keys: j.keys, nombre: nombreDispositivo(UA) });
    toast.success('Listo: en este dispositivo te van a llegar los avisos');
    return true;
  } catch (e) {
    toast.error(`No se pudieron prender los avisos: ${(e as Error).message}`);
    return false;
  }
}

const TEXTO_ESTADO: Record<EstadoAvisos, { titulo: string; texto: string }> = {
  activo: { titulo: 'Prendidos en este dispositivo', texto: 'Te llegan aunque la app esté cerrada.' },
  'sin-anotar': { titulo: 'Falta un paso', texto: 'El navegador ya tiene permiso: tocá "Activar avisos" para anotar este dispositivo.' },
  'sin-pedir': { titulo: 'Apagados en este dispositivo', texto: 'No te van a llegar avisos de mensajes nuevos. Activalos para no perderte ninguno.' },
  bloqueado: { titulo: 'Bloqueados en este navegador', texto: 'Alguien eligió "Bloquear". Se destraban desde el navegador:' },
  'iphone-instalar': { titulo: 'En el iPhone, primero agregá la app a la pantalla de inicio', texto: 'Desde Safari. Después la abrís desde el ícono, volvés acá y tocás "Activar avisos".' },
  'iphone-viejo': { titulo: 'Tu iPhone necesita actualizarse', texto: 'Apple manda avisos a las web apps desde iOS 16.4. Actualizá el iPhone (Ajustes → General → Actualización de software) y volvé acá.' },
  'no-soportado': { titulo: 'Este navegador no recibe avisos', texto: 'Probá con Chrome, Edge o Safari actualizados.' },
};

/**
 * Configuración → Mi cuenta → Notificaciones (A5.3, A5.4): prender los avisos
 * en este dispositivo, qué avisos recibir, sonido, horario de silencio, "solo
 * lo mío" y la lista de dispositivos (con qué avisos va a cada uno).
 */
export function Notificaciones() {
  const { soporte, soporteDemo } = useWorkspace();
  // CV-182: como soporte no hay una persona del equipo a quien avisarle (antes: "No se pudieron cargar: Sin equipo")
  if (soporte && !soporteDemo) return <AvisosComoSoporte />;
  return <NotificacionesDeLaPersona />;
}

function AvisosComoSoporte() {
  const activo = soporteActivo();
  const mias = useMisEmpresas({ enSoporte: true });
  const mia = activo ? mias?.empresas.find((e) => e.id === activo.id) : null;
  return (
    <Bloque titulo="Notificaciones">
      <div className="flex flex-col gap-3" data-avisos-soporte>
        <p className="text-2sm text-ink-soft">
          Los avisos son de cada persona del equipo: qué le llega, a qué dispositivo y en qué horario. Como soporte no tenés avisos propios en esta empresa.
        </p>
        {mia && (
          <Button className="self-start" onClick={() => cambiarDeEmpresa(mia.id)} data-avisos-entrar-cuenta>
            <BellRing /> Entrar con tu cuenta para ver tus avisos
          </Button>
        )}
      </div>
    </Bloque>
  );
}

function NotificacionesDeLaPersona() {
  const [datos, setDatos] = useState<MisAvisos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const { estado, huella, refrescar } = useAvisosDeEsteDispositivo(datos);

  const cargar = useCallback(() => {
    misAvisosApi
      .ver()
      .then((d) => setDatos(d))
      .catch((e) => setError((e as Error).message));
  }, []);
  useEffect(cargar, [cargar]);

  const cambiar = async (p: Partial<PreferenciasAvisos>, ok?: string) => {
    try {
      setDatos(await misAvisosApi.cambiar(p));
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  if (error) return <Bloque titulo="Notificaciones"><p className="text-2sm text-rojo">No se pudieron cargar: {error}</p></Bloque>;
  if (!datos)
    return (
      <Bloque titulo="Notificaciones">
        <Skeleton className="h-24 rounded-xl" />
      </Bloque>
    );

  const p = datos.preferencias;
  const t = TEXTO_ESTADO[estado];
  const plataforma = plataformaDe(UA);
  const navegador = navegadorDe(UA);

  return (
    <div id="notificaciones" className="flex scroll-mt-20 flex-col gap-5 lg:scroll-mt-6">
      <Bloque
        titulo="Notificaciones"
        ayuda="Los avisos te llegan al celular o a la compu aunque tengas la app cerrada. Elegí cuáles querés y dónde."
        accion={
          // CV-160: prender todos de una vez
          datos.tipos.some((t) => p.tipos[t.id] === false) ? (
            <Button variant="outline" size="sm" onClick={() => cambiar({ tipos: Object.fromEntries(datos.tipos.map((t) => [t.id, true])) }, 'Listo: todos los avisos prendidos')} data-prender-todos>
              Prender todos
            </Button>
          ) : undefined
        }
      >
        <div className={`flex flex-col gap-3 rounded-md border px-4 py-3 ${estado === 'activo' ? 'border-verde/30 bg-verde-bg' : 'border-ambar/40 bg-ambar-bg'}`} data-estado-avisos={estado}>
          <div className="flex items-start gap-3">
            {estado === 'activo' ? <BellRing className="mt-0.5 size-5 shrink-0 text-verde" /> : <BellOff className="mt-0.5 size-5 shrink-0 text-ambar" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{t.titulo}</p>
              <p className="text-2sm text-ink-soft">{t.texto}</p>
              {estado === 'iphone-instalar' && (
                <div className="mt-3">
                  <GuiaAvisosIphone avisosListos={datos.push.disponible} />
                </div>
              )}
              {estado === 'bloqueado' && (
                <ol className="mt-2 list-decimal pl-5 text-2sm text-ink-soft">
                  {comoDesbloquear(navegador, plataforma).map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ol>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {(estado === 'sin-pedir' || estado === 'sin-anotar') && datos.push.disponible && (
              <Button
                disabled={trabajando}
                onClick={async () => {
                  setTrabajando(true);
                  if (await prenderAvisos(datos.push.clave_publica)) cargar();
                  await refrescar();
                  setTrabajando(false);
                }}
              >
                <BellRing className="size-4" /> {trabajando ? 'Activando…' : 'Activar avisos'}
              </Button>
            )}
            {estado === 'bloqueado' && (
              <Button variant="outline" onClick={() => window.location.reload()}>
                Ya los habilité
              </Button>
            )}
            {estado === 'activo' && (
              <Button
                variant="outline"
                disabled={trabajando}
                onClick={async () => {
                  setTrabajando(true);
                  try {
                    const r = await misAvisosApi.probar();
                    toast.success(`Mandamos un aviso de prueba a ${r.dispositivos === 1 ? 'tu dispositivo' : `tus ${r.dispositivos} dispositivos`}`);
                    cargar();
                  } catch (e) {
                    toast.error((e as Error).message);
                  } finally {
                    setTrabajando(false);
                  }
                }}
              >
                Probar
              </Button>
            )}
          </div>
          {!datos.push.disponible && estado !== 'iphone-instalar' && (
            <p className="text-2sm text-ink-soft" data-push-no-disponible>
              Los avisos al celular todavía no están activos en {MARCA.nombreCorto}. Cuando se activen, acá vas a ver el botón "Activar avisos". Mientras tanto, lo nuevo aparece en la campana y en Hoy.
            </p>
          )}
        </div>

        {/* A12: con el dispositivo sin activar, los interruptores dicen lo que va a llegar, no lo que llega */}
        {notaDeTipos(estado) && (
          <p className="text-2sm text-ink-soft" data-nota-tipos>
            {notaDeTipos(estado)}
          </p>
        )}
        <div className={`flex flex-col gap-4 ${notaDeTipos(estado) ? 'opacity-60' : ''}`}>
          {datos.tipos.map((tipo) => (
            <Fila key={tipo.id} titulo={tipo.nombre} ayuda={tipo.ayuda}>
              <Switch
                checked={p.tipos[tipo.id] !== false}
                onCheckedChange={(v) => cambiar({ tipos: { [tipo.id]: v } }, v ? `${tipo.nombre}: prendidos` : `${tipo.nombre}: apagados`)}
                aria-label={tipo.nombre}
              />
            </Fila>
          ))}
        </div>
      </Bloque>

      <Bloque titulo="Cómo te llegan">
        <div className="flex flex-col gap-4">
          <Fila titulo="Solo lo mío" ayuda="Solo avisos de lo que está asignado a vos (charlas, tareas, turnos). Los mensajes de charlas sin asignar no te llegan.">
            <Switch checked={p.solo_mio} onCheckedChange={(v) => cambiar({ solo_mio: v }, v ? 'Te llega solo lo tuyo' : 'Te llega todo lo que podés ver')} aria-label="Solo lo mío" />
          </Fila>
          <Fila titulo="Con sonido" ayuda="Si lo apagás, el aviso aparece igual pero sin sonar ni vibrar.">
            <Switch checked={p.sonido} onCheckedChange={(v) => cambiar({ sonido: v }, v ? 'Avisos con sonido' : 'Avisos sin sonido')} aria-label="Con sonido" />
          </Fila>
          <Fila titulo="Horario de silencio" ayuda="En ese horario no te llega ningún aviso. Lo que pase queda en la campanita de la app.">
            <Switch checked={!!p.silencio} onCheckedChange={(v) => cambiar({ silencio: v ? { desde: '22:00', hasta: '08:00' } : null }, v ? 'Silencio de 22 a 8' : 'Sin horario de silencio')} aria-label="Horario de silencio" />
          </Fila>
          {p.silencio && <HorarioSilencio silencio={p.silencio} onCambiar={(s) => cambiar({ silencio: s }, 'Horario de silencio guardado')} />}
        </div>
      </Bloque>

      {/* CV-160: los mails programados y los consejos */}
      <Bloque titulo="Por mail" ayuda={`Te llegan a tu mail de ${MARCA.nombreCorto}. Los prendés y apagás cuando quieras.`}>
        <div className="flex flex-col gap-4" data-mails-programados>
          <Fila titulo="Resumen del día" ayuda="Tus tareas, reuniones y turnos de hoy y las charlas que esperan respuesta. Si no hay nada, no te llega.">
            <Switch checked={p.mail_diario.activo} onCheckedChange={(v) => cambiar({ mail_diario: { ...p.mail_diario, activo: v } }, v ? `Resumen del día a las ${p.mail_diario.hora}` : 'Resumen del día apagado')} aria-label="Resumen del día" />
          </Fila>
          {p.mail_diario.activo && (
            <div className="flex flex-wrap items-end gap-3 rounded-md bg-paper-2 px-4 py-3">
              <label className="flex flex-col gap-1 text-2xs text-ink-soft">
                A qué hora
                <ElegirHora value={p.mail_diario.hora} onChange={(h) => cambiar({ mail_diario: { ...p.mail_diario, hora: h } }, `Resumen del día a las ${h}`)} desde="05:00" hasta="23:00" className="w-32" aria-label="Hora del resumen del día" />
              </label>
            </div>
          )}
          <Fila titulo="Resumen de la semana" ayuda="Las charlas, oportunidades y reuniones de la semana, el día y la hora que elijas.">
            <Switch checked={p.mail_semanal.activo} onCheckedChange={(v) => cambiar({ mail_semanal: { ...p.mail_semanal, activo: v } }, v ? `Resumen de la semana los ${DIAS_SEMANA[p.mail_semanal.dia]?.toLowerCase()}` : 'Resumen de la semana apagado')} aria-label="Resumen de la semana" />
          </Fila>
          {p.mail_semanal.activo && (
            <div className="flex flex-wrap items-end gap-3 rounded-md bg-paper-2 px-4 py-3">
              <label className="flex flex-col gap-1 text-2xs text-ink-soft">
                Qué día
                <select value={p.mail_semanal.dia} onChange={(e) => cambiar({ mail_semanal: { ...p.mail_semanal, dia: Number(e.target.value) } })} className="h-9 rounded-md border border-line bg-sheet px-2 text-sm text-ink" aria-label="Día del resumen de la semana">
                  {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                    <option key={d} value={d}>
                      {DIAS_SEMANA[d]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-2xs text-ink-soft">
                A qué hora
                <ElegirHora value={p.mail_semanal.hora} onChange={(h) => cambiar({ mail_semanal: { ...p.mail_semanal, hora: h } }, `Resumen de la semana a las ${h}`)} desde="05:00" hasta="23:00" className="w-32" aria-label="Hora del resumen de la semana" />
              </label>
            </div>
          )}
          <Fila titulo="Consejos y novedades" ayuda={`De vez en cuando, ideas para sacarle más jugo y lo nuevo de ${MARCA.nombreCorto}.`}>
            <Switch checked={p.novedades} onCheckedChange={(v) => cambiar({ novedades: v }, v ? 'Te van a llegar consejos y novedades' : 'Sin consejos ni novedades')} aria-label="Consejos y novedades" />
          </Fila>
        </div>
      </Bloque>

      <Bloque titulo="Tus dispositivos" ayuda="Donde prendiste los avisos. En cada uno podés elegir qué te llega (por ejemplo, los comentarios solo en la compu).">
        {datos.dispositivos.length === 0 ? (
          <p className="text-2sm text-ink-soft">Todavía no prendiste los avisos en ningún dispositivo.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line-soft">
            {datos.dispositivos.map((d) => (
              <Dispositivo key={d.id} d={d} esEste={d.huella === huella} tipos={datos.tipos} onCambio={setDatos} onQuitar={cargar} />
            ))}
          </ul>
        )}
      </Bloque>

      {/* En el iPhone sin instalar, la guía ya está arriba */}
      {estado !== 'iphone-instalar' && <InstalarApp />}
    </div>
  );
}

function HorarioSilencio({ silencio, onCambiar }: { silencio: { desde: string; hasta: string }; onCambiar: (s: { desde: string; hasta: string }) => void }) {
  const [desde, setDesde] = useState(silencio.desde);
  const [hasta, setHasta] = useState(silencio.hasta);
  const cambio = desde !== silencio.desde || hasta !== silencio.hasta;
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-md bg-paper-2 px-4 py-3">
      <label className="flex flex-col gap-1">
        <span className="text-2xs text-ink-soft">Desde</span>
        <ElegirHora value={desde} onChange={setDesde} desde="00:00" hasta="23:30" className="w-32" aria-label="Desde" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-2xs text-ink-soft">Hasta</span>
        <ElegirHora value={hasta} onChange={setHasta} desde="00:00" hasta="23:30" className="w-32" aria-label="Hasta" />
      </label>
      <Button variant="outline" disabled={!cambio || !desde || !hasta || desde === hasta} onClick={() => onCambiar({ desde, hasta })}>
        Guardar horario
      </Button>
    </div>
  );
}

function Dispositivo({
  d,
  esEste,
  tipos,
  onCambio,
  onQuitar,
}: {
  d: DispositivoAvisos;
  esEste: boolean;
  tipos: MisAvisos['tipos'];
  onCambio: (m: MisAvisos) => void;
  onQuitar: () => void;
}) {
  const celu = /Android|iPhone|iPad/.test(d.nombre ?? '');
  const Icono = celu ? Smartphone : Laptop;
  const alternar = async (tipo: TipoAvisoPush, prendido: boolean) => {
    const apagados = prendido ? d.apagados.filter((x) => x !== tipo) : [...d.apagados, tipo];
    try {
      onCambio(await misAvisosApi.cambiarDispositivo(d.id, { apagados }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <li className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        <Icono className="mt-0.5 size-5 shrink-0 text-ink-soft" strokeWidth={1.8} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {d.nombre || 'Navegador'} {esEste && <Chip className="ml-1">Este</Chip>}
          </p>
          <p className="text-2xs text-ink-soft">{d.ultimo_aviso_at ? `Último aviso ${hace(d.ultimo_aviso_at)}` : `Anotado ${hace(d.created_at)}`}</p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Quitar ${d.nombre ?? 'dispositivo'}`}
          onClick={async () => {
            try {
              await misAvisosApi.quitar(d.id);
              toast.success('Ese dispositivo ya no recibe avisos');
              onQuitar();
            } catch (e) {
              toast.error((e as Error).message);
            }
          }}
        >
          <Trash2 className="size-4" /> Quitar
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {tipos.map((t) => {
          const prendido = !d.apagados.includes(t.id);
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={prendido}
              onClick={() => alternar(t.id, !prendido)}
              className={pastilla(prendido, !prendido && 'text-ink-faint line-through')}
            >
              {t.nombre}
            </button>
          );
        })}
      </div>
    </li>
  );
}

const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** Instalar la app en la pantalla de inicio (A5.1), con los pasos de cada lugar. */
export function InstalarApp() {
  const [directo, setDirecto] = useState(puedeInstalarDirecto());
  useEffect(() => alCambiarInstalacion(() => setDirecto(puedeInstalarDirecto())), []);
  if (appInstalada()) {
    return (
      <Bloque titulo="La app está instalada" ayuda={`Estás usando ${MARCA.nombreCorto} desde su ícono, como una app más.`}>
        <></>
      </Bloque>
    );
  }
  const plataforma = plataformaDe(UA);
  const pasos = pasosInstalar(navegadorDe(UA), plataforma);
  return (
    <Bloque
      titulo={plataforma === 'compu' ? `Instalá ${MARCA.nombreCorto} en la compu` : `Instalá ${MARCA.nombreCorto} en tu celular`}
      ayuda="Queda con su ícono, abre más rápido y, en iPhone, es la única forma de recibir avisos."
      accion={
        directo ? (
          <Button onClick={() => void instalarDirecto()}>
            <Download className="size-4" /> Instalar
          </Button>
        ) : undefined
      }
    >
      <ol className="list-decimal pl-5 text-2sm text-ink-soft">
        {pasos.map((x) => (
          <li key={x} className="py-0.5">
            {x}
          </li>
        ))}
      </ol>
      {plataforma === 'compu' && <p className="text-2xs text-ink-soft">En el celular: abrí esta misma página desde el navegador del teléfono y seguí los pasos que aparecen ahí.</p>}
    </Bloque>
  );
}
