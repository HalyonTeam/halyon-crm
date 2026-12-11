/**
 * Editor de un plan (CV-71): el precio, los topes con números y un
 * interruptor por función. "Qué incluye" se arma solo con eso (igual que en
 * la API, incluyeDe). Lo usan Planes (el catálogo) y la ficha de una empresa
 * (su plan Personalizado).
 */
import { useMemo, useState } from 'react';
import { Check } from '@/components/iconos';
import { FUNCIONES_PLAN, type CanalesPlan, type FuncionPlan, type FuncionesPlan } from '@/lib/crm-api';
import { leerNumero, numeroParaEditar } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';

export const FUNCION: Record<FuncionPlan, { nombre: string; detalle: string }> = {
  ia: { nombre: 'IA', detalle: 'El agente que responde y Pipo' },
  chats: { nombre: 'Chats', detalle: 'La bandeja de WhatsApp, Instagram y Facebook' },
  facebook: { nombre: 'Facebook e Instagram', detalle: 'Además de WhatsApp (con los canales de abajo, lo deciden ellos)' },
  fidelizacion: { nombre: 'Fidelización', detalle: 'Tarjetas de sellos y gift cards' },
  recordatorios: { nombre: 'Recordatorios', detalle: 'Avisos automáticos antes del turno' },
  casilla_mail: { nombre: 'Casilla de mail', detalle: 'Leer y responder mails en el CRM' },
  google_calendar: { nombre: 'Google Calendar', detalle: 'La agenda sincronizada' },
  varios_atienden: { nombre: 'Varios que atienden', detalle: 'Más de una persona con agenda' },
  // CV-193: Pedidos en los planes
  pedidos_completo: { nombre: 'Pedidos completo', detalle: 'Tienda con carrito, avisos automáticos, el agente toma pedidos y variantes. Sin esto, Pedidos básico: el menú manda el pedido a su WhatsApp' },
  pos: { nombre: 'POS', detalle: 'Caja de mostrador y mesas, cobro y cierre del día' },
  cuenta_corriente: { nombre: 'Cuenta corriente', detalle: 'Vender a cuenta, con límite y estado de cuenta' },
};

/** Lo que se edita de un plan. null en un tope = sin tope. */
export type ValoresPlan = {
  precio_usd: number | null;
  usuarios: number | null;
  cuentas_por_canal: number | null;
  /** 05/10: canales por tipo y en total (null = como cuentas_por_canal). */
  canales: CanalesPlan | null;
  canal_extra_usd: number | null;
  /** CV-193: lo que sale sumar el POS (si no lo trae). */
  pos_extra_usd: number | null;
  ia_usd_mes: number | null;
  contactos_max: number | null;
  funciones: FuncionesPlan;
};

const TIPOS = ['whatsapp', 'instagram', 'facebook'] as const;
const NOMBRE_TIPO = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook' } as const;

/** Los topes de canales: los del plan, o cuentas_por_canal para cada tipo (como en la API, topesDeCanales). */
export const topesDe = (p: Pick<ValoresPlan, 'canales' | 'cuentas_por_canal'>): CanalesPlan =>
  p.canales ?? { whatsapp: p.cuentas_por_canal, instagram: p.cuentas_por_canal, facebook: p.cuentas_por_canal, total: null };

/** "1 canal a elección (WhatsApp o Instagram)", igual que la API (textoCanalesDelPlan). */
export function textoCanales(t: CanalesPlan): string {
  if (TIPOS.every((k) => t[k] === null) && t.total === null) return 'Canales sin tope';
  if (t.total === 0 || TIPOS.every((k) => t[k] === 0)) return 'Sin canales ni chats';
  if (t.total !== null) {
    const cuales = TIPOS.filter((k) => t[k] !== 0).map((k) => NOMBRE_TIPO[k]);
    const elegir = cuales.length > 1 ? ` (${cuales.slice(0, -1).join(', ')} o ${cuales[cuales.length - 1]})` : cuales.length ? ` (${cuales[0]})` : '';
    return `${t.total} ${t.total === 1 ? 'canal' : 'canales'} a elección${elegir}`;
  }
  const xs = TIPOS.filter((k) => t[k] !== 0).map((k) => (t[k] === null ? `${NOMBRE_TIPO[k]} sin tope` : `${t[k]} ${NOMBRE_TIPO[k]}`));
  return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
}

/** "Qué incluye", con las mismas palabras que la API (services/planes.js → incluyeDe). */
export function incluyeDe(p: Omit<ValoresPlan, 'precio_usd'>): string[] {
  const n = (v: number, uno: string, varios: string) => `${v} ${v === 1 ? uno : varios}`;
  const lineas = [
    p.usuarios !== null ? n(p.usuarios, 'persona', 'personas') : 'Personas sin tope',
    p.canales ? textoCanales(p.canales) : p.cuentas_por_canal !== null ? `${n(p.cuentas_por_canal, 'cuenta', 'cuentas')} por canal` : 'Cuentas por canal sin tope',
    ...(p.canal_extra_usd !== null ? [`Canal extra: US$ ${p.canal_extra_usd} por mes`] : []),
    p.contactos_max !== null ? `Hasta ${p.contactos_max.toLocaleString('es-AR')} contactos cargados a mano` : 'Contactos sin tope',
  ];
  const linea: Record<FuncionPlan, string> = {
    // Maxi (06/10): el tope de IA en dólares es interno; el cliente ve solo el medidor
    ia: 'Agente con IA y Pipo',
    chats: 'Chats de WhatsApp, Instagram y Facebook',
    facebook: 'Facebook e Instagram',
    fidelizacion: 'Fidelización y gift cards',
    recordatorios: 'Recordatorios automáticos',
    casilla_mail: 'Casilla de mail conectada',
    google_calendar: 'Google Calendar',
    varios_atienden: 'Varias personas que atienden',
    pedidos_completo: 'Pedidos completo: tienda con carrito, avisos y el agente toma pedidos',
    pos: 'POS (caja de mostrador y mesas)',
    cuenta_corriente: 'Cuenta corriente de clientes',
  };
  // Con los canales del plan, "Facebook e Instagram" ya está dicho arriba
  for (const k of FUNCIONES_PLAN) if (p.funciones[k] !== false && !((k === 'facebook' || k === 'chats') && p.canales)) lineas.push(linea[k]);
  // CV-193 (igual que la API): Pedidos básico y lo que sale el POS
  if (p.funciones.pedidos_completo === false) lineas.push('Pedidos básico: el menú público manda el pedido a tu WhatsApp');
  if (p.funciones.pos === false && p.pos_extra_usd !== null && p.pos_extra_usd !== undefined) lineas.push(`POS extra: US$ ${p.pos_extra_usd} por mes`);
  return lineas;
}

const entero = (t: string) => (t.trim() === '' ? null : Number(t.replace(/\D/g, '')));
const texto = (v: number | null) => (v === null ? '' : String(v));

/**
 * El formulario. `onGuardar` recibe solo lo que cambió; devuelve true si
 * guardó. Un solo botón de Guardar.
 */
export function EditorPlan({
  inicial,
  onGuardar,
  conPrecio = true,
  textoGuardar = 'Guardar',
  pie,
  sinCambiosVale = false,
}: {
  inicial: ValoresPlan;
  onGuardar: (cambios: Partial<ValoresPlan>) => Promise<boolean>;
  conPrecio?: boolean;
  textoGuardar?: string;
  /** Algo más al lado del botón (por ejemplo, cuántas empresas lo tienen). */
  pie?: React.ReactNode;
  /** Se puede guardar sin cambiar nada (por ejemplo, al pasar a este plan). */
  sinCambiosVale?: boolean;
}) {
  const [precio, setPrecio] = useState(numeroParaEditar(inicial.precio_usd));
  const [usuarios, setUsuarios] = useState(texto(inicial.usuarios));
  const [cuentas] = useState(texto(inicial.cuentas_por_canal));
  const topesIniciales = topesDe(inicial);
  const [porTipo, setPorTipo] = useState(() => ({ whatsapp: texto(topesIniciales.whatsapp), instagram: texto(topesIniciales.instagram), facebook: texto(topesIniciales.facebook), total: texto(topesIniciales.total) }));
  const [extraUsd, setExtraUsd] = useState(numeroParaEditar(inicial.canal_extra_usd));
  const [posUsd, setPosUsd] = useState(numeroParaEditar(inicial.pos_extra_usd));
  const [ia, setIa] = useState(numeroParaEditar(inicial.ia_usd_mes));
  const [contactos, setContactos] = useState(texto(inicial.contactos_max));
  const [funciones, setFunciones] = useState<Record<FuncionPlan, boolean>>(
    () => Object.fromEntries(FUNCIONES_PLAN.map((k) => [k, inicial.funciones[k] !== false])) as Record<FuncionPlan, boolean>,
  );
  const [guardando, setGuardando] = useState(false);

  const valores: ValoresPlan = {
    precio_usd: leerNumero(precio),
    usuarios: entero(usuarios),
    cuentas_por_canal: entero(cuentas),
    canales: { whatsapp: entero(porTipo.whatsapp), instagram: entero(porTipo.instagram), facebook: entero(porTipo.facebook), total: entero(porTipo.total) },
    canal_extra_usd: leerNumero(extraUsd),
    pos_extra_usd: leerNumero(posUsd),
    ia_usd_mes: leerNumero(ia),
    contactos_max: entero(contactos),
    funciones,
  };
  const cambios = useMemo(() => {
    const c: Partial<ValoresPlan> = {};
    for (const k of ['precio_usd', 'usuarios', 'canal_extra_usd', 'pos_extra_usd', 'ia_usd_mes', 'contactos_max'] as const) {
      if (!conPrecio && k === 'precio_usd') continue;
      if (valores[k] !== inicial[k]) (c as Record<string, unknown>)[k] = valores[k];
    }
    if (JSON.stringify(valores.canales) !== JSON.stringify(topesIniciales)) c.canales = valores.canales;
    const f: FuncionesPlan = {};
    for (const k of FUNCIONES_PLAN) if (funciones[k] !== (inicial.funciones[k] !== false)) f[k] = funciones[k];
    if (Object.keys(f).length) c.funciones = f;
    return c;
    // valores sale de los estados de arriba
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [precio, usuarios, porTipo, extraUsd, posUsd, ia, contactos, funciones, inicial, conPrecio]);
  const hayCambios = Object.keys(cambios).length > 0;
  const invalido = valores.usuarios === 0 || [valores.precio_usd, valores.ia_usd_mes, valores.canal_extra_usd, valores.pos_extra_usd].some((v) => v !== null && (!Number.isFinite(v) || v < 0));

  const etiqueta = 'text-2xs font-medium text-ink-soft';
  const campo = (titulo: string, valor: string, cambiar: (v: string) => void, opciones: { decimal?: boolean; vacio: string; prefijo?: string }) => (
    <label className="flex min-w-0 flex-col gap-1">
      <span className={etiqueta}>{titulo}</span>
      <span className="relative">
        {opciones.prefijo && <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-2sm text-ink-soft">{opciones.prefijo}</span>}
        <Input
          inputMode={opciones.decimal ? 'decimal' : 'numeric'}
          value={valor}
          onChange={(e) => cambiar(opciones.decimal ? e.target.value : e.target.value.replace(/\D/g, ''))}
          placeholder={opciones.vacio}
          className={cn('tabular-nums', opciones.prefijo && 'ps-11')}
        />
      </span>
    </label>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex flex-col gap-3">
          <p className="text-2sm font-semibold">Precio y topes</p>
          <div className="grid grid-cols-2 gap-3">
            {conPrecio && campo('Precio por mes', precio, setPrecio, { decimal: true, vacio: 'A definir', prefijo: 'US$' })}
            {campo('IA por mes', ia, setIa, { decimal: true, vacio: 'La de todas', prefijo: 'US$' })}
            {campo('Personas', usuarios, setUsuarios, { vacio: 'Sin tope' })}
            {campo('Contactos a mano', contactos, setContactos, { vacio: 'Sin tope' })}
            {/* CV-193: si el plan no trae el POS, lo que sale sumarlo */}
            {!funciones.pos && campo('POS extra por mes', posUsd, setPosUsd, { decimal: true, vacio: 'No se vende', prefijo: 'US$' })}
          </div>
          <p className="mt-2 text-2sm font-semibold">Canales</p>
          <div className="grid grid-cols-2 gap-3">
            {TIPOS.map((k) => campo(NOMBRE_TIPO[k], porTipo[k], (v) => setPorTipo((t) => ({ ...t, [k]: v })), { vacio: 'Sin tope' }))}
            {campo('En total', porTipo.total, (v) => setPorTipo((t) => ({ ...t, total: v })), { vacio: 'Sin tope' })}
            {campo('Canal extra por mes', extraUsd, setExtraUsd, { decimal: true, vacio: 'No se vende', prefijo: 'US$' })}
          </div>
          <p className="text-2xs text-ink-faint">Vacío = sin tope. Los contactos que escriben solos entran siempre. "En total" sirve para un canal a elección (por ejemplo, 1 en total con WhatsApp e Instagram en 1 y Facebook en 0).</p>
        </div>
        <div className="flex flex-col gap-1">
          <p className="mb-2 text-2sm font-semibold">Funciones</p>
          <ul className="flex flex-col divide-y divide-line-soft border-y border-line-soft">
            {FUNCIONES_PLAN.map((k) => (
              <li key={k}>
                <label className="flex cursor-pointer items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{FUNCION[k].nombre}</span>
                    <span className="block text-2xs text-ink-soft">{FUNCION[k].detalle}</span>
                  </span>
                  <Switch checked={funciones[k]} onCheckedChange={(v) => setFunciones((f) => ({ ...f, [k]: v }))} aria-label={FUNCION[k].nombre} data-funcion={k} />
                </label>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="rounded-md bg-paper-2 px-4 py-3">
        <p className="text-2xs font-medium text-ink-soft">Qué incluye (se arma solo, así lo ve el cliente)</p>
        <ul className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {incluyeDe(valores).map((l) => (
            <li key={l} className="flex items-start gap-1.5 text-2sm">
              <Check className="mt-0.5 size-3.5 shrink-0 text-verde" strokeWidth={2.6} />
              {l}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={(!hayCambios && !sinCambiosVale) || invalido || guardando}
          onClick={async () => {
            setGuardando(true);
            try {
              await onGuardar(cambios);
            } finally {
              setGuardando(false);
            }
          }}
        >
          {guardando ? 'Guardando…' : textoGuardar}
        </Button>
        {valores.usuarios === 0 && <span className="text-2xs text-rojo">Tiene que incluir al menos una persona (vacío = sin tope).</span>}
        {pie}
      </div>
    </div>
  );
}
