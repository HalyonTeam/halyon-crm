/**
 * Configuración → Empresa → Secciones (09/10): quien vende productos (un
 * almacén, una tienda) no entrega proyectos, y Proyectos le quedaba vacío en
 * el menú. Acá se saca o se vuelve a poner. La inmobiliaria no lo ve (sus
 * proyectos son las propiedades) ni un negocio de turnos (no tiene).
 *
 * Maxi (11/10): y se elige cómo se llama: un comercio tiene pedidos o
 * encargos; una agencia o un SaaS, proyectos o trabajos.
 *
 * CV-176 (12/10, Maxi): Pedidos se puede sumar en cualquier negocio menos la
 * inmobiliaria (un restaurante que se anotó para reservas y quiere delivery).
 * Proyectos sigue siendo solo de quien vende.
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { esInmobiliaria, useTextos } from '@/crm/lib/rubro';
import { embudoApi, pedidosApi, projectsApi, type NombreProyectos } from '@/lib/crm-api';
import { Eleccion } from '@/components/halyon/eleccion';
import { Switch } from '@/components/ui/switch';
import { Bloque, Fila } from './piezas';

/** Prende o apaga Proyectos y avisa dónde se vuelve a prender. */
export async function usarProyectos(usar: boolean, refrescar: () => void) {
  await projectsApi.usar(usar);
  refrescar();
  toast.success(usar ? 'Listo: Proyectos volvió al menú.' : 'Listo: Proyectos salió del menú. Si un día lo necesitás, lo prendés en Configuración → Empresa.');
}

const NOMBRES: { valor: NombreProyectos; nombre: string; plural: string }[] = [
  { valor: 'proyectos', nombre: 'Proyectos', plural: 'Proyectos' },
  { valor: 'trabajos', nombre: 'Trabajos', plural: 'Trabajos' },
  { valor: 'pedidos', nombre: 'Pedidos', plural: 'Pedidos' },
  { valor: 'encargos', nombre: 'Encargos', plural: 'Encargos' },
];

export function SeccionesVentas() {
  const { workspace, role, refresh } = useWorkspace();
  const { hasSales, proyectos, pedidos, embudo } = useWorkspaceFeatures();
  const t = useTextos();
  const [guardando, setGuardando] = useState(false);
  const nombreActual = NOMBRES.find((n) => n.plural === t.proyectos)?.valor ?? 'proyectos';
  if (esInmobiliaria(workspace) || !(role === 'owner' || role === 'admin')) return null;
  return (
    <Bloque titulo="Secciones" ayuda="Lo que va en el menú según cómo trabajás.">
      {/* CV-170: Pedidos, para quien vende productos (comida, una tienda); CV-176: en cualquier negocio */}
      <Fila titulo="Pedidos" ayuda="Para tomar pedidos con lo que lleva cada uno, si retira, va con envío o es para la mesa, y cómo paga. Al cliente le llegan avisos en cada paso y el agente los toma por WhatsApp. Los productos se cargan en Productos.">
        <Switch
          checked={pedidos}
          disabled={guardando}
          aria-label="Usar Pedidos"
          data-usar-pedidos
          onCheckedChange={async (v) => {
            setGuardando(true);
            try {
              await pedidosApi.guardarAjustes({ usar: v });
              refresh();
              toast.success(v ? 'Listo: Pedidos está en el menú.' : 'Listo: Pedidos salió del menú (lo cargado queda guardado).');
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setGuardando(false);
            }
          }}
        />
      </Fila>
      {/* CV-191: con Pedidos, el tablero de Pedidos hace de embudo: el Embudo viene apagado y se prende acá */}
      {hasSales && (
        <Fila titulo={t.embudo} ayuda={`Para seguir cada ${t.oportunidad.toLowerCase()} por etapas, de la primera consulta al cierre. Con Pedidos viene apagado: el tablero de Pedidos ya hace de embudo. Lo que cargaste queda guardado.`}>
          <Switch
            checked={embudo}
            disabled={guardando}
            aria-label={`Usar ${t.embudo}`}
            data-usar-embudo
            onCheckedChange={async (v) => {
              setGuardando(true);
              try {
                await embudoApi.usar(v);
                refresh();
                toast.success(v ? `Listo: ${t.embudo} volvió al menú.` : `Listo: ${t.embudo} salió del menú.`);
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setGuardando(false);
              }
            }}
          />
        </Fila>
      )}
      {hasSales && (
        <Fila
          titulo={t.proyectos}
          ayuda="Para seguir lo que entregás después de vender: un trabajo a medida, un pedido, un encargo. Si no lo usás, apagalo y sale del menú (lo que ya cargaste queda guardado)."
        >
          <Switch
            checked={proyectos}
            disabled={guardando}
            aria-label={`Usar ${t.proyectos}`}
            onCheckedChange={async (v) => {
              setGuardando(true);
              try {
                await usarProyectos(v, refresh);
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setGuardando(false);
              }
            }}
          />
        </Fila>
      )}
      {hasSales && proyectos && (
        <Fila titulo="Cómo se llama" ayuda="Proyectos o Trabajos si hacés trabajos a medida; Pedidos o Encargos si vendés productos (sus etapas arrancan como Recibido, Preparando, Listo para entregar y Entregado).">
          <Eleccion
            valor={nombreActual}
            etiqueta="Cómo se llama la sección"
            deshabilitado={guardando}
            className="sm:w-40"
            // Con Pedidos prendido, Proyectos no se llama "Pedidos" (habría dos secciones iguales)
            opciones={NOMBRES.filter((n) => !pedidos || n.valor !== 'pedidos' || nombreActual === 'pedidos').map(({ valor, nombre }) => ({ valor, nombre }))}
            onCambio={async (v) => {
              if (!v || v === nombreActual) return;
              setGuardando(true);
              try {
                await projectsApi.nombre(v);
                refresh();
                toast.success(`Listo: ahora se llama ${NOMBRES.find((n) => n.valor === v)?.plural}.`);
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setGuardando(false);
              }
            }}
          />
        </Fila>
      )}
    </Bloque>
  );
}
