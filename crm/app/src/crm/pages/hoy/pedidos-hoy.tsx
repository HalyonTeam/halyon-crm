/**
 * Hoy con Pedidos (Maxi, 12/10): los pedidos que siguen en curso, con la hora,
 * el cliente, el estado y el total. Al tocar uno se abre su ficha. Va en todos
 * los rubros que tengan Pedidos prendido (un comercio o un restaurante de
 * reservas que suma delivery). Las mismas piezas que "Turnos de hoy".
 */
import { Link } from 'react-router-dom';
import { ShoppingBag } from '@/components/iconos';
import { Chip, Panel, Seccion, Vacio } from '@/components/halyon/piezas';
import { NOMBRE_ENTREGA, nombreEstadoDe, TONO_ESTADO } from '@/crm/lib/pedidos';
import type { DatosHoy } from '@/lib/crm-api';
import { hora, monto } from '@/lib/formato';
import { cn } from '@/lib/utils';

type Proximo = NonNullable<NonNullable<DatosHoy['pedidos']>['proximos']>[number];

const BARRA: Record<string, string> = { ambar: 'bg-amarillo', violeta: 'bg-violeta', verde: 'bg-verde', rojo: 'bg-rojo-punto', gris: 'bg-ink/40' };

/** El día si no es hoy ("mañana", "mié"), para ir chiquito debajo de la hora. */
function diaSiNoEsHoy(iso: string | null) {
  if (!iso) return null;
  const f = new Date(iso);
  const dias = Math.round((new Date(f.toDateString()).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000);
  if (dias === 0) return null;
  if (dias === 1) return 'mañana';
  if (dias === -1) return 'ayer';
  return f.toLocaleDateString('es-AR', { weekday: 'short' }).replace('.', '');
}

export function PedidosDeHoy({ pedidos }: { pedidos: NonNullable<DatosHoy['pedidos']> }) {
  const lista: Proximo[] = pedidos.proximos ?? [];
  return (
    <Seccion
      titulo="Pedidos en curso"
      cantidad={pedidos.en_curso}
      accion={
        <Link to="/crm/pedidos" className="text-2sm font-medium text-ink-soft hover:text-ink">
          Ver todos
        </Link>
      }
    >
      {lista.length ? (
        <Panel className="mt-2 overflow-hidden" data-pedidos-hoy>
          <ul className="divide-y divide-line-soft">
            {lista.map((p) => {
              const tono = p.atrasado ? 'rojo' : TONO_ESTADO[p.estado];
              return (
                <li key={p.id}>
                  <Link to={`/crm/pedidos?pedido=${p.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-paper-2">
                    <span className={cn('flex w-12 shrink-0 flex-col text-base leading-tight font-semibold tabular-nums', !p.para_cuando && 'text-ink-faint', p.atrasado && 'text-rojo')}>
                      {p.para_cuando ? hora(p.para_cuando) : '—'}
                      {diaSiNoEsHoy(p.para_cuando) && <span className="text-2xs font-normal text-ink-soft">{diaSiNoEsHoy(p.para_cuando)}</span>}
                    </span>
                    <span className={cn('h-8 w-[3px] shrink-0 rounded-full', BARRA[tono] ?? 'bg-line')} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">
                        #{p.numero} · {p.cliente || 'Sin nombre'}
                      </span>
                      <span className="truncate text-2xs text-ink-soft">
                        {NOMBRE_ENTREGA[p.entrega]} · {monto(p.total, p.moneda)}
                      </span>
                    </span>
                    <Chip tono={tono === 'gris' ? 'neutro' : tono}>{p.atrasado ? 'Atrasado' : nombreEstadoDe(p)}</Chip>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : (
        <Vacio compacto icon={ShoppingBag} titulo="Sin pedidos en curso" texto="Los que cargues vos, tome el agente o entren por tu tienda aparecen acá." />
      )}
    </Seccion>
  );
}
