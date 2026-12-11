/**
 * La tarjeta de una acción que propone Pipo (P3, Bloque 17): qué va a hacer,
 * con los datos para corregir, y "Confirmar" o "Descartar". Nada se hace
 * hasta tocar Confirmar; entonces la app usa la ruta de siempre (con los
 * permisos de siempre). Si la API dice que no (sin permiso, horario ocupado),
 * se ve acá y se puede corregir y probar de nuevo.
 */
import { useState } from 'react';
import { Check, Loader2 } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { ApiError, type PropuestaPipo } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { monto } from '@/lib/formato';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { MarcaIA } from '@/components/halyon/pipo';
import { ElegirFechaHora } from '@/components/halyon/fecha';
import { aLocal, BOTON, confirmarPropuesta, deLocal, faltaAlgo, TITULO, type EstadoPropuesta, type Hecho } from '@/crm/lib/pipo-propuestas';

function Campo({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-2xs font-medium text-ink-soft">{etiqueta}</span>
      {children}
    </label>
  );
}

const cajaSelect = 'h-9 w-full rounded-md border border-line-strong bg-sheet px-2.5 text-2sm text-ink lg:h-8 focus:border-line-strong focus:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30';

/** Los campos que se pueden corregir, según la acción. */
function Campos({ p, cambiar }: { p: PropuestaPipo; cambiar: (p: PropuestaPipo) => void }) {
  switch (p.tipo) {
    case 'tarea':
      return (
        <>
          <Campo etiqueta="Qué hay que hacer">
            <Input value={p.datos.title} onChange={(e) => cambiar({ ...p, datos: { ...p.datos, title: e.target.value } })} />
          </Campo>
          <Campo etiqueta="Cuándo">
            <ElegirFechaHora value={aLocal(p.datos.due_date)} onChange={(v) => cambiar({ ...p, datos: { ...p.datos, due_date: deLocal(v) } })} borrable aria-label="Cuándo" />
          </Campo>
          {p.extra.contacto && <p className="text-2xs text-ink-soft">Con {p.extra.contacto}</p>}
        </>
      );
    case 'nota':
      return (
        <Campo etiqueta={`Nota en ${p.extra.contacto}`}>
          <Textarea rows={3} value={p.datos.texto} onChange={(e) => cambiar({ ...p, datos: { ...p.datos, texto: e.target.value } })} />
        </Campo>
      );
    case 'etapa': {
      const destino = p.extra.etapas.find((e) => e.id === p.datos.stage);
      return (
        <>
          <p className="text-2sm">
            <span className="font-medium">{p.extra.oportunidad}</span> <span className="text-ink-soft">· hoy en {p.extra.de}</span>
          </p>
          <Campo etiqueta="Pasa a">
            <select className={cajaSelect} value={p.datos.stage} onChange={(e) => cambiar({ ...p, datos: { ...p.datos, stage: e.target.value } })} data-propuesta-etapa>
              {p.extra.etapas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </Campo>
          {destino?.tipo === 'perdida' && (
            <Campo etiqueta="Por qué se descarta">
              <Input value={p.datos.motivo_descarte ?? ''} onChange={(e) => cambiar({ ...p, datos: { ...p.datos, motivo_descarte: e.target.value } })} />
            </Campo>
          )}
        </>
      );
    }
    case 'proximo_paso':
      return (
        <>
          <p className="text-2sm font-medium">{p.extra.oportunidad}</p>
          <Campo etiqueta="Próximo paso">
            <Input value={p.datos.proxima_accion} onChange={(e) => cambiar({ ...p, datos: { ...p.datos, proxima_accion: e.target.value } })} />
          </Campo>
          <Campo etiqueta="Para cuándo">
            <ElegirFechaHora value={aLocal(p.datos.proxima_accion_at)} onChange={(v) => cambiar({ ...p, datos: { ...p.datos, proxima_accion_at: deLocal(v) } })} borrable aria-label="Para cuándo" />
          </Campo>
        </>
      );
    case 'cita':
      return (
        <>
          <Campo etiqueta="Título">
            <Input value={p.datos.titulo} onChange={(e) => cambiar({ ...p, datos: { ...p.datos, titulo: e.target.value } })} />
          </Campo>
          <Campo etiqueta="Cuándo">
            <ElegirFechaHora
              value={aLocal(p.datos.inicio)}
              aria-label="Cuándo"
              onChange={(v) => {
                const inicio = deLocal(v);
                if (inicio) cambiar({ ...p, datos: { ...p.datos, inicio, fin: new Date(new Date(inicio).getTime() + p.extra.minutos * 60_000).toISOString() } });
              }}
            />
          </Campo>
          {p.extra.contacto && <p className="text-2xs text-ink-soft">Con {p.extra.contacto} · {p.extra.minutos} min</p>}
        </>
      );
    case 'turno':
    case 'clase':
    case 'reserva':
      return (
        <>
          <p className="text-2sm">
            {p.tipo === 'reserva' ? 'Mesa' : p.extra.servicio}
            {p.extra.contacto && <span className="text-ink-soft"> · {p.extra.contacto}</span>}
          </p>
          <Campo etiqueta="Horario">
            <select className={cajaSelect} value={p.datos.inicio} onChange={(e) => cambiar({ ...p, datos: { ...p.datos, inicio: e.target.value } } as PropuestaPipo)} data-propuesta-horario>
              {[...new Map([[p.datos.inicio, null], ...p.extra.libres.map((l) => [l.inicio, l.texto] as const)]).keys()].map((ini) => (
                <option key={ini} value={ini}>
                  {new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ini))}
                </option>
              ))}
            </select>
          </Campo>
          {p.tipo === 'reserva' && (
            <Campo etiqueta="Personas">
              <Input type="number" min={1} max={50} value={p.datos.personas} onChange={(e) => cambiar({ ...p, datos: { ...p.datos, personas: Math.max(1, Number(e.target.value) || 1) } })} className="w-24" />
            </Campo>
          )}
        </>
      );
    case 'contacto':
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          <Campo etiqueta="Nombre">
            <Input value={p.datos.name} onChange={(e) => cambiar({ ...p, datos: { ...p.datos, name: e.target.value } })} />
          </Campo>
          <Campo etiqueta="Teléfono">
            <Input value={p.datos.phone ?? ''} inputMode="tel" onChange={(e) => cambiar({ ...p, datos: { ...p.datos, phone: e.target.value || null } })} />
          </Campo>
          <Campo etiqueta="Mail">
            <Input value={p.datos.email ?? ''} inputMode="email" onChange={(e) => cambiar({ ...p, datos: { ...p.datos, email: e.target.value || null } })} />
          </Campo>
          <Campo etiqueta="Negocio o empresa">
            <Input value={p.datos.company ?? ''} onChange={(e) => cambiar({ ...p, datos: { ...p.datos, company: e.target.value || null } })} />
          </Campo>
        </div>
      );
    case 'respuesta':
      return <Textarea rows={4} value={p.datos.texto} onChange={(e) => cambiar({ ...p, datos: { ...p.datos, texto: e.target.value } })} aria-label="Respuesta propuesta" />;
    case 'pedido': {
      const items = p.datos.items;
      const total = items.reduce((s, i) => s + (Number(i.cantidad) || 0) * (Number(i.precio) || 0), 0) + (p.datos.entrega === 'envio' ? Number(p.datos.costo_envio) || 0 : 0);
      return (
        <>
          {p.extra.contacto && <p className="text-2sm font-medium">{p.extra.contacto}</p>}
          <ul className="flex flex-col gap-1.5" data-propuesta-pedido>
            {items.map((i, k) => (
              <li key={k} className="flex items-center gap-2 text-2sm">
                <Input
                  type="number"
                  min={0}
                  value={i.cantidad}
                  aria-label={`Cantidad de ${i.nombre}`}
                  onChange={(e) => cambiar({ ...p, datos: { ...p.datos, items: items.map((x, j) => (j === k ? { ...x, cantidad: Math.max(0, Number(e.target.value) || 0) } : x)) } })}
                  className="w-16"
                />
                <span className="min-w-0 flex-1 truncate">{i.nombre}</span>
                <span className="shrink-0 text-ink-soft tabular-nums">{monto((Number(i.precio) || 0) * (Number(i.cantidad) || 0), p.extra.moneda)}</span>
              </li>
            ))}
          </ul>
          <p className="text-2xs text-ink-soft">
            {p.datos.entrega === 'envio' ? `Envío a ${p.datos.direccion ?? '—'}` : p.datos.entrega === 'mesa' ? 'En la mesa' : 'Retira en el local'}
            {p.datos.pago_forma ? ` · paga con ${p.datos.pago_forma}` : ''}
          </p>
          <p className="flex justify-between text-sm font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{monto(total, p.extra.moneda)}</span>
          </p>
        </>
      );
    }
    case 'estado_pedido':
      return (
        <p className="text-2sm">
          Pedido #{p.extra.numero}: <span className="text-ink-soft">{p.extra.de}</span> → <span className="font-medium">{p.extra.a}</span>
        </p>
      );
  }
}

export function TarjetaPropuesta({
  propuesta,
  estado,
  onEstado,
  onUsarRespuesta,
}: {
  propuesta: PropuestaPipo;
  /** Cómo quedó (se guarda con la charla de Pipo, así se ve igual al recargar). */
  estado?: ({ estado: EstadoPropuesta } & Partial<Hecho>) | null;
  onEstado: (e: EstadoPropuesta, hecho?: Hecho) => void;
  /** Solo para la respuesta: dejarla en el cuadro para escribir (null: no hay una charla abierta donde ponerla). */
  onUsarRespuesta?: ((texto: string) => void) | null;
}) {
  const [p, setP] = useState(propuesta);
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // B8: solo lo que se confirma o descarta acá entra con movimiento; una
  // propuesta que ya venía hecha (al recargar la charla) aparece quieta.
  const [recien, setRecien] = useState(false);
  const falta = faltaAlgo(p);

  if (estado?.estado === 'descartada') {
    return <p className={cn('mt-2 text-2xs text-ink-faint', recien && 'animar-entrada')}>Descartado: {propuesta.resumen}.</p>;
  }
  if (estado?.estado === 'hecha') {
    return (
      <div className={cn('mt-2 flex items-start gap-2 rounded-md bg-verde-bg px-2.5 py-2 text-2sm', recien && 'animar-entrada')} data-propuesta-hecha>
        <Check className={cn('mt-0.5 size-4 shrink-0 text-verde', recien && 'animar-sello')} strokeWidth={2.4} style={recien ? { animationDelay: '80ms' } : undefined} />
        <span className="min-w-0 flex-1">
          <span className="block text-2xs font-semibold text-verde">{propuesta.tipo === 'respuesta' ? 'En el cuadro para escribir' : 'Confirmado'}</span>
          {estado.texto ?? propuesta.resumen}
        </span>
        {estado.link && (
          <Link to={estado.link} className="shrink-0 text-2xs font-medium text-violeta hover:underline">
            Ver
          </Link>
        )}
      </div>
    );
  }

  async function confirmar() {
    if (falta || confirmando) return;
    setError(null);
    if (p.tipo === 'respuesta') {
      if (!onUsarRespuesta) {
        setError('Abrí la charla para pasar la respuesta al cuadro para escribir.');
        return;
      }
      onUsarRespuesta(p.datos.texto);
      setRecien(true);
      onEstado('hecha', { texto: 'Quedó en el cuadro para escribir. Revisala y mandala vos.' });
      return;
    }
    setConfirmando(true);
    try {
      const hecho = await confirmarPropuesta(p);
      setRecien(true);
      onEstado('hecha', hecho);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo hacer. Probá de nuevo.');
    } finally {
      setConfirmando(false);
    }
  }

  return (
    <div className="mt-2 flex flex-col gap-2.5 rounded-xl border border-violeta/30 bg-sheet px-3 py-3" data-propuesta={p.tipo}>
      <div className="flex items-center gap-2">
        <MarcaIA estado="sugerencia" />
        <span className="text-2xs font-semibold tracking-wide text-ink-soft uppercase">{TITULO[p.tipo]}</span>
      </div>
      <p className="text-2sm leading-snug">{propuesta.resumen}.</p>
      <div className="flex flex-col gap-2">
        <Campos p={p} cambiar={setP} />
      </div>
      {(error || falta) && <p className={cn('text-2xs', error ? 'text-rojo' : 'text-ambar')}>{error ?? falta}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={confirmar} disabled={!!falta || confirmando} data-confirmar-propuesta>
          {confirmando ? <Loader2 className="animate-spin" /> : <Check />}
          {BOTON[p.tipo]}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setRecien(true);
            onEstado('descartada');
          }}
          disabled={confirmando}
        >
          Descartar
        </Button>
      </div>
      <p className="text-2xs text-ink-soft">{p.tipo === 'respuesta' ? 'No se manda sola: la revisás y la mandás vos.' : 'No se hace nada hasta que confirmes.'}</p>
    </div>
  );
}
