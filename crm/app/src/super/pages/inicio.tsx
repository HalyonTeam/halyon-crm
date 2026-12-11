/**
 * Super Admin → Inicio (CV-71): lo que hay que hacer hoy (altas para
 * habilitar, pruebas que vencen, empresas con problemas, el sistema y, desde
 * A8, los avisos que antes caían en la campana de Halyon Team) y los
 * cuatro gráficos por mes: empresas, mensajes, gasto de IA e ingresos
 * estimados.
 */
import { useEffect, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, ChevronRight, Clock, Server, UserPlus } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { superApi, type SeriesSuper } from '@/lib/crm-api';
import { useAuth } from '@/lib/auth-context';
import { hace, monto, plural, usd } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { BarrasMes, Diferencia, mesLargo, Reparto, TarjetaGrafico } from './graficos';
import { MARCA } from '@/lib/marca';

type Resumen = Awaited<ReturnType<typeof superApi.resumen>>;

/** Los gastos de IA son de centavos: lo que no llega a uno se dice así (y no "US$ 0,00"). */
const usdIA = (n: number) => (n > 0 && n < 0.005 ? 'menos de US$ 0,01' : usd(n));

/** "vence hoy", "vence mañana", "vence en 3 días". */
function venceEn(hasta: string): string {
  const dias = Math.ceil((new Date(hasta).getTime() - Date.now()) / 86_400_000);
  if (dias <= 0) return 'La prueba vence hoy';
  if (dias === 1) return 'La prueba vence mañana';
  return `La prueba vence en ${dias} días`;
}

type Pendiente = {
  clave: string;
  icono: typeof AlertTriangle;
  tono: 'violeta' | 'ambar' | 'rojo';
  titulo: string;
  texto: string;
  a: string;
  accion: string;
};

/** A8: un link de un aviso, siempre dentro del Super Admin (los viejos apuntaban a Métricas, que ya no está). */
const linkDeAviso = (link: string | null) => (link && link.startsWith('/super/') && !link.startsWith('/super/metricas') ? link : '/super/sistema');

/** Lo que hay que hacer hoy, en orden: altas, problemas, avisos del Super Admin, pruebas que vencen, el sistema. */
function pendientesDe(d: Resumen): Pendiente[] {
  const lista: Pendiente[] = [];
  for (const a of d.altas_esperando ?? []) {
    lista.push({ clave: `alta-${a.id}`, icono: UserPlus, tono: 'violeta', titulo: a.nombre, texto: `Pidió el alta ${hace(a.pedida_at)} y espera que la habilites.`, a: '/super/pedidos', accion: 'Revisar' });
  }
  for (const e of d.empresas.con_problemas) {
    lista.push({ clave: `problema-${e.id}`, icono: AlertTriangle, tono: 'rojo', titulo: e.nombre, texto: e.alertas.map((x) => x.texto).join(' · '), a: `/super/empresas/${e.id}`, accion: 'Ver' });
  }
  // A8: los avisos del Super Admin (antes en la campana de Halyon Team), agrupados
  for (const a of d.avisos ?? []) {
    lista.push({
      clave: `aviso-${a.tipo}-${a.titulo}`,
      icono: Bell,
      tono: 'ambar',
      titulo: a.veces > 1 ? `${a.titulo} ×${a.veces}` : a.titulo,
      texto: `${a.cuerpo ? `${a.cuerpo} · ` : ''}${hace(a.created_at)}`,
      a: linkDeAviso(a.link),
      accion: 'Ver',
    });
  }
  for (const p of d.pruebas.empresas.filter((x) => new Date(x.hasta).getTime() - Date.now() <= 3 * 86_400_000)) {
    lista.push({ clave: `prueba-${p.id}`, icono: Clock, tono: 'ambar', titulo: p.nombre, texto: `${venceEn(p.hasta)}. Si no elige un plan, pasa a Gratis sin perder nada.`, a: `/super/empresas/${p.id}?pestana=plan`, accion: 'Ver' });
  }
  if (d.solicitudes_pendientes > 0) {
    lista.push({ clave: 'solicitudes', icono: UserPlus, tono: 'ambar', titulo: plural(d.solicitudes_pendientes, 'pedido de acceso', 'pedidos de acceso'), texto: 'Personas que entraron sin empresa y esperan una respuesta.', a: '/super/pedidos', accion: 'Revisar' });
  }
  const s = d.salud;
  const sistema: string[] = [];
  if (s.backup.estado === 'atrasado') sistema.push(`el backup está atrasado (${s.backup.horas ?? '?'} horas)`);
  if (s.trabajos?.fallidos) sistema.push(plural(s.trabajos.fallidos, 'tarea de fondo falló', 'tareas de fondo fallaron'));
  if (s.cuentas.con_problemas) sistema.push(plural(s.cuentas.con_problemas, 'cuenta de canal con problemas', 'cuentas de canal con problemas'));
  if (sistema.length) {
    const t = sistema.join(', ');
    lista.push({ clave: 'sistema', icono: Server, tono: 'rojo', titulo: 'Sistema', texto: t.charAt(0).toUpperCase() + t.slice(1) + '.', a: '/super/sistema', accion: 'Ver' });
  }
  return lista;
}

const TONO_ICONO = {
  violeta: 'bg-violeta/10 text-violeta',
  ambar: 'bg-ambar-bg text-ambar',
  rojo: 'bg-rojo-bg text-rojo',
} as const;

function ParaHoy({ d }: { d: Resumen }) {
  const lista = pendientesDe(d);
  return (
    <section className="rounded-2xl border border-borde-suave bg-panel shadow-apoyado" aria-labelledby="para-hoy">
      <div className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-5">
        <h2 id="para-hoy" className="text-lg font-semibold">
          Para hacer hoy
        </h2>
        {lista.length > 0 && <span className="text-2sm text-ink-soft tabular-nums">{plural(lista.length, 'cosa', 'cosas')}</span>}
      </div>
      {lista.length ? (
        <ul className="mt-2 flex flex-col divide-y divide-line-soft pb-1">
          {lista.map((p) => {
            const Icono = p.icono;
            return (
              <li key={p.clave}>
                <Link to={p.a} className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-paper-2 sm:px-5">
                  <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', TONO_ICONO[p.tono])}>
                    <Icono className="size-4" strokeWidth={2} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{p.titulo}</span>
                    <span className="line-clamp-2 block text-2sm text-ink-soft">{p.texto}</span>
                  </span>
                  <span className="hidden shrink-0 text-2sm font-medium text-ink-soft group-hover:text-ink sm:inline">{p.accion}</span>
                  <ChevronRight className="size-4 shrink-0 text-ink-faint group-hover:text-ink" />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="flex items-center gap-2 px-4 pt-2 pb-4 text-2sm text-ink-soft sm:px-5">
          <CheckCircle2 className="size-4 text-verde" /> Nada urgente: no hay altas esperando, todas las cuentas andan y el sistema está bien.
        </p>
      )}
    </section>
  );
}

function Graficos({ s }: { s: SeriesSuper }) {
  const meses = s.meses.map((m) => m.mes);
  const act = s.meses[s.meses.length - 1]!;
  const ant = s.meses[s.meses.length - 2] ?? act;
  const mesAnt = ant.mes;
  const usdEntero = (n: number) => monto(n, 'USD');
  const mensajesMes = (m: (typeof s.meses)[number]) => m.mensajes.recibidos + m.mensajes.enviados;
  const filasIA = (act.ia?.por_grupo ?? []).map((g) => ({ nombre: g.nombre, valor: g.usd })).slice(0, 5);
  const iaUsd = (m: (typeof s.meses)[number]) => m.ia?.usd ?? 0;
  const ars = s.por_plan.reduce((t, p) => t + p.ars, 0);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <TarjetaGrafico
        titulo="Clientes activos"
        valor={act.empresas.activas.toLocaleString('es-AR')}
        nota={
          <span className="text-2xs text-ink-soft">
            {plural(act.empresas.nuevas, 'nueva', 'nuevas')} y {plural(act.empresas.bajas, 'baja', 'bajas')} en {mesLargo(act.mes)}
          </span>
        }
        a={{ to: '/super/empresas', texto: 'Ver empresas' }}
      >
        <BarrasMes
          meses={meses}
          descripcion="Empresas nuevas y bajas por mes"
          agrupadas
          series={[
            { nombre: 'Nuevas', clase: 'bg-ink', valores: s.meses.map((m) => m.empresas.nuevas) },
            { nombre: 'Bajas', clase: 'bg-rojo/75', valores: s.meses.map((m) => m.empresas.bajas) },
          ]}
        />
      </TarjetaGrafico>

      <TarjetaGrafico
        titulo={`Mensajes en ${mesLargo(act.mes)}`}
        valor={mensajesMes(act).toLocaleString('es-AR')}
        nota={<Diferencia actual={mensajesMes(act)} anterior={mensajesMes(ant)} mesAnterior={mesAnt} />}
      >
        <BarrasMes
          meses={meses}
          descripcion="Mensajes por mes, recibidos y enviados"
          series={[
            { nombre: 'Recibidos', clase: 'bg-ink', valores: s.meses.map((m) => m.mensajes.recibidos) },
            { nombre: 'Enviados', clase: 'bg-violeta/70', valores: s.meses.map((m) => m.mensajes.enviados) },
          ]}
        />
      </TarjetaGrafico>

      <TarjetaGrafico
        titulo={`Gasto de IA en ${mesLargo(act.mes)}`}
        valor={act.ia ? (act.ia.usd > 0 && act.ia.usd < 0.005 ? '< US$ 0,01' : usd(act.ia.usd)) : 'Sin dato'}
        nota={
          act.ia ? (
            <span className="flex flex-col gap-0.5">
              <Diferencia actual={iaUsd(act)} anterior={iaUsd(ant)} mesAnterior={mesAnt} formato={usd} bajarEsBueno />
              {act.ia.clientes_usd !== null && (
                <span className="text-2xs text-ink-soft">
                  {usdIA(act.ia.clientes_usd)} de clientes · {usdIA(Math.max(0, act.ia.usd - act.ia.clientes_usd))} de {MARCA.nombreCorto} y las demo
                </span>
              )}
            </span>
          ) : (
            <span className="text-2xs text-ink-soft">No se pudo leer el gasto.</span>
          )
        }
        pie={
          filasIA.length ? (
            <div className="flex flex-col gap-2">
              <p className="text-2xs font-medium text-ink-soft">En qué se fue este mes</p>
              <Reparto filas={filasIA} formato={(n) => (n > 0 && n < 0.005 ? '< US$ 0,01' : usd(n))} />
            </div>
          ) : (
            <p className="text-2xs text-ink-faint">Este mes todavía no se usó la IA.</p>
          )
        }
      >
        <BarrasMes meses={meses} descripcion="Gasto de IA por mes, en dólares" formato={usd} series={[{ nombre: 'IA', clase: 'bg-violeta', valores: s.meses.map(iaUsd) }]} />
      </TarjetaGrafico>

      <TarjetaGrafico
        titulo="Ingresos estimados por mes"
        valor={usdEntero(act.ingresos.usd)}
        nota={
          ars > 0 ? (
            <span className="text-2xs text-ink-soft">y {monto(ars, 'ARS')} de planes en pesos</span>
          ) : (
            <Diferencia actual={act.ingresos.usd} anterior={ant.ingresos.usd} mesAnterior={mesAnt} formato={usdEntero} />
          )
        }
        pie={
          <div className="flex flex-col gap-2">
            <ul className="flex flex-col gap-1">
              {s.por_plan.map((p) => (
                <li key={p.id} className="flex items-center gap-2 text-2xs">
                  <span className="min-w-0 flex-1 truncate text-ink-soft">{p.nombre}</span>
                  <span className="text-ink-soft tabular-nums">{plural(p.empresas, 'empresa', 'empresas')}</span>
                  <span className="w-16 text-right font-medium tabular-nums">{usdEntero(p.usd)}</span>
                </li>
              ))}
            </ul>
            <p className="text-2xs text-ink-faint">{s.nota_ingresos}</p>
          </div>
        }
      >
        <BarrasMes meses={meses} descripcion="Ingresos estimados por mes, en dólares" formato={usdEntero} series={[{ nombre: 'Ingresos', clase: 'bg-verde', valores: s.meses.map((m) => m.ingresos.usd) }]} />
      </TarjetaGrafico>
    </div>
  );
}

function saludo(nombre: string | null | undefined) {
  const h = new Date().getHours();
  const hola = h < 6 ? 'Buenas noches' : h < 13 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches';
  return nombre ? `${hola}, ${nombre}` : hola;
}

/** S1: "9 clientes (1 en prueba)". */
export function textoClientes(c: { activos: number; en_prueba: number }): string {
  return `${plural(c.activos, 'cliente', 'clientes')}${c.en_prueba ? ` (${c.en_prueba} en prueba)` : ''}`;
}

export function Inicio({ accion }: { accion?: React.ReactNode }) {
  const { user } = useAuth();
  const [d, setD] = useState<Resumen | null>(null);
  const [s, setS] = useState<SeriesSuper | null>(null);
  useEffect(() => {
    document.title = 'Inicio · Super Admin';
    superApi
      .resumen()
      .then(setD)
      .catch((e) => toast.error((e as Error).message));
    superApi
      .series(6)
      .then(setS)
      .catch((e) => toast.error((e as Error).message));
  }, []);
  const nombre = user?.displayName?.split(' ')[0] ?? null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[1.75rem] leading-[2.125rem] font-semibold tracking-[-0.03em] sm:text-[2rem] sm:leading-[2.375rem]">{saludo(nombre)}</h1>
          {d ? (
            <p className="text-2sm text-ink-soft">
              {/* S1: los mismos clientes que la tarjeta y que Pipo ("9 clientes (1 en prueba)") */}
              {textoClientes(d.clientes ?? { activos: d.empresas.activas, en_prueba: d.pruebas.activas })} · {plural(d.usuarios_activos, 'persona usándolo', 'personas usándolo')}
            </p>
          ) : (
            <Skeleton className="mt-1 h-4 w-64" />
          )}
        </div>
        {accion}
      </div>

      {d ? <ParaHoy d={d} /> : <Skeleton className="h-32 w-full rounded-xl" />}

      {s ? (
        <Graficos s={s} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-64 w-full rounded-xl" />
          ))}
        </div>
      )}
    </div>
  );
}
