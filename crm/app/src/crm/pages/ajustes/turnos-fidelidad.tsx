/**
 * Fidelización (T4, Bloque 12): la tarjeta que suma con cada visita (sellos
 * o puntos), el premio y las gift cards. Se prende y se arma acá; el canje
 * se hace desde la ficha de cada cliente. Solo dueños y administradores.
 */
import { useEffect, useState } from 'react';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { toast } from 'sonner';
import { ApiError, fidelidadApi, type ConfigFidelidad } from '@/lib/crm-api';
import { MARCA } from '@/lib/marca';
import { preguntar } from '@/lib/preguntar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Eleccion } from '@/components/halyon/eleccion';
import {
  TarjetaFidelidad,
  unidad,
} from '@/components/halyon/tarjeta-fidelidad';
import { Fila } from './piezas';

const METAS_SELLOS = [5, 6, 8, 10, 12];
const METAS_PUNTOS = [50, 100, 200, 500, 1000];
const POR_VISITA = [1, 5, 10, 20, 25, 50];

export function Fidelizacion() {
  const { workspace, refresh } = useWorkspace();
  const [cfg, setCfg] = useState<ConfigFidelidad | null>(null);
  const [premio, setPremio] = useState('');

  useEffect(() => {
    fidelidadApi
      .ver()
      .then((r) => {
        setCfg(r.config);
        setPremio(r.config.premio);
      })
      .catch((e) => toast.error((e as Error).message));
  }, []);

  async function guardar(
    c: Partial<ConfigFidelidad> & { confirmar_tipo?: boolean },
    aviso = 'Guardado',
  ): Promise<void> {
    try {
      const nueva = await fidelidadApi.guardarConfig(c);
      setCfg(nueva);
      setPremio(nueva.premio);
      toast.success(aviso);
      // El menú y la ficha miran si la tarjeta está prendida
      if (c.activa !== undefined) refresh();
    } catch (e) {
      // AU-66: pasar de sellos a puntos no convierte los saldos: se confirma antes
      if (e instanceof ApiError && e.code === 'cambia_tipo') {
        if (await preguntar(e.message))
          return guardar({ ...c, confirmar_tipo: true }, aviso);
        return;
      }
      toast.error((e as Error).message);
    }
  }

  if (!cfg) return <Skeleton className="h-40 w-full rounded-xl" />;
  const negocio = workspace?.commercial_name || workspace?.name || 'Tu negocio';

  return (
    <div className="flex flex-col gap-5" data-fidelizacion>
      <Fila
        titulo="Tarjeta de fidelidad"
        ayuda="Cada vez que vino suma sola. Cuando llega al premio, lo canjeás desde la ficha del cliente."
      >
        <Switch
          checked={cfg.activa}
          onCheckedChange={(v) =>
            guardar({ activa: v }, v ? 'Tarjeta prendida' : 'Tarjeta apagada')
          }
          aria-label="Tarjeta de fidelidad"
          data-prender-tarjeta
        />
      </Fila>

      {cfg.activa && (
        <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
          <div className="flex flex-col gap-4">
            <Fila
              titulo="Cómo suma"
              ayuda="Sellos: uno por visita, como la tarjeta de cartón. Puntos: los que vos elijas por visita."
            >
              <Eleccion
                valor={cfg.tipo}
                onCambio={(v) =>
                  v &&
                  guardar(
                    v === 'puntos'
                      ? { tipo: 'puntos', por_visita: 10, meta: 100 }
                      : { tipo: 'sellos', meta: 10 },
                  )
                }
                etiqueta="Cómo suma"
                className="w-auto min-w-32"
                opciones={[
                  { valor: 'sellos', nombre: 'Sellos' },
                  { valor: 'puntos', nombre: 'Puntos' },
                ]}
              />
            </Fila>
            {cfg.tipo === 'puntos' && (
              <Fila titulo="Puntos por visita">
                <Eleccion
                  valor={String(cfg.por_visita)}
                  onCambio={(v) => v && guardar({ por_visita: Number(v) })}
                  etiqueta="Puntos por visita"
                  className="w-auto min-w-28"
                  opciones={[...new Set([...POR_VISITA, cfg.por_visita])]
                    .sort((a, b) => a - b)
                    .map((n) => ({
                      valor: String(n),
                      nombre: `${n} ${unidad('puntos', n)}`,
                    }))}
                />
              </Fila>
            )}
            <Fila titulo="Cuánto hace falta para el premio">
              <Eleccion
                valor={String(cfg.meta)}
                onCambio={(v) => v && guardar({ meta: Number(v) })}
                etiqueta="Cuánto hace falta para el premio"
                className="w-auto min-w-32"
                opciones={[
                  ...new Set([
                    ...(cfg.tipo === 'puntos' ? METAS_PUNTOS : METAS_SELLOS),
                    cfg.meta,
                  ]),
                ]
                  .sort((a, b) => a - b)
                  .map((n) => ({
                    valor: String(n),
                    nombre: `${n} ${unidad(cfg.tipo, n)}`,
                  }))}
              />
            </Fila>
            <form
              className="flex flex-col gap-1.5 border-t border-line-soft pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (premio.trim() && premio.trim() !== cfg.premio)
                  guardar({ premio: premio.trim() }, 'Premio guardado');
              }}
            >
              <label htmlFor="premio-fidelidad" className="text-sm font-medium">
                El premio
              </label>
              <div className="flex gap-2">
                <Input
                  id="premio-fidelidad"
                  value={premio}
                  onChange={(e) => setPremio(e.target.value)}
                  placeholder="Ej: Un corte gratis, un postre, una clase"
                  maxLength={120}
                  data-premio
                />
                <Button
                  type="submit"
                  variant="outline"
                  disabled={!premio.trim() || premio.trim() === cfg.premio}
                >
                  Guardar
                </Button>
              </div>
            </form>
            <Fila
              titulo="Avisarle cuando suma"
              ayuda="Al marcar que vino, le llega un WhatsApp con lo que sumó y el link de su tarjeta (si escribió en las últimas 24 horas, o con la plantilla aprobada)."
            >
              <Switch
                checked={cfg.avisar !== false}
                onCheckedChange={(v) =>
                  guardar(
                    { avisar: v },
                    v ? 'Se le avisa cuando suma' : 'Ya no se le avisa',
                  )
                }
                aria-label="Avisarle cuando suma"
                data-avisar-sello
              />
            </Fila>
            <p className="text-2xs text-ink-soft">
              Cada cliente ve su tarjeta en una página propia que le podés
              mandar por WhatsApp. Los botones para guardarla en Google Wallet y
              Apple Wallet aparecen solos cuando {MARCA.nombreCorto} los
              habilita.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-2xs font-medium tracking-wide text-ink-soft uppercase">
              Así la ve el cliente
            </span>
            <TarjetaFidelidad
              negocio={negocio}
              nombre="Lucía"
              tipo={cfg.tipo}
              saldo={
                cfg.tipo === 'puntos'
                  ? Math.round(cfg.meta * 0.6)
                  : Math.max(1, cfg.meta - 3)
              }
              meta={cfg.meta}
              premio={cfg.premio}
              color={workspace?.brand_color}
              logo={workspace?.logo_url}
            />
          </div>
        </div>
      )}

      {/* CV-64: las gift cards van aparte de la tarjeta de sellos (antes solo se veían con la tarjeta prendida) */}
      <div className="border-t border-line-soft pt-5">
        <Fila
          titulo="Gift cards"
          ayuda="Para regalar u otorgar: por un monto o por un servicio. Cada una tiene su código y su link, y se usa en el mostrador."
        >
          <Switch
            checked={cfg.gift_cards}
            onCheckedChange={(v) =>
              guardar(
                { gift_cards: v },
                v ? 'Gift cards prendidas' : 'Gift cards apagadas',
              )
            }
            aria-label="Gift cards"
            data-prender-gifts
          />
        </Fila>
      </div>
    </div>
  );
}
