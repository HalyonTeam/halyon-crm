/**
 * CV-189 · la cuenta corriente del cliente (plan Pro), en su ficha: si puede
 * comprar a cuenta y hasta cuánto, lo que debe, los movimientos con el saldo
 * que va quedando, "Registrar pago", mandar el estado de cuenta por WhatsApp e
 * imprimirlo. Las ventas a cuenta se hacen en el POS.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Banknote, Printer, Send, Undo2 } from '@/components/iconos';
import { Estado } from '@/components/halyon/piezas';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { NOMBRE_PAGO } from '@/crm/lib/pedidos';
import { cuentaCorrienteApi, type CuentaCliente, type FormaDePago, type MovimientoCuenta } from '@/lib/crm-api';
import { diaRelativo, monto } from '@/lib/formato';
import { preguntar } from '@/lib/preguntar';
import { cn } from '@/lib/utils';

const FORMAS: FormaDePago[] = ['efectivo', 'transferencia', 'tarjeta', 'otro'];
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** "Debe $ 5.000", "A favor $ 1.000" o "Al día". */
export function textoSaldo(saldo: number, moneda = 'ARS') {
  if (saldo > 0) return `Debe ${monto(saldo, moneda)}`;
  if (saldo < 0) return `A favor ${monto(-saldo, moneda)}`;
  return 'Al día';
}

const nombreMov = (m: MovimientoCuenta) => (m.tipo === 'pago' ? `Pago${m.forma_pago ? ` (${NOMBRE_PAGO[m.forma_pago].toLowerCase()})` : ''}` : m.tipo === 'ajuste' ? `Ajuste${m.nota ? `: ${m.nota}` : ''}` : (m.nota ?? 'Compra'));

function imprimir(nombre: string, negocio: string, c: CuentaCliente, moneda: string) {
  const v = window.open('', '_blank', 'width=520,height=700');
  if (!v) return toast.error('El navegador no dejó abrir la ventana para imprimir.');
  const filas = [...c.movimientos]
    .filter((m) => !m.anulado_at)
    .reverse()
    .map((m) => `<tr><td>${esc(new Date(m.created_at).toLocaleDateString('es-AR'))}</td><td>${esc(nombreMov(m))}</td><td class="n">${m.importe < 0 ? '−' : ''}${esc(monto(Math.abs(m.importe), moneda))}</td></tr>`)
    .join('');
  v.document.write(`<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><title>Estado de cuenta · ${esc(nombre)}</title><style>
  body{font-family:-apple-system,'Helvetica Neue',Arial,sans-serif;margin:24px;color:#111;font-size:13px} h1{font-size:20px;margin:0} p{margin:2px 0 14px;color:#555}
  table{width:100%;border-collapse:collapse} td{padding:6px 4px;border-bottom:1px solid #ddd} .n{text-align:right;white-space:nowrap}
  .t{display:flex;justify-content:space-between;font-size:16px;font-weight:700;margin-top:12px}</style></head><body>
  <h1>Estado de cuenta</h1><p>${esc(negocio)} · ${esc(nombre)} · ${esc(new Date().toLocaleDateString('es-AR'))}</p>
  <table>${filas}</table><div class="t"><span>${c.saldo >= 0 ? 'Saldo a pagar' : 'A favor'}</span><span>${esc(monto(Math.abs(c.saldo), moneda))}</span></div>
  </body></html>`);
  v.document.close();
  v.focus();
  window.setTimeout(() => v.print(), 250);
}

export function CuentaDelCliente({ contactoId, nombre, soloLectura = false }: { contactoId: string; nombre: string; soloLectura?: boolean }) {
  const { workspace, role } = useWorkspace();
  const moneda = workspace?.moneda ?? 'ARS';
  const gestion = role === 'owner' || role === 'admin';
  const [c, setC] = useState<CuentaCliente | null>(null);
  const [pagando, setPagando] = useState(false);
  const [montoPago, setMontoPago] = useState('');
  const [forma, setForma] = useState<FormaDePago>('efectivo');
  const [operacion, setOperacion] = useState(() => crypto.randomUUID());
  const [limite, setLimite] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [todos, setTodos] = useState(false);

  const cargar = useCallback(() => {
    cuentaCorrienteApi
      .ver(contactoId)
      .then((r) => {
        setC(r);
        setLimite(r.limite != null ? String(r.limite) : '');
      })
      .catch(() => setC(null));
  }, [contactoId]);
  useEffect(cargar, [cargar]);

  // El saldo que va quedando después de cada movimiento (de lo más nuevo a lo más viejo)
  const conSaldo = useMemo(() => {
    if (!c) return [];
    let saldo = c.saldo;
    return c.movimientos.map((m) => {
      const fila = { m, saldo };
      if (!m.anulado_at) saldo -= m.importe;
      return fila;
    });
  }, [c]);

  if (!c) return null;

  async function configurar(b: { habilitada?: boolean; limite?: number | null }) {
    setTrabajando(true);
    try {
      setC(await cuentaCorrienteApi.configurar(contactoId, b));
      if (b.habilitada !== undefined) toast.success(b.habilitada ? `${nombre} ya puede comprar a cuenta` : 'Ya no compra a cuenta (lo que debe queda)');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  async function registrarPago() {
    const n = Number(montoPago);
    if (!n) return toast.error('Escribí cuánto pagó.');
    setTrabajando(true);
    try {
      const r = await cuentaCorrienteApi.registrar(contactoId, { monto: n, forma, operacion });
      setC(r);
      setPagando(false);
      setMontoPago('');
      setOperacion(crypto.randomUUID());
      toast.success(`Pago anotado. ${textoSaldo(r.saldo, moneda)}.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  async function enviar() {
    setTrabajando(true);
    try {
      const r = await cuentaCorrienteApi.enviar(contactoId);
      if (r.enviado) toast.success(`Le mandamos el estado de cuenta a ${nombre}`);
      else toast.error(r.explicacion ?? 'No se pudo mandar por WhatsApp.');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  async function anular(m: MovimientoCuenta) {
    if (!(await preguntar(`¿Anular "${nombreMov(m)}" de ${monto(Math.abs(m.importe), moneda)}? Queda tachado y deja de contar.`, { si: 'Anular' }))) return;
    try {
      setC(await cuentaCorrienteApi.anular(m.id));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  // Sin cuenta: solo el dueño o un admin la habilita
  if (!c.habilitada && !c.movimientos.length) {
    if (!gestion || soloLectura) return null;
    return (
      <section className="flex flex-col gap-3 border-t border-line-soft py-4 first:border-t-0 first:pt-0" data-cuenta-cliente>
        <label className="flex items-center justify-between gap-4">
          <span>
            <span className="block text-base font-semibold">Cuenta corriente</span>
            <span className="block text-2sm text-ink-soft">Que pueda comprar ahora y pagar después (a fin de mes, por ejemplo).</span>
          </span>
          <Switch checked={false} disabled={trabajando} onCheckedChange={(v) => void configurar({ habilitada: v })} aria-label="Puede comprar a cuenta" data-cuenta-habilitar />
        </label>
      </section>
    );
  }

  const lista = todos ? conSaldo : conSaldo.slice(0, 6);
  const pasado = c.limite != null && c.saldo > c.limite;

  return (
    <section className="flex flex-col gap-3 border-t border-line-soft py-4 first:border-t-0 first:pt-0" data-cuenta-cliente>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h3 className="text-base font-semibold">Cuenta corriente</h3>
        {!c.habilitada && <Estado tono="gris" className="text-2xs">No compra a cuenta</Estado>}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl bg-caja px-4 py-3">
        <div>
          <p className={cn('text-2xl font-semibold tracking-tight tabular-nums', c.saldo > 0 ? (pasado ? 'text-rojo' : 'text-ink') : 'text-verde')} data-cuenta-saldo>
            {textoSaldo(c.saldo, moneda)}
          </p>
          <p className="text-2sm text-ink-soft">{c.limite != null ? `Límite ${monto(c.limite, moneda)}${pasado ? ' · lo pasó' : ''}` : 'Sin límite'}</p>
        </div>
        {!soloLectura && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setPagando((v) => !v)} data-cuenta-registrar>
              <Banknote /> Registrar pago
            </Button>
            <Button size="sm" variant="outline" onClick={() => void enviar()} disabled={trabajando} title="Le llega por WhatsApp desde tu número" data-cuenta-enviar>
              <Send /> Mandar
            </Button>
            <Button size="sm" variant="outline" onClick={() => imprimir(nombre, workspace?.commercial_name || workspace?.name || '', c, moneda)} aria-label="Imprimir el estado de cuenta">
              <Printer />
            </Button>
          </div>
        )}
      </div>

      {pagando && (
        <form
          className="flex flex-col gap-3 rounded-xl border border-borde-suave bg-panel p-3 shadow-apoyado"
          onSubmit={(e) => {
            e.preventDefault();
            void registrarPago();
          }}
          data-cuenta-pago
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-2sm text-ink-soft">Pagó</span>
            <input value={montoPago} onChange={(e) => setMontoPago(e.target.value.replace(/[^\d]/g, ''))} inputMode="numeric" autoFocus placeholder={c.saldo > 0 ? String(c.saldo) : '0'} aria-label="Cuánto pagó" className={cn(CLASE_CAMPO, 'w-36 text-right tabular-nums')} />
            {c.saldo > 0 && (
              <button type="button" onClick={() => setMontoPago(String(c.saldo))} className="text-2sm font-medium text-ink-soft underline decoration-line-strong underline-offset-2 hover:text-ink">
                Todo
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FORMAS.map((f) => (
              <button key={f} type="button" onClick={() => setForma(f)} aria-pressed={forma === f} className={cn('inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium transition-colors', forma === f ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}>
                {NOMBRE_PAGO[f]}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setPagando(false)}>
              Cancelar
            </Button>
            <Button type="submit" size="sm" disabled={trabajando}>
              Anotar el pago
            </Button>
          </div>
        </form>
      )}

      {lista.length > 0 && (
        <ul className="flex flex-col divide-y divide-line-soft" data-cuenta-movimientos>
          {lista.map(({ m, saldo }) => (
            <li key={m.id} className={cn('group flex items-center gap-3 py-2 text-sm', m.anulado_at && 'opacity-50')}>
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate', m.anulado_at && 'line-through')}>{nombreMov(m)}</span>
                <span className="block text-2xs text-ink-soft">
                  {diaRelativo(m.created_at)}
                  {m.autor ? ` · ${m.autor}` : ''}
                  {m.anulado_at ? ' · anulado' : ` · queda ${monto(saldo, moneda)}`}
                </span>
              </span>
              <span className={cn('shrink-0 tabular-nums', m.importe < 0 ? 'text-verde' : 'text-ink')}>
                {m.importe < 0 ? '−' : '+'}
                {monto(Math.abs(m.importe), moneda)}
              </span>
              {gestion && !soloLectura && !m.anulado_at && (
                <button type="button" onClick={() => void anular(m)} aria-label={`Anular ${nombreMov(m)}`} title="Anular" className="flex size-7 items-center justify-center rounded-md text-ink-faint hover:bg-paper-2 hover:text-ink sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100">
                  <Undo2 className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {conSaldo.length > 6 && (
        <button type="button" onClick={() => setTodos((v) => !v)} className="self-start text-2sm font-medium text-ink-soft hover:text-ink">
          {todos ? 'Ver menos' : `Ver los ${conSaldo.length} movimientos`}
        </button>
      )}

      {gestion && !soloLectura && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-3">
          <label className="flex items-center gap-2 text-2sm">
            <Switch checked={c.habilitada} disabled={trabajando} onCheckedChange={(v) => void configurar({ habilitada: v })} aria-label="Puede comprar a cuenta" />
            Puede comprar a cuenta
          </label>
          <label className="flex items-center gap-2 text-2sm text-ink-soft">
            Límite
            <input
              value={limite}
              onChange={(e) => setLimite(e.target.value.replace(/[^\d]/g, ''))}
              onBlur={() => {
                const v = limite ? Number(limite) : null;
                if (v !== c.limite) void configurar({ limite: v });
              }}
              inputMode="numeric"
              placeholder="Sin límite"
              aria-label="Límite de la cuenta"
              className={cn(CLASE_CAMPO, 'h-8 w-32 text-right tabular-nums')}
            />
          </label>
        </div>
      )}
    </section>
  );
}
