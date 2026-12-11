/**
 * CV-186 · Cupones de descuento (en Configurar pedidos). De porcentaje o de
 * monto fijo, con monto mínimo, vencimiento, cuántas veces se puede usar en
 * total y por cliente, y para todos o para clientes elegidos. Se usan en el
 * POS y en la tienda web; el uso se marca en el servidor junto con la venta.
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Plus, TicketPercent, Trash2, X } from '@/components/iconos';
import { Estado } from '@/components/halyon/piezas';
import { ElegirFecha } from '@/components/halyon/fecha';
import { Segmentado } from '@/components/halyon/pestanas';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { CLIENTE_VACIO, ElegirCliente } from '@/crm/components/elegir-cliente';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { preguntar } from '@/lib/preguntar';
import { cuponesApi, type Cupon, type DatosCupon } from '@/lib/crm-api';
import { diaRelativo, monto } from '@/lib/formato';
import { cn } from '@/lib/utils';

/** "10 %" o "$ 2.000". */
export function textoCupon(c: Pick<Cupon, 'tipo' | 'valor'>, moneda = 'ARS') {
  return c.tipo === 'porcentaje' ? `${c.valor} %` : monto(c.valor, moneda);
}

function estadoDe(c: Cupon): { tono: 'verde' | 'gris' | 'rojo' | 'ambar'; texto: string } {
  if (!c.activo) return { tono: 'gris', texto: 'Pausado' };
  if (c.vence_at && Date.parse(c.vence_at) < Date.now()) return { tono: 'rojo', texto: 'Vencido' };
  if (c.tope_usos != null && c.usos >= c.tope_usos) return { tono: 'ambar', texto: 'Agotado' };
  return { tono: 'verde', texto: 'Activo' };
}

const soloNumero = (t: string) => t.replace(/[^\d]/g, '');

export function VentanaCupon({ open, onOpenChange, cupon, onGuardado }: { open: boolean; onOpenChange: (v: boolean) => void; cupon: Cupon | null; onGuardado: (c: Cupon) => void }) {
  const { workspace } = useWorkspace();
  const moneda = workspace?.moneda ?? 'ARS';
  const [codigo, setCodigo] = useState('');
  const [tipo, setTipo] = useState<Cupon['tipo']>('porcentaje');
  const [valor, setValor] = useState('');
  const [minimo, setMinimo] = useState('');
  const [vence, setVence] = useState('');
  const [tope, setTope] = useState('');
  const [porCliente, setPorCliente] = useState('');
  const [para, setPara] = useState<Cupon['para']>('todos');
  const [clientes, setClientes] = useState<Cupon['clientes']>([]);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCodigo(cupon?.codigo ?? '');
    setTipo(cupon?.tipo ?? 'porcentaje');
    setValor(cupon ? String(cupon.valor) : '');
    setMinimo(cupon?.minimo != null ? String(cupon.minimo) : '');
    setVence(cupon?.vence_at ? cupon.vence_at.slice(0, 10) : '');
    setTope(cupon?.tope_usos != null ? String(cupon.tope_usos) : '');
    setPorCliente(cupon?.tope_por_cliente != null ? String(cupon.tope_por_cliente) : '');
    setPara(cupon?.para ?? 'todos');
    setClientes(cupon?.clientes ?? []);
    setGuardando(false);
  }, [open, cupon]);

  async function guardar() {
    if (guardando) return;
    if (!/^[A-Za-z0-9_-]{3,30}$/.test(codigo.trim())) return toast.error('El código va con letras y números, de 3 a 30 (sin espacios).');
    if (!Number(valor)) return toast.error(tipo === 'porcentaje' ? 'Escribí el porcentaje.' : 'Escribí cuánto descuenta.');
    if (tipo === 'porcentaje' && Number(valor) > 100) return toast.error('Un porcentaje va de 1 a 100.');
    if (para === 'elegidos' && !clientes.length) return toast.error('Elegí al menos un cliente.');
    const datos: DatosCupon = {
      codigo: codigo.trim().toUpperCase(),
      tipo,
      valor: Number(valor),
      minimo: minimo ? Number(minimo) : null,
      vence_at: vence ? new Date(`${vence}T23:59:59`).toISOString() : null,
      tope_usos: tope ? Number(tope) : null,
      tope_por_cliente: porCliente ? Number(porCliente) : null,
      para,
      clientes: para === 'elegidos' ? clientes.map((c) => c.id) : [],
    };
    setGuardando(true);
    try {
      const c = cupon ? await cuponesApi.cambiar(cupon.id, datos) : await cuponesApi.crear(datos);
      onGuardado(c);
      toast.success(cupon ? 'Cupón guardado' : `Listo: el cupón ${c.codigo} ya se puede usar`);
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
      setGuardando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]" data-ventana-cupon>
        <DialogHeader>
          <DialogTitle>{cupon ? `Cupón ${cupon.codigo}` : 'Nuevo cupón'}</DialogTitle>
          <DialogDescription>Se usa en el POS y en tu tienda web: el cliente dice el código y se descuenta solo.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Código</span>
            <input value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/\s/g, ''))} maxLength={30} placeholder="Ej: BIENVENIDA10" className={cn(CLASE_CAMPO, 'font-medium tracking-wide uppercase')} data-cupon-codigo />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Cuánto descuenta</span>
            <div className="flex flex-wrap items-center gap-2">
              <Segmentado
                etiqueta="Tipo de descuento"
                opciones={[
                  { id: 'porcentaje', nombre: 'Porcentaje' },
                  { id: 'monto', nombre: 'Monto fijo' },
                ]}
                actual={tipo}
                onCambio={setTipo}
              />
              <span className="flex items-center gap-1.5">
                {tipo === 'monto' && <span className="text-2sm text-ink-soft">$</span>}
                <input value={valor} onChange={(e) => setValor(soloNumero(e.target.value))} inputMode="numeric" placeholder={tipo === 'porcentaje' ? '10' : '2000'} aria-label="Valor del descuento" className={cn(CLASE_CAMPO, 'w-28 text-right tabular-nums')} data-cupon-valor />
                {tipo === 'porcentaje' && <span className="text-2sm text-ink-soft">%</span>}
              </span>
            </div>
            <p className="text-2xs text-ink-soft">Se descuenta de los productos (no del envío).</p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">
                Compra mínima <span className="font-normal text-ink-soft">(opcional)</span>
              </span>
              <input value={minimo} onChange={(e) => setMinimo(soloNumero(e.target.value))} inputMode="numeric" placeholder={`Ej: ${monto(10000, moneda)}`} className={cn(CLASE_CAMPO, 'tabular-nums')} />
            </label>
            <div className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">
                Vence <span className="font-normal text-ink-soft">(opcional)</span>
              </span>
              <ElegirFecha value={vence} onChange={setVence} placeholder="Sin vencimiento" borrable aria-label="Vencimiento del cupón" />
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">
                Cuántas veces en total <span className="font-normal text-ink-soft">(opcional)</span>
              </span>
              <input value={tope} onChange={(e) => setTope(soloNumero(e.target.value))} inputMode="numeric" placeholder="Sin tope" className={cn(CLASE_CAMPO, 'tabular-nums')} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">
                Veces por cliente <span className="font-normal text-ink-soft">(opcional)</span>
              </span>
              <input value={porCliente} onChange={(e) => setPorCliente(soloNumero(e.target.value))} inputMode="numeric" placeholder="Sin tope" className={cn(CLASE_CAMPO, 'tabular-nums')} />
              {porCliente && <span className="text-2xs text-ink-soft">En el POS hay que elegir el cliente para usarlo.</span>}
            </label>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-2sm font-medium">Para quién</span>
            <Segmentado
              etiqueta="Para quién es el cupón"
              opciones={[
                { id: 'todos', nombre: 'Para todos' },
                { id: 'elegidos', nombre: 'Para clientes elegidos' },
              ]}
              actual={para}
              onCambio={setPara}
              ancho
            />
            {para === 'elegidos' && (
              <div className="flex flex-col gap-2">
                <ElegirCliente
                  valor={CLIENTE_VACIO}
                  sinTelefono
                  compacto
                  onCambio={(v) => {
                    const c = v.contacto;
                    if (c && !clientes.some((x) => x.id === c.id)) setClientes((xs) => [...xs, c]);
                  }}
                />
                {clientes.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5" data-cupon-clientes>
                    {clientes.map((c) => (
                      <li key={c.id} className="flex items-center gap-1 rounded-full bg-caja-2 py-1 ps-3 pe-1 text-2sm">
                        {c.name ?? c.phone ?? 'Cliente'}
                        <button type="button" onClick={() => setClientes((xs) => xs.filter((x) => x.id !== c.id))} aria-label={`Sacar a ${c.name ?? 'este cliente'}`} className="flex size-6 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 hover:text-ink">
                          <X className="size-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-2xs text-ink-soft">En la tienda, el cliente lo usa con el teléfono con el que lo tenés cargado.</p>
              </div>
            )}
          </div>
        </div>
        <DialogFooter className="mt-5 gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()} disabled={guardando} data-cupon-guardar>
            {cupon ? 'Guardar' : 'Crear cupón'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** CV-209: los cupones viven en Fidelización (pestaña Cupones); `titulo` solo cuando van sueltos. */
export function CuponesPedidos({ titulo = true }: { titulo?: boolean } = {}) {
  const { workspace } = useWorkspace();
  const moneda = workspace?.moneda ?? 'ARS';
  const [cupones, setCupones] = useState<Cupon[] | null>(null);
  const [editando, setEditando] = useState<{ cupon: Cupon | null } | null>(null);

  useEffect(() => {
    cuponesApi
      .lista()
      .then(setCupones)
      .catch(() => setCupones([]));
  }, []);

  const poner = (c: Cupon) => setCupones((xs) => [c, ...(xs ?? []).filter((x) => x.id !== c.id)]);

  async function pausar(c: Cupon, activo: boolean) {
    try {
      poner(await cuponesApi.cambiar(c.id, { activo }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  async function borrar(c: Cupon) {
    if (!(await preguntar(`¿Borrar el cupón ${c.codigo}? Deja de valer; los pedidos que lo usaron lo siguen mostrando.`, { si: 'Borrar' }))) return;
    try {
      await cuponesApi.borrar(c.id);
      setCupones((xs) => (xs ?? []).filter((x) => x.id !== c.id));
      toast.success('Cupón borrado');
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <section className="flex flex-col gap-4" data-cupones>
      <div className={cn('flex items-center gap-3', titulo ? 'justify-between' : 'justify-end')}>
        {titulo && <h3 className="text-base font-semibold">Cupones</h3>}
        <Button size="sm" variant="outline" onClick={() => setEditando({ cupon: null })} data-nuevo-cupon>
          <Plus /> Nuevo cupón
        </Button>
      </div>
      <div className="flex flex-col rounded-xl border border-borde-suave bg-panel shadow-apoyado">
        {cupones === null ? (
          <p className="px-4 py-4 text-2sm text-ink-soft">Cargando…</p>
        ) : !cupones.length ? (
          <div className="flex items-center gap-3 px-4 py-4 sm:px-5">
            <TicketPercent className="size-5 shrink-0 text-ink-soft" />
            <p className="text-2sm text-ink-soft">Todavía no hay cupones. Creá uno para una promo, un cliente fiel o para quien te sigue en Instagram.</p>
          </div>
        ) : (
          <ul className="flex flex-col divide-y divide-line-soft">
            {cupones.map((c) => {
              const e = estadoDe(c);
              return (
                <li key={c.id} className="flex items-center gap-3 px-4 py-3 sm:px-5" data-cupon={c.codigo}>
                  <button type="button" onClick={() => setEditando({ cupon: c })} className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold tracking-wide">{c.codigo}</span>
                      <span className="text-sm text-ink-soft">−{textoCupon(c, moneda)}</span>
                      <Estado tono={e.tono} className="text-2xs">
                        {e.texto}
                      </Estado>
                    </span>
                    <span className="text-2xs text-ink-soft">
                      {[
                        `Usado ${c.usos}${c.tope_usos != null ? ` de ${c.tope_usos}` : ''} ${c.usos === 1 && c.tope_usos == null ? 'vez' : 'veces'}`,
                        c.minimo != null && `desde ${monto(c.minimo, moneda)}`,
                        c.vence_at && `vence ${diaRelativo(c.vence_at)}`,
                        c.para === 'elegidos' && `${c.clientes.length} ${c.clientes.length === 1 ? 'cliente' : 'clientes'}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                  <Switch checked={c.activo} onCheckedChange={(v) => void pausar(c, v)} aria-label={`Cupón ${c.codigo} activo`} />
                  <button type="button" onClick={() => void borrar(c)} aria-label={`Borrar el cupón ${c.codigo}`} className="flex size-8 items-center justify-center rounded-md text-ink-faint hover:bg-paper-2 hover:text-rojo">
                    <Trash2 className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <VentanaCupon open={!!editando} onOpenChange={(v) => !v && setEditando(null)} cupon={editando?.cupon ?? null} onGuardado={poner} />
    </section>
  );
}
