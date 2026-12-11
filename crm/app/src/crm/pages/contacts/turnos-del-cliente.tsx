/**
 * Lo de turnos en la ficha del cliente (Bloque 12):
 *  - Qué le gusta (T5): con quién se atiende, qué pide, qué mesa prefiere,
 *    cada cuánto viene y si hace rato que no viene. Pipo lo sugiere mirando el
 *    historial; queda guardado recién cuando una persona lo confirma.
 *  - Su tarjeta de fidelidad (T4): cuánto tiene, sumar a mano, canjear el
 *    premio y el link para mandársela.
 */
import { cn } from '@/lib/utils';
import { useCallback, useEffect, useState } from 'react';
import { useSumarSello } from '@/crm/components/sumar-sello';
import { preguntar } from '@/lib/preguntar';
import { Armchair, CalendarClock, CalendarPlus, Check, Gift, History, Plus, Scissors, UserRound, X } from '@/components/iconos';
import { toast } from 'sonner';
import { fidelidadApi, salonApi, turnosApi, type ApiTurno, type ReservaMesa, type ConfigFidelidad, type DatoPreferencia, type GiftCard, type MovimientoTarjeta, type Preferencias, type TarjetaFidelidad as Tarjeta } from '@/lib/crm-api';
import { Chip } from '@/components/halyon/piezas';
import { MarcaIA, TarjetaIA } from '@/components/halyon/pipo';
import { TarjetaFidelidad, unidad } from '@/components/halyon/tarjeta-fidelidad';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { diaISO, ESTADO } from '../turnos/util';
import { ESTADO_RESERVA } from '../turnos/reserva-sheet';
import { cuando, diaRelativo, hace, monto } from '@/lib/formato';
import { LinkVisible } from '@/components/halyon/link-visible';
import { Link } from 'react-router-dom';
import { operaciones, textoCanje } from '@/lib/operacion';

/** AU-59: el número de operación de cada canje, hasta que sale bien. */
const OPS = operaciones();

type Clave = 'profesional' | 'servicio' | 'mesa';
const CAMPO: Record<Clave, 'profesional_id' | 'servicio_id' | 'mesa_id'> = { profesional: 'profesional_id', servicio: 'servicio_id', mesa: 'mesa_id' };
const TEXTO: Record<Clave, { icono: typeof UserRound; confirmada: (n: string) => string; sugerida: (d: DatoPreferencia) => string }> = {
  profesional: { icono: UserRound, confirmada: (n) => `Se atiende con ${n}`, sugerida: (d) => `Suele atenderse con ${d.nombre} (${d.veces} de ${d.de} veces)` },
  servicio: { icono: Scissors, confirmada: (n) => `Suele pedir ${n}`, sugerida: (d) => `Suele pedir ${d.nombre} (${d.veces} de ${d.de} veces)` },
  mesa: { icono: Armchair, confirmada: (n) => `Prefiere la ${n}`, sugerida: (d) => `Suele sentarse en ${d.nombre} (${d.veces} de ${d.de} veces)` },
};

export function GustosDelCliente({ contactoId, soloLectura }: { contactoId: string; soloLectura: boolean }) {
  const [p, setP] = useState<Preferencias | null>(null);
  const [nota, setNota] = useState('');
  const [anotando, setAnotando] = useState(false);
  const [trabajando, setTrabajando] = useState(false);

  useEffect(() => {
    turnosApi
      .preferencias(contactoId)
      .then((r) => {
        setP(r);
        setNota(r.confirmadas.nota ?? '');
      })
      .catch(() => setP(null));
  }, [contactoId]);

  async function guardar(b: Parameters<typeof turnosApi.guardarPreferencias>[1], aviso: string) {
    setTrabajando(true);
    try {
      const r = await turnosApi.guardarPreferencias(contactoId, b);
      setP(r);
      setNota(r.confirmadas.nota ?? '');
      toast.success(aviso);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  if (!p) return null;
  const claves: Clave[] = ['profesional', 'servicio', 'mesa'];
  const confirmadas = claves.filter((k) => p.confirmadas[k]);
  const sugeridas = claves.filter((k) => p.sugeridas[k]);
  const nada = !p.visitas && !confirmadas.length && !p.confirmadas.nota;

  return (
    <section className="flex flex-col gap-3" data-gustos>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Qué le gusta</h2>
        {!soloLectura && !anotando && (
          <Button variant="ghost" size="sm" onClick={() => setAnotando(true)}>
            <Plus /> {p.confirmadas.nota ? 'Editar nota' : 'Nota'}
          </Button>
        )}
      </div>

      {p.aviso && (
        <p className="flex items-start gap-2 rounded-md bg-ambar-bg px-3 py-2 text-2sm text-ambar" role="status" data-aviso-volver>
          <History className="mt-0.5 size-4 shrink-0" /> {p.aviso.texto}
        </p>
      )}

      {nada ? (
        <p className="text-2sm text-ink-soft">Todavía no vino. Cuando tenga algunas visitas, acá vas a ver con quién se atiende, qué pide y cada cuánto viene.</p>
      ) : (
        <dl className="flex flex-col gap-1.5 text-sm">
          {(p.frecuencia || p.visitas > 0) && (
            <div className="flex items-start gap-2.5">
              <CalendarClock className="mt-0.5 size-4 shrink-0 text-ink-faint" />
              <dd>
                {p.frecuencia ? <span className="first-letter:uppercase">Viene {p.frecuencia.texto}</span> : `Vino ${p.visitas === 1 ? 'una vez' : `${p.visitas} veces`}`}
                {p.horario && <span className="text-ink-soft">, {p.horario.texto}</span>}
                <span className="block text-2xs text-ink-soft">
                  {p.ultima_visita ? `Última visita: ${diaRelativo(p.ultima_visita)}` : ''}
                  {p.proximo ? ` · Próximo: ${cuando(p.proximo)}` : ''}
                </span>
              </dd>
            </div>
          )}
          {confirmadas.map((k) => {
            const Icono = TEXTO[k].icono;
            return (
              <div key={k} className="flex items-center gap-2.5" data-confirmada={k}>
                <Icono className="size-4 shrink-0 text-ink-faint" />
                <dd className="min-w-0 flex-1">{TEXTO[k].confirmada(p.confirmadas[k]!.nombre)}</dd>
                {!soloLectura && (
                  <button type="button" disabled={trabajando} onClick={() => guardar({ [CAMPO[k]]: null }, 'Listo, lo saqué')} className="grid size-6 place-items-center rounded-full text-ink-faint hover:bg-paper-2 hover:text-ink" aria-label={`Sacar: ${TEXTO[k].confirmada(p.confirmadas[k]!.nombre)}`}>
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            );
          })}
          {p.confirmadas.nota && !anotando && <p className="rounded-md bg-paper-2 px-3 py-2 text-2sm whitespace-pre-wrap">{p.confirmadas.nota}</p>}
        </dl>
      )}

      {anotando && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            guardar({ nota: nota.trim() || null }, nota.trim() ? 'Nota guardada' : 'Nota borrada').then(() => setAnotando(false));
          }}
        >
          <Input autoFocus value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej: café sin azúcar, alérgica al amoníaco" maxLength={300} aria-label="Nota sobre lo que le gusta" />
          <Button type="submit" size="sm" disabled={trabajando}>
            Guardar
          </Button>
        </form>
      )}

      {sugeridas.length > 0 && (
        <TarjetaIA estado="sugerencia" data-sugerencias>
          <MarcaIA estado="sugerencia" />
          <ul className="flex flex-col gap-1.5">
            {sugeridas.map((k) => (
              <li key={k} className="flex flex-wrap items-center justify-between gap-2" data-sugerida={k}>
                <span className="min-w-0 text-2sm">{TEXTO[k].sugerida(p.sugeridas[k]!)}</span>
                {!soloLectura && (
                  <Button size="sm" variant="outline" disabled={trabajando} onClick={() => guardar({ [CAMPO[k]]: p.sugeridas[k]!.id }, 'Guardado en su ficha')} data-confirmar={k}>
                    <Check /> Confirmar
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <p className="text-2xs text-ink-soft">Sale de sus visitas. Queda guardado recién cuando lo confirmás.</p>
        </TarjetaIA>
      )}
    </section>
  );
}

export function TarjetaDelCliente({ contactoId, nombre, soloLectura }: { contactoId: string; nombre: string; soloLectura: boolean }) {
  const { workspace, role } = useWorkspace();
  const { textos: deTurnos } = useTipoNegocio();
  const gestion = role === 'owner' || role === 'admin';
  const [cfg, setCfg] = useState<ConfigFidelidad | null>(null);
  const [tarjeta, setTarjeta] = useState<Tarjeta | null>(null);
  const [movimientos, setMovimientos] = useState<MovimientoTarjeta[]>([]);
  const [gifts, setGifts] = useState<GiftCard[]>([]);
  const [sinMarcarTurnos, setSinMarcarTurnos] = useState(0);
  const [verTodo, setVerTodo] = useState(false);
  const [trabajando, setTrabajando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await fidelidadApi.cliente(contactoId);
      setCfg(r.config);
      setTarjeta(r.tarjeta);
      setMovimientos(r.movimientos);
      setGifts(r.gift_cards);
      setSinMarcarTurnos(r.sin_marcar ?? 0);
    } catch {
      setCfg(null);
    }
  }, [contactoId]);
  useEffect(() => {
    cargar();
  }, [cargar]);

  // T1: antes de sumar, "¿Vino a este turno?"
  const sello = useSumarSello();
  /** Si `f` devuelve un texto, se avisa ese; si devuelve null (se canceló), no se avisa nada. */
  async function hacer(f: () => Promise<unknown>, aviso: string) {
    setTrabajando(true);
    try {
      const r = await f();
      const texto = typeof r === 'string' ? r : r === null ? null : aviso;
      if (texto) toast.success(texto);
      await cargar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  if (!cfg || (!cfg.activa && !gifts.length)) return null;
  const negocio = workspace?.commercial_name || workspace?.name || '';
  const saldo = tarjeta?.saldo ?? 0;
  const activas = gifts.filter((g) => g.estado === 'activa');

  return (
    <section className="flex flex-col gap-3" data-tarjeta-cliente>
      {sello.dialogo}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Fidelización</h2>
        <Link to="/crm/turnos/fidelidad" className="text-2xs text-ink-soft underline decoration-line-strong underline-offset-4 hover:text-ink">
          Ver todas
        </Link>
      </div>
      {tarjeta && (tarjeta.canjes > 0 || tarjeta.ganado > 0) && (
        <p className="text-2xs text-ink-soft" data-historial-tarjeta>
          Juntó {tarjeta.ganado} {unidad(cfg.tipo, tarjeta.ganado)} en total
          {tarjeta.canjes > 0 ? ` · canjeó ${tarjeta.canjes === 1 ? 'un premio' : `${tarjeta.canjes} premios`}` : ''}
        </p>
      )}
      {cfg.activa && (
        <>
          <TarjetaFidelidad negocio={negocio} nombre={nombre.split(' ')[0]} tipo={cfg.tipo} saldo={saldo} meta={cfg.meta} premio={cfg.premio} color={workspace?.brand_color} logo={workspace?.logo_url} className="shadow-none" />
          {/* T1: por qué la tarjeta puede ir atrás de "vino 8 veces" */}
          <p className="text-2xs text-ink-soft" data-tarjeta-explica>
            {textoDeLaTarjeta(sinMarcarTurnos, deTurnos)}
          </p>
          {!soloLectura && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={trabajando} onClick={() => hacer(() => sello.sumar(contactoId, nombre, `Sumó ${cfg.por_visita} ${unidad(cfg.tipo, cfg.por_visita)}`), `Sumó ${cfg.por_visita} ${unidad(cfg.tipo, cfg.por_visita)}`)} data-sumar>
                <Plus /> Sumar {cfg.por_visita > 1 ? cfg.por_visita : 'un'} {unidad(cfg.tipo, cfg.por_visita)}
              </Button>
              {saldo >= cfg.meta && (
                <Button
                  size="sm"
                  disabled={trabajando}
                  onClick={async () =>
                    // AU-62: se confirma antes; AU-59: con número de operación (un reintento no descuenta dos veces)
                    await preguntar(textoCanje({ nombre, premio: cfg.premio, meta: cfg.meta, unidad: unidad(cfg.tipo, cfg.meta) })) &&
                    hacer(async () => {
                      await fidelidadApi.canjear(contactoId, OPS.para(contactoId));
                      OPS.listo(contactoId);
                    }, `Canjeado: ${cfg.premio}`)
                  }
                  data-canjear
                >
                  <Gift /> Canjear el premio
                </Button>
              )}
              {gestion && saldo > 0 && (
                <Button size="sm" variant="ghost" disabled={trabajando} onClick={() => hacer(() => fidelidadApi.sumar(contactoId, { cantidad: -Math.min(saldo, cfg.por_visita), motivo: 'Corrección' }), 'Corregido')}>
                  Restar
                </Button>
              )}
            </div>
          )}
          {tarjeta && <LinkVisible link={tarjeta.link} aviso="Link copiado: pasáselo para que vea su tarjeta" />}
          {movimientos.length > 0 && (
            <div className="flex flex-col gap-1 border-t border-line-soft pt-2">
              <button type="button" onClick={() => setVerTodo((v) => !v)} className="self-start text-2xs text-ink-soft underline decoration-line-strong underline-offset-4 hover:text-ink">
                {verTodo ? 'Ocultar movimientos' : `Ver movimientos (${movimientos.length})`}
              </button>
              {verTodo && (
                <ul className="flex flex-col gap-1">
                  {movimientos.map((m) => (
                    <li key={m.id} className="flex items-baseline justify-between gap-2 text-2xs" data-movimiento={m.tipo}>
                      <span className={`min-w-0 text-ink-soft ${m.anulado ? 'line-through' : ''}`}>
                        {m.tipo === 'canje' ? `Canjeó: ${m.motivo ?? 'el premio'}` : m.tipo === 'correccion' ? (m.motivo ?? 'Corrección') : m.tipo === 'visita' && m.origen ? `Vino: ${m.origen.que} del ${new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short' }).format(new Date(m.origen.cuando))}` : (m.motivo ?? 'Visita')} · {hace(m.cuando)}
                        {m.autor ? ` · ${m.autor}` : ''}
                        {m.anulado ? ' · corregida' : ''}
                      </span>
                      <span className={`shrink-0 font-medium tabular-nums ${m.cantidad > 0 && !m.anulado ? 'text-verde' : 'text-ink-soft'}`}>
                        {m.cantidad > 0 ? '+' : ''}
                        {m.cantidad}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
      {gifts.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-line-soft pt-2">
          <span className="text-2xs font-medium tracking-wide text-ink-soft uppercase">Gift cards</span>
          <ul className="flex flex-col gap-1.5">
            {gifts.map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-2 text-2sm">
                <span className="min-w-0">
                  <span className="font-mono text-2xs">{g.codigo}</span>
                  <span className="block truncate text-2xs text-ink-soft">{g.montos_ocultos ? 'Monto oculto' : g.monto !== null ? `${monto(g.saldo ?? 0, g.moneda)} de ${monto(g.monto, g.moneda)}` : g.concepto}</span>
                </span>
                <Chip tono={g.estado === 'activa' ? 'verde' : g.estado === 'vencida' ? 'ambar' : 'neutro'}>{g.estado === 'activa' ? 'Activa' : g.estado === 'usada' ? 'Usada' : g.estado === 'vencida' ? 'Vencida' : 'Anulada'}</Chip>
              </li>
            ))}
          </ul>
          {activas.length > 0 && <p className="text-2xs text-ink-soft">Se usan desde Fidelización, con el código.</p>}
        </div>
      )}
    </section>
  );
}

/**
 * Sus turnos (T3, Bloque 15): en un negocio de turnos, la ficha y el costado
 * de la charla muestran el próximo turno y los últimos, en vez de
 * "oportunidades". Con "Sacar turno" (o "Anotar") ya con esta persona.
 * CV-28: en un restaurante muestra sus reservas; el historial se abre y se
 * cierra, y `recargar` (por ejemplo, el último mensaje de la charla) lo vuelve
 * a pedir, así un turno o una reserva que saca el agente aparece enseguida.
 */
export function TurnosDelCliente({ contactoId, compacto = false, soloLectura = false, recargar }: { contactoId: string; compacto?: boolean; soloLectura?: boolean; recargar?: unknown }) {
  const { textos, tipo } = useTipoNegocio();
  const [items, setItems] = useState<ItemCliente[] | null>(null);
  const [historial, setHistorial] = useState(false);
  useEffect(() => {
    let vivo = true;
    const pedir =
      tipo === 'gastronomia'
        ? salonApi.delCliente(contactoId).then((rs) => rs.map(deReserva))
        : turnosApi.list({ contacto: contactoId, desde: new Date(Date.now() - 365 * 86_400_000).toISOString() }).then((ts) => ts.map(deTurno));
    pedir.then((x) => vivo && setItems(x)).catch(() => vivo && setItems((antes) => antes ?? []));
    return () => {
      vivo = false;
    };
  }, [contactoId, tipo, recargar]);
  if (items === null) return null;
  const ahora = new Date().toISOString();
  const proximos = items.filter((t) => t.inicio >= ahora && !t.cerrado).sort((a, b) => a.inicio.localeCompare(b.inicio));
  const pasados = items.filter((t) => t.inicio < ahora || (t.cerrado && t.inicio >= ahora)).sort((a, b) => b.inicio.localeCompare(a.inicio));
  const vino = pasados.filter((t) => t.vino).length;
  const visibles = proximos.slice(0, 3);
  const nuevo = tipo === 'gastronomia' ? `/crm/turnos?nueva=1&contacto=${contactoId}` : `/crm/turnos?nuevo=1&contacto=${contactoId}`;
  const fila = (t: ItemCliente) => {
    const futuro = t.inicio >= ahora && !t.cerrado;
    return (
      <li key={t.id}>
        <Link to={t.link} className="flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-paper-2">
          <CalendarClock className={`size-4 shrink-0 ${futuro ? 'text-verde' : 'text-ink-faint'}`} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm first-letter:uppercase">{cuando(t.inicio)}</span>
            <span className="block truncate text-2xs text-ink-soft">{t.detalle || mayusculaInicial(textos.uno)}</span>
          </span>
          <Chip tono={t.tono}>{t.estado}</Chip>
        </Link>
      </li>
    );
  };
  return (
    <div className="flex flex-col gap-2" data-turnos-del-cliente>
      {visibles.length ? (
        <ul className={cn('flex flex-col gap-1.5', compacto && 'gap-0 rounded-xl bg-caja p-1')} data-proximos>
          {visibles.map(fila)}
        </ul>
      ) : (
        <p className="text-2sm text-ink-soft">{pasados.length ? `No tiene ${textos.varios} por venir.` : `Todavía no tiene ${textos.varios}.`}</p>
      )}
      {pasados.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => setHistorial((v) => !v)}
            aria-expanded={historial}
            className="inline-flex items-center gap-1.5 self-start rounded-md px-1 text-2xs font-medium text-ink-soft hover:text-ink"
            data-historial-cliente
          >
            <History className="size-3.5" />
            {historial ? 'Esconder el historial' : textoVerHistorial(pasados.length, compacto ? 10 : 20)}
          </button>
          {historial && <ul className="flex flex-col gap-1.5">{pasados.slice(0, compacto ? 10 : 20).map(fila)}</ul>}
        </div>
      )}
      {!compacto && vino > 0 && <p className="text-2xs text-ink-soft">{tipo === 'gastronomia' ? 'Vinieron' : 'Vino'} {vino === 1 ? 'una vez' : `${vino} veces`} en el último año.</p>}
      {!soloLectura && (
        <Button asChild size="sm" variant="outline" className="self-start">
          <Link to={nuevo} data-sacar-turno>
            <CalendarPlus /> {tipo === 'gastronomia' ? (proximos.length ? 'Otra reserva' : 'Reservar') : proximos.length ? `Otro ${textos.uno}` : tipo === 'clases' ? 'Anotar a una clase' : `Sacar ${textos.uno}`}
          </Link>
        </Button>
      )}
    </div>
  );
}

/** Un turno o una reserva, con lo mismo para la lista de la ficha. */
type ItemCliente = { id: string; inicio: string; detalle: string; estado: string; tono: 'neutro' | 'verde' | 'ambar' | 'rojo' | 'violeta' | 'azul'; cerrado: boolean; vino: boolean; link: string };

function deTurno(t: ApiTurno): ItemCliente {
  const futuro = t.start_at >= new Date().toISOString();
  return {
    id: t.id,
    inicio: t.start_at,
    detalle: [t.service?.name, t.staff ? `con ${t.staff.name}` : null, t.a_nombre_de ? `para ${t.a_nombre_de}` : null].filter(Boolean).join(' · '),
    // T1: lo que ya pasó y nadie marcó dice "Sin marcar" (no "Confirmado")
    estado: futuro ? (ESTADO[t.status]?.nombre ?? 'Confirmado') : t.status === 'completed' ? 'Vino' : sinMarcar(t.status) ? 'Sin marcar' : (ESTADO[t.status]?.nombre ?? ''),
    tono: !futuro && sinMarcar(t.status) ? 'ambar' : ESTADO[t.status]?.tono ?? 'neutro',
    cerrado: ['cancelled', 'no_show', 'completed'].includes(t.status),
    vino: t.status === 'completed',
    link: `/crm/turnos?dia=${diaISO(new Date(t.start_at))}&turno=${t.id}`,
  };
}

function deReserva(r: ReservaMesa): ItemCliente {
  return {
    id: r.id,
    inicio: r.inicio,
    detalle: [`${r.personas} ${r.personas === 1 ? 'persona' : 'personas'}`, r.mesa?.nombre, r.a_nombre_de ? `a nombre de ${r.a_nombre_de}` : null].filter(Boolean).join(' · '),
    estado: r.inicio < new Date().toISOString() && ['requested', 'confirmed'].includes(r.estado) ? 'Sin marcar' : (ESTADO_RESERVA[r.estado]?.nombre ?? ''),
    tono: r.inicio < new Date().toISOString() && ['requested', 'confirmed'].includes(r.estado) ? 'ambar' : (ESTADO_RESERVA[r.estado]?.tono ?? 'neutro'),
    cerrado: ['cancelled', 'no_show', 'completed'].includes(r.estado),
    vino: r.estado === 'completed',
    link: `/crm/turnos?dia=${diaISO(new Date(r.inicio))}&reserva=${r.id}`,
  };
}

const mayusculaInicial = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** T1: lo que explica la tarjeta: suman las visitas marcadas "Vino" y, si hay, cuántas quedaron sin marcar. */
export function textoDeLaTarjeta(sinMarcar: number, t: { uno: string; varios: string }): string {
  const base = 'Suman las visitas que marcás como "Vino".';
  if (!sinMarcar) return base;
  return `${base} Tenés ${sinMarcar === 1 ? `1 ${t.uno}` : `${sinMarcar} ${t.varios}`} que ya pasaron sin marcar.`;
}

/** T1: un turno que ya pasó y nadie marcó (ni vino ni no vino). */
export const sinMarcar = (estado: string) => ['confirmed', 'requested', 'pending_confirmation', 'reschedule_requested', 'human_required'].includes(estado);

/** T1: "Ver el historial (8)", o "Ver los últimos 20 (de 66)" si no se muestran todos. */
export function textoVerHistorial(total: number, limite: number): string {
  return total > limite ? `Ver los últimos ${limite} (de ${total})` : `Ver el historial (${total})`;
}
