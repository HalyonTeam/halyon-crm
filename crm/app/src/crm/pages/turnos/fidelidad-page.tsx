/**
 * Fidelización (T4, Bloque 12): las tarjetas de los clientes (quién está por
 * llegar al premio, quién ya lo tiene) y las gift cards (crear, buscar por
 * código, usar, anular). La configuración está en ⚙️ de la sección.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSumarSello } from '@/crm/components/sumar-sello';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import {
  despuesDeUsar,
  motivoNoSeUsa,
  ofrecerCrearGift,
} from '@/crm/lib/gift-cards';
import {
  Gift,
  Plus,
  Search,
  SlidersHorizontal,
  Stamp,
  Store,
  Ticket,
  TicketPercent,
  Sparkles,
  TrendingUp,
  UserRound,
} from '@/components/iconos';
import { Link, useSearchParams } from 'react-router-dom';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { CuponesPedidos } from '@/crm/pages/pedidos/cupones';
import { PromosPedidos } from '@/crm/pages/pedidos/promos';
import { toast } from 'sonner';
import {
  contactsApi,
  fidelidadApi,
  type ApiContact,
  type ConfigFidelidad,
  type FiltroGifts,
  type FiltroTarjetas,
  type GiftCard,
  type TarjetaFidelidad,
} from '@/lib/crm-api';
import { diaRelativo, leerNumero, monto, plural } from '@/lib/formato';
import { tituloDePagina } from '@/lib/marca';
import { operaciones, textoCanje } from '@/lib/operacion';
import { preguntar } from '@/lib/preguntar';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ElegirFecha } from '@/components/halyon/fecha';
import { MenuDelLink } from '@/components/halyon/link-visible';
import { Segmentado } from '@/components/halyon/pestanas';
import { Chip, Cifra, Cifras, Vacio } from '@/components/halyon/piezas';
import { unidad } from '@/components/halyon/tarjeta-fidelidad';
import { diaISO, sumarDias } from './util';

/** AU-59: el número de operación de cada canje o uso, hasta que sale bien. */
const OPS = operaciones();

type Datos = Awaited<ReturnType<typeof fidelidadApi.ver>>;
type Fila = TarjetaFidelidad & {
  cliente: { id: string; nombre: string; telefono: string | null };
};

const ESTADO_GIFT: Record<
  GiftCard['estado'],
  { nombre: string; tono: 'verde' | 'neutro' | 'ambar' | 'rojo' }
> = {
  activa: { nombre: 'Activa', tono: 'verde' },
  usada: { nombre: 'Usada', tono: 'neutro' },
  vencida: { nombre: 'Vencida', tono: 'ambar' },
  anulada: { nombre: 'Anulada', tono: 'rojo' },
};

/** Qué regala: "$ 10.000" o "Un corte y color". */
export const valorDeGift = (
  g: Pick<GiftCard, 'monto' | 'concepto' | 'moneda' | 'montos_ocultos'>,
) =>
  g.montos_ocultos
    ? 'Monto oculto'
    : g.monto !== null
      ? monto(g.monto, g.moneda)
      : (g.concepto ?? '');

const FILTROS_TARJETAS: [FiltroTarjetas | null, string][] = [
  [null, 'Todas'],
  ['premio', 'Con el premio listo'],
  ['cerca', 'Cerca del premio'],
  ['dormidas', 'Hace rato que no vienen'],
];
const FILTROS_GIFTS: [FiltroGifts | null, string][] = [
  [null, 'Todas'],
  ['activa', 'Activas'],
  ['usada', 'Usadas'],
  ['vencida', 'Vencidas'],
  ['anulada', 'Anuladas'],
];

/** Los filtros en un solo botón "Filtrar" con menú, como Filtros de Chats. */
function MenuFiltrar<T extends string>({ opciones, valor, onCambio }: { opciones: [T | null, string][]; valor: T | null; onCambio: (v: T | null) => void }) {
  const elegido = opciones.find(([v]) => v === valor && v !== null)?.[1];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className={cn('shrink-0', elegido && 'opcion-elegida')} data-menu-filtrar>
          <SlidersHorizontal /> {elegido ?? 'Filtrar'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuRadioGroup value={valor ?? 'todas'} onValueChange={(v) => onCambio(v === 'todas' ? null : (v as T))}>
          {opciones.map(([v, nombre]) => (
            <DropdownMenuRadioItem key={nombre} value={v ?? 'todas'} data-filtro={v ?? 'todas'}>
              {nombre}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NuevaGiftCard({
  open,
  onOpenChange,
  onCreada,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreada: (g: GiftCard) => void;
}) {
  const [porMonto, setPorMonto] = useState(true);
  const [valor, setValor] = useState('');
  const [concepto, setConcepto] = useState('');
  const [de, setDe] = useState('');
  const [para, setPara] = useState('');
  // AU-64: si "Para" es un contacto, la gift card queda en su ficha
  const [contactos, setContactos] = useState<ApiContact[]>([]);
  const [mensaje, setMensaje] = useState('');
  const [vence, setVence] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPorMonto(true);
    setValor('');
    setConcepto('');
    setDe('');
    setPara('');
    setMensaje('');
    setVence(diaISO(sumarDias(new Date(), 180)));
    contactsApi
      .paraElegir()
      .then(setContactos)
      .catch(() => setContactos([]));
  }, [open]);

  // El contacto que coincide con lo escrito (si hay uno solo con ese nombre)
  const contactoPara = useMemo(() => {
    const n = para.trim().toLowerCase();
    if (!n) return null;
    const iguales = contactos.filter(
      (c) => (c.name ?? '').trim().toLowerCase() === n,
    );
    return iguales.length === 1 ? iguales[0] : null;
  }, [para, contactos]);

  const numero = leerNumero(valor);
  const valido = porMonto
    ? numero !== null && Number.isFinite(numero) && numero > 0
    : concepto.trim().length > 0;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!valido) return;
    setGuardando(true);
    try {
      const g = await fidelidadApi.nuevaGiftCard({
        ...(porMonto ? { monto: numero } : { concepto: concepto.trim() }),
        de_nombre: de.trim() || null,
        para_nombre: para.trim() || null,
        para_contacto_id: contactoPara?.id ?? null,
        mensaje: mensaje.trim() || null,
        vence: vence || null,
      });
      toast.success(`Gift card creada: ${g.codigo}`);
      onCreada(g);
      onOpenChange(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-md overflow-y-auto">
        <form
          onSubmit={guardar}
          className="flex flex-col gap-4"
          data-nueva-gift
        >
          <DialogHeader>
            <DialogTitle className="text-lg">Gift card nueva</DialogTitle>
            <DialogDescription className="text-2sm text-ink-soft">
              Queda con su código y su link para mandarla. Cobrarla es aparte:
              acá solo se lleva la cuenta.
            </DialogDescription>
          </DialogHeader>
          <div
            className="grid grid-cols-2 gap-1.5"
            role="radiogroup"
            aria-label="Qué regala"
          >
            {[
              [true, 'Un monto', 'Se usa de a partes'],
              [false, 'Un servicio', 'Se usa entera'],
            ].map(([v, titulo, ayuda]) => (
              <button
                key={String(v)}
                type="button"
                role="radio"
                aria-checked={porMonto === v}
                onClick={() => setPorMonto(v as boolean)}
                className={cn(
                  'flex flex-col rounded-md border px-3 py-2 text-left',
                  porMonto === v
                    ? 'opcion-elegida'
                    : 'border-line-strong hover:bg-paper-2',
                )}
              >
                <span className="text-sm font-medium">{titulo}</span>
                <span className="text-2xs text-ink-soft">{ayuda}</span>
              </button>
            ))}
          </div>
          {porMonto ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Monto en pesos</span>
              <Input
                autoFocus
                inputMode="decimal"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                placeholder="Ej: 20000"
                data-gift-monto
              />
            </label>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Qué regala</span>
              <Input
                autoFocus
                value={concepto}
                onChange={(e) => setConcepto(e.target.value)}
                placeholder="Ej: Un corte y color, una cena para dos"
                maxLength={120}
              />
            </label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">De parte de</span>
              <Input
                value={de}
                onChange={(e) => setDe(e.target.value)}
                placeholder="Quien la regala"
                maxLength={120}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Para</span>
              <Input
                value={para}
                onChange={(e) => setPara(e.target.value)}
                placeholder="Quien la recibe"
                maxLength={120}
                list="gift-contactos"
                autoComplete="off"
                data-gift-para
              />
              <datalist id="gift-contactos">
                {contactos
                  .filter((c) => c.name)
                  .slice(0, 300)
                  .map((c) => (
                    <option key={c.id} value={c.name!} />
                  ))}
              </datalist>
              {contactoPara && (
                <span className="text-2xs text-ink-soft" data-gift-contacto>
                  Queda en la ficha de {contactoPara.name}.
                </span>
              )}
            </label>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">
              Mensaje{' '}
              <span className="font-normal text-ink-soft">(opcional)</span>
            </span>
            <Textarea
              rows={2}
              value={mensaje}
              onChange={(e) => setMensaje(e.target.value)}
              placeholder="Ej: ¡Feliz cumple! Disfrutalo."
              maxLength={300}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">
              Vence{' '}
              <span className="font-normal text-ink-soft">
                (vacío = no vence)
              </span>
            </span>
            <ElegirFecha
              value={vence}
              desde={diaISO(sumarDias(new Date(), 1))}
              onChange={setVence}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={guardando || !valido}
              data-crear-gift
            >
              {guardando ? 'Creando…' : 'Crear gift card'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function UsarGiftCard({
  gift,
  onOpenChange,
  onUsada,
}: {
  gift: GiftCard | null;
  onOpenChange: (v: boolean) => void;
  onUsada: () => void;
}) {
  const [valor, setValor] = useState('');
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    setValor(gift?.saldo ? String(gift.saldo) : '');
    setNota('');
  }, [gift]);
  if (!gift) return null;
  const numero = leerNumero(valor);
  // D4-5: sin permiso de montos no se ve el saldo; se escribe cuánto usa y la API lo controla
  const oculto = !!gift.montos_ocultos;
  const conMonto = gift.monto !== null || oculto;
  // Qué pasa al confirmar, dicho antes (T8)
  const despues = oculto
    ? numero !== null && numero > 0
      ? {
          texto: 'Se descuenta de su saldo. Si no le alcanza, te avisamos.',
          boton: 'Descontar',
          termina: false,
        }
      : null
    : despuesDeUsar(gift, numero);
  const valido = !!despues;

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!valido) return;
            setGuardando(true);
            try {
              // AU-59: el mismo número de operación mientras no salga bien (un reintento no descuenta dos veces)
              const g = await fidelidadApi.usarGiftCard(gift.id, {
                ...(conMonto ? { monto: numero } : {}),
                nota: nota.trim() || null,
                operacion: OPS.para(`gift:${gift.id}:${numero ?? 'entera'}`),
              });
              OPS.listo(`gift:${gift.id}:${numero ?? 'entera'}`);
              toast.success(
                g.estado === 'usada'
                  ? 'Gift card usada entera'
                  : g.montos_ocultos
                    ? 'Descontado de la gift card'
                    : `Usada. Le quedan ${monto(g.saldo ?? 0, g.moneda)}`,
              );
              onUsada();
              onOpenChange(false);
            } catch (err) {
              toast.error((err as Error).message);
            } finally {
              setGuardando(false);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-lg">Usar la gift card</DialogTitle>
            <DialogDescription className="text-2sm text-ink-soft">
              <span className="font-mono">{gift.codigo}</span> ·{' '}
              {oculto
                ? 'por un monto'
                : conMonto
                  ? `le quedan ${monto(gift.saldo ?? 0, gift.moneda)}`
                  : gift.concepto}
            </DialogDescription>
          </DialogHeader>
          {conMonto && (
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Cuánto usa ahora</span>
              <Input
                autoFocus
                inputMode="decimal"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                data-usar-monto
              />
              {!oculto && numero !== null && numero > (gift.saldo ?? 0) && (
                <span className="text-2xs text-rojo">
                  No le alcanza: tiene {monto(gift.saldo ?? 0, gift.moneda)}.
                </span>
              )}
            </label>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">
              En qué{' '}
              <span className="font-normal text-ink-soft">(opcional)</span>
            </span>
            <Input
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Ej: corte"
              maxLength={200}
            />
          </label>
          {despues && (
            <p
              className={cn(
                'rounded-md px-3 py-2 text-2sm',
                despues.termina
                  ? 'bg-ambar/10 text-ink'
                  : 'bg-paper-2 text-ink-soft',
              )}
              data-despues-de-usar
            >
              {despues.texto}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={guardando || !valido}
              data-confirmar-uso
            >
              {guardando ? 'Guardando…' : (despues?.boton ?? 'Usar')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Tarjetas({
  tarjetas,
  cfg,
  soloLectura,
  onCambio,
}: {
  tarjetas: Fila[];
  cfg: ConfigFidelidad;
  soloLectura: boolean;
  onCambio: () => void;
}) {
  const [trabajando, setTrabajando] = useState<string | null>(null);
  // T1: antes de sumar, "¿Vino a este turno?"
  const sello = useSumarSello();
  /** Si `f` devuelve un texto, se avisa ese; si devuelve null (se canceló), no se avisa nada. */
  async function hacer(id: string, f: () => Promise<unknown>, aviso: string) {
    setTrabajando(id);
    try {
      const r = await f();
      const texto = typeof r === 'string' ? r : r === null ? null : aviso;
      if (texto) toast.success(texto);
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(null);
    }
  }
  if (!tarjetas.length)
    return (
      <Vacio
        compacto
        icon={Stamp}
        titulo="Todavía nadie tiene tarjeta"
        texto="Se crea sola la primera vez que se marca que un cliente vino. También podés sumarle a mano desde su ficha."
      />
    );
  return (
    <>
    {sello.dialogo}
    <ul
      className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado"
      data-tarjetas
    >
      {tarjetas.map((t) => (
        <li
          key={t.id}
          className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:flex-nowrap"
        >
          <div className="flex min-w-0 flex-1 flex-col">
            <Link
              to={`/crm/contactos/${t.cliente.id}`}
              className="truncate text-base font-medium hover:underline"
            >
              {t.cliente.nombre}
            </Link>
            <span className="text-2xs text-ink-soft">
              {t.ultima_visita_at
                ? `Última visita: ${diaRelativo(t.ultima_visita_at)}`
                : 'Sin visitas todavía'}
              {t.canjes > 0 ? ` · ${plural(t.canjes, 'canje', 'canjes')}` : ''}
            </span>
          </div>
          {/* Celular: nombre y ⋮ arriba, la barra a lo ancho y abajo el estado con la acción */}
          <div className="order-3 flex w-full shrink-0 flex-col gap-1 sm:order-none sm:w-32">
            <span className="text-right text-2sm font-medium tabular-nums">
              {t.saldo}{' '}
              <span className="font-normal text-ink-soft">de {cfg.meta}</span>
            </span>
            <span
              className="h-1.5 overflow-hidden rounded-full bg-paper-2"
              aria-hidden="true"
            >
              <span
                className={cn(
                  'block h-full rounded-full',
                  t.premio_listo ? 'bg-verde' : 'bg-ink/50',
                )}
                style={{
                  width: `${Math.min(100, (t.saldo / cfg.meta) * 100)}%`,
                }}
              />
            </span>
          </div>
          {t.premio_listo ? (
            <span className="order-4 sm:order-none">
              <Chip tono="verde">Premio listo</Chip>
            </span>
          ) : (
            <span className="order-4 shrink-0 text-2xs text-ink-soft sm:order-none sm:w-24 sm:text-right">
              {t.faltan === 1 ? 'falta 1' : `faltan ${t.faltan}`}
            </span>
          )}
          {!soloLectura && (
            <div className="order-5 ms-auto flex shrink-0 gap-1 sm:order-none sm:ms-0">
              {t.premio_listo ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={trabajando === t.id}
                  onClick={async () =>
                    // AU-62: se confirma antes; AU-59: con número de operación
                    (await preguntar(
                      textoCanje({
                        nombre: t.cliente.nombre,
                        premio: cfg.premio,
                        meta: cfg.meta,
                        unidad: unidad(cfg.tipo, cfg.meta),
                      }),
                    )) &&
                    hacer(
                      t.id,
                      async () => {
                        const r = await fidelidadApi.canjear(
                          t.cliente.id,
                          OPS.para(t.id),
                        );
                        OPS.listo(t.id);
                        return r;
                      },
                      `Canjeado: ${cfg.premio}`,
                    )
                  }
                >
                  <Gift /> Canjear
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={trabajando === t.id}
                  onClick={() =>
                    hacer(
                      t.id,
                      () => sello.sumar(t.cliente.id, t.cliente.nombre, `Sumó ${cfg.por_visita} ${unidad(cfg.tipo, cfg.por_visita)}`),
                      `Sumó ${cfg.por_visita} ${unidad(cfg.tipo, cfg.por_visita)}`,
                    )
                  }
                >
                  <Plus /> Sumar
                </Button>
              )}
            </div>
          )}
          <div className="order-2 sm:order-none">
            <MenuDelLink
              link={t.link}
              etiqueta={`Más de la tarjeta de ${t.cliente.nombre}`}
              aviso="Link de la tarjeta copiado"
            >
              <DropdownMenuItem asChild>
                <Link to={`/crm/contactos/${t.cliente.id}`}>
                  <UserRound className="size-4" /> Ver la ficha
                </Link>
              </DropdownMenuItem>
            </MenuDelLink>
          </div>
        </li>
      ))}
    </ul>
    </>
  );
}

/** Los clientes que más vinieron en los últimos 6 meses (T6). */
function LosQueMasVienen({
  clientes,
}: {
  clientes: {
    id: string;
    nombre: string;
    visitas: number;
    ultima_visita: string;
  }[];
}) {
  if (!clientes.length)
    return (
      <Vacio
        compacto
        icon={TrendingUp}
        titulo="Todavía nadie vino"
        texto="Cuando marques que vinieron, acá ves quiénes vienen más."
      />
    );
  const max = Math.max(...clientes.map((c) => c.visitas));
  return (
    <ol
      className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado"
      data-los-que-mas-vienen
    >
      {clientes.map((c, i) => (
        <li key={c.id} className="flex items-center gap-3 px-4 py-3">
          <span className="w-6 shrink-0 text-right text-2sm font-semibold text-ink-soft tabular-nums">
            {i + 1}
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <Link
              to={`/crm/contactos/${c.id}`}
              className="truncate text-base font-medium hover:underline"
            >
              {c.nombre}
            </Link>
            <span className="text-2xs text-ink-soft">
              Última visita: {diaRelativo(c.ultima_visita)}
            </span>
          </div>
          <div className="flex w-36 shrink-0 flex-col gap-1">
            <span className="text-right text-2sm font-medium tabular-nums">
              {plural(c.visitas, 'visita', 'visitas')}
            </span>
            <span
              className="h-1.5 overflow-hidden rounded-full bg-paper-2"
              aria-hidden="true"
            >
              <span
                className="block h-full rounded-full bg-verde"
                style={{ width: `${(c.visitas / max) * 100}%` }}
              />
            </span>
          </div>
        </li>
      ))}
      <li className="px-4 py-2 text-2xs text-ink-soft">
        Turnos y reservas en que vinieron, en los últimos 6 meses.
      </li>
    </ol>
  );
}

export function FidelidadPage() {
  const { role } = useWorkspace();
  const soloLectura = role === 'viewer';
  const gestion = role === 'owner' || role === 'admin';
  const [d, setD] = useState<Datos | null>(null);
  // CV-209/220: los cupones viven acá, para todos (se llega directo con ?pestana=cupones)
  const { pedidos: conPedidos } = useWorkspaceFeatures();
  const [params] = useSearchParams();
  const vinoACupones = useRef(params.get('pestana') === 'cupones');
  const [pestana, setPestana] = useState<'tarjetas' | 'gifts' | 'frecuentes' | 'cupones' | 'promos'>(
    vinoACupones.current ? 'cupones' : 'tarjetas',
  );
  const [nueva, setNueva] = useState(false);
  const [usar, setUsar] = useState<GiftCard | null>(null);
  const [codigo, setCodigo] = useState('');
  const [buscando, setBuscando] = useState(false);
  // T6: búsqueda y filtros (los hace la API, así sirven con muchas tarjetas)
  const [q, setQ] = useState('');
  const [qFirme, setQFirme] = useState('');
  const [filtroTarjetas, setFiltroTarjetas] = useState<FiltroTarjetas | null>(
    null,
  );
  const [filtroGifts, setFiltroGifts] = useState<FiltroGifts | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setQFirme(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const cargar = useCallback(async () => {
    try {
      setD(
        await fidelidadApi.ver({
          q: qFirme || undefined,
          tarjetas: filtroTarjetas,
          gifts: filtroGifts,
        }),
      );
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, [qFirme, filtroTarjetas, filtroGifts]);
  useEffect(() => {
    document.title = tituloDePagina('Fidelización');
    cargar();
  }, [cargar]);

  const gifts = useMemo(() => d?.gift_cards ?? [], [d]);
  // CV-64: si la tarjeta está apagada pero hay gift cards, se abre en Gift cards
  const elegida = useRef(false);
  useEffect(() => {
    if (!d || elegida.current) return;
    elegida.current = true;
    if (vinoACupones.current) return;
    if (!d.config.activa && (d.config.gift_cards || d.gift_cards.length))
      setPestana('gifts');
  }, [d]);

  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    if (!codigo.trim()) return;
    setBuscando(true);
    try {
      const g = await fidelidadApi.buscarGiftCard(codigo.trim());
      const motivo = motivoNoSeUsa(g);
      if (motivo) toast.error(`${g.codigo}: ${motivo}`);
      else setUsar(g);
      setCodigo('');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBuscando(false);
    }
  }

  return (
    <div className="container-fluid flex max-w-[1080px] flex-col gap-5 pt-6 pb-24 lg:pt-8 lg:pb-12">
      {/* CV-82: Fidelización tiene su lugar en el menú; sin "← Turnos" (no es una parte de Turnos) */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="sr-only">
            Fidelización
          </h1>
          <p className="mt-1 max-w-prose text-2sm text-ink-soft">
            {d?.config.activa
              ? `Cada vez que vino suma ${d.config.por_visita} ${unidad(d.config.tipo, d.config.por_visita)}. Con ${d.config.meta}: ${d.config.premio}.`
              : 'La tarjeta que suma con cada visita y las gift cards para regalar.'}
          </p>
        </div>
        {gestion && (
          <Button variant="outline" asChild>
            <Link to="/crm/ajustes?seccion=fidelizacion">Configurar</Link>
          </Button>
        )}
      </div>

      {!d ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : (
        <>
          <div data-resumen-fidelidad>
            <Cifras>
              {[
                ['Tarjetas', d.resumen.tarjetas],
                ['Con el premio listo', d.resumen.con_premio],
                ['Premios canjeados', d.resumen.canjes],
                ['Gift cards activas', d.resumen.gift_cards_activas],
              ].map(([nombre, n]) => (
                <Cifra
                  key={nombre}
                  valor={<span className="tabular-nums">{n}</span>}
                  etiqueta={nombre}
                />
              ))}
            </Cifras>
          </div>

          {(() => {
            const pestanas = (
              <Segmentado
                etiqueta="Fidelización"
                rol="tab"
                actual={pestana}
                onCambio={setPestana}
                opciones={[
                  { id: 'tarjetas', nombre: 'Tarjetas', icono: Stamp },
                  { id: 'gifts', nombre: 'Gift cards', icono: Ticket },
                  { id: 'cupones' as const, nombre: 'Cupones', icono: TicketPercent },
                  // CV-210: las promos automáticas (solo con Pedidos: se aplican en el POS, la tienda y los pedidos)
                  ...(conPedidos ? [{ id: 'promos' as const, nombre: 'Promos', icono: Sparkles }] : []),
                  {
                    id: 'frecuentes',
                    icono: TrendingUp,
                    nombre: (
                      <>
                        <span className="sm:hidden">Más vienen</span>
                        <span className="hidden sm:inline">Los que más vienen</span>
                      </>
                    ),
                  },
                ]}
              />
            );
            const buscador = (pestana === 'tarjetas' || pestana === 'gifts') && (
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={pestana === 'tarjetas' ? 'Buscar nombre o teléfono' : 'Buscar código o para quién'}
                  className="rounded-full border-transparent bg-caja-2 ps-9 hover:bg-presionado/70 focus:bg-panel"
                  aria-label="Buscar"
                  data-buscar-fidelidad
                />
              </div>
            );
            const filtrar =
              pestana === 'tarjetas' ? (
                <MenuFiltrar opciones={FILTROS_TARJETAS} valor={filtroTarjetas} onCambio={setFiltroTarjetas} />
              ) : pestana === 'gifts' ? (
                <MenuFiltrar opciones={FILTROS_GIFTS} valor={filtroGifts} onCambio={setFiltroGifts} />
              ) : null;
            const nuevaGift = pestana === 'gifts' && !soloLectura && d.config.gift_cards && (
              <Button onClick={() => setNueva(true)} data-nueva-gift-boton>
                <Plus /> Gift card
              </Button>
            );
            // CV-113 (10/10, Maxi eligió la B): pestañas a la izquierda; buscador y "Filtrar" a la derecha
            return (
              <div className="flex flex-col gap-3 md:flex-row md:items-center">
                <div className="shrink-0">{pestanas}</div>
                <div className="flex min-w-0 flex-1 items-center gap-2 md:justify-end">
                  {buscador && <div className="flex min-w-0 flex-1 md:max-w-80">{buscador}</div>}
                  {filtrar}
                  {nuevaGift}
                </div>
              </div>
            );
          })()}

          {pestana === 'promos' ? (
            <PromosPedidos />
          ) : pestana === 'cupones' ? (
            <div className="flex flex-col gap-3">
              {/* CV-220: sin Pedidos, todavía no hay dónde aplicarlos solos (en turnos y clases viene después) */}
              {!conPedidos && (
                <p className="rounded-xl bg-paper-2 px-4 py-3 text-2sm text-ink-soft" data-cupones-sin-pedidos>
                  El cliente escribe el cupón al sacar turno en tu página, o lo cargás vos en la ficha del turno con "Usar un cupón". El descuento sale del precio del servicio.
                </p>
              )}
              <CuponesPedidos titulo={false} />
            </div>
          ) : pestana === 'frecuentes' ? (
            <LosQueMasVienen clientes={d.los_que_mas_vienen ?? []} />
          ) : pestana === 'tarjetas' ? (
            d.config.activa ? (
              d.tarjetas.length || (!qFirme && !filtroTarjetas) ? (
                <Tarjetas
                  tarjetas={d.tarjetas}
                  cfg={d.config}
                  soloLectura={soloLectura}
                  onCambio={cargar}
                />
              ) : (
                <Vacio
                  compacto
                  icon={Search}
                  titulo="No hay tarjetas con esa búsqueda"
                  texto="Probá con otro nombre o sacá el filtro."
                />
              )
            ) : (
              <Vacio
                compacto
                icon={Stamp}
                titulo="La tarjeta de fidelidad está apagada"
                texto="Prendela para que cada visita sume sola y tus clientes tengan un motivo para volver. Las gift cards andan aparte."
                accion={
                  gestion && (
                    <Button asChild>
                      <Link to="/crm/ajustes?seccion=fidelizacion">
                        Prender la tarjeta
                      </Link>
                    </Button>
                  )
                }
              />
            )
          ) : (
            <div className="flex flex-col gap-3">
              {!soloLectura && (d.config.gift_cards || gifts.length > 0) && (
                <form
                  onSubmit={buscar}
                  className="flex max-w-xl flex-col gap-2 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5"
                  data-mostrador
                >
                  <p className="flex items-center gap-1.5 text-base font-semibold">
                    <Store className="size-4 text-ink-soft" /> Usar en el
                    mostrador
                  </p>
                  <p className="text-2sm text-ink-soft">
                    Pedile el código de su gift card (por ejemplo, GC-7K4M-92QX;
                    también sirve dictado, sin guiones) y tocá Buscar. Antes de
                    confirmar te decimos cuánto le queda; una vez usada entera,
                    no se puede volver a usar.
                  </p>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
                      <Input
                        value={codigo}
                        onChange={(e) => setCodigo(e.target.value)}
                        placeholder="Código de la gift card (GC-…)"
                        className="ps-9 font-mono"
                        aria-label="Código de la gift card"
                        data-buscar-gift
                      />
                    </div>
                    <Button type="submit" disabled={buscando || !codigo.trim()}>
                      {buscando ? 'Buscando…' : 'Buscar'}
                    </Button>
                  </div>
                </form>
              )}
              {gifts.length ? (
                <ul
                  className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado"
                  data-gift-cards
                >
                  {gifts.map((g) => (
                    <li
                      key={g.id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3"
                    >
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="font-mono text-sm font-medium">
                          {g.codigo}
                        </span>
                        <span className="truncate text-2xs text-ink-soft">
                          {[
                            g.para_nombre && `para ${g.para_nombre}`,
                            g.de_nombre && `de ${g.de_nombre}`,
                            g.vence_at &&
                              g.estado === 'activa' &&
                              `vence ${diaRelativo(g.vence_at)}`,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Sin destinatario'}
                        </span>
                      </div>
                      <span className="shrink-0 text-right text-2sm">
                        <span className="font-medium tabular-nums">
                          {g.montos_ocultos ? (
                            <span className="text-ink-soft">Monto oculto</span>
                          ) : g.monto !== null ? (
                            monto(g.saldo ?? 0, g.moneda)
                          ) : (
                            g.concepto
                          )}
                        </span>
                        {!g.montos_ocultos &&
                          g.monto !== null &&
                          g.saldo !== g.monto && (
                            <span className="block text-2xs text-ink-soft tabular-nums">
                              de {monto(g.monto, g.moneda)}
                            </span>
                          )}
                      </span>
                      <Chip tono={ESTADO_GIFT[g.estado].tono}>
                        {ESTADO_GIFT[g.estado].nombre}
                      </Chip>
                      <div className="flex shrink-0 gap-1">
                        {!soloLectura && g.estado === 'activa' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setUsar(g)}
                            data-usar-gift
                          >
                            Usar
                          </Button>
                        )}
                      </div>
                      {g.estado === 'activa' && (
                        <MenuDelLink
                          link={g.link}
                          etiqueta={`Más de la gift card ${g.codigo}`}
                          aviso="Link de la gift card copiado"
                        >
                          {gestion && (
                            <DropdownMenuItem
                              className="text-rojo focus:text-rojo"
                              onSelect={async () => {
                                if (
                                  !(await preguntar(
                                    `¿Anular la gift card ${g.codigo}? No se va a poder usar.`,
                                  ))
                                )
                                  return;
                                await fidelidadApi
                                  .anularGiftCard(g.id)
                                  .then(() =>
                                    toast.success('Gift card anulada'),
                                  )
                                  .catch((e) =>
                                    toast.error((e as Error).message),
                                  );
                                cargar();
                              }}
                            >
                              Anular
                            </DropdownMenuItem>
                          )}
                        </MenuDelLink>
                      )}
                      {g.estado === 'usada' && (
                        <p className="basis-full text-2xs text-ink-soft">
                          {motivoNoSeUsa(g)}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              ) : qFirme || filtroGifts ? (
                <Vacio
                  compacto
                  icon={Search}
                  titulo="No hay gift cards con esa búsqueda"
                  texto="Probá con otro código o sacá el filtro."
                />
              ) : (
                <Vacio
                  compacto
                  icon={Ticket}
                  titulo={
                    d.config.gift_cards
                      ? 'Todavía no hay gift cards'
                      : 'Las gift cards están apagadas'
                  }
                  texto={
                    d.config.gift_cards
                      ? 'Creá una para regalar u otorgar: queda con su código y su link.'
                      : 'Prendelas para vender o regalar gift cards: cada una tiene su código y su link, y se usa en el mostrador.'
                  }
                  accion={
                    d.config.gift_cards
                      ? ofrecerCrearGift(d.config, soloLectura) && (
                          <Button
                            onClick={() => setNueva(true)}
                            data-primera-gift
                          >
                            <Plus /> Crear una gift card
                          </Button>
                        )
                      : gestion && (
                          <Button asChild>
                            <Link to="/crm/ajustes?seccion=fidelizacion">
                              Prender las gift cards
                            </Link>
                          </Button>
                        )
                  }
                />
              )}
            </div>
          )}
        </>
      )}

      <NuevaGiftCard
        open={nueva}
        onOpenChange={setNueva}
        onCreada={(g) => {
          cargar();
          navigator.clipboard.writeText(g.link).then(
            () => toast.success('Link copiado para mandarla'),
            () => {},
          );
        }}
      />
      <UsarGiftCard
        gift={usar}
        onOpenChange={(v) => !v && setUsar(null)}
        onUsada={cargar}
      />
    </div>
  );
}
