/**
 * CV-187 · imprimir la comanda o el ticket en una impresora térmica.
 *
 * Dos formas, que se eligen en cada compu o celular (Pedidos → Configurar →
 * Impresión): el navegador (58 u 80 mm, el diálogo de imprimir de siempre) o
 * directo por Bluetooth (ESC/POS), sin diálogo. Lo de Bluetooth anda en Chrome
 * de compu y de Android; en el iPhone Apple no deja usar Bluetooth desde la web,
 * así que ahí se imprime por el navegador.
 *
 * El texto va en la página de códigos 850 (con ñ, acentos, ¿ y ¡). Si una
 * impresora imprime símbolos raros, "Sin acentos" la saca del apuro.
 */
import type { ApiPedido } from '@/lib/crm-api';
import { cuando, monto } from '@/lib/formato';
import { clienteDe, NOMBRE_ENTREGA, NOMBRE_PAGO } from '@/crm/lib/pedidos';

export type Ancho = 58 | 80;
export interface ConfigImpresion {
  modo: 'navegador' | 'bluetooth';
  ancho: Ancho;
  /** Cortar el papel al terminar (si la impresora tiene cortador). */
  cortar: boolean;
  /** Abrir el cajón de la plata al imprimir el ticket. */
  cajon: boolean;
  /** Para impresoras que no entienden los acentos. */
  sinAcentos: boolean;
  /** POS: imprimir el ticket solo al cobrar. */
  alCobrar: boolean;
  /** La impresora Bluetooth elegida (para reconectar sola). */
  id?: string;
  nombre?: string;
}

const CLAVE = 'halyon:impresion';
export const CONFIG_INICIAL: ConfigImpresion = { modo: 'navegador', ancho: 80, cortar: true, cajon: false, sinAcentos: false, alCobrar: false };

export function leerImpresion(): ConfigImpresion {
  try {
    return { ...CONFIG_INICIAL, ...(JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Partial<ConfigImpresion>) };
  } catch {
    return CONFIG_INICIAL;
  }
}

export function guardarImpresion(c: ConfigImpresion) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(c));
  } catch {
    /* sin almacenamiento: queda para esta vez */
  }
}

/** Letras por renglón con la letra normal (Font A). */
export const columnasDe = (ancho: Ancho) => (ancho === 58 ? 32 : 48);

// ─── Codificación (página 850) ──────────────────────────────────────────────

const CP850: Record<string, number> = {
  Ç: 0x80, ü: 0x81, é: 0x82, â: 0x83, ä: 0x84, à: 0x85, ç: 0x87, ê: 0x88, ë: 0x89, è: 0x8a, ï: 0x8b, î: 0x8c, ì: 0x8d, Ä: 0x8e,
  É: 0x90, ô: 0x93, ö: 0x94, ò: 0x95, û: 0x96, ù: 0x97, Ö: 0x99, Ü: 0x9a, á: 0xa0, í: 0xa1, ó: 0xa2, ú: 0xa3, ñ: 0xa4, Ñ: 0xa5,
  ª: 0xa6, º: 0xa7, '¿': 0xa8, '¡': 0xad, Á: 0xb5, Â: 0xb6, À: 0xb7, Í: 0xd6, Ó: 0xe0, Ú: 0xe9, '°': 0xf8, '·': 0xfa, '×': 0x9e,
};

/** Saca acentos y signos que la impresora puede no tener (para "Sin acentos"). */
export function sinAcentos(t: string) {
  return t
    .replace(/[¿¡]/g, '')
    .replace(/[ñ]/g, 'n')
    .replace(/[Ñ]/g, 'N')
    .replace(/×/g, 'x')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

/** El texto en bytes para la impresora (lo que no está en la 850 sale como "?"). */
export function codificar(texto: string, { acentos = true } = {}): number[] {
  const t = (acentos ? texto : sinAcentos(texto)).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-').replace(/…/g, '...').replace(/ /g, ' ');
  const out: number[] = [];
  for (const ch of t) {
    const c = ch.codePointAt(0)!;
    if (c === 0x0a || (c >= 0x20 && c < 0x7f)) out.push(c);
    else if (CP850[ch] != null) out.push(CP850[ch]!);
    else if (acentos) {
      // Lo que no está en la tabla: sin el acento, o un "?"
      const s = sinAcentos(ch);
      out.push(...(s && s.codePointAt(0)! < 0x7f ? [s.codePointAt(0)!] : [0x3f]));
    } else out.push(0x3f);
  }
  return out;
}

// ─── El ticket en renglones ─────────────────────────────────────────────────

/** Un renglón con lo de la izquierda y, pegado a la derecha, lo otro (si no entra, va abajo). */
export function fila(izq: string, der: string, cols: number): string[] {
  if (izq.length + 1 + der.length <= cols) return [izq + ' '.repeat(cols - izq.length - der.length) + der];
  const partes = cortar(izq, cols);
  const ultima = partes[partes.length - 1]!;
  if (ultima.length + 1 + der.length <= cols) partes[partes.length - 1] = ultima + ' '.repeat(cols - ultima.length - der.length) + der;
  else partes.push(' '.repeat(Math.max(0, cols - der.length)) + der);
  return partes;
}

/** Corta un texto en renglones de `cols` letras, sin partir palabras si se puede. */
export function cortar(texto: string, cols: number): string[] {
  const out: string[] = [];
  let actual = '';
  for (const palabra of texto.split(/\s+/).filter(Boolean)) {
    if (palabra.length > cols) {
      if (actual) out.push(actual);
      for (let i = 0; i < palabra.length; i += cols) out.push(palabra.slice(i, i + cols));
      actual = out.pop() ?? '';
      continue;
    }
    if (!actual) actual = palabra;
    else if (actual.length + 1 + palabra.length <= cols) actual += ` ${palabra}`;
    else {
      out.push(actual);
      actual = palabra;
    }
  }
  if (actual || !out.length) out.push(actual);
  return out;
}

type Renglon = { texto: string; centro?: boolean; negrita?: boolean; grande?: boolean };

/** El ticket (con precios) o la comanda (sin precios, más grande) en renglones. */
export function renglonesDelTicket(p: ApiPedido, negocio: string, { conPrecios = true, ancho = 80 as Ancho } = {}): Renglon[] {
  const cols = columnasDe(ancho);
  const raya = { texto: '-'.repeat(cols) };
  const entrega = p.entrega === 'mesa' ? (p.mesa?.name ?? 'Mesa') : NOMBRE_ENTREGA[p.entrega];
  const r: Renglon[] = [];
  r.push({ texto: negocio, centro: true, negrita: true, grande: conPrecios });
  r.push({ texto: `#${p.numero} · ${entrega}`, centro: true, negrita: true, grande: !conPrecios });
  r.push({ texto: cuando(p.created_at), centro: true });
  r.push(raya);
  for (const t of cortar(clienteDe(p), cols)) r.push({ texto: t });
  if (p.direccion) for (const t of cortar(p.direccion, cols)) r.push({ texto: t });
  if (p.para_cuando) r.push({ texto: `Para ${cuando(p.para_cuando)}`, negrita: true });
  r.push(raya);
  for (const i of p.items) {
    const cant = `${Number(i.cantidad).toLocaleString('es-AR')} x `;
    const lineas = conPrecios ? fila(`${cant}${i.nombre}`, monto(i.precio * i.cantidad, p.moneda), cols) : cortar(`${cant}${i.nombre}`, cols);
    for (const t of lineas) r.push({ texto: t, negrita: !conPrecios });
    const opciones = (i.opciones ?? []).map((o) => o.opcion).join(', ');
    if (opciones) for (const t of cortar(`  ${opciones}`, cols)) r.push({ texto: t });
    if (i.nota) for (const t of cortar(`  > ${i.nota}`, cols)) r.push({ texto: t, negrita: true });
  }
  if (conPrecios) {
    r.push(raya);
    const cupon = Number(p.cupon_descuento ?? 0);
    const otro = Number(p.descuento ?? 0) - cupon;
    if (p.costo_envio > 0 || p.descuento > 0) for (const t of fila('Subtotal', monto(p.subtotal, p.moneda), cols)) r.push({ texto: t });
    if (p.costo_envio > 0) for (const t of fila('Envío', monto(p.costo_envio, p.moneda), cols)) r.push({ texto: t });
    if (cupon > 0) for (const t of fila(`Cupón ${p.cupon_codigo ?? ''}`.trim(), `-${monto(cupon, p.moneda)}`, cols)) r.push({ texto: t });
    if (otro > 0) for (const t of fila('Descuento', `-${monto(otro, p.moneda)}`, cols)) r.push({ texto: t });
    for (const t of fila('TOTAL', monto(p.total, p.moneda), cols)) r.push({ texto: t, negrita: true });
    if (p.pago_forma) r.push({ texto: p.pago_forma === 'cuenta' ? 'A cuenta corriente' : `${p.pagado ? 'Pagado con' : 'Paga con'} ${NOMBRE_PAGO[p.pago_forma].toLowerCase()}` });
  }
  if (p.notas) {
    r.push(raya);
    for (const t of cortar(p.notas, cols)) r.push({ texto: t });
  }
  if (conPrecios) {
    r.push({ texto: '' });
    r.push({ texto: '¡Gracias!', centro: true });
    r.push({ texto: 'No es una factura', centro: true });
  }
  // El espacio que no corta de los montos ("$ 1.000") va como espacio común
  return r.map((x) => ({ ...x, texto: x.texto.replace(/\u00a0/g, ' ') }));
}

// ─── ESC/POS ────────────────────────────────────────────────────────────────

const ESC = 0x1b;
const GS = 0x1d;

/** Los bytes para mandar a la impresora. */
export function bytesDelTicket(p: ApiPedido, negocio: string, opciones: { conPrecios?: boolean; config: Pick<ConfigImpresion, 'ancho' | 'cortar' | 'cajon' | 'sinAcentos'> }): Uint8Array {
  const { config } = opciones;
  const conPrecios = opciones.conPrecios ?? true;
  const out: number[] = [ESC, 0x40, ESC, 0x74, 0x02]; // reiniciar · página 850
  for (const r of renglonesDelTicket(p, negocio, { conPrecios, ancho: config.ancho })) {
    out.push(ESC, 0x61, r.centro ? 1 : 0); // alineación
    out.push(ESC, 0x45, r.negrita ? 1 : 0); // negrita
    // Grande: doble alto (y doble ancho, que corta los renglones a la mitad, solo si entra)
    const doble = r.grande ? (r.texto.length * 2 <= columnasDe(config.ancho) ? 0x11 : 0x01) : 0x00;
    out.push(GS, 0x21, doble);
    out.push(...codificar(r.texto, { acentos: !config.sinAcentos }), 0x0a);
  }
  out.push(GS, 0x21, 0, ESC, 0x45, 0, ESC, 0x61, 0);
  out.push(0x0a, 0x0a, 0x0a);
  if (config.cajon && conPrecios) out.push(ESC, 0x70, 0, 25, 250); // pulso al cajón
  if (config.cortar) out.push(GS, 0x56, 0x42, 0); // avanza y corta
  return new Uint8Array(out);
}

// ─── Bluetooth ──────────────────────────────────────────────────────────────

// Lo justo de Web Bluetooth (no viene en los tipos de TypeScript)
interface Caracteristica {
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValue(d: BufferSource): Promise<void>;
  writeValueWithoutResponse?(d: BufferSource): Promise<void>;
}
interface Servicio {
  getCharacteristics(): Promise<Caracteristica[]>;
}
interface DispositivoBT {
  id: string;
  name?: string;
  gatt?: { connected: boolean; connect(): Promise<{ getPrimaryServices(): Promise<Servicio[]> }> };
}
interface NavegadorBT {
  requestDevice(o: { acceptAllDevices?: boolean; optionalServices?: string[] }): Promise<DispositivoBT>;
  getDevices?(): Promise<DispositivoBT[]>;
}
const bt = (): NavegadorBT | null => (typeof navigator !== 'undefined' && 'bluetooth' in navigator ? ((navigator as unknown as { bluetooth: NavegadorBT }).bluetooth ?? null) : null);

/** Los servicios de las impresoras térmicas más comunes (genéricas chinas, Xprinter, Epson, Zjiang…). */
const SERVICIOS = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
];

export const esIphone = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);
/** ¿Este navegador puede imprimir por Bluetooth? */
export const bluetoothDisponible = () => !!bt() && !esIphone();

let conexion: { id: string; nombre: string; escribir: Caracteristica } | null = null;

async function caracteristicaDe(d: DispositivoBT): Promise<Caracteristica> {
  const servidor = await d.gatt!.connect();
  for (const s of await servidor.getPrimaryServices()) {
    for (const c of await s.getCharacteristics()) if (c.properties.write || c.properties.writeWithoutResponse) return c;
  }
  throw new Error('Esa impresora no deja que le escriban por Bluetooth.');
}

/** Elegir la impresora (abre el selector del navegador). Devuelve su nombre. */
export async function elegirImpresora(): Promise<{ id: string; nombre: string }> {
  const b = bt();
  if (!b) throw new Error(esIphone() ? 'En el iPhone no se puede imprimir por Bluetooth desde la web: usá el navegador.' : 'Este navegador no imprime por Bluetooth. Probá con Chrome.');
  const d = await b.requestDevice({ acceptAllDevices: true, optionalServices: SERVICIOS });
  const escribir = await caracteristicaDe(d);
  conexion = { id: d.id, nombre: d.name || 'Impresora', escribir };
  return { id: d.id, nombre: conexion.nombre };
}

/** La conexión con la impresora guardada (se reconecta sola si el navegador la recuerda). */
async function conectar(config: ConfigImpresion) {
  if (conexion && conexion.id === config.id) return conexion;
  const b = bt();
  const recordadas = b?.getDevices ? await b.getDevices() : [];
  const d = recordadas.find((x) => x.id === config.id);
  if (!d) throw Object.assign(new Error('No encontramos la impresora: conectala de nuevo en Pedidos → Configurar → Impresión.'), { code: 'sin_impresora' });
  conexion = { id: d.id, nombre: d.name || config.nombre || 'Impresora', escribir: await caracteristicaDe(d) };
  return conexion;
}

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Manda los bytes de a pedacitos (el Bluetooth de estas impresoras recibe poco por vez). */
async function mandar(c: Caracteristica, bytes: Uint8Array) {
  for (let i = 0; i < bytes.length; i += 100) {
    const parte = bytes.slice(i, i + 100);
    if (c.properties.writeWithoutResponse && c.writeValueWithoutResponse) await c.writeValueWithoutResponse(parte);
    else await c.writeValue(parte);
    await pausa(20);
  }
}

export async function imprimirPorBluetooth(p: ApiPedido, negocio: string, opciones: { conPrecios?: boolean; config: ConfigImpresion }) {
  let c = await conectar(opciones.config);
  const bytes = bytesDelTicket(p, negocio, opciones);
  try {
    await mandar(c.escribir, bytes);
  } catch {
    // Se cortó la conexión (se apagó, se alejó): un intento más reconectando
    conexion = null;
    c = await conectar(opciones.config);
    await mandar(c.escribir, bytes);
  }
}

/** Una prueba corta para ver que imprime bien (con ñ y acentos). */
export async function imprimirPrueba(config: ConfigImpresion, negocio: string) {
  const c = await conectar(config);
  const out: number[] = [ESC, 0x40, ESC, 0x74, 0x02, ESC, 0x61, 1, ESC, 0x45, 1];
  out.push(...codificar(negocio || 'Prueba', { acentos: !config.sinAcentos }), 0x0a, ESC, 0x45, 0);
  out.push(...codificar(`Ñandú, acción y ¿café? ¡Sí!`, { acentos: !config.sinAcentos }), 0x0a);
  out.push(...codificar('-'.repeat(columnasDe(config.ancho)), { acentos: true }), 0x0a);
  out.push(...codificar(`Papel de ${config.ancho} mm`, { acentos: true }), 0x0a, 0x0a, 0x0a);
  if (config.cortar) out.push(GS, 0x56, 0x42, 0);
  await mandar(c.escribir, new Uint8Array(out));
}
