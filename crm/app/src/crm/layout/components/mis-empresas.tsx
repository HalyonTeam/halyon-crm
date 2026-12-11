/**
 * Una persona en varias empresas (P5): elegir con cuál trabajar. La elegida
 * se guarda en el navegador y la API la valida en cada pedido. Al cambiar se
 * recarga la app, así no queda nada en memoria de la otra empresa.
 */
import { useEffect, useState } from 'react';
import { Building2, Check } from '@/components/iconos';
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { cambiarSoporte, elegirEmpresa, misEmpresasApi, soporteActivo, type MiEmpresa } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { ROL_NOMBRE } from './user-menu';

let guardadas: { actual: string; empresas: MiEmpresa[] } | null = null;

/** `enSoporte`: también estando como soporte (CV-182: ofrecer "Entrar con tu cuenta"). */
export function useMisEmpresas({ enSoporte = false }: { enSoporte?: boolean } = {}) {
  const [datos, setDatos] = useState(guardadas);
  useEffect(() => {
    if (guardadas || (soporteActivo() && !enSoporte)) return;
    misEmpresasApi()
      .then((r) => {
        guardadas = { actual: r.actual, empresas: r.empresas };
        setDatos(guardadas);
      })
      .catch(() => {});
  }, [enSoporte]);
  return datos;
}

export function cambiarDeEmpresa(id: string) {
  cambiarSoporte(null);
  elegirEmpresa(id);
  window.location.assign('/crm/hoy');
}

function Marca({ e }: { e: MiEmpresa }) {
  return e.logo_url ? (
    <img src={e.logo_url} alt="" className="size-6 shrink-0 rounded-md border border-line-soft bg-sheet object-contain" />
  ) : (
    <span className="flex size-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold text-white" style={{ background: e.color || '#1A1712' }} aria-hidden="true">
      {e.nombre.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Para el menú de usuario (compu). Solo aparece si tiene más de una empresa. */
export function EmpresasEnMenu() {
  const datos = useMisEmpresas();
  if (!datos || datos.empresas.length < 2) return null;
  return (
    <>
      <DropdownMenuLabel className="text-2xs font-medium text-ink-soft">Tus empresas</DropdownMenuLabel>
      {datos.empresas.map((e) => (
        <DropdownMenuItem key={e.id} disabled={e.suspendida} onSelect={() => e.id !== datos.actual && cambiarDeEmpresa(e.id)}>
          <Marca e={e} />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{e.nombre}</span>
            <span className="block truncate text-2xs text-ink-soft">{e.suspendida ? 'Suspendida' : (ROL_NOMBRE[e.rol] ?? e.rol)}</span>
          </span>
          {e.id === datos.actual && <Check className="size-4" />}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
    </>
  );
}

/** Para el menú "Más" del celular. */
export function EmpresasEnHoja({ onElegir }: { onElegir?: () => void }) {
  const datos = useMisEmpresas();
  if (!datos || datos.empresas.length < 2) return null;
  return (
    <div className="px-1 pb-2">
      <p className="flex items-center gap-2 px-2 pb-1 text-2xs font-medium text-ink-soft">
        <Building2 className="size-3.5" /> Tus empresas
      </p>
      {datos.empresas.map((e) => (
        <button
          key={e.id}
          type="button"
          disabled={e.suspendida}
          onClick={() => {
            onElegir?.();
            if (e.id !== datos.actual) cambiarDeEmpresa(e.id);
          }}
          className={cn('flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left', e.id === datos.actual ? 'bg-paper-2' : 'hover:bg-paper-2', e.suspendida && 'opacity-50')}
        >
          <Marca e={e} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-medium">{e.nombre}</span>
            <span className="block truncate text-2xs text-ink-soft">{e.suspendida ? 'Suspendida' : (ROL_NOMBRE[e.rol] ?? e.rol)}</span>
          </span>
          {e.id === datos.actual && <Check className="size-4" />}
        </button>
      ))}
    </div>
  );
}
