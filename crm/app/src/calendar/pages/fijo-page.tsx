/**
 * Clases fijas en la página pública (CL1, Bloque 17 bis):
 *  - InscribirseFijo: dentro de /reservar/:empresa (pestaña "Plan por
 *    semana"). El alumno elige el plan y sus días y horarios (los llenos no
 *    se pueden elegir), deja sus datos y el pedido entra "para confirmar".
 *    Si no encuentra horario, "Escribinos" abre el WhatsApp del negocio con
 *    el pedido escrito (o su teléfono, o su mail).
 *  - FijoPublicoPage (/fijo/:token): el alumno ve sus días y sus próximas
 *    clases, avisa que falta a una (el lugar se libera solo esa vez) o se da
 *    de baja (desde la semana siguiente). Sin login.
 */
import { formatoNegocio } from '@/lib/zona-negocio';
import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, MessageCircle, Phone, Mail, Repeat } from '@/components/iconos';
import { useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ApiError, fijasPublicasApi, type ContactoNegocio, type EmpresaPublica, type PlanFijo } from '@/lib/crm-api';
import { colores } from '@/lib/color-marca';
import { claveHorario, DIAS, DIAS_CORTOS, FRANJAS, linkEscribinos, ORDEN_SEMANA, precioDelPlan, sePuedeElegir, textoSinHorario, tocarHorario, vecesTexto, type Eleccion, type Franja } from '@/lib/fijas';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { CargandoOError, MandarWhatsapp, MarcaDelNegocio, Pagina } from './publica';
import { usarIconoDelNegocio } from '@/lib/icono-del-negocio';

type Ver = Awaited<ReturnType<typeof fijasPublicasApi.ver>>;

const dfLargo = formatoNegocio('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
// 14/10: en la hora del negocio, aunque el cliente la abra desde otro país
const dfHora = formatoNegocio('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

function Paso({ n, titulo, listo, children }: { n: number; titulo: string; listo?: boolean; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2.5 text-base font-semibold">
        <span className={cn('flex size-6 items-center justify-center rounded-full text-2xs tabular-nums', listo ? 'bg-verde text-white' : 'bg-paper-3 text-ink-soft')}>
          {listo ? <Check className="size-3.5" strokeWidth={3} /> : n}
        </span>
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/** "Escribinos" cuando no encuentra horario: al WhatsApp (o teléfono, o mail) del negocio, con el pedido escrito. */
export function Escribinos({ contacto, plan, nombre, pedido, titulo = '¿No encontrás horario?' }: { contacto: ContactoNegocio; plan: PlanFijo | null; nombre?: string; pedido?: string; titulo?: string }) {
  const [franja, setFranja] = useState<Franja>('tarde');
  const texto = pedido ?? textoSinHorario({ plan, franja, nombre });
  const link = linkEscribinos(contacto, texto);
  if (!link) return null;
  const Icono = link.por === 'whatsapp' ? MessageCircle : link.por === 'telefono' ? Phone : Mail;
  return (
    <div className="flex flex-col gap-2.5 rounded-2xl border border-line-soft bg-sheet p-4" data-escribinos>
      <p className="text-base font-semibold">{titulo}</p>
      <p className="text-2sm text-ink-soft">{pedido ? 'Escribinos y lo vemos.' : 'Contanos cuándo te queda bien y lo buscamos juntos.'}</p>
      {!pedido && <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Cuándo te queda bien">
        {FRANJAS.map((f) => (
          <button
            key={f.valor}
            type="button"
            role="radio"
            aria-checked={franja === f.valor}
            onClick={() => setFranja(f.valor)}
            className={cn('h-9 rounded-full border px-3.5 text-sm font-medium', franja === f.valor ? 'border-transparent bg-[var(--marca)] text-[var(--marca-texto)]' : 'border-line-strong bg-sheet hover:bg-paper-2')}
          >
            {f.nombre}
          </button>
        ))}
      </div>}
      <a href={link.href} target="_blank" rel="noopener noreferrer" className={cn('inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-base font-semibold', link.por === 'whatsapp' ? 'bg-[#1FA855] text-white' : 'border border-line-strong hover:bg-paper-2')} data-link-escribinos={link.por}>
        <Icono className="size-5" /> {link.por === 'whatsapp' ? 'Escribinos por WhatsApp' : link.por === 'telefono' ? 'Llamanos' : 'Escribinos un mail'}
      </a>
    </div>
  );
}

/** Anotarse fijo desde la página pública: plan, días, datos. */
export function InscribirseFijo({ e, slug }: { e: EmpresaPublica; slug: string }) {
  const [d, setD] = useState<Ver | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [planId, setPlanId] = useState<string | null>(null);
  const [elegidos, setElegidos] = useState<Eleccion[]>([]);
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [email, setEmail] = useState('');
  const [notas, setNotas] = useState('');
  const [trampa, setTrampa] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState<Awaited<ReturnType<typeof fijasPublicasApi.pedir>> | null>(null);
  const marca = colores(e.color);

  function cargar() {
    fijasPublicasApi
      .ver(slug)
      .then((x) => {
        setD(x);
        if (x.planes.length === 1) setPlanId(x.planes[0].id ?? null);
      })
      .catch((err) => setError((err as Error).message));
  }
  useEffect(cargar, [slug]);

  const plan = d?.planes.find((p) => p.id === planId) ?? null;
  // Los días y horas por día de la semana (lunes primero), con cada clase
  const porDia = useMemo(() => {
    const m = new Map<number, NonNullable<typeof d>['horarios']>();
    for (const h of d?.horarios ?? []) m.set(h.dia, [...(m.get(h.dia) ?? []), h]);
    return ORDEN_SEMANA.filter((x) => m.has(x)).map((x) => ({ dia: x, horarios: (m.get(x) ?? []).sort((a, b) => a.hora.localeCompare(b.hora) || a.nombre.localeCompare(b.nombre)) }));
  }, [d]);
  const variasClases = new Set((d?.horarios ?? []).map((h) => h.servicio)).size > 1;

  if (error) return <p className="rounded-xl bg-rojo-bg px-4 py-3 text-sm text-rojo">{error}</p>;
  if (!d) return <Loader2 className="size-5 animate-spin text-ink-faint" aria-label="Cargando" />;

  if (listo) {
    return (
      <section className="flex flex-col gap-4 rounded-2xl border border-line-soft bg-sheet p-6" data-fija-lista>
        <span className="flex size-12 items-center justify-center rounded-full bg-verde text-white">
          <Check className="size-6" strokeWidth={3} />
        </span>
        <div>
          <h1 className="text-2xl leading-tight font-semibold tracking-[-0.01em]">¡Gracias, {nombre.trim().split(' ')[0]}!</h1>
          <p className="mt-2 text-base text-ink-soft">
            Pediste el plan <span className="font-semibold text-ink">{listo.plan.nombre}</span>: {listo.texto}.
          </p>
          {!listo.whatsapp && <p className="mt-2 text-base text-ink-soft">{e.nombre} te lo va a confirmar.</p>}
        </div>
        {listo.whatsapp && <MandarWhatsapp whatsapp={listo.whatsapp} negocio={e.nombre} confirmada={false} />}
        <a href={`/fijo/${listo.token}`} className="inline-flex h-11 items-center justify-center rounded-xl border border-line-strong px-4 text-base font-medium hover:bg-paper-2">
          Ver mis clases fijas
        </a>
        <p className="text-2xs text-ink-soft">Guardá este link: desde ahí avisás si un día no venís o te das de baja.</p>
      </section>
    );
  }

  if (!d.planes.length) return <Escribinos contacto={d.contacto} plan={null} />;

  const completo = plan ? elegidos.length === plan.veces : false;

  async function pedir(ev: React.FormEvent) {
    ev.preventDefault();
    if (!plan?.id || !completo) return;
    setEnviando(true);
    setError(null);
    try {
      const r = await fijasPublicasApi.pedir(slug, {
        plan_id: plan.id,
        horarios: elegidos.map((x) => ({ servicio: x.clave, dia: x.dia, hora: x.hora })),
        nombre: nombre.trim(),
        telefono: telefono.trim(),
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(notas.trim() ? { notas: notas.trim() } : {}),
        sitio: trampa,
      });
      setListo(r);
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'sin_lugar') {
        toast.error(err.message);
        setElegidos([]);
        cargar();
      } else toast.error((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={pedir} className="flex flex-col gap-8" data-inscribirse-fijo style={{ ['--marca' as string]: marca.fondo, ['--marca-texto' as string]: marca.texto }}>
      <Paso n={1} titulo="Elegí tu plan" listo={!!plan}>
        <ul className="flex flex-col gap-2" role="radiogroup" aria-label="Plan">
          {d.planes.map((p) => {
            const elegido = p.id === planId;
            const precio = precioDelPlan(p, monto);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={elegido}
                  onClick={() => {
                    setPlanId(p.id ?? null);
                    setElegidos((x) => x.slice(0, p.veces));
                  }}
                  className={cn('flex w-full items-center gap-3 rounded-2xl border bg-sheet px-4 py-3.5 text-left transition-colors', elegido ? 'border-ink' : 'border-line-soft hover:border-line-strong')}
                  data-plan={p.veces}
                >
                  <Repeat className="size-5 shrink-0 text-ink-faint" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-base font-semibold">{p.nombre}</span>
                    <span className="text-2sm text-ink-soft">{[p.nombre === vecesTexto(p.veces) ? null : vecesTexto(p.veces), precio].filter(Boolean).join(' · ') || vecesTexto(p.veces)}</span>
                  </span>
                  {elegido && <Check className="size-5 text-verde" />}
                </button>
              </li>
            );
          })}
        </ul>
        <p className="text-2xs text-ink-soft">El precio es informativo: no se paga nada acá.</p>
      </Paso>

      {plan && (
        <Paso n={2} titulo={`Elegí ${plan.veces === 1 ? 'tu día y horario' : `tus ${plan.veces} días y horarios`}`} listo={completo}>
          <p className="-mt-1 text-2sm text-ink-soft" aria-live="polite">
            Elegiste {elegidos.length} de {plan.veces}. Los horarios completos no se pueden elegir.
          </p>
          <div className="flex flex-col gap-3">
            {porDia.map(({ dia, horarios }) => (
              <div key={dia} className="flex flex-col gap-1.5">
                <span className="text-2xs font-medium text-ink-soft first-letter:uppercase">{DIAS[dia]}</span>
                <div className="flex flex-wrap gap-1.5">
                  {horarios.map((h) => {
                    const k = claveHorario(h.servicio, h.dia, h.hora);
                    const elegido = elegidos.some((x) => claveHorario(x.clave, x.dia, x.hora) === k);
                    const puede = sePuedeElegir(h.lugares, elegido);
                    return (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={elegido}
                        disabled={!puede}
                        onClick={() => setElegidos((x) => tocarHorario(x, { clave: h.servicio, dia: h.dia, hora: h.hora }, plan.veces))}
                        className={cn(
                          'flex min-w-[88px] flex-col items-center justify-center rounded-xl border px-3 py-1.5 text-base font-medium tabular-nums transition-colors',
                          elegido ? 'border-transparent bg-[var(--marca)] text-[var(--marca-texto)]' : puede ? 'border-line-soft bg-sheet hover:border-line-strong' : 'border-transparent bg-paper-2 text-ink-faint',
                        )}
                        data-horario-fijo={`${DIAS_CORTOS[h.dia]} ${h.hora}`}
                      >
                        {h.hora}
                        <span className="text-2xs font-normal opacity-75">{variasClases ? `${h.nombre} · ` : ''}{h.lugares ? (h.lugares === 1 ? 'queda 1' : `quedan ${h.lugares}`) : 'completo'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </Paso>
      )}

      {plan && <Escribinos contacto={d.contacto} plan={plan} />}

      {completo && (
        <Paso n={3} titulo="Tus datos">
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Nombre y apellido</span>
              <input required autoComplete="name" value={nombre} onChange={(x) => setNombre(x.target.value)} className="h-11 rounded-xl border border-line-strong bg-sheet px-3.5 text-base outline-none focus:border-ink" />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">WhatsApp</span>
              <input required type="tel" autoComplete="tel" inputMode="tel" placeholder="Ej: 249 412 3456" value={telefono} onChange={(x) => setTelefono(x.target.value)} className="h-11 rounded-xl border border-line-strong bg-sheet px-3.5 text-base outline-none focus:border-ink" />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">
                Mail <span className="font-normal text-ink-soft">(opcional)</span>
              </span>
              <input type="email" autoComplete="email" value={email} onChange={(x) => setEmail(x.target.value)} className="h-11 rounded-xl border border-line-strong bg-sheet px-3.5 text-base outline-none focus:border-ink" />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">
                Algo que quieras avisar <span className="font-normal text-ink-soft">(opcional)</span>
              </span>
              <textarea rows={2} maxLength={500} value={notas} onChange={(x) => setNotas(x.target.value)} className="rounded-xl border border-line-strong bg-sheet px-3.5 py-2.5 text-base outline-none focus:border-ink" />
            </label>
            <input type="text" tabIndex={-1} autoComplete="off" value={trampa} onChange={(x) => setTrampa(x.target.value)} className="absolute -left-[9999px] h-0 w-0 opacity-0" aria-hidden="true" />
          </div>
        </Paso>
      )}

      {completo && (
        <>
          {/* W3: el botón no queda apagado sin decir nada: avisa qué falta */}
          {!enviando && (nombre.trim().length < 2 || telefono.replace(/\D/g, '').length < 8) && (
            <p className="text-center text-2sm text-ink-soft" data-falta-fijo>
              {nombre.trim().length < 2 ? 'Falta tu nombre' : 'Falta tu WhatsApp'} para pedir tu lugar.
            </p>
          )}
          <button
            type="submit"
            disabled={enviando || nombre.trim().length < 2 || telefono.replace(/\D/g, '').length < 8}
            className="flex h-13 items-center justify-center gap-2 rounded-2xl px-5 text-base font-semibold transition-opacity disabled:opacity-40"
            style={{ background: marca.fondo, color: marca.texto }}
            data-pedir-fijo
          >
            {enviando && <Loader2 className="size-5 animate-spin" />}
            Pedir mi lugar fijo
          </button>
        </>
      )}
    </form>
  );
}

const ESTADO_CLASE: Record<string, { texto: string; tono: string }> = {
  va: { texto: 'Vas', tono: 'text-verde' },
  falta: { texto: 'Avisaste que faltás', tono: 'text-ambar' },
  vino: { texto: 'Viniste', tono: 'text-ink-soft' },
  no_vino: { texto: 'No viniste', tono: 'text-ink-soft' },
  cerrado: { texto: 'No hay clase', tono: 'text-ink-soft' },
  cancelada: { texto: 'Se canceló la clase', tono: 'text-rojo' },
  movida: { texto: 'Se pasó a otro horario', tono: 'text-azul' },
};

/** /fijo/:token — las clases fijas del alumno: sus días, sus próximas clases, faltar y darse de baja. */
export function FijoPublicoPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [d, setD] = useState<Awaited<ReturnType<typeof fijasPublicasApi.inscripcion>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [bajando, setBajando] = useState(false);

  function cargar() {
    fijasPublicasApi
      .inscripcion(token)
      .then((x) => {
        setD(x);
        document.title = `Tus clases fijas · ${x.empresa.nombre}`;
        usarIconoDelNegocio(x.empresa.logo_url);
      })
      .catch((err) => setError((err as Error).message));
  }
  useEffect(cargar, [token]);

  if (!d) return <CargandoOError error={error} />;
  const { empresa: e, fija: f } = d;
  const marca = colores(e.color);
  const vigente = ['pendiente', 'activa'].includes(f.estado) || f.estado === 'baja';

  async function faltar(inicio: string, deshacer = false) {
    setTrabajando(inicio);
    try {
      await fijasPublicasApi.falta(token, inicio, deshacer);
      toast.success(deshacer ? '¡Listo! Te esperamos.' : 'Listo, avisamos que no venís. Tu lugar queda libre solo esa vez.');
      cargar();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setTrabajando(null);
    }
  }

  return (
    <Pagina>
      <MarcaDelNegocio e={e} bajada="Tus clases fijas" />
      <section className="flex flex-col gap-3 rounded-2xl border border-line-soft bg-sheet p-5" data-fija-publica={f.estado}>
        <p className="text-2sm text-ink-soft">{f.nombre ? `Hola, ${f.nombre}` : 'Hola'}</p>
        <h1 className="text-xl leading-tight font-semibold">
          {f.plan ? `${f.plan.nombre}: ` : ''}
          {f.texto}
        </h1>
        <p className={cn('text-base', f.estado === 'activa' ? 'text-verde' : f.estado === 'pendiente' ? 'text-ambar' : 'text-ink-soft')}>
          {f.estado === 'activa'
            ? 'Confirmado: tu lugar está guardado todas las semanas.'
            : f.estado === 'pendiente'
              ? `Pedido recibido: ${e.nombre} te lo confirma.`
              : f.estado === 'baja'
                ? `Te diste de baja: venís hasta el ${dfLargo.format(new Date(`${f.hasta}T12:00:00`))}.`
                : 'Esta inscripción ya no está vigente.'}
        </p>
      </section>

      {vigente && f.clases.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Tus próximas clases</h2>
          <ul className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl border border-line-soft bg-sheet">
            {f.clases.map((c) => {
              const est = ESTADO_CLASE[c.estado] ?? ESTADO_CLASE.va;
              const ini = new Date(c.inicio);
              return (
                <li key={c.inicio} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3" data-clase-fija={c.estado}>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-base font-medium first-letter:uppercase">
                      {dfLargo.format(ini)}, {dfHora.format(ini)}
                    </span>
                    <span className={cn('text-2xs', est.tono)}>
                      {c.servicio} · {c.estado === 'movida' && c.nuevo_inicio ? `se pasó al ${dfLargo.format(new Date(c.nuevo_inicio))}, ${dfHora.format(new Date(c.nuevo_inicio))}` : est.texto}
                      {c.estado === 'cerrado' && c.motivo ? ` (${c.motivo.replace(/^Feriado: /, '')})` : ''}
                    </span>
                  </span>
                  {c.puede_faltar && (
                    <button type="button" disabled={trabajando === c.inicio} onClick={() => faltar(c.inicio)} className="h-9 rounded-full border border-line-strong px-3.5 text-sm font-medium hover:bg-paper-2 disabled:opacity-50" data-faltar>
                      Ese día no voy
                    </button>
                  )}
                  {c.puede_volver && (
                    <button type="button" disabled={trabajando === c.inicio} onClick={() => faltar(c.inicio, true)} className="h-9 rounded-full px-3.5 text-sm font-medium hover:bg-paper-2 disabled:opacity-50" style={{ color: marca.fondo }}>
                      Al final voy
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-2xs text-ink-soft">Si avisás que no vas, tu lugar queda libre solo esa clase. En los feriados y cierres no hay clase y no se cuenta nada.</p>
        </section>
      )}

      {f.puede_baja && (
        <section className="flex flex-col gap-2">
          {bajando ? (
            <div className="flex flex-col gap-2 rounded-2xl bg-rojo-bg p-4">
              <p className="text-base font-semibold text-ink">¿Te das de baja?</p>
              <p className="text-2sm text-ink-soft">
                {f.estado === 'pendiente' ? 'Se cancela tu pedido.' : 'Seguís viniendo esta semana; desde la semana que viene tus lugares quedan libres para otras personas.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="h-10 rounded-xl bg-rojo px-4 text-base font-semibold text-white"
                  onClick={async () => {
                    try {
                      await fijasPublicasApi.baja(token);
                      toast.success('Listo, te diste de baja.');
                      setBajando(false);
                      cargar();
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                  data-confirmar-baja
                >
                  Sí, darme de baja
                </button>
                <button type="button" className="h-10 rounded-xl px-4 text-base font-medium hover:bg-paper-2" onClick={() => setBajando(false)}>
                  No, sigo
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setBajando(true)} className="self-start text-2sm text-ink-soft underline underline-offset-4 hover:text-ink" data-baja>
              Darme de baja
            </button>
          )}
        </section>
      )}

      {vigente && <Escribinos contacto={d.contacto} plan={null} titulo="¿Querés cambiar tus días?" pedido={`Hola!${f.nombre ? ` Soy ${f.nombre}.` : ''} Quiero cambiar mis días de clases fijas (${f.texto}).`} />}
    </Pagina>
  );
}
