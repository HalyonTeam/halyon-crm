/**
 * Super Admin → Sistema → Actividad (SA-7, CV-71): qué hizo Halyon en cada empresa, legible y
 * filtrable por empresa y por tipo. Los cambios seguidos como soporte en la
 * misma empresa se juntan en una sola línea para que no sea ruido.
 */
import { useEffect, useMemo, useState } from 'react';
import { History } from '@/components/iconos';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { superApi, type Auditoria } from '@/lib/crm-api';
import { hace } from '@/lib/formato';
import { Skeleton } from '@/components/ui/skeleton';
import { Vacio } from '@/components/halyon/piezas';
import { Paginas, textoAuditoria } from './comun';
import { MARCA } from '@/lib/marca';

const TIPOS = [
  { id: '', nombre: 'Todo' },
  { id: 'empresas', nombre: 'Altas y cambios' },
  { id: 'soporte', nombre: 'Soporte' },
  { id: 'equipo', nombre: 'Equipo y solicitudes' },
  { id: 'canales', nombre: 'Canales' },
  { id: 'planes', nombre: 'Planes' },
];

type Linea = { a: Auditoria; veces: number };

/** Junta los "cambió algo como soporte" seguidos de la misma persona en la misma empresa. */
function agrupar(lista: Auditoria[]): Linea[] {
  const salida: Linea[] = [];
  for (const a of lista) {
    const prev = salida[salida.length - 1];
    if (prev && a.accion === 'soporte_cambio' && prev.a.accion === 'soporte_cambio' && prev.a.workspace?.id === a.workspace?.id && prev.a.actor_email === a.actor_email) {
      prev.veces++;
      continue;
    }
    salida.push({ a, veces: 1 });
  }
  return salida;
}

export function Actividad() {
  const [params, setParams] = useSearchParams();
  const empresa = params.get('empresa') ?? '';
  const tipo = params.get('tipo') ?? '';
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState<Awaited<ReturnType<typeof superApi.actividad>> | null>(null);
  const [empresas, setEmpresas] = useState<{ id: string; nombre: string }[]>([]);

  useEffect(() => {
    document.title = 'Actividad · Sistema · Super Admin';
    superApi
      .empresas()
      .then((r) => setEmpresas(r.empresas.map((e) => ({ id: e.id, nombre: e.nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))))
      .catch(() => {});
  }, []);
  useEffect(() => {
    superApi
      .actividad({ pagina, empresa, tipo })
      .then(setDatos)
      .catch((e) => toast.error((e as Error).message));
  }, [pagina, empresa, tipo]);

  const poner = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
    setPagina(1);
  };
  const lineas = useMemo(() => agrupar(datos?.actividad ?? []), [datos]);
  const select = 'h-9 rounded-md border border-line-strong bg-sheet px-2.5 text-2sm text-ink lg:h-8';

  return (
    <div className="flex flex-col gap-4">
      <p className="text-2sm text-ink-soft">Lo que hizo {MARCA.nombre} en las empresas: altas, cambios de plan, soporte, equipo y canales.</p>
      <div className="flex flex-wrap gap-2">
        <select className={select} value={empresa} onChange={(e) => poner('empresa', e.target.value)} aria-label="Empresa">
          <option value="">Todas las empresas</option>
          {empresas.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nombre}
            </option>
          ))}
        </select>
        <select className={select} value={tipo} onChange={(e) => poner('tipo', e.target.value)} aria-label="Tipo">
          {TIPOS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nombre}
            </option>
          ))}
        </select>
      </div>
      {!datos ? (
        <Skeleton className="h-72 w-full rounded-xl" />
      ) : !lineas.length ? (
        <Vacio icon={History} titulo="No hay movimientos con esos filtros" />
      ) : (
        <ol className="flex flex-col divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
          {lineas.map(({ a, veces }) => (
            <li key={a.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2.5">
              {a.workspace ? (
                <Link to={`/super/empresas/${a.workspace.id}`} className="text-sm font-medium hover:underline">
                  {a.workspace.commercial_name || a.workspace.name}
                </Link>
              ) : (
                <span className="text-sm font-medium text-ink-soft">{MARCA.nombre}</span>
              )}
              <span className="min-w-0 flex-1 text-2sm">
                {veces > 1 ? `Cambió ${veces} cosas como soporte` : textoAuditoria(a)}
              </span>
              <span className="text-2xs text-ink-soft">
                {hace(a.created_at)}
                {a.actor_email ? ` · ${a.actor_email}` : ''}
              </span>
            </li>
          ))}
        </ol>
      )}
      {datos && <Paginas pagina={datos.pagina} total={datos.total} porPagina={datos.por_pagina} onCambiar={setPagina} />}
    </div>
  );
}
