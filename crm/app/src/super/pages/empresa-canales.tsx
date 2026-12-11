/**
 * Ficha de empresa → Canales: sus cuentas con la salud de cada una, asignar
 * una cuenta que ya está en Zernio. Acá sí se nombra al proveedor: lo ve solo
 * el Super Admin.
 */
import { useCallback, useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { toast } from 'sonner';
import { superApi, type CuentaZernioSuper } from '@/lib/crm-api';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/halyon/piezas';
import { RED } from './comun';


/**
 * Cuentas de Zernio de la empresa: las que ya tiene y asignarle una que se
 * conectó desde el panel de Zernio. Las empresas conectan las suyas en Configuración → Canales.
 */
export function ZernioEmpresa({ empresaId, onCambio }: { empresaId: string; onCambio?: () => void }) {
  const [cuentas, setCuentas] = useState<CuentaZernioSuper[] | null>(null);
  const [zernio, setZernio] = useState(true);
  const [simulado, setSimulado] = useState(false);
  const [elegida, setElegida] = useState('');
  const [trabajando, setTrabajando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await superApi.cuentasZernio();
      setZernio(r.zernio);
      setSimulado(!!r.simulado);
      setCuentas(r.cuentas);
    } catch (err) {
      toast.error((err as Error).message);
      setCuentas([]);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const suyas = (cuentas ?? []).filter((c) => c.empresa?.id === empresaId);
  const otras = (cuentas ?? []).filter((c) => c.empresa?.id !== empresaId && RED[c.plataforma]);

  async function asignar() {
    const c = otras.find((x) => x.id === elegida);
    if (!c) return;
    if (c.empresa && !await preguntar(`Esa cuenta está en ${c.empresa.nombre}. ¿La pasás a esta empresa? ${c.empresa.nombre} deja de recibir por ahí.`)) return;
    setTrabajando(true);
    try {
      await superApi.asignarCuentaZernio(empresaId, c.id, !!c.empresa);
      toast.success('Cuenta asignada');
      setElegida('');
      await cargar();
      onCambio?.();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  async function quitar(c: CuentaZernioSuper) {
    if (!c.empresa || !await preguntar(`¿Sacarle ${c.usuario ?? 'esta cuenta'} a la empresa? En Zernio sigue conectada; la podés asignar a otra.`)) return;
    setTrabajando(true);
    try {
      await superApi.quitarCuentaZernio(empresaId, c.empresa.cuenta_canal_id);
      toast.success('Cuenta quitada');
      await cargar();
      onCambio?.();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  if (cuentas === null) return <p className="text-2sm text-ink-soft">Cargando…</p>;
  if (!zernio) return <p className="text-2sm text-ink-soft">Zernio no está configurado en este servidor (falta ZERNIO_API_KEY).</p>;

  return (
    <div className="flex flex-col gap-3 text-sm">
      {simulado && <p className="rounded-md bg-ambar-bg px-3 py-2 text-2sm text-ambar">Zernio simulado (entorno local): acá no se ven las cuentas reales.</p>}
      {suyas.length ? (
        <ul className="flex flex-col gap-2">
          {suyas.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">
                <span className="font-medium">{c.empresa?.nombre_cuenta}</span>
                <span className="block text-2xs text-ink-soft">
                  {RED[c.plataforma] ?? c.plataforma} · {c.usuario ?? c.nombre_visible ?? c.id}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                {c.activa ? <Chip tono="verde">Conectada</Chip> : <Chip tono="ambar">Hay que reconectar</Chip>}
                <Button size="sm" variant="ghost" disabled={trabajando} onClick={() => quitar(c)}>
                  Sacar
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-2sm text-ink-soft">Ninguna todavía. La empresa las conecta en Configuración → Canales, o se le asigna acá una que ya esté en Zernio.</p>
      )}

      <div className="flex flex-col gap-2 border-t border-line-soft pt-3">
        <span className="text-2sm font-medium">Asignar una cuenta que ya está en Zernio</span>
        {otras.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={elegida}
              onChange={(ev) => setElegida(ev.target.value)}
              className="h-9 min-w-0 flex-1 rounded-md border border-line-strong bg-sheet px-2.5 text-2sm text-ink lg:h-8"
              aria-label="Cuenta de Zernio"
            >
              <option value="">Elegí una cuenta…</option>
              {otras.map((c) => (
                <option key={c.id} value={c.id}>
                  {RED[c.plataforma]} · {c.usuario ?? c.nombre_visible ?? c.id} · {c.empresa ? `en ${c.empresa.nombre}` : 'libre'}
                </option>
              ))}
            </select>
            <Button disabled={!elegida || trabajando} onClick={asignar}>
              Asignar
            </Button>
          </div>
        ) : (
          <p className="text-2sm text-ink-soft">No hay otras cuentas conectadas en Zernio.</p>
        )}
      </div>
    </div>
  );
}
