/**
 * CV-170 · etapa 4: la comanda para imprimir (o el ticket para el cliente).
 * Se arma en una ventana aparte, angosta como las impresoras de tickets
 * (58 u 80 mm), y se abre el diálogo de imprimir del navegador.
 *
 * CV-187: imprimirPedido() elige cómo, según lo configurado en este
 * dispositivo: directo por Bluetooth (si se puede) o por el navegador.
 */
import type { ApiPedido } from '@/lib/crm-api';
import { cuando, monto } from '@/lib/formato';
import { clienteDe, NOMBRE_ENTREGA, NOMBRE_PAGO } from '@/crm/lib/pedidos';
import { bluetoothDisponible, imprimirPorBluetooth, leerImpresion, type Ancho } from '@/lib/impresora';

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Envío, cupón y descuento antes del total (CV-186), solo si los hay. */
function lineasDeTotal(p: ApiPedido) {
  const cupon = Number(p.cupon_descuento ?? 0);
  const otro = Number(p.descuento ?? 0) - cupon;
  const lineas: [string, string][] = [];
  if (p.costo_envio > 0 || p.descuento > 0) lineas.push(['Subtotal', monto(p.subtotal, p.moneda)]);
  if (p.costo_envio > 0) lineas.push(['Envío', monto(p.costo_envio, p.moneda)]);
  if (cupon > 0) lineas.push([`Cupón ${p.cupon_codigo ?? ''}`.trim(), `−${monto(cupon, p.moneda)}`]);
  if (otro > 0) lineas.push(['Descuento', `−${monto(otro, p.moneda)}`]);
  return lineas.map(([a, b]) => `<div class="l"><span>${esc(a)}</span><span>${esc(b)}</span></div>`).join('');
}

export function htmlComanda(p: ApiPedido, negocio: string, { conPrecios = true, ancho = 80 as Ancho } = {}) {
  const renglones = p.items
    .map((i) => {
      const opciones = (i.opciones ?? []).map((o) => o.opcion).join(', ');
      return `<tr><td class="c">${Number(i.cantidad).toLocaleString('es-AR')}×</td><td>${esc(i.nombre)}${opciones ? `<div class="s">${esc(opciones)}</div>` : ''}${i.nota ? `<div class="n">${esc(i.nota)}</div>` : ''}</td>${conPrecios ? `<td class="p">${esc(monto(i.precio * i.cantidad, p.moneda))}</td>` : ''}</tr>`;
    })
    .join('');
  const entrega = p.entrega === 'mesa' ? (p.mesa?.name ?? 'Mesa') : NOMBRE_ENTREGA[p.entrega];
  return `<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><title>Pedido #${p.numero}</title><style>
  @page { size: ${ancho}mm auto; margin: ${ancho === 58 ? 2 : 4}mm; }
  body { font-family: -apple-system, 'Helvetica Neue', Arial, sans-serif; width: ${ancho === 58 ? 54 : 72}mm; margin: 0 auto; color: #000; font-size: ${ancho === 58 ? 11 : 13}px; }
  h1 { font-size: 22px; margin: 0 0 2px; } .m { font-size: 12px; margin: 0 0 8px; }
  table { width: 100%; border-collapse: collapse; } td { padding: 4px 0; vertical-align: top; border-bottom: 1px dashed #999; }
  .c { width: 9mm; font-weight: 700; } .p { text-align: right; white-space: nowrap; } .s { font-size: 12px; } .n { font-size: 12px; font-weight: 700; }
  .t { display: flex; justify-content: space-between; font-size: 16px; font-weight: 700; margin-top: 8px; } .l { display: flex; justify-content: space-between; font-size: 12px; margin-top: 4px; } .x { font-size: 12px; margin-top: 6px; }
  </style></head><body>
  <h1>#${p.numero} · ${esc(entrega)}</h1>
  <p class="m">${esc(negocio)} · ${esc(cuando(p.created_at))}<br>${esc(clienteDe(p))}${p.direccion ? `<br>${esc(p.direccion)}` : ''}${p.para_cuando ? `<br><b>Para ${esc(cuando(p.para_cuando))}</b>` : ''}</p>
  <table>${renglones}</table>
  ${conPrecios ? lineasDeTotal(p) : ''}
  ${conPrecios ? `<div class="t"><span>Total</span><span>${esc(monto(p.total, p.moneda))}</span></div>` : ''}
  ${p.pago_forma ? `<p class="x">Paga con ${esc(NOMBRE_PAGO[p.pago_forma].toLowerCase())}${p.pagado ? ' · pagado' : ''}</p>` : ''}
  ${p.notas ? `<p class="x">${esc(p.notas)}</p>` : ''}
  </body></html>`;
}

/** Abre la comanda e imprime. Devuelve false si el navegador no dejó abrir la ventana. */
export function imprimirComanda(p: ApiPedido, negocio: string, opciones?: { conPrecios?: boolean; ancho?: Ancho }) {
  const v = window.open('', '_blank', 'width=420,height=640');
  if (!v) return false;
  v.document.open();
  v.document.write(htmlComanda(p, negocio, { ...opciones, ancho: opciones?.ancho ?? leerImpresion().ancho }));
  v.document.close();
  v.focus();
  window.setTimeout(() => v.print(), 250);
  return true;
}

/**
 * CV-187: imprime como está configurado en este dispositivo. Por Bluetooth,
 * directo; si falla (apagada, lejos, sin conectar), por el navegador. Devuelve
 * cómo salió o el problema, para avisarle a la persona.
 */
export async function imprimirPedido(p: ApiPedido, negocio: string, { conPrecios = true } = {}): Promise<{ ok: true; como: 'bluetooth' | 'navegador' } | { ok: false; error: string }> {
  const config = leerImpresion();
  if (config.modo === 'bluetooth' && config.id && bluetoothDisponible()) {
    try {
      await imprimirPorBluetooth(p, negocio, { conPrecios, config });
      return { ok: true, como: 'bluetooth' };
    } catch (e) {
      // Si la impresora no está, sale por el navegador (y se avisa)
      if (imprimirComanda(p, negocio, { conPrecios, ancho: config.ancho })) return { ok: false, error: `${(e as Error).message} Salió por el navegador.` };
      return { ok: false, error: (e as Error).message };
    }
  }
  return imprimirComanda(p, negocio, { conPrecios, ancho: config.ancho }) ? { ok: true, como: 'navegador' } : { ok: false, error: 'El navegador no dejó abrir la ventana para imprimir.' };
}
