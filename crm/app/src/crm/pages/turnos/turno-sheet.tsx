import { useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { ElegirFecha } from '@/components/halyon/fecha';
import {
  BellOff,
  BellRing,
  CalendarClock,
  Check,
  Gift,
  Globe,
  MessageCircleOff,
  Repeat,
  RotateCcw,
  MessageCircle,
  Scissors,
  Trash2,
  UserRound,
  UserX,
  X,
  XCircle,
} from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ApiError,
  turnosApi,
  type ApiTurno,
  type CambioTurno,
  type PersonaTurno,
} from '@/lib/crm-api';
import { diaLargo, hora, linkWhatsapp, monto, telefono } from '@/lib/formato';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { Chip } from '@/components/halyon/piezas';
import { ElegirHorario } from './nuevo-turno';
import { AccionesCliente, momentoDelTurno } from './avisar-cliente';
import { marcarVisto } from '@/crm/lib/entrantes-store';
import {
  ACTIVO,
  diaISO,
  duracionTexto,
  ESTADO,
  nombreCliente,
  PENDIENTE,
  telefonoCliente,
  textoDelSello,
  textoDeLaCorreccion,
} from './util';

export function TurnoSheet({
  turno,
  equipo,
  soloLectura,
  onCerrar,
  onCambio,
}: {
  turno: ApiTurno | null;
  equipo: PersonaTurno[];
  soloLectura: boolean;
  onCerrar: () => void;
  onCambio: (t: ApiTurno | null, id: string) => void;
}) {
  const [mover, setMover] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [dia, setDia] = useState('');
  const [personaId, setPersonaId] = useState<string | null>(null);
  const [horario, setHorario] = useState<{
    inicio: string;
    forzar: boolean;
  } | null>(null);
  const [notas, setNotas] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  // AU-62: "vino" que completa la tarjeta se confirma antes
  const [premio, setPremio] = useState<{ texto: string; cambio: CambioTurno; aviso: string; cerrar: boolean } | null>(null);
  // AU-43: corregir un turno que ya empezó (cambiarlo o cancelarlo)
  const [corrigiendo, setCorrigiendo] = useState(false);

  useEffect(() => {
    if (!turno) return;
    setMover(false);
    setCancelando(false);
    setMotivo('');
    setDia(diaISO(new Date(turno.start_at)));
    setPersonaId(turno.staff_member_id);
    setHorario(null);
    setNotas(turno.notes ?? '');
    setPremio(null);
    setCorrigiendo(false);
  }, [turno]);

  // Abrirlo es verlo (T12): deja de contar como nuevo
  const sinVer = !!turno && turno.visto_at === null && !soloLectura;
  useEffect(() => {
    if (sinVer && turno) marcarVisto([turno.id]);
  }, [sinVer, turno]);

  if (!turno) return null;
  const t = turno;
  const inicio = new Date(t.start_at);
  const fin = new Date(t.end_at);
  const empezo = inicio.getTime() <= Date.now();
  const est = ESTADO[t.status] ?? ESTADO.confirmed;
  const activo = ACTIVO.includes(t.status);
  const tel = telefonoCliente(t);
  const nombre = nombreCliente(t);
  // En una clase no se elige con quién: el lugar es de la clase (T1)
  const esClase = (t.service?.cupo ?? 0) > 1;
  const personas = esClase ? [] : equipo.filter((p) => p.active);
  // CV-67: en una clase se habla del lugar del alumno, no de un turno
  const elTurno = esClase ? 'el lugar' : 'el turno';
  const aviso = linkWhatsapp(
    tel,
    `Hola ${nombre.split(' ')[0]}! Te escribo por ${esClase ? `tu clase de ${t.service?.name ?? ''}`.trim() : 'tu turno'} del ${diaLargo(inicio)} a las ${hora(inicio)}.`,
  );

  async function cambiar(c: CambioTurno, texto: string, cerrar = false) {
    setTrabajando(true);
    try {
      const { turno: nuevo, tarjeta, confirmacion, correccion } = await turnosApi.cambiarConTarjeta(t.id, c);
      setPremio(null);
      toast.success(texto);
      // Si ya había escrito por WhatsApp, la confirmación le llega por ahí (AU-89)
      if (confirmacion?.enviado) toast.success('Se lo confirmamos por WhatsApp, en su charla.');
      // Marcar que vino sumó en la tarjeta del cliente (T4); AU-61: o quedó para reintentar
      if (tarjeta) (tarjeta.pendiente ? toast.warning : toast.success)(textoDelSello(nombre, tarjeta), { duration: 8000 });
      // AU-62: corregir un "vino" descuenta lo que sumó (o no, si ya usó el premio)
      const corr = correccion ? textoDeLaCorreccion(nombre, correccion) : null;
      if (corr) toast.info(corr, { duration: 9000 });
      onCambio(nuevo, t.id);
      if (cerrar) onCerrar();
      return true;
    } catch (e) {
      // AU-62: con este "vino" completa la tarjeta: se pide confirmar antes
      if (e instanceof ApiError && e.code === 'completa_tarjeta') {
        setPremio({ texto: e.message, cambio: c, aviso: texto, cerrar });
        return false;
      }
      toast.error(
        e instanceof ApiError && e.code === 'ocupado'
          ? 'Ese horario ya no está libre. Elegí otro.'
          : (e as Error).message,
      );
      return false;
    } finally {
      setTrabajando(false);
    }
  }

  return (
    <Sheet open onOpenChange={(v) => !v && onCerrar()}>
      <SheetContent
        side="right"
        close={false}
        className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[440px]"
      >
        <SheetTitle className="sr-only">Turno de {nombre}</SheetTitle>
        <header className="flex items-start gap-2 border-b border-line-soft px-5 pt-4 pb-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <Chip tono={est.tono}>{est.nombre}</Chip>
              {t.source === 'web' && !t.inscripcion_id && (
                <Chip tono="azul">
                  <Globe className="size-3" /> Lo sacó online
                </Chip>
              )}
              {t.inscripcion_id && (
                <Chip>
                  <Repeat className="size-3" /> Viene fijo
                </Chip>
              )}
              {t.recordado_at && (
                <Chip tono="verde">
                  <BellRing className="size-3" /> Recordatorio enviado
                </Chip>
              )}
              {!t.recordado_at && t.recordatorio_estado === 'sin_canal' && (
                <Chip tono="ambar">
                  <BellOff className="size-3" /> Sin recordatorio: no hay
                  WhatsApp ni mail para avisarle
                </Chip>
              )}
              {!t.recordado_at && t.recordatorio_estado === 'fallo' && (
                <Chip tono="rojo">
                  <BellOff className="size-3" /> El recordatorio no salió
                </Chip>
              )}
            </div>
            <h2 className="text-lg leading-snug font-semibold">{t.a_nombre_de || nombre}</h2>
            {/* CV-22: a nombre de otra persona; el número es el de quien lo pidió */}
            {t.a_nombre_de && <p className="text-2sm text-ink-soft" data-a-nombre-de>A nombre de {t.a_nombre_de} · lo pidió {nombre}</p>}
            <p className="mt-1 text-sm text-ink-soft first-letter:uppercase">
              {diaLargo(inicio)}, de {hora(inicio)} a {hora(fin)}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onCerrar}
            aria-label="Cerrar"
          >
            <X />
          </Button>
        </header>

        <div className="flex flex-col gap-4 px-5 py-4 sm:px-6">
          {premio && (
            <div className="flex flex-col gap-2 rounded-xl bg-[color-mix(in_oklab,var(--violet-ink)_10%,transparent)] px-4 py-3" role="alertdialog" aria-label="Confirmar el premio" data-confirmar-premio>
              <p className="flex items-start gap-2 text-sm font-medium">
                <Gift className="mt-0.5 size-4 shrink-0 text-ink-soft" /> {premio.texto}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button disabled={trabajando} onClick={() => cambiar({ ...premio.cambio, confirmar_premio: true }, premio.aviso, premio.cerrar)} data-si-premio>
                  <Check /> Sí, vino
                </Button>
                <Button variant="ghost" onClick={() => setPremio(null)}>
                  No, me equivoqué
                </Button>
              </div>
            </div>
          )}

          {t.aviso_fallo && t.status !== 'cancelled' && (
            // AU-54: la confirmación automática por WhatsApp no salió: se ve y se avisa desde acá abajo
            <p className="flex items-start gap-2 rounded-xl bg-rojo-bg px-4 py-3 text-2sm text-rojo" data-aviso-fallo>
              <MessageCircleOff className="mt-0.5 size-4 shrink-0" />
              <span>
                No le pudimos confirmar por WhatsApp: {t.aviso_fallo} Avisale desde "Avisarle" acá abajo.
              </span>
            </p>
          )}

          {!soloLectura && PENDIENTE.includes(t.status) && (
            <div className="flex flex-col gap-2 rounded-xl bg-ambar-bg px-4 py-3">
              <p className="text-2sm">
                Lo pidió {t.source === 'web' ? 'online' : 'por mensaje'} y
                espera que se lo confirmes.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={trabajando}
                  onClick={() =>
                    cambiar({ estado: 'confirmed' }, esClase ? 'Lugar confirmado' : 'Turno confirmado')
                  }
                >
                  <Check /> Confirmar
                </Button>
                {aviso && (
                  <Button variant="outline" asChild>
                    <a href={aviso} target="_blank" rel="noopener noreferrer">
                      <MessageCircle /> Avisarle
                    </a>
                  </Button>
                )}
              </div>
            </div>
          )}

          <dl className="flex flex-col gap-3 text-sm">
            <div className="flex items-start gap-3">
              <UserRound className="mt-0.5 size-4 shrink-0 text-ink-faint" />
              <dd className="min-w-0">
                {t.contact ? (
                  <Link
                    to={`/crm/contactos/${t.contact.id}`}
                    className="font-medium hover:underline"
                  >
                    {t.contact.name}
                  </Link>
                ) : (
                  <span className="font-medium">{nombre}</span>
                )}
                {tel && (
                  <span className="block text-2sm text-ink-soft tabular-nums">
                    {telefono(tel)}
                    {aviso && (
                      <>
                        {' · '}
                        <a
                          href={aviso}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-verde hover:underline"
                        >
                          WhatsApp
                        </a>
                      </>
                    )}
                  </span>
                )}
              </dd>
            </div>
            <div className="flex items-start gap-3">
              <Scissors className="mt-0.5 size-4 shrink-0 text-ink-faint" />
              <dd>
                {t.service?.name ?? 'Sin servicio'}
                <span className="text-ink-soft">
                  {' · '}
                  {duracionTexto(
                    Math.round((fin.getTime() - inicio.getTime()) / 60_000),
                  )}
                  {t.service?.price
                    ? ` · ${monto(t.service.price, t.service.currency || 'ARS')}`
                    : ''}
                </span>
                {t.staff && (
                  <span className="block text-2sm text-ink-soft">
                    Con {t.staff.name}
                  </span>
                )}
                {esClase && (
                  <span className="block text-2sm text-ink-soft">
                    Clase de {t.service?.cupo} lugares
                  </span>
                )}
                {/* CV-220: el cupón del turno (lo puso el cliente al reservar o el equipo acá) */}
                <CuponDelTurno turno={t} onCambio={(c) => onCambio({ ...t, ...c }, t.id)} />
              </dd>
            </div>
            {t.status === 'cancelled' && t.cancellation_reason && (
              <p className="rounded-lg bg-paper-2 px-3 py-2 text-2sm text-ink-soft">
                {t.cancellation_reason}
              </p>
            )}
          </dl>

          <AccionesCliente
            clase="turno"
            id={t.id}
            contacto={t.contact}
            telefono={tel}
            conversacionId={t.conversacion_id}
            whatsappAt={t.whatsapp_at}
            cancelado={t.status === 'cancelled'}
            momento={momentoDelTurno(t.status, t.end_at)}
            soloLectura={soloLectura}
            onCambio={(c) => c && onCambio({ ...t, contact_id: c.id, contact: { id: c.id, name: c.name, phone: c.phone, email: null } }, t.id)}
          />

          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Notas</span>
            <Textarea
              rows={2}
              value={notas}
              disabled={soloLectura}
              onChange={(e) => setNotas(e.target.value)}
              onBlur={() =>
                (notas.trim() || null) !== (t.notes ?? null) &&
                cambiar({ notas: notas.trim() || null }, 'Nota guardada')
              }
              placeholder="Lo que haya que tener en cuenta"
            />
          </label>

          {!soloLectura && activo && (
            <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
              {empezo ? (
                <>
                  <p className="text-2sm font-medium">¿Cómo salió?</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      disabled={trabajando}
                      onClick={() =>
                        cambiar({ estado: 'completed' }, 'Listo: vino', true)
                      }
                    >
                      <Check /> Vino
                    </Button>
                    <Button
                      variant="outline"
                      disabled={trabajando}
                      onClick={() =>
                        cambiar({ estado: 'no_show' }, 'Anotado: no vino', true)
                      }
                    >
                      <UserX /> No vino
                    </Button>
                  </div>
                  {/* AU-43: un turno empezado también se corrige (otro horario o cancelarlo) */}
                  {!corrigiendo && (
                    <button type="button" onClick={() => setCorrigiendo(true)} className="self-start text-2xs text-ink-soft underline underline-offset-4 hover:text-ink" data-corregir-turno>
                      Se cargó mal: cambiarlo o cancelarlo
                    </button>
                  )}
                  {corrigiendo && !mover && !cancelando && (
                    <div className="flex flex-wrap gap-2">
                      <Button variant="ghost" onClick={() => setMover(true)}>
                        <CalendarClock /> Cambiar día u hora
                      </Button>
                      <Button variant="ghost" onClick={() => setCancelando(true)}>
                        <XCircle /> {t.inscripcion_id ? 'Avisó que falta' : `Cancelar ${elTurno}`}
                      </Button>
                    </div>
                  )}
                </>
              ) : null}
              {(!empezo || corrigiendo) && (mover ? (
                <form
                  className="flex flex-col gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!horario) return;
                    cambiar(
                      {
                        inicio: horario.inicio,
                        persona_id: personaId,
                        forzar: horario.forzar,
                      },
                      esClase ? 'Lo pasaste a otra clase. Avisale.' : 'Turno movido. Avisale al cliente.',
                    ).then((ok) => ok && setMover(false));
                  }}
                >
                  <div
                    className={personas.length ? 'grid grid-cols-2 gap-2' : ''}
                  >
                    <ElegirFecha value={dia} desde={empezo ? diaISO(inicio) : diaISO(new Date())} onChange={setDia} aria-label="Día" />
                    {personas.length > 0 && (
                      <select
                        value={personaId ?? ''}
                        onChange={(e) => setPersonaId(e.target.value || null)}
                        className="h-9 rounded-md border border-input bg-sheet px-2 text-sm lg:h-8"
                        aria-label="Con quién"
                      >
                        <option value="">Con quien esté libre</option>
                        {personas.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <ElegirHorario
                    servicioId={t.service_id}
                    personaId={personaId}
                    dia={dia}
                    ignorar={t.id}
                    valor={horario}
                    onElegir={setHorario}
                  />
                  <div className="flex gap-2">
                    <Button
                      type="submit"
                      disabled={trabajando || !horario}
                    >
                      {esClase ? 'Pasar a otra clase' : 'Mover el turno'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setMover(false)}
                    >
                      Cancelar
                    </Button>
                  </div>
                </form>
              ) : cancelando ? (
                <form
                  className="flex flex-col gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    // Queda abierto para avisarle al cliente (T15)
                    cambiar(
                      { estado: 'cancelled', motivo: motivo.trim() || (t.inscripcion_id ? 'Avisó que falta' : null) },
                      t.inscripcion_id ? 'Anotado: avisó que falta. Su lugar quedó libre solo en esta clase.' : esClase ? 'Lugar cancelado: quedó libre para otra persona. Avisale.' : 'Turno cancelado. El horario quedó libre: avisale al cliente.',
                    ).then((ok) => ok && setCancelando(false));
                  }}
                >
                  <Input
                    autoFocus
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                    placeholder={t.inscripcion_id ? 'Por qué falta (opcional)' : 'Por qué se cancela (opcional)'}
                    aria-label="Motivo"
                  />
                  <div className="flex gap-2">
                    <Button
                      type="submit"
                      variant="destructive"
                      disabled={trabajando}
                    >
                      Cancelar {elTurno}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setCancelando(false)}
                    >
                      Volver
                    </Button>
                  </div>
                </form>
              ) : empezo ? null : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    onClick={() => setMover(true)}
                  >
                    <CalendarClock /> Cambiar día u hora
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={trabajando}
                    onClick={() => setCancelando(true)}
                  >
                    <XCircle /> {t.inscripcion_id ? 'Avisó que falta' : `Cancelar ${elTurno}`}
                  </Button>
                </div>
              ))}
            </div>
          )}

          {!soloLectura && !activo && (
            <div className="flex flex-wrap gap-2 border-t border-line-soft pt-4" data-corregir-asistencia>
              {/* AU-43 y AU-62: la asistencia se corrige (y la tarjeta también) */}
              {t.status === 'completed' && (
                <Button variant="outline" disabled={trabajando} onClick={() => cambiar({ estado: 'no_show' }, 'Corregido: no vino')} data-corregir-no-vino>
                  <UserX /> Corregir: no vino
                </Button>
              )}
              {t.status === 'no_show' && (
                <Button variant="outline" disabled={trabajando} onClick={() => cambiar({ estado: 'completed' }, 'Corregido: vino')} data-corregir-vino>
                  <Check /> Corregir: sí vino
                </Button>
              )}
              {(t.status === 'completed' || t.status === 'no_show') && (
                <Button variant="ghost" disabled={trabajando} onClick={() => cambiar({ estado: 'confirmed', forzar: true }, t.status === 'completed' ? 'Deshecho: ya no figura que vino' : 'Deshecho: ya no figura que no vino')} data-deshacer-asistencia>
                  <RotateCcw /> Deshacer "{t.status === 'completed' ? 'Vino' : 'No vino'}"
                </Button>
              )}
              {t.status === 'cancelled' && (
                <Button
                  variant="outline"
                  disabled={trabajando}
                  onClick={() =>
                    cambiar(
                      { estado: 'confirmed', ...(empezo ? { forzar: true } : {}) },
                      t.inscripcion_id ? 'Listo: al final viene' : 'El turno volvió a estar confirmado',
                    )
                  }
                >
                  {t.inscripcion_id ? 'Al final viene' : 'Volver a confirmarlo'}
                </Button>
              )}
              <Button
                variant="ghost"
                className="text-rojo"
                disabled={trabajando}
                onClick={async () => {
                  if (!await preguntar(esClase ? '¿Borrar esta anotación? No queda registro.' : '¿Borrar este turno? No queda registro.'))
                    return;
                  try {
                    await turnosApi.borrar(t.id);
                    toast.success(esClase ? 'Anotación borrada' : 'Turno borrado');
                    onCambio(null, t.id);
                    onCerrar();
                  } catch (e) {
                    toast.error((e as Error).message);
                  }
                }}
              >
                <Trash2 /> Borrar
              </Button>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** CV-220: el cupón del turno: lo que descontó y lo que queda por pagar, o "Usar un cupón". */
function CuponDelTurno({ turno: t, onCambio }: { turno: ApiTurno; onCambio: (c: Partial<ApiTurno>) => void }) {
  const [codigo, setCodigo] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const precio = Number(t.precio ?? t.service?.price ?? 0);
  const moneda = t.service?.currency || 'ARS';
  if (!(precio > 0) || t.status === 'cancelled') return null;
  async function usar() {
    const c = (codigo ?? '').trim();
    if (c.length < 3) return;
    setOcupado(true);
    try {
      const r = await turnosApi.usarCupon(t.id, c);
      onCambio({ cupon_codigo: r.cupon.codigo, cupon_descuento: r.cupon.descuento });
      setCodigo(null);
      toast.success(`Cupón ${r.cupon.codigo}: −${monto(r.cupon.descuento, moneda)}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }
  async function sacar() {
    setOcupado(true);
    try {
      await turnosApi.sacarCupon(t.id);
      onCambio({ cupon_codigo: null, cupon_descuento: 0 });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }
  if (t.cupon_codigo)
    return (
      <span className="mt-1 flex flex-wrap items-center gap-x-2 text-2sm text-verde" data-turno-cupon>
        Cupón {t.cupon_codigo}: −{monto(Number(t.cupon_descuento ?? 0), moneda)}
        <span className="text-ink-soft">· a pagar {monto(Math.max(0, precio - Number(t.cupon_descuento ?? 0)), moneda)}</span>
        <button type="button" disabled={ocupado} onClick={() => void sacar()} className="text-ink-soft underline underline-offset-2 hover:text-ink">
          Sacar
        </button>
      </span>
    );
  if (codigo === null)
    return (
      <button type="button" onClick={() => setCodigo('')} className="mt-1 block text-2sm text-ink-soft underline decoration-line-strong underline-offset-2 hover:text-ink" data-turno-usar-cupon>
        Usar un cupón
      </button>
    );
  return (
    <span className="mt-1.5 flex items-center gap-2">
      <input
        value={codigo}
        onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/\s/g, ''))}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), void usar())}
        maxLength={30}
        placeholder="Código"
        aria-label="Código del cupón"
        autoFocus
        className="h-8 w-36 rounded-md border border-line-strong bg-sheet px-2.5 text-2sm tracking-wide uppercase outline-none focus:border-ink"
      />
      <Button size="sm" variant="outline" disabled={ocupado || codigo.trim().length < 3} onClick={() => void usar()}>
        Aplicar
      </Button>
      <button type="button" onClick={() => setCodigo(null)} className="text-2sm text-ink-soft hover:text-ink">
        Cancelar
      </button>
    </span>
  );
}
