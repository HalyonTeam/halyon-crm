/**
 * Oportunidades para recuperar (PR-1, Bloque 10): "$3.850.000 en oportunidades
 * necesitan atención" con el desglose (presupuestos sin seguimiento, clientes
 * esperando respuesta, quietas hace más de 7 días) y "Preparar seguimientos
 * con Pipo": un borrador por oportunidad para revisar y mandar (nunca se manda
 * solo). Sin el permiso de montos se ven cantidades, no plata.
 */
import { useEffect, useState } from 'react';
import { Check, Copy, MessagesSquare } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ApiError,
  iaTodosApi,
  type BorradorSeguimiento,
  type Recuperar as DatosRecuperar,
} from '@/lib/crm-api';
import { monto, plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Panel, Seccion } from '@/components/halyon/piezas';
import { MarcaIA, PIPO, PipoCara, TarjetaIA } from '@/components/halyon/pipo';

export function Borrador({ b }: { b: BorradorSeguimiento }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <TarjetaIA>
      <MarcaIA estado="sugerencia" />
      <p className="text-sm font-medium">
        {b.titulo}
        {b.contacto?.nombre && (
          <span className="font-normal text-ink-soft">
            {' '}
            · {b.contacto.nombre}
          </span>
        )}
      </p>
      <p className="text-2sm whitespace-pre-wrap">{b.texto}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(b.texto);
              setCopiado(true);
              setTimeout(() => setCopiado(false), 2000);
            } catch {
              toast.error('No se pudo copiar');
            }
          }}
        >
          {copiado ? <Check className="size-4" /> : <Copy className="size-4" />}{' '}
          {copiado ? 'Copiado' : 'Copiar'}
        </Button>
        {b.contacto && (
          <Button asChild size="sm" variant="ghost">
            <Link
              to={
                b.contacto.telefono
                  ? `/crm/chats?contacto=${encodeURIComponent(b.contacto.telefono)}`
                  : `/crm/contactos/${b.contacto.id}`
              }
            >
              <MessagesSquare className="size-4" />{' '}
              {b.contacto.telefono ? 'Abrir la charla' : 'Ver el contacto'}
            </Link>
          </Button>
        )}
      </div>
    </TarjetaIA>
  );
}

export function OportunidadesParaRecuperar({
  todo,
  conIA,
  textoOportunidades,
}: {
  todo: boolean;
  conIA: boolean;
  textoOportunidades: string;
}) {
  const [d, setD] = useState<DatosRecuperar | null>(null);
  const [borradores, setBorradores] = useState<BorradorSeguimiento[] | null>(
    null,
  );
  const [preparando, setPreparando] = useState(false);
  useEffect(() => {
    iaTodosApi
      .recuperar(todo)
      .then(setD)
      .catch(() => setD(null));
  }, [todo]);
  if (!d || !d.total) return null;
  const titular =
    d.con_montos && d.monto_total
      ? `${monto(d.monto_total)} en ${textoOportunidades.toLowerCase()} necesitan atención`
      : `${plural(d.total, `${textoOportunidades.slice(0, -1).toLowerCase()} necesita`, `${textoOportunidades.toLowerCase()} necesitan`)} atención`;
  const ids = d.grupos
    .flatMap((g) => g.oportunidades.map((o) => o.id))
    .slice(0, 5);

  async function preparar() {
    setPreparando(true);
    try {
      setBorradores(await iaTodosApi.prepararSeguimientos(ids));
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : 'No se pudieron preparar los seguimientos.',
      );
    } finally {
      setPreparando(false);
    }
  }

  return (
    <Seccion titulo="Para recuperar" cantidad={d.total}>
      <div data-recuperar />
      <Panel className="mt-2 flex flex-col gap-4 p-4">
        <p
          className="text-lg leading-tight font-semibold tracking-[-0.02em]"
          data-recuperar-titular
        >
          <span
            className="me-2 inline-block size-2.5 rounded-full bg-ambar align-middle"
            aria-hidden="true"
          />
          {titular}
        </p>
        <ul className="grid gap-3 sm:grid-cols-3">
          {d.grupos.map((g) => (
            <li
              key={g.id}
              className={cn(
                // min-w-0: un título largo se corta con "…" en vez de ensanchar la columna (y la página en el celular)
                'min-w-0 rounded-xl border px-3.5 py-3',
                g.cantidad
                  ? 'border-line-soft bg-sheet'
                  : 'border-dashed border-line-soft text-ink-faint',
              )}
            >
              <p className="text-2sm font-medium">{g.titulo}</p>
              <p className="mt-0.5 text-xl font-semibold tabular-nums">
                {g.monto != null && g.monto > 0 ? monto(g.monto) : g.cantidad}
              </p>
              <p className="text-2xs text-ink-soft">
                {g.monto != null && g.monto > 0
                  ? `${plural(g.cantidad, 'oportunidad', 'oportunidades')} · `
                  : ''}
                {g.ayuda}
              </p>
              {g.oportunidades.length > 0 && (
                <ul className="mt-2 flex flex-col gap-0.5">
                  {g.oportunidades.slice(0, 3).map((o) => (
                    <li key={o.id} className="truncate text-2xs">
                      <Link
                        to={`/crm/embudo?oportunidad=${o.id}`}
                        className="hover:underline"
                      >
                        {o.title}
                      </Link>
                      {o.contact?.name ? (
                        <span className="text-ink-soft">
                          {' '}
                          · {o.contact.name}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        {conIA && (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              onClick={preparar}
              disabled={preparando || !ids.length}
              data-preparar-seguimientos
            >
              <PipoCara tamano="sm" />{' '}
              {preparando
                ? `${PIPO} está escribiendo…`
                : `Preparar seguimientos con ${PIPO}`}
            </Button>
            <span className="text-2xs text-ink-soft">
              Un mensaje por oportunidad (hasta 5), para revisar y mandar vos.
            </span>
          </div>
        )}
        {borradores && (
          <div className="grid gap-3 lg:grid-cols-2" data-borradores>
            {borradores.length ? (
              borradores.map((b) => <Borrador key={b.oportunidad_id} b={b} />)
            ) : (
              <p className="text-2sm text-ink-soft">
                No hay oportunidades tuyas para preparar.
              </p>
            )}
          </div>
        )}
      </Panel>
    </Seccion>
  );
}
