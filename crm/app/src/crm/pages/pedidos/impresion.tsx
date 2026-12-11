/**
 * CV-187 · Impresión, en Configurar pedidos. Se guarda en cada compu o
 * celular (la impresora está al lado de esa pantalla): por el navegador o
 * directo por Bluetooth, el ancho del papel, cortar, abrir el cajón, "sin
 * acentos" para las impresoras que no los entienden y el ticket al cobrar.
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { Bluetooth, Printer } from '@/components/iconos';
import { Segmentado } from '@/components/halyon/pestanas';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Fila } from '@/crm/pages/ajustes/piezas';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { bluetoothDisponible, elegirImpresora, esIphone, guardarImpresion, imprimirPrueba, leerImpresion, type Ancho, type ConfigImpresion } from '@/lib/impresora';

export function ImpresionPedidos() {
  const { workspace } = useWorkspace();
  const [c, setC] = useState<ConfigImpresion>(leerImpresion);
  const [conectando, setConectando] = useState(false);
  const puedeBT = bluetoothDisponible();

  const cambiar = (x: Partial<ConfigImpresion>) => {
    const n = { ...c, ...x };
    setC(n);
    guardarImpresion(n);
  };

  async function conectar() {
    setConectando(true);
    try {
      const d = await elegirImpresora();
      cambiar({ modo: 'bluetooth', id: d.id, nombre: d.nombre });
      toast.success(`Conectada: ${d.nombre}`);
    } catch (e) {
      // Cerrar el selector sin elegir no es un error
      if ((e as Error).name !== 'NotFoundError') toast.error((e as Error).message);
    } finally {
      setConectando(false);
    }
  }

  async function probar() {
    try {
      await imprimirPrueba(c, workspace?.commercial_name || workspace?.name || '');
      toast.success('Listo: fijate que la ñ y los acentos salgan bien');
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <section className="flex flex-col gap-4" data-impresion>
      <div>
        <h3 className="text-base font-semibold">Impresión</h3>
        <p className="text-2sm text-ink-soft">Se guarda en esta compu o celular: cada caja elige su impresora.</p>
      </div>
      <div className="flex flex-col gap-4 rounded-xl border border-borde-suave bg-panel p-4 shadow-apoyado sm:p-5">
        <Fila titulo="Cómo imprime" ayuda={c.modo === 'bluetooth' ? 'Directo a la impresora térmica, sin el cartel de imprimir.' : 'Con el cartel de imprimir del navegador (sirve con cualquier impresora).'}>
          <Segmentado
            etiqueta="Cómo imprime"
            opciones={[
              { id: 'navegador', nombre: 'Navegador' },
              { id: 'bluetooth', nombre: 'Bluetooth' },
            ]}
            actual={c.modo}
            onCambio={(modo) => {
              if (modo === 'bluetooth' && !puedeBT) return toast.error(esIphone() ? 'En el iPhone no se puede imprimir por Bluetooth desde la web: usá el navegador o la app de la impresora.' : 'Este navegador no imprime por Bluetooth. Probá con Chrome en la compu o en Android.');
              cambiar({ modo });
            }}
          />
        </Fila>
        {c.modo === 'bluetooth' && (
          <Fila titulo={c.nombre ? `Impresora: ${c.nombre}` : 'Impresora'} ayuda={c.id ? 'Se reconecta sola. Si la cambiás o no la encuentra, conectala de nuevo.' : 'Prendela, ponela cerca y elegila en la lista.'}>
            <span className="flex flex-wrap justify-end gap-2">
              {c.id && (
                <Button size="sm" variant="outline" onClick={() => void probar()} data-impresion-probar>
                  <Printer /> Probar
                </Button>
              )}
              <Button size="sm" variant={c.id ? 'outline' : undefined} onClick={() => void conectar()} disabled={conectando} data-impresion-conectar>
                <Bluetooth /> {c.id ? 'Cambiar' : 'Conectar'}
              </Button>
            </span>
          </Fila>
        )}
        <Fila titulo="Ancho del papel">
          <Segmentado
            etiqueta="Ancho del papel"
            opciones={[
              { id: '58', nombre: '58 mm' },
              { id: '80', nombre: '80 mm' },
            ]}
            actual={String(c.ancho) as '58' | '80'}
            onCambio={(v) => cambiar({ ancho: Number(v) as Ancho })}
          />
        </Fila>
        {c.modo === 'bluetooth' && (
          <>
            <Fila titulo="Cortar el papel" ayuda="Si tu impresora tiene cortador.">
              <Switch checked={c.cortar} onCheckedChange={(v) => cambiar({ cortar: v })} aria-label="Cortar el papel" />
            </Fila>
            <Fila titulo="Abrir el cajón" ayuda="Con el ticket, si el cajón de la plata está enchufado a la impresora.">
              <Switch checked={c.cajon} onCheckedChange={(v) => cambiar({ cajon: v })} aria-label="Abrir el cajón" />
            </Fila>
            <Fila titulo="Sin acentos" ayuda="Prendelo si en vez de la ñ o los acentos salen símbolos raros.">
              <Switch checked={c.sinAcentos} onCheckedChange={(v) => cambiar({ sinAcentos: v })} aria-label="Sin acentos" />
            </Fila>
          </>
        )}
        <Fila titulo="Ticket al cobrar en el POS" ayuda="Sale solo después de cada venta del mostrador.">
          <Switch checked={c.alCobrar} onCheckedChange={(v) => cambiar({ alCobrar: v })} aria-label="Ticket al cobrar en el POS" />
        </Fila>
      </div>
    </section>
  );
}
