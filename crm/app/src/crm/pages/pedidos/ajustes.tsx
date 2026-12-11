/**
 * CV-170 · la configuración de Pedidos, en una ventana sobre el tablero (como
 * la de Turnos): si se confirman solos y con qué control, cómo se entrega y
 * cómo le pagan. Cada cambio se guarda solo.
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ExternalLink, Plus, Settings2, TicketPercent, X } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { LinkVisible } from '@/components/halyon/link-visible';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { DOMINIO_PAGINAS, PAGINAS_CON_SUBDOMINIO, direccionPropia } from '@/lib/pagina-propia';
import { MARCA, urlDeLaApp } from '@/lib/marca';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Fila } from '@/crm/pages/ajustes/piezas';
import { prenderSonido, sonar, sonidoPrendido } from '@/lib/sonidos';
import { pedidosApi, type AvisoPedido, type ConfigPedidos } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { ImpresionPedidos } from './impresion';

type Cambio = Parameters<typeof pedidosApi.guardarAjustes>[0];

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-base font-semibold">{titulo}</h3>
      <div className="flex flex-col gap-4 rounded-xl border border-borde-suave bg-panel p-4 shadow-apoyado sm:p-5">{children}</div>
    </section>
  );
}

/** Un número que se guarda al salir del campo. */
function CampoPlata({ valor, onGuardar, placeholder, etiqueta }: { valor: number | null; onGuardar: (v: number | null) => void; placeholder: string; etiqueta: string }) {
  const [texto, setTexto] = useState(valor != null ? String(valor) : '');
  useEffect(() => setTexto(valor != null ? String(valor) : ''), [valor]);
  return (
    <input
      value={texto}
      inputMode="decimal"
      placeholder={placeholder}
      aria-label={etiqueta}
      onChange={(e) => setTexto(e.target.value.replace(/[^\d]/g, ''))}
      onBlur={() => {
        const v = texto ? Number(texto) : null;
        if (v !== valor) onGuardar(v);
      }}
      className={cn(CLASE_CAMPO, 'w-40 text-right tabular-nums')}
    />
  );
}

const AVISOS: { id: AvisoPedido; nombre: string; cuando: string; solo?: 'envio' | 'retiro' }[] = [
  { id: 'confirmado', nombre: 'Pedido confirmado', cuando: 'Cuando se confirma (lo que llegó por WhatsApp, Instagram o la web).' },
  { id: 'preparando', nombre: 'En preparación', cuando: 'Cuando empezás a prepararlo.' },
  { id: 'listo_retiro', nombre: 'Listo para retirar', cuando: 'Cuando está listo y lo pasa a buscar.', solo: 'retiro' },
  { id: 'listo_envio', nombre: 'Listo para salir', cuando: 'Cuando está listo y espera el envío.', solo: 'envio' },
  { id: 'en_camino', nombre: 'En camino', cuando: 'Cuando sale el envío.', solo: 'envio' },
  { id: 'entregado', nombre: 'Entregado', cuando: 'Cuando ya lo tiene (para agradecer o pedir una opinión).' },
  { id: 'cancelado', nombre: 'Cancelado', cuando: 'Si el pedido se cancela.' },
];

/** Etapa 4: las zonas de envío, cada una con su costo (si hay, el envío se elige por zona). */
function ZonasDeEnvio({ config, onGuardar }: { config: ConfigPedidos; onGuardar: (z: { nombre: string; costo: number }[]) => void }) {
  const [zonas, setZonas] = useState(config.entrega.zonas.map((z) => ({ nombre: z.nombre, costo: String(z.costo) })));
  useEffect(() => setZonas(config.entrega.zonas.map((z) => ({ nombre: z.nombre, costo: String(z.costo) }))), [config.entrega.zonas]);
  const guardarYa = (xs: typeof zonas) => onGuardar(xs.filter((z) => z.nombre.trim()).map((z) => ({ nombre: z.nombre.trim(), costo: Number(z.costo) || 0 })));
  return (
    <div className="flex flex-col gap-2 border-t border-line-soft pt-4" data-zonas-envio>
      <div>
        <p className="text-sm font-medium">Zonas de envío</p>
        <p className="text-2sm text-ink-soft">Opcional: si cobrás distinto según dónde, cargá cada zona con su costo (el cliente y el agente la eligen).</p>
      </div>
      {zonas.map((z, i) => (
        <div key={i} className="flex items-center gap-2">
          <input value={z.nombre} onChange={(e) => setZonas((xs) => xs.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))} onBlur={() => guardarYa(zonas)} placeholder="Ej: Centro" maxLength={80} aria-label="Nombre de la zona" className={cn(CLASE_CAMPO, 'min-w-0 flex-1')} />
          <input value={z.costo} onChange={(e) => setZonas((xs) => xs.map((x, j) => (j === i ? { ...x, costo: e.target.value.replace(/[^\d]/g, '') } : x)))} onBlur={() => guardarYa(zonas)} inputMode="numeric" placeholder="Costo" aria-label="Costo del envío a la zona" className={cn(CLASE_CAMPO, 'w-28 text-right tabular-nums')} />
          <Button variant="ghost" size="icon" aria-label="Sacar la zona" onClick={() => { const xs = zonas.filter((_, j) => j !== i); setZonas(xs); guardarYa(xs); }}>
            <X className="size-4" />
          </Button>
        </div>
      ))}
      {zonas.length < 30 && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setZonas((xs) => [...xs, { nombre: '', costo: '' }])} data-sumar-zona>
          <Plus /> Sumar una zona
        </Button>
      )}
    </div>
  );
}

/** Cuántas mesas tiene el local (las mismas del salón, si lo usa). */
function CantidadMesas() {
  const [mesas, setMesas] = useState<number | null>(null);
  const [texto, setTexto] = useState('');
  useEffect(() => {
    pedidosApi
      .mesas()
      .then((m) => {
        setMesas(m.length);
        setTexto(String(m.length));
      })
      .catch(() => setMesas(0));
  }, []);
  if (mesas === null) return null;
  return (
    <Fila titulo="Cuántas mesas hay" ayuda="Se llaman Mesa 1, Mesa 2… Si usás el salón de reservas, son las mismas.">
      <input
        value={texto}
        onChange={(e) => setTexto(e.target.value.replace(/\D/g, '').slice(0, 3))}
        onBlur={async () => {
          const n = Number(texto || 0);
          if (n === mesas) return;
          try {
            const m = await pedidosApi.cantidadMesas(n);
            setMesas(m.length);
            setTexto(String(m.length));
            toast.success(n === 1 ? 'Ahora hay 1 mesa' : `Ahora hay ${m.length} mesas`);
          } catch (err) {
            setTexto(String(mesas));
            toast.error((err as Error).message);
          }
        }}
        inputMode="numeric"
        aria-label="Cuántas mesas hay"
        className={cn(CLASE_CAMPO, 'w-24 text-right tabular-nums')}
      />
    </Fila>
  );
}

/** Un aviso: prendido o no y su texto (se guarda al salir del campo). */
function Aviso({ a, config, onGuardar }: { a: (typeof AVISOS)[number]; config: ConfigPedidos; onGuardar: (cambio: { activo?: boolean; texto?: string }) => void }) {
  const actual = config.avisos[a.id];
  const [texto, setTexto] = useState(actual.texto);
  useEffect(() => setTexto(actual.texto), [actual.texto]);
  return (
    <div className="flex flex-col gap-2 border-t border-line-soft pt-4 first:border-0 first:pt-0" data-aviso-pedido={a.id}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium">{a.nombre}</p>
          <p className="text-2sm text-ink-soft">{a.cuando}</p>
        </div>
        <Switch checked={actual.activo} onCheckedChange={(v) => onGuardar({ activo: v })} aria-label={`Avisar: ${a.nombre}`} />
      </div>
      {actual.activo && (
        <div className="flex flex-col gap-1">
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onBlur={() => texto.trim() !== actual.texto && onGuardar({ texto: texto.trim() })}
            rows={2}
            maxLength={600}
            aria-label={`Texto del aviso: ${a.nombre}`}
            className={cn(CLASE_CAMPO, 'h-auto py-2 text-2sm')}
          />
          <button type="button" onClick={() => onGuardar({ texto: '' })} className="self-end text-2xs text-ink-soft hover:text-ink">
            Volver al texto de siempre
          </button>
        </div>
      )}
    </div>
  );
}

/** Maxi (12/10): el sonido cuando llega un pedido (del agente o de la tienda), en este aparato. */
function SonidoPedidos() {
  const [prendido, setPrendido] = useState(() => sonidoPrendido('pedido'));
  return (
    <Fila titulo="Sonido cuando llega un pedido" ayuda="Suena en cualquier pantalla cuando el agente o la tienda toman un pedido. Se elige en cada compu o celular.">
      <span className="flex items-center gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => sonar('pedido', { aunqueEsteApagado: true })} data-probar-sonido>
          Probar
        </Button>
        <Switch
          checked={prendido}
          onCheckedChange={(v) => {
            setPrendido(v);
            prenderSonido('pedido', v);
            if (v) sonar('pedido', { aunqueEsteApagado: true });
          }}
          aria-label="Sonido cuando llega un pedido"
        />
      </span>
    </Fila>
  );
}

export function AjustesPedidos({ open, onOpenChange, config, onCambio }: { open: boolean; onOpenChange: (v: boolean) => void; config: ConfigPedidos; onCambio: (c: ConfigPedidos) => void }) {
  const { workspace, refresh } = useWorkspace();
  const slug = workspace?.slug ?? '';
  const [alias, setAlias] = useState(config.pagos.alias);
  useEffect(() => setAlias(config.pagos.alias), [config.pagos.alias, open]);

  async function guardar(cambio: Cambio, aviso = 'Guardado') {
    try {
      onCambio(await pedidosApi.guardarAjustes(cambio));
      // El POS y la cocina tienen su entrada en el menú: que aparezca (o salga) en el momento
      if ('caja' in cambio || 'cocina' in cambio || 'usar' in cambio) refresh();
      toast.success(aviso);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl" data-ajustes-pedidos>
        <header className="flex items-center gap-2 border-b border-line-soft px-5 py-3.5 pe-12">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-paper-2 text-ink-soft">
            <Settings2 className="size-4" />
          </span>
          <DialogTitle className="text-base font-semibold">Configurar pedidos</DialogTitle>
          <DialogDescription className="sr-only">Cómo entran, cómo se entregan y cómo te pagan.</DialogDescription>
        </header>
        <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-5 py-5 max-sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <Grupo titulo="Cuando entra un pedido">
            <Fila titulo="Se confirman solos" ayuda="Los que hace el agente (o la web) pasan directo a Confirmado y el cliente recibe el aviso. Lo que carga alguien del equipo entra siempre confirmado.">
              <Switch checked={config.confirmar_solos} onCheckedChange={(v) => guardar({ confirmar_solos: v }, v ? 'Los pedidos se confirman solos' : 'Los pedidos esperan que alguien los confirme')} aria-label="Se confirman solos" />
            </Fila>
            {config.confirmar_solos && (
              <Fila titulo="Tope para confirmar solo" ayuda="Si el total pasa este monto, queda en Nuevo para que lo mires. Vacío: sin tope.">
                <CampoPlata valor={config.tope} placeholder="Sin tope" etiqueta="Tope para confirmar solo" onGuardar={(v) => guardar({ tope: v })} />
              </Fila>
            )}
            <p className="text-2sm text-ink-soft">Nunca se confirma solo si pausaste los pedidos, si el local está cerrado o si falta el precio de algún producto: queda en Nuevo con el motivo.</p>
          </Grupo>

          <Grupo titulo="Tienda en la web">
            <Fila titulo="Que te pidan desde la web" ayuda="Tu catálogo con precios, para que el cliente arme el pedido y lo mande. Entra a Pedidos como cualquier otro.">
              <Switch checked={config.web} onCheckedChange={(v) => guardar({ web: v }, v ? 'La tienda quedó publicada' : 'La tienda quedó apagada')} aria-label="Tienda en la web" />
            </Fila>
            {config.web && slug && (
              <div className="flex flex-col gap-1.5">
                <LinkVisible link={PAGINAS_CON_SUBDOMINIO ? direccionPropia(slug) : `${urlDeLaApp(DOMINIO_PAGINAS)}/tienda/${slug}`}>
                  <Button variant="ghost" size="sm" asChild>
                    <a href={`/tienda/${slug}`} target="_blank" rel="noopener noreferrer">
                      <ExternalLink /> Ver
                    </a>
                  </Button>
                </LinkVisible>
                <p className="text-2sm text-ink-soft">Ponelo en tu Instagram y en tu WhatsApp. Se ven los productos activos que tienen precio.</p>
                {/* CV-200: la portada, los textos y el contacto de la tienda */}
                <Button variant="outline" size="sm" className="self-start" asChild>
                  <a href="/crm/ajustes?seccion=tienda" data-disenar-tienda>
                    Diseñar tu tienda (portada, textos, WhatsApp)
                  </a>
                </Button>
              </div>
            )}
          </Grupo>

          <Grupo titulo="POS y cocina">
            <Fila titulo="Usar el POS" ayuda="Su entrada en el menú, para vender rápido en el mostrador, cargar un pedido para retirar o enviar, o sumar a la cuenta de una mesa, y ver lo cobrado hoy para contar la caja. No hace facturas.">
              <Switch checked={config.caja} onCheckedChange={(v) => guardar({ caja: v }, v ? 'El POS quedó en el menú' : 'El POS salió del menú')} aria-label="Usar el POS" />
            </Fila>
            <SonidoPedidos />
            <Fila titulo="Pantalla de la cocina" ayuda="Su entrada en el menú: lo que hay que preparar, en tarjetas grandes para verlas de lejos (una tablet o una tele).">
              <Switch checked={config.cocina} onCheckedChange={(v) => guardar({ cocina: v }, v ? 'La cocina quedó en el menú' : 'La cocina salió del menú')} aria-label="Pantalla de la cocina" />
            </Fila>
            {config.entrega.mesa && <CantidadMesas />}
          </Grupo>

          {/* CV-209: los cupones pasaron a Fidelización (con las tarjetas y las gift cards) */}
          <p className="flex items-center gap-2 rounded-xl border border-borde-suave bg-panel px-4 py-3 text-2sm text-ink-soft shadow-apoyado sm:px-5" data-cupones-en-fidelidad>
            <TicketPercent className="size-4 shrink-0" />
            <span>
              Los cupones de descuento están en{' '}
              <Link to="/crm/turnos/fidelidad?pestana=cupones" className="font-medium text-ink underline decoration-line-strong underline-offset-2">
                Fidelización → Cupones
              </Link>
              .
            </span>
          </p>
          {/* CV-187: cómo imprime esta compu o celular */}
          <ImpresionPedidos />
          <Grupo titulo="Cómo se entrega">
            <Fila titulo="Retira en el local">
              <Switch checked={config.entrega.retiro} onCheckedChange={(v) => guardar({ entrega: { retiro: v } })} aria-label="Retira en el local" />
            </Fila>
            <Fila titulo="Envío a domicilio">
              <Switch checked={config.entrega.envio} onCheckedChange={(v) => guardar({ entrega: { envio: v } })} aria-label="Envío a domicilio" />
            </Fila>
            {config.entrega.envio && <ZonasDeEnvio config={config} onGuardar={(zonas) => guardar({ entrega: { zonas } })} />}
            {config.entrega.envio && !config.entrega.zonas.length && (
              <Fila titulo="Costo del envío" ayuda="Con el que arranca cada envío (se puede cambiar en el pedido).">
                <CampoPlata valor={config.entrega.costo_envio || null} placeholder="Gratis" etiqueta="Costo del envío" onGuardar={(v) => guardar({ entrega: { costo_envio: v ?? 0 } })} />
              </Fila>
            )}
            <Fila titulo="En la mesa" ayuda="Para los que comen en el local.">
              <Switch checked={config.entrega.mesa} onCheckedChange={(v) => guardar({ entrega: { mesa: v } })} aria-label="En la mesa" />
            </Fila>
          </Grupo>

          <Grupo titulo="Avisos al cliente">
            <p className="text-2sm text-ink-soft">
              Salen solos por WhatsApp al cambiar el estado. Podés usar {'{nombre}'}, {'{numero}'}, {'{negocio}'}, {'{total}'}, {'{link}'} (para seguir el pedido) y {'{alias}'}. Pasadas 24 horas del último mensaje del cliente, WhatsApp solo deja mandar la plantilla aprobada “Cómo va tu pedido”.
            </p>
            {AVISOS.filter((a) => !a.solo || (a.solo === 'envio' ? config.entrega.envio : config.entrega.retiro)).map((a) => (
              <Aviso key={a.id} a={a} config={config} onGuardar={(c) => guardar({ avisos: { [a.id]: c } }, c.texto === '' ? 'Volvió el texto de siempre' : 'Guardado')} />
            ))}
          </Grupo>

          <Grupo titulo="Cómo te pagan">
            <p className="text-2sm text-ink-soft">Se anota en cada pedido para saber qué cobrar. {MARCA.nombre} no cobra ni mueve plata.</p>
            {(
              [
                ['efectivo', 'Efectivo'],
                ['transferencia', 'Transferencia'],
                ['tarjeta', 'Tarjeta (con tu posnet)'],
                ['otro', 'Otro'],
              ] as const
            ).map(([k, nombre]) => (
              <Fila key={k} titulo={nombre}>
                <Switch checked={config.pagos[k]} onCheckedChange={(v) => guardar({ pagos: { [k]: v } })} aria-label={nombre} />
              </Fila>
            ))}
            {config.pagos.transferencia && (
              <Fila titulo="Alias o CBU" ayuda="Se lo pasamos al cliente cuando elige transferencia.">
                <input
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                  onBlur={() => alias.trim() !== config.pagos.alias && guardar({ pagos: { alias: alias.trim() } })}
                  maxLength={120}
                  placeholder="Ej: mi.negocio.mp"
                  aria-label="Alias o CBU"
                  className={cn(CLASE_CAMPO, 'w-56')}
                />
              </Fila>
            )}
          </Grupo>
        </div>
      </DialogContent>
    </Dialog>
  );
}
