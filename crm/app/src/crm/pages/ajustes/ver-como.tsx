/**
 * CV-223 (Maxi, 12/10 noche): "Ver como". Maxi revisa cualquier rubro y
 * cualquier función sin entrar como soporte ni armar una demo para cada cosa.
 * En Halyon Team (plan Dueño) se crea o se abre UNA empresa de pruebas; ahí
 * elige el rubro, prende o apaga las funciones y mira cómo se ve con cada
 * plan. Halyon Team, su WhatsApp y su agente no se tocan nunca.
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, Building2, Eye, Home, Scissors, Store, Users, UtensilsCrossed, type LucideIcon } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { cambiarDeEmpresa } from '@/crm/layout/components/mis-empresas';
import { verComoApi, type EstadoVerComo, type FuncionesPrueba, type PlanPrueba, type RubroPrueba } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Bloque, Fila } from './piezas';

const RUBROS: { id: RubroPrueba; nombre: string; ayuda: string; icon: LucideIcon }[] = [
  { id: 'comercio', nombre: 'Comercio', ayuda: 'Productos, pedidos y tienda', icon: Store },
  { id: 'ventas', nombre: 'Ventas y proyectos', ayuda: 'Embudo, presupuestos y entregas', icon: Building2 },
  { id: 'inmobiliaria', nombre: 'Inmobiliaria', ayuda: 'Propiedades y visitas', icon: Home },
  { id: 'turnos', nombre: 'Turnos', ayuda: 'Peluquería, estética, consultorio', icon: Scissors },
  { id: 'clases', nombre: 'Clases', ayuda: 'Gimnasio, yoga, pilates', icon: Users },
  { id: 'restaurante', nombre: 'Restaurante', ayuda: 'Reservas, salón, cocina y caja', icon: UtensilsCrossed },
];

const FUNCIONES: { id: keyof FuncionesPrueba; nombre: string; ayuda: string }[] = [
  { id: 'pedidos', nombre: 'Pedidos', ayuda: 'El tablero de pedidos y el agente que los toma' },
  { id: 'tienda', nombre: 'Tienda online', ayuda: 'La tienda o el menú en la web (prende Pedidos)' },
  { id: 'pos', nombre: 'POS', ayuda: 'Caja de mostrador, mesas y "Cobrado hoy" (prende Pedidos)' },
  { id: 'cocina', nombre: 'Cocina', ayuda: 'Las comandas en fila (prende Pedidos)' },
  { id: 'fidelidad', nombre: 'Tarjeta de fidelidad', ayuda: 'Sellos o puntos (los cupones y las gift cards van con el plan)' },
  { id: 'proyectos', nombre: 'Proyectos', ayuda: 'Las entregas de ventas o las propiedades' },
];

const PLANES: { id: PlanPrueba; nombre: string }[] = [
  { id: 'dueno', nombre: 'Dueño (todo)' },
  { id: 'prueba', nombre: 'Gratis' },
  { id: 'inicial', nombre: 'Inicial' },
  { id: 'negocio', nombre: 'Negocio' },
  { id: 'pro', nombre: 'Pro' },
];

export function VerComo() {
  const { workspace, refresh } = useWorkspace();
  const [estado, setEstado] = useState<EstadoVerComo | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vivo = true;
    verComoApi
      .estado()
      .then((r) => vivo && setEstado(r))
      .catch((e) => toast.error((e as Error).message));
    return () => {
      vivo = false;
    };
  }, [workspace?.id]);

  async function abrirPruebas() {
    setGuardando(true);
    try {
      const e = estado?.empresa_pruebas ?? (await verComoApi.crearEmpresa());
      cambiarDeEmpresa(e.id);
    } catch (e) {
      toast.error((e as Error).message);
      setGuardando(false);
    }
  }

  async function guardar(cambio: Parameters<typeof verComoApi.guardar>[0], aviso: string) {
    setGuardando(true);
    try {
      const r = await verComoApi.guardar(cambio);
      setEstado((x) => (x ? { ...x, rubro: r.rubro, plan: r.plan, funciones: r.funciones } : x));
      refresh();
      toast.success(aviso);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  if (!estado) return <p className="text-sm text-ink-soft">Cargando…</p>;

  // En Halyon Team: lleva a la empresa de pruebas (o la crea)
  if (!estado.es_pruebas) {
    return (
      <div className="flex flex-col gap-5" data-ver-como="dueno">
        <Bloque titulo="Tu empresa de pruebas" ayuda="Para revisar cualquier rubro y cualquier función como lo ve un cliente. Es una empresa aparte, sin canales: lo que cambies ahí no toca esta empresa, tu WhatsApp ni tu agente.">
          <div className="flex flex-col items-start gap-3">
            {estado.empresa_pruebas && <p className="text-sm text-ink-soft">Ya la tenés: {estado.empresa_pruebas.nombre}.</p>}
            <Button onClick={() => void abrirPruebas()} disabled={guardando}>
              <Eye className="size-4" />
              {estado.empresa_pruebas ? 'Ir a la empresa de pruebas' : 'Crear la empresa de pruebas'}
            </Button>
          </div>
        </Bloque>
      </div>
    );
  }

  const f = estado.funciones;
  return (
    <div className="flex flex-col gap-5" data-ver-como="pruebas">
      <Bloque
        titulo="Ver como"
        ayuda="Esta es tu empresa de pruebas. Elegí el rubro y lo que querés revisar: cambia al instante y no toca tu empresa real."
        accion={
          estado.volver_a ? (
            <Button variant="outline" onClick={() => cambiarDeEmpresa(estado.volver_a!.id)} disabled={guardando}>
              <ArrowLeft className="size-4" />
              Volver a {estado.volver_a.nombre}
            </Button>
          ) : null
        }
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-3" role="radiogroup" aria-label="Rubro">
          {RUBROS.map((r) => {
            const elegido = estado.rubro === r.id;
            const Icono = r.icon;
            return (
              <button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={elegido}
                disabled={guardando}
                onClick={() => !elegido && void guardar({ rubro: r.id }, `Listo: ahora la ves como ${r.nombre}`)}
                data-rubro={r.id}
                className={cn(
                  'flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors',
                  elegido ? 'border-ink bg-paper-2' : 'border-line-soft hover:border-line-strong',
                )}
              >
                <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', elegido ? 'bg-ink text-sheet' : 'bg-paper-2 text-ink-soft')}>
                  <Icono className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{r.nombre}</span>
                  <span className="block text-2xs text-ink-soft">{r.ayuda}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Bloque>

      <Bloque titulo="Funciones" ayuda="Prendé o apagá lo que quieras revisar, en cualquier rubro.">
        <div className="flex flex-col">
          {FUNCIONES.map((x) => (
            <Fila key={x.id} titulo={x.nombre} ayuda={x.ayuda}>
              <Switch
                checked={!!f?.[x.id]}
                disabled={guardando}
                onCheckedChange={(v) => void guardar({ funciones: { [x.id]: v } }, `${x.nombre} ${v ? 'prendido' : 'apagado'}`)}
                aria-label={x.nombre}
              />
            </Fila>
          ))}
        </div>
      </Bloque>

      <Bloque titulo="Con qué plan" ayuda="Para ver lo que ve un cliente de cada plan (lo que no incluye aparece como “No está en tu plan”). Con el Dueño está todo.">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Plan">
          {PLANES.map((p) => {
            const elegido = estado.plan === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={elegido}
                disabled={guardando}
                onClick={() => !elegido && void guardar({ plan: p.id }, `Listo: con el plan ${p.nombre}`)}
                data-plan={p.id}
                className={cn('h-9 rounded-full border px-4 text-sm transition-colors', elegido ? 'border-ink bg-ink text-sheet' : 'border-line-soft hover:border-line-strong')}
              >
                {p.nombre}
              </button>
            );
          })}
        </div>
      </Bloque>

      <p className="text-2sm text-ink-soft">
        La empresa de pruebas no tiene canales conectados: los chats y el agente se prueban en el Laboratorio de Pipo.
      </p>
    </div>
  );
}
