/**
 * Configuración → Empresa → Tus empresas (FB-G2): un dueño con varias
 * empresas (Peluquería 1 y 2) ve cuál es cuál, pasa de una a otra y crea
 * otra. La nueva arranca con el logo, el rubro y el plan de la actual, y con
 * su propio equipo. Cada empresa extra figura como agregado del plan.
 */
import { useState } from 'react';
import { ArrowRight, Check, Plus } from '@/components/iconos';
import { toast } from 'sonner';
import { cambiarDeEmpresa, useMisEmpresas } from '@/crm/layout/components/mis-empresas';
import { ROL_NOMBRE } from '@/crm/layout/components/user-menu';
import { crearEmpresaApi } from '@/lib/crm-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Chip } from '@/components/halyon/piezas';
import { Bloque } from './piezas';

export function EmpresasPropias() {
  const datos = useMisEmpresas();
  const [creando, setCreando] = useState(false);
  const [nombre, setNombre] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  if (!datos) return null;

  return (
    <Bloque
      titulo="Tus empresas"
      ayuda="Si tenés más de un negocio (o una sucursal), cada uno va aparte: con su equipo, sus charlas y sus clientes. Pasás de una a otra desde acá o desde tu menú."
      accion={
        !creando && (
          <Button size="sm" variant="outline" onClick={() => setCreando(true)}>
            <Plus /> Crear otra empresa
          </Button>
        )
      }
    >
      <ul className="flex flex-col divide-y divide-line-soft">
        {datos.empresas.map((e) => {
          const actual = e.id === datos.actual;
          return (
            <li key={e.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
              {e.logo_url ? (
                <img src={e.logo_url} alt="" className="size-9 shrink-0 rounded-md border border-line-soft object-contain" />
              ) : (
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md text-2sm font-bold text-white" style={{ background: e.color || '#1A1712' }} aria-hidden>
                  {e.nombre.slice(0, 1).toUpperCase()}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{e.nombre}</span>
                <span className="block text-2xs text-ink-soft">{e.suspendida ? 'Suspendida' : (ROL_NOMBRE[e.rol] ?? e.rol)}</span>
              </span>
              {actual ? (
                <Chip tono="verde">
                  <Check className="size-3.5" /> Estás acá
                </Chip>
              ) : (
                <Button size="sm" variant="ghost" disabled={e.suspendida} onClick={() => cambiarDeEmpresa(e.id)}>
                  Pasar a esta <ArrowRight />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {creando && (
        <form
          className="flex flex-col gap-3 border-t border-line-soft pt-4"
          onSubmit={async (ev) => {
            ev.preventDefault();
            setTrabajando(true);
            try {
              const r = await crearEmpresaApi({ nombre: nombre.trim() });
              toast.success(`${r.empresa.nombre} está lista. Te llevamos para dejarla a punto.`);
              cambiarDeEmpresa(r.empresa.id);
            } catch (err) {
              toast.error((err as Error).message);
              setTrabajando(false);
            }
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Nombre de la empresa nueva</span>
            <Input autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Peluquería Rulos 2" maxLength={120} />
          </label>
          <p className="text-2xs text-ink-soft">Arranca con tu logo, tu rubro y tu plan. El equipo es aparte: invitás a quien trabaje ahí. Cada empresa extra es un agregado del plan.</p>
          <div className="flex gap-2">
            <Button type="submit" disabled={trabajando || nombre.trim().length < 2}>
              {trabajando ? 'Creando…' : 'Crear empresa'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setCreando(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </Bloque>
  );
}
